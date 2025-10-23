// utils/summarize.ts — concise clinical summarizer (no recommendations, only description)

const URL_CHAT =
  process.env.LLM_SUMMARIZE_URL || "http://127.0.0.1:1234/v1/chat/completions";
const MODEL = process.env.LLM_SUMMARIZE_MODEL || "chatgpt-5";
const API_KEY = process.env.LLM_SUMMARIZE_API_KEY || "lm-studio";

const MAX_TOKENS = 256;

function systemPrompt() {
  return [
    "You are a medical summarization assistant.",
    "Your task is to summarize the patient's text in a concise, clinical way.",
    "",
    "RULES:",
    "- Focus only on symptoms, duration, severity, and relevant context.",
    "- DO NOT include any recommendations, plans, next steps, or advice.",
    "- Write in plain sentences, not bullet points.",
    "- Use 2–5 sentences maximum.",
    "- Avoid words like 'should', 'recommend', 'suggest', 'plan', or 'consider'.",
    "- Example: 'Patient reports 3 days of fever, cough, and sore throat. Mild fatigue noted. No shortness of breath.'"
  ].join("\n");
}

export async function summarizeText(text: string): Promise<string> {
  const input = (text || "").trim();
  if (!input) return "No text provided.";

  try {
    const resp = await fetch(URL_CHAT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: systemPrompt() },
          { role: "user", content: input },
        ],
        temperature: 0.2,
        max_tokens: MAX_TOKENS,
        stream: false,
      }),
    });

    if (!resp.ok) {
      const err = await resp.text();
      throw new Error(`Summarization error: ${err}`);
    }

    const data = await resp.json();
    const out =
      data?.choices?.[0]?.message?.content?.trim?.() ||
      data?.choices?.[0]?.text?.trim?.() ||
      "";

    // Clean up possible extra text (cut everything after words like "recommend", "next", etc.)
    const cleaned = out
      .replace(/[\*\#]/g, "") // remove markdown if any
      .replace(/\b(recommend|should|consider|plan|next steps|follow[- ]?up)\b.*$/i, "")
      .trim();

    return cleaned || "No summary generated.";
  } catch (e: any) {
    console.error("Summarization error:", e);
    return "Summarization failed.";
  }
}
