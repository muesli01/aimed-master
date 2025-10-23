import { NextRequest } from "next/server";
import { summarizeText } from "@/utils/summarize";
export const runtime = "nodejs";

// Optional: keep the naive summary as a fallback
function naiveSummary(t: string): string {
  const s = (t || "").replace(/\s+/g, " ").trim();
  const parts = s.split(/[.!?]\s+/).filter(Boolean);
  const head = parts.slice(0, 2).join(". ") + (parts.length ? "." : "");
  const bullets: string[] = [];
  return [head || "Encounter note unavailable.", ...bullets].join(" ");
}

export async function POST(req: NextRequest) {
  const { text } = await req.json().catch(() => ({ text: "" }));
  if (!text) {
    return new Response(JSON.stringify({ error: "No text to summarize" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    // Primary: use ChatGPT summarization
    const summary = await summarizeText(text);
    return new Response(JSON.stringify({ summary }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Summarization error:", err);

    // Fallback: naive summarization
    const fallback = naiveSummary(text);
    return new Response(JSON.stringify({ summary: fallback, warning: "AI summarization failed, used fallback." }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
}
