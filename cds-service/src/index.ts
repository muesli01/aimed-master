// ---------- Импорты ----------
import express, { type Request, type Response } from "express";
import cors from "cors";

// ---------- НОВОЕ: мини-NLP для англ. текста ----------
type Findings = {
  triggers: string[];
  symptoms: string[];
  meds: string[];
  severityFlags: string[];
  negated: string[];
};

const KW = {
  triggers: [/peanut(s)?/i, /nut(s)?/i, /milk|dairy/i, /egg(s)?/i, /shellfish|shrimp|crab|lobster/i, /soy/i, /wheat|gluten/i, /pollen/i],
  symptoms: [/hive(s)?|urticaria/i, /rash/i, /itch(ing)?/i, /wheeze(s|ing)?/i, /dyspnea|shortness of breath|sob\b/i, /cough/i, /nausea|vomit(ing)?/i, /diarrhea/i, /throat (tight(ness)?|closing)/i, /swelling|angioedema/i, /dizziness|syncope|faint/i],
  meds: [/epinephrine|epi-?pen|adrenaline/i, /antihistamine|cetirizine|loratadine|diphenhydramine/i, /steroid(s)?|predni(s|z)one/i],
  anaphylaxis: [/anaphylaxis|anaphylactic/i, /throat (tight(ness)?|closing)/i, /hypotension|collapse|syncope/i, /\bmultiple\b.*(system|symptom)/i]
};

const NEG = /\b(no|not|denies|without|no evidence of|free of)\b/i;

function tokenizeSentences(t: string): string[] {
  return (t || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(Boolean);
}

function extractFindings(text: string): Findings {
  const sents = tokenizeSentences(text);
  const findings: Findings = { triggers: [], symptoms: [], meds: [], severityFlags: [], negated: [] };

  for (const sent of sents) {
    const neg = NEG.test(sent);
    for (const r of KW.triggers)
      if (r.test(sent)) (neg ? findings.negated : findings.triggers).push((sent.match(r) || [""])[0].toLowerCase());
    for (const r of KW.symptoms)
      if (r.test(sent)) (neg ? findings.negated : findings.symptoms).push((sent.match(r) || [""])[0].toLowerCase());
    for (const r of KW.meds)
      if (r.test(sent)) (neg ? findings.negated : findings.meds).push((sent.match(r) || [""])[0].toLowerCase());
    for (const r of KW.anaphylaxis)
      if (r.test(sent) && !neg) findings.severityFlags.push((sent.match(r) || [""])[0].toLowerCase());
  }

  (Object.keys(findings) as (keyof Findings)[]).forEach(k => {
    findings[k] = Array.from(new Set(findings[k].map(x => x.trim()))).filter(Boolean) as any;
  });

  return findings;
}

function scoreAnaphylaxis(findings: Findings): number {
  let score = 0;
  if (findings.severityFlags.length) score += 3;
  if (findings.symptoms.some(s => /wheeze|dyspnea|shortness of breath|throat/.test(s))) score += 2;
  if (findings.triggers.some(t => /peanut|nut|shellfish|milk|egg|soy|wheat/.test(t))) score += 1;
  return score; // 0..6
}
// ---------- КОНЕЦ мини-NLP ----------

// ---------- Express setup ----------
const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

// ---------- Discovery ----------
app.get("/cds-services", (_req: Request, res: Response) => {
  res.json({
    services: [
      {
        hook: "patient-view",
        name: "Local Allergy Safety",
        description: "Checks severe food allergy and respiratory symptoms with simple NLP",
        id: "patient-view",
        prefetch: { patientBundle: "Patient/{{context.patientId}}" }
      }
    ]
  });
});

// ---------- Основной CDS Hook ----------
app.post("/cds-services/patient-view", (req: Request, res: Response) => {
  try {
    const prefetch = (req.body as any)?.prefetch;
    const bundle = prefetch?.patientBundle?.resource || (req.body as any)?.fhirBundle;

    if (!bundle || !Array.isArray(bundle.entry)) {
      return res.status(400).json({ error: "Invalid or missing Bundle" });
    }

    const entries = bundle.entry.map((e: any) => e.resource);
    const allergies = entries.filter((r: any) => r.resourceType === "AllergyIntolerance");
    const observations = entries.filter((r: any) => r.resourceType === "Observation");

    const cards: any[] = [];

    // ---------- Правило 1: severe food allergy ----------
    for (const ai of allergies) {
      const criticality = ai?.criticality;
      const category = ai?.category || [];
      const isFood = Array.isArray(category) ? category.includes("food") : category === "food";
      const display = ai?.code?.text || ai?.code?.coding?.[0]?.display || "Allergen";

      if (isFood && criticality === "high") {
        cards.push({
          summary: "Severe food allergy detected",
          indicator: "warning",
          detail: `High criticality ${display} allergy. Ensure epinephrine auto-injector is prescribed and action plan is documented.`,
          source: { label: "Local CDS Service" },
          links: [
            { label: "FHIR AllergyIntolerance Spec", url: "https://www.hl7.org/fhir/allergyintolerance.html", type: "absolute" }
          ]
        });
      }
    }

    // ---------- Правило 2: NLP-анализ Observation.valueString ----------
    const noteText = observations
      .filter((o: any) => o.code?.coding?.[0]?.code === "11506-3" || typeof o.valueString === "string")
      .map((o: any) => o.valueString || "")
      .join(" ");

    const findings = extractFindings(noteText);
    const anaScore = scoreAnaphylaxis(findings);

    if (anaScore >= 4) {
      cards.push({
        summary: "Anaphylaxis risk",
        indicator: "critical",
        detail: `Transcript suggests potential anaphylaxis risk (score ${anaScore}). Ensure immediate access to epinephrine and provide emergency action plan.`,
        source: { label: "Local NLP rules" }
      });
    } else if (anaScore >= 2) {
      cards.push({
        summary: "Moderate allergy risk",
        indicator: "warning",
        detail: `Respiratory or systemic symptoms mentioned (score ${anaScore}). Review avoidance, prescribe or verify epinephrine if indicated.`,
        source: { label: "Local NLP rules" }
      });
    }

    if (findings.triggers.length) {
      cards.push({
        summary: "Document triggers",
        indicator: "info",
        detail: `Mentioned triggers: ${findings.triggers.join(", ")}. Ensure they are captured in AllergyIntolerance.code and reaction.manifestation.`,
        source: { label: "Local NLP rules" }
      });
    }

    if (findings.meds.some(m => /epinephrine|epi-?pen|adrenaline/.test(m))) {
      cards.push({
        summary: "Epinephrine usage noted",
        indicator: "info",
        detail: "Confirm device availability, expiry, and patient education on when/how to use.",
        source: { label: "Local NLP rules" }
      });
    }

    if (!allergies.length && (findings.triggers.length || anaScore >= 2)) {
      cards.push({
        summary: "Consider documenting allergy",
        indicator: "info",
        detail: "Transcript mentions allergy-related content but no AllergyIntolerance resource found. Consider adding one.",
        source: { label: "Local NLP rules" }
      });
    }

    if (!cards.length) {
      cards.push({
        summary: "No specific guidance",
        indicator: "info",
        detail: "No rules fired for this patient context.",
        source: { label: "Local CDS Service" }
      });
    }

    res.json({ cards, debug: { findings, anaScore } });
  } catch (e: any) {
    console.error(e);
    res.status(500).json({ error: "CDS service internal error", detail: e?.message || String(e) });
  }
});

// ---------- Запуск ----------
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`CDS Hooks service listening on http://localhost:${PORT}`);
});
