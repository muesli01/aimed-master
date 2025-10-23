import { NextRequest } from "next/server";
export const runtime = "nodejs";

/**
 * Настрой .env.local (в корне cdss-web):
 *
 *  LLM_ANALYZE_URL=http://127.0.0.1:1234/v1/chat/completions
 *  # Если у тебя LM Studio старой сборки или другая модель — можно использовать completions:
 *  # LLM_ANALYZE_URL=http://127.0.0.1:1234/v1/completions
 *  LLM_ANALYZE_MODEL=lmstudio-community/Meta-Llama-3-8B-Instruct
 *  LLM_ANALYZE_API_KEY=lm-studio
 *
 *  # (опционально) включить локальный фоллбек, если LLM недоступен:
 *  ANALYZE_FALLBACK=true
 */

const FALLBACK = process.env.ANALYZE_FALLBACK === "true";

function naiveAdvice(text: string): string {
  // Примитивный локальный разбор на случай падения LLM
  const t = (text || "").toLowerCase();
  const tips: string[] = [];

  if (/fever|febrile|temperature/.test(t)) {
    tips.push("• Fever noted: check vitals (temp/HR/RR), hydration, antipyretic guidance.");
    if (/\b40\b|40\.|104F|105F/.test(t)) tips.push("• High fever: consider urgent evaluation.");
    if (/(\d+)\s*day/.test(t)) tips.push("• Persistent fever: consider infectious workup.");
  }
  if (/cough/.test(t)) tips.push("• Cough: consider duration; red flags: dyspnea, chest pain, hypoxia.");
  if (/sore throat|throat pain/.test(t)) tips.push("• Sore throat: consider strep testing if indicated; supportive care.");
  if (/wheeze|dyspnea|shortness of breath/.test(t)) tips.push("• Respiratory symptoms: consider asthma assessment / peak flow.");

  if (tips.length === 0) tips.push("• No specific red flags detected. Provide general safety-net advice and follow-up plan as appropriate.");
  return tips.join("\n");
}

export async function POST(req: NextRequest) {
  const { text } = await req.json().catch(() => ({ text: "" }));
  if (!text || !text.trim()) {
    return new Response(JSON.stringify({ error: "No text" }), { status: 400 });
  }

  const url = process.env.LLM_ANALYZE_URL || "http://127.0.0.1:1234/v1/chat/completions";
  const model = process.env.LLM_ANALYZE_MODEL || "lmstudio-community/Meta-Llama-3-8B-Instruct";
  const key = process.env.LLM_ANALYZE_API_KEY || "lm-studio";

const system = `You are a clinical assistant. Produce concise, actionable recommendations as an unordered bullet list.
- Start each bullet with "- " (dash + space).
- Focus on concrete next steps (vitals, tests, meds, safety-net, red flags).
- 3–8 bullets, no prose paragraphs.`;


  const user = `Note:\n${text}`;

  // 1) Попытка через /v1/chat/completions (messages)
  const tryChat = async () => {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
        ],
        temperature: 0.2,
        max_tokens: 300,
        stream: false
      })
    });
    if (!resp.ok) throw new Error(await resp.text());
    const data = await resp.json();
    const advice =
      data?.choices?.[0]?.message?.content?.trim?.() ||
      data?.choices?.[0]?.text?.trim?.() ||
      "";
    if (!advice) throw new Error("Empty advice from LLM (chat).");
    return advice;
  };

  // 2) Попытка через /v1/completions (prompt)
  const tryCompletion = async () => {
    const base = url.replace(/\/chat\/completions$/i, "/completions");
    const resp = await fetch(base, {
      method: "POST",
      headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        prompt: `${system}\n\n${user}\n\nAnswer:`,
        temperature: 0.2,
        max_tokens: 300,
        stream: false
      })
    });
    if (!resp.ok) throw new Error(await resp.text());
    const data = await resp.json();
    const advice =
      data?.choices?.[0]?.text?.trim?.() ||
      data?.choices?.[0]?.message?.content?.trim?.() ||
      "";
    if (!advice) throw new Error("Empty advice from LLM (completion).");
    return advice;
  };

  try {
    let advice = "";
    try {
      advice = await tryChat();
    } catch {
      advice = await tryCompletion();
    }
    return new Response(JSON.stringify({ advice }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  } catch (e: any) {
    if (FALLBACK) {
      const advice = naiveAdvice(text);
      return new Response(JSON.stringify({ advice, warning: "LLM fallback", detail: e?.message || String(e) }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({ error: "LLM upstream error", detail: e?.message || String(e) }), {
      status: 502,
      headers: { "Content-Type": "application/json" }
    });
  }
}
