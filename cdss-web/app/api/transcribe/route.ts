import { NextRequest } from "next/server";
export const runtime = "nodejs";

export async function POST(_req: NextRequest) {
  // Здесь можно парсить formData/file, но для оффлайна просто вернём демо-текст.
  return new Response(
    JSON.stringify({
      text:
        "Patient reports peanut allergy with throat tightness after exposure; taking cetirizine as needed. No wheeze today."
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}
