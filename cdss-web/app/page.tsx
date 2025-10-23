"use client";

import { useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  buildAllergyIntolerance,
  buildBundleForCDS,
  buildEncounter,
  buildObservationNote,
  buildPatient
} from "@/lib/fhir"; // если нет алиаса @ — замени на "../lib/fhir"

type AnalysisSource = "summary" | "transcript";
type AnalysisTarget = "cdss" | "llm";

export default function Home() {
  // --- UI state ---
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState("Idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // speech / text
  const recognitionRef = useRef<any>(null);
  const recogBufferRef = useRef<string>("");
  const [transcript, setTranscript] = useState("");
  const [summary, setSummary] = useState("");

  // analysis options
  const [analysisSource, setAnalysisSource] = useState<AnalysisSource>("summary");
  const [analysisTarget, setAnalysisTarget] = useState<AnalysisTarget>("cdss");

  // patient & allergy (для FHIR/CDS режима)
  const [patientId, setPatientId] = useState("patient-123");
  const [patientName, setPatientName] = useState("Jane Doe");
  const [includeAllergy, setIncludeAllergy] = useState(false);
  const [allergy, setAllergy] = useState({
    substanceCode: "227493005",
    substanceSystem: "http://snomed.info/sct",
    substanceDisplay: "Peanut",
    criticality: "high", // low | high | unable-to-assess
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    manifestationCode: "39579001",
    manifestationSystem: "http://snomed.info/sct",
    manifestationDisplay: "Anaphylaxis"
  });

  // results
  const [cdssCards, setCdssCards] = useState<any[]>([]);
  const [llmAdvice, setLlmAdvice] = useState<{ bullets: string[]; raw: string }>({ bullets: [], raw: "" });

  // --- helpers ---
  function toBullets(advice: string): string[] {
    if (!advice) return [];
    const lines = advice
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    // Сначала берём явные буллет-линии
    let bullets = lines
      .filter((l) => /^(\*|\-|\•|\+)\s+/.test(l))
      .map((l) => l.replace(/^(\*|\-|\•|\+)\s+/, "").trim());

    // Если не нашлось — попробуем порезать по разделителям
    if (bullets.length === 0) {
      const chunked = advice
        .replace(/\r/g, " ")
        .split(/[•\-\*\+]\s+/)
        .map((s) => s.trim())
        .filter((s) => s && s.length > 2);
      bullets = chunked.filter((b) => !/^here (are|is)/i.test(b));
    }

    bullets = bullets.map((b) => b.replace(/\s*\.\s*$/, "").trim());
    return Array.from(new Set(bullets));
  }

  useEffect(() => {
    return () => {
      try {
        if (recognitionRef.current) recognitionRef.current.stop();
      } catch {}
    };
  }, []);

  // ---- Speech Recognition (Web Speech API) ----
  const startRecording = async () => {
    try {
      setError("");
      setStatus("Starting speech recognition…");
      setRecording(true);
      setTranscript("");
      setSummary("");
      setCdssCards([]);
      setLlmAdvice({ bullets: [], raw: "" });

      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRecognition) {
        setError("Web Speech API not supported in this browser.");
        setRecording(false);
        setStatus("Idle");
        return;
      }

      const recognition = new SpeechRecognition();
      recognition.lang = "en-US";     // при необходимости поменяй
      recognition.interimResults = true;
      recognition.continuous = true;

      recogBufferRef.current = "";

      recognition.onresult = (event: any) => {
        const text = Array.from(event.results)
          .map((res: any) => res?.[0]?.transcript || "")
          .join(" ");
        recogBufferRef.current = text;
        setTranscript(text);
      };

      recognition.onerror = (event: any) => {
        setError(event.error || "Speech recognition error");
        setStatus("Idle");
        setRecording(false);
      };

      recognition.onend = () => {
        setRecording(false);
        const finalText = (recogBufferRef.current || "").replace(/\s+/g, " ").trim();
        if (!finalText) {
          setStatus("Idle");
          setError("No speech recognized. Please try again or type manually.");
          return;
        }
        setTranscript(finalText);
        setStatus("Summarizing…");
        summarize(finalText);
      };

      recognition.start();
      recognitionRef.current = recognition;
      setStatus("Listening… 🎙️");
    } catch (err: any) {
      setError(err?.message || "Could not start speech recognition");
      setStatus("Idle");
      setRecording(false);
    }
  };

  const stopRecording = () => {
    try {
      if (recognitionRef.current) recognitionRef.current.stop();
      setStatus("Stopping…");
    } catch (e: any) {
      setError(e?.message || "Stop failed");
    }
  };

  // ---- Local summarize (/api/summarize — оффлайн) ----
  const summarize = async (textArg?: string) => {
    setBusy(true);
    setError("");
    try {
      const text = (textArg ?? transcript).trim();
      if (!text) {
        setError("Please speak or type text first.");
        setStatus("Idle");
        return;
      }
      const resp = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });
      if (!resp.ok) {
        const err = await resp.text();
        setError(`Summarize failed: ${err}`);
        setStatus("Idle");
        return;
      }
      const { summary } = await resp.json();
      setSummary(summary || "");
      setStatus("Done ✅");
    } catch (e: any) {
      setError(e?.message || "Summarize failed");
      setStatus("Idle");
    } finally {
      setBusy(false);
    }
  };

  // ---- Analyze dispatcher ----
  const analyzeNow = async () => {
    const text = (analysisSource === "summary" ? summary : transcript).trim();
    if (!text) {
      setError("Nothing to analyze. Speak/type and (optionally) Summarize first.");
      return;
    }
    setError("");
    setCdssCards([]);
    setLlmAdvice({ bullets: [], raw: "" });

    if (analysisTarget === "cdss") {
      await runCDSS(text);
    } else {
      await runLLM(text);
    }
  };

  // ---- Local CDS Hooks (FHIR) ----
  const runCDSS = async (noteText?: string) => {
    setBusy(true);
    try {
      setError("");
      setStatus("Calling CDSS…");

      const now = new Date().toISOString();
      const patient = buildPatient(patientId, patientName);
      const encounter = buildEncounter(`enc-${uuidv4()}`, patientId, now);

      const text = (noteText ?? (analysisSource === "summary" ? summary : transcript)).trim();
      if (!text) {
        setError("No text to analyze.");
        setStatus("Idle");
        return;
      }
      const obsNote = buildObservationNote(`obs-${uuidv4()}`, patientId, text);

      const resources: any[] = [obsNote];
      if (includeAllergy) {
        const allergyResource = buildAllergyIntolerance(`all-${uuidv4()}`, patientId, allergy);
        resources.push(allergyResource);
      }
      const bundle = buildBundleForCDS(patient, encounter, resources);

      const res = await fetch("/api/cdss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hook: "patient-view", fhirBundle: bundle })
      });
      if (!res.ok) {
        const err = await res.text();
        setError(`CDSS error: ${err}`);
        setStatus("Idle");
        return;
      }
      const { cards } = await res.json();
      setCdssCards(cards || []);
      setStatus("CDSS ready ✅");
    } catch (e: any) {
      setError(e?.message || "CDSS call failed");
      setStatus("Idle");
    } finally {
      setBusy(false);
    }
  };

  // ---- External LLM (LM Studio через /api/analyze) ----
  const runLLM = async (text: string) => {
    setBusy(true);
    try {
      setError("");
      setStatus("Calling LLM…");
      setCdssCards([]);
      setLlmAdvice({ bullets: [], raw: "" });

      const resp = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });

      if (!resp.ok) {
        const err = await resp.text();
        setError(`LLM error: ${err}`);
        setStatus("Idle");
        return;
      }

      const data = await resp.json(); // ожидаем { advice: string }
      const advice = (data?.advice || "").trim() || "No advice returned.";

      const bullets = toBullets(advice);
      setLlmAdvice({ bullets, raw: advice });
      setStatus("LLM ready ✅");
    } catch (e: any) {
      setError(e?.message || "LLM call failed");
      setStatus("Idle");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 style={{ fontSize: 24, fontWeight: 600 }}>Med API Prototype</h1>
      <p style={{ fontSize: 14, color: "#64748b" }}>
        Speak or type a note, optionally summarize, then analyze via local CDS (FHIR) or an external LLM.
      </p>

      {/* Status & errors */}
      <div className="card" style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <div className="badge">Status: {status}</div>
        {busy && <div className="badge">Working…</div>}
        {error && <div className="badge" style={{ borderColor: "#ef4444", color: "#b91c1c" }}>Error: {error}</div>}
      </div>

      {/* 1) Voice recording */}
      <section className="card" style={{ marginTop: 16 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>1) Visit Recording (voice)</h2>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
          {!recording && (
            <button className="btn" onClick={startRecording} disabled={busy}>
              🎙️ Start
            </button>
          )}
          {recording && (
            <button className="btn" onClick={stopRecording}>
              ⏹ Stop
            </button>
          )}
          <button className="btn" onClick={() => summarize()} disabled={busy}>
            ✨ Summarize transcript
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div>
            <div className="label">Transcript / Manual note</div>
            <textarea
              className="input"
              style={{ height: 160 }}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Speak and/or type here…"
            />
          </div>
          <div>
            <div className="label">Summary (editable)</div>
            <textarea
              className="input"
              style={{ height: 160 }}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* 1b) Manual & Analyze controls */}
      <section className="card" style={{ marginTop: 16 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>1b) Analyze Controls</h2>

        <div className="label">Choose what to analyze and where to send it:</div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <label className="label" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="radio"
              name="analysisSource"
              checked={analysisSource === "summary"}
              onChange={() => setAnalysisSource("summary")}
            />
            Analyze: Summary
          </label>
          <label className="label" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="radio"
              name="analysisSource"
              checked={analysisSource === "transcript"}
              onChange={() => setAnalysisSource("transcript")}
            />
            Analyze: Transcript / Manual
          </label>

          <span style={{ width: 24 }} />

          <label className="label" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="radio"
              name="analysisTarget"
              checked={analysisTarget === "cdss"}
              onChange={() => setAnalysisTarget("cdss")}
            />
            Target: Local CDS (FHIR)
          </label>
          <label className="label" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="radio"
              name="analysisTarget"
              checked={analysisTarget === "llm"}
              onChange={() => setAnalysisTarget("llm")}
            />
            Target: External LLM
          </label>

          <button className="btn" onClick={analyzeNow} disabled={busy}>
            🚀 Analyze now
          </button>
        </div>
      </section>

      {/* 2) Patient & AllergyIntolerance — только для CDS/FHIR */}
      {analysisTarget === "cdss" && (
        <section className="card" style={{ marginTop: 16 }}>
          <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>2) Patient & (optional) AllergyIntolerance</h2>

          <label className="label" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={includeAllergy}
              onChange={(e) => setIncludeAllergy(e.target.checked)}
            />
            Include food allergy (AllergyIntolerance) in FHIR Bundle
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label className="label">
              Patient ID
              <input className="input" value={patientId} onChange={(e) => setPatientId(e.target.value)} />
            </label>
            <label className="label">
              Patient Name
              <input className="input" value={patientName} onChange={(e) => setPatientName(e.target.value)} />
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginTop: 12 }}>
            <label className="label">
              Substance SNOMED Code
              <input
                className="input"
                value={allergy.substanceCode}
                onChange={(e) => setAllergy((a) => ({ ...a, substanceCode: e.target.value }))}
              />
            </label>
            <label className="label">
              Display
              <input
                className="input"
                value={allergy.substanceDisplay}
                onChange={(e) => setAllergy((a) => ({ ...a, substanceDisplay: e.target.value }))}
              />
            </label>
            <label className="label">
              Criticality
              <select
                className="input"
                value={allergy.criticality}
                onChange={(e) => setAllergy((a) => ({ ...a, criticality: e.target.value as any }))}
              >
                <option>low</option>
                <option>high</option>
                <option>unable-to-assess</option>
              </select>
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginTop: 12 }}>
            <label className="label">
              Clinical Status
              <select
                className="input"
                value={allergy.clinicalStatus}
                onChange={(e) => setAllergy((a) => ({ ...a, clinicalStatus: e.target.value as any }))}
              >
                <option>active</option>
                <option>inactive</option>
                <option>resolved</option>
              </select>
            </label>
            <label className="label">
              Verification Status
              <select
                className="input"
                value={allergy.verificationStatus}
                onChange={(e) => setAllergy((a) => ({ ...a, verificationStatus: e.target.value as any }))}
              >
                <option>confirmed</option>
                <option>unconfirmed</option>
                <option>refuted</option>
                <option>entered-in-error</option>
              </select>
            </label>
            <label className="label">
              Manifestation SNOMED Code
              <input
                className="input"
                value={allergy.manifestationCode}
                onChange={(e) => setAllergy((a) => ({ ...a, manifestationCode: e.target.value }))}
              />
            </label>
          </div>
        </section>
      )}

      {/* 3) Results */}
      <section className="card" style={{ marginTop: 16 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>3) Results</h2>

        {/* LLM pretty list */}
        {llmAdvice.bullets.length > 0 && (
          <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 12, marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span className="badge">AI Suggestions</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn"
                  onClick={() => {
                    const text = llmAdvice.bullets.map((b, i) => `${i + 1}. ${b}`).join("\n");
                    navigator.clipboard.writeText(text).catch(() => {});
                  }}
                >
                  📋 Copy
                </button>
                <details>
                  <summary className="btn" style={{ cursor: "pointer" }}>Show raw</summary>
                  <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, marginTop: 8 }}>{llmAdvice.raw}</pre>
                </details>
              </div>
            </div>

            <ul style={{ marginTop: 10, paddingLeft: 18, lineHeight: 1.5 }}>
              {llmAdvice.bullets.map((b, i) => (
                <li key={i} style={{ marginBottom: 6 }}>{b}</li>
              ))}
            </ul>
          </div>
        )}

        {/* CDS cards */}
        {cdssCards.length === 0 && llmAdvice.bullets.length === 0 && (
          <p style={{ fontSize: 12, color: "#64748b" }}>No results yet. Use “Analyze now”.</p>
        )}

        {cdssCards.length > 0 && (
          <ul style={{ display: "grid", gap: 12, padding: 0, margin: 0, listStyle: "none" }}>
            {cdssCards.map((c, idx) => (
              <li key={idx} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 12 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span className="badge">{c.summary}</span>
                </div>
                <p style={{ marginTop: 8, fontSize: 14 }}>{c.detail}</p>
                {c.source && <p style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>Source: {c.source.label}</p>}
                {Array.isArray(c.links) && c.links.length > 0 && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                    {c.links.map((l: any, i: number) => (
                      <a key={i} className="btn" href={l.url} target="_blank" rel="noreferrer">
                        {l.label}
                      </a>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer style={{ fontSize: 11, color: "#64748b", marginTop: 8 }}>
        Demo: do not use with real PHI. Obtain explicit consent before recording. Configure secure storage & audit trails.
      </footer>
    </div>
  );
}
