import { NextRequest } from "next/server";
export const runtime = "nodejs";

function authHeaders() {
  const type = process.env.CDS_AUTH_TYPE || "";
  const token = process.env.CDS_AUTH_TOKEN || "";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (type && token) headers["Authorization"] = `${type} ${token}`;
  return headers;
}

export async function POST(req: NextRequest) {
  const { hook, fhirBundle } = await req.json().catch(() => ({}));
  const cdsUrl = process.env.CDS_HOOKS_URL;

  if (!cdsUrl) {
    return new Response(JSON.stringify({ error: "CDS_HOOKS_URL is not set" }), { status: 500 });
  }
  if (!fhirBundle || !Array.isArray(fhirBundle.entry)) {
    return new Response(JSON.stringify({ error: "Missing or invalid fhirBundle" }), { status: 400 });
  }

  // Минимальный payload по CDS Hooks
  const payload = {
    hook: hook || "patient-view",
    hookInstance: crypto.randomUUID(),
    fhirServer: "urn:bundle:embedded",   // мы передаём Bundle прямо в prefetch, не URL сервера
    context: {},                         // при необходимости добавим patientId/encounterId
    prefetch: {
      patientBundle: { resource: fhirBundle }
    }
  };

  const resp = await fetch(cdsUrl, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(payload)
  });

  if (!resp.ok) {
    const txt = await resp.text();
    return new Response(JSON.stringify({ error: "CDS Hooks upstream error", detail: txt }), { status: 502 });
  }

  const data = await resp.json();
  return new Response(JSON.stringify({ cards: data.cards || [] }), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
}
