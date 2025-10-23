# CDSS Web Prototype — Voice/Text → Analyze (CDS Hooks & LLM)

A web prototype for Clinical Decision Support (CDSS) that:

* records **speech** (Web Speech API) **and/or** accepts **manual text** input;
* performs a local **summary** (no paid APIs);
* sends input for analysis either to a **local CDS Hooks** service (FHIR Bundle) or an **external LLM** (e.g., LM Studio/OpenAI-compatible);
* displays recommendations in a user-friendly list or as CDS cards.

> ⚠️ Demo project. Do not use with real patient health information (PHI). Obtain consent for voice recording. Implement proper security, audit, encryption, and compliance before production use.

---

## 📦 Structure

```
project-root/
├─ cdss-web/           # Next.js frontend (main UI and logic)
│  ├─ app/
│  │  ├─ page.tsx      # main interface (voice/text input, analysis, output)
│  │  └─ api/
│  │     ├─ summarize/route.ts  # local summarizer (no external APIs)
│  │     ├─ analyze/route.ts    # proxy to LLM (LM Studio or similar)
│  │     └─ cdss/route.ts       # proxy to CDS Hooks (external or local)
│  └─ lib/fhir.ts       # utilities for building FHIR Bundle (Patient/Encounter/Observation/AllergyIntolerance)
└─ cds-service/         # Local CDS Hooks service (Node/Express, rule-based)
   └─ src/index.ts      # /cds-services and /cds-services/patient-view endpoints
```

---

## 🧰 Prerequisites

* **Node.js 18+**, **npm**
* Browser: **Chrome/Edge** (for Web Speech API; requires `localhost` or HTTPS)
* (Optional) **LM Studio** or any OpenAI-compatible LLM server (for LLM mode)

---

## 🚀 Quick Start

### 1) Install dependencies

**Frontend:**

```powershell
cd cdss-web
npm install
```

**Local CDS service:**

```powershell
cd ../cds-service
npm install
```

> If there are type errors in `cds-service`, make sure to install the following:
>
> ```powershell
> npm i express cors
> npm i -D typescript ts-node @types/node @types/express @types/cors
> ```

---

### 2) Set up environment variables

Create **`cdss-web/.env.local`**:

```dotenv
# === External LLM (e.g., LM Studio) ===
LLM_ANALYZE_URL=http://127.0.0.1:1234/v1/chat/completions
LLM_ANALYZE_MODEL=lmstudio-community/Meta-Llama-3-8B-Instruct
LLM_ANALYZE_API_KEY=lm-studio
ANALYZE_FALLBACK=true   # if LLM is unavailable, use local recommendations

# === CDS Hooks (local service) ===
CDS_HOOKS_URL=http://localhost:4000/cds-services/patient-view
# Optional auth for external services:
# CDS_AUTH_TYPE=Bearer
# CDS_AUTH_TOKEN=YOUR_TOKEN
```

---

### 3) Run the local CDS Hooks service

In one terminal:

```powershell
cd cds-service
npm run dev
```

Expected: `CDS Hooks service listening on http://localhost:4000`

Check GET: [http://localhost:4000/cds-services](http://localhost:4000/cds-services) → should return JSON with `services`.

---

### 4) Run the frontend

In another terminal:

```powershell
cd cdss-web
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

---

## 🧭 How to Use

1. **Voice input:** Click **Start**, speak in English (`en-US` by default), then **Stop**.
   The text appears in **Transcript**. You can **edit it manually**.

2. **Summarization (optional):** Click **“✨ Summarize transcript”** to fill the **Summary** using local logic.

3. **Select analysis source:**

   * **Analyze: Summary** — analyze the Summary;
   * **Analyze: Transcript / Manual** — analyze the Transcript or manual input.

4. **Select analysis target:**

   * **Target: Local CDS (FHIR)** — build FHIR Bundle and send to CDS Hooks (local rule-based service).
   * **Target: External LLM** — send raw text to external LLM (e.g., LM Studio) for suggestions.

5. Click **“🚀 Analyze now”**.

   * **LLM**: You’ll see a clean **AI Suggestions** bullet list with **Copy** and **Show raw** options.
   * **CDS**: You’ll see **CDSS Cards** with rule-based clinical recommendations.

> In **LLM mode**, the FHIR/Allergy panel is hidden. It's only used in **CDS Hooks/FHIR** mode.

---

## 🧩 Setting Up LM Studio (or another LLM server)

1. Open LM Studio, load a model (e.g., *Llama 3 Instruct*).

2. Start the **Local Server** (typically at `http://127.0.0.1:1234`).

3. Ensure `LLM_ANALYZE_URL` is correct in `.env.local`:

   * usually: `/v1/chat/completions`
   * fallback: `/v1/completions` (classic mode)

4. Restart `cdss-web` after changes.

> The `/api/analyze` endpoint is smart: it first tries **chat**, then **completion**.
> With `ANALYZE_FALLBACK=true`, it will return local recommendations if LLM is down.

---

## 🏥 CDS Hooks (FHIR) Mode

* The frontend builds a FHIR **Bundle** (Patient, Encounter, Observation, optional AllergyIntolerance) and POSTs it to `/api/cdss`.
* If `CDS_HOOKS_URL` is set, the request is proxied to an external CDS Hooks server; otherwise, **local rules** are used.

**Local CDS service:**

* `GET /cds-services` — discovery endpoint (returns available services)
* `POST /cds-services/patient-view` — main hook. Accepts the Bundle (in `prefetch.patientBundle.resource`) and returns `{ cards: [...] }`.

You can extend the logic in `cds-service/src/index.ts` (simple JS/TS + regex + rule-based logic). Examples included: severe food allergy → epinephrine; fever/cough/sore throat → vitals/tests/red flags, etc.

---

## 🔧 Frontend API Endpoints

* `POST /api/summarize` → `{ summary }`
  Local summarizer: cleans text and generates a short outline or hints.

* `POST /api/analyze` → `{ advice }`
  Proxies to LLM (LM Studio/OpenAI-compatible), with local fallback.
  Uses: `.env.local` → `LLM_ANALYZE_URL`, `LLM_ANALYZE_MODEL`, `LLM_ANALYZE_API_KEY`, `ANALYZE_FALLBACK`.

* `POST /api/cdss` → `{ cards }`
  Proxies to CDS Hooks service (if configured), otherwise uses local rules.

---

## 🧪 Troubleshooting

* **Web Speech API not working**
  Use Chrome/Edge. Requires secure context — `localhost` or HTTPS.
  Error: `Web Speech API not supported` → try another browser or update.

* **500 error on `/api/analyze`**
  LLM server is down or `LLM_ANALYZE_URL` is incorrect.
  Check LM Studio (port, endpoint). Enable `ANALYZE_FALLBACK=true` temporarily.

* **ENOTFOUND on `/api/cdss`**
  `CDS_HOOKS_URL` points to a non-existent domain/port.
  For local testing use `http://localhost:4000/cds-services/patient-view` and start `cds-service`.

* **ts-node-dev: “no script to run provided”**
  On Windows, use `ts-node` directly:
  In `cds-service/package.json` → `"dev": "ts-node src/index.ts"`

* **Type errors in `cds-service`**
  Install the required packages and types:
  `npm i express cors` and `npm i -D typescript ts-node @types/node @types/express @types/cors`

---

## 🔒 Security & Compliance

* Do **not** use real PHI in development.
* For production: use HTTPS, data retention/deletion policies, encryption, audit logs, proper authentication, and patient consent.
* Review licenses and terms for all used LLMs and tools.

---

## 🛠️ Customization

* **LLM prompt:** edit `system` prompt in `app/api/analyze/route.ts` to adjust AI output formatting (e.g., strict `- ` prefix).
* **Bullet parser:** see `toBullets` function in `page.tsx`.
* **CDS rules:** edit in `cds-service/src/index.ts` — one place, clear, extendable.

---

## 📜 License


MIT (or your custom license) — add if needed.

---

## 🙋 Support

If something doesn’t work:

* include error messages from **DevTools → Network** (check `/api/analyze` or `/api/cdss` response)
* share your folder structure and `.env.local` content (without secrets)

Good luck! 🎯
