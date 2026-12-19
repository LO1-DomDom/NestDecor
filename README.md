# NestDecor API

Backend for **NestDecor** (group *Domdom*, CO3043 Mobile Application Development). Node.js + Express, documented and testable through **Swagger UI**.

Three API collections:

| Collection | Base path | What it does |
| --- | --- | --- |
| **Catalog** | `/api/catalog` | Curated furniture catalog: list/filter/search, detail, categories, styles, seller-link click tracking, admin CRUD (API key). |
| **Rooms** | `/api/rooms` | Room plan (size + budget), analysis result (style, light, palette), matched recommendations, saved shortlist with budget totals. |
| **Analysis jobs** | `/api/analysis-jobs` | Asynchronous AI room analysis: upload photo + requirements with an `Idempotency-Key`, poll the `jobId`, retry failures. The contract between the app's state machine and the server. See `docs/API_STATE_CONTRACT.md`. |

Swagger UI is served at **`/docs`**, the raw OpenAPI 3 document at **`/openapi.json`**, and a liveness check at `/health`.

## Run locally

```bash
npm install
npm start          # http://localhost:3000/docs
npm test           # 27 catalog/rooms checks + 14 analysis-job contract checks, responses validated against openapi.yaml
npm run test:jobs  # only the analysis-job contract tests (fake clock, no waiting)
```

## Deploy (public Swagger link)

### Option A: Render (free, no card)
1. Push this folder to a GitHub repository.
2. Render dashboard, **New**, **Blueprint**, select the repository. `render.yaml` configures everything.
   (Or **New**, **Web Service**: build command `npm ci`, start command `npm start`, health check path `/health`.)
3. When the deploy finishes, the submission link is `https://<your-service>.onrender.com/docs`.

Free instances sleep after ~15 minutes idle, and the first request after that takes about 30 to 60 seconds. Open the link once before presenting or submitting.

### Option B: any Docker host (Railway, Fly.io, Koyeb, Cloud Run)
The included `Dockerfile` listens on `$PORT` (default 3000). Point the platform at the repository and deploy.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port (set by the platform). |
| `ADMIN_API_KEY` | `nestdecor-demo-key` | Value required in the `x-api-key` header for catalog write operations. |
| `ENABLE_DEBUG_SCENARIOS` | `true` | When not `false`, the `X-Debug-Scenario` header can force failures (timeout, 429, 504, rejected photo...). Set to `false` for the public release if you do not want testers to trigger them. |
| `MOCK_AI_DELAY_MS` | `4000` | How long the mock analysis takes. |
| `MAX_JOBS_PER_10_MIN` | `10` | Analyses a device may start in 10 minutes (`429 TOO_MANY_JOBS`). |

## Notes
- **Data is in memory** and resets on restart. The catalog is seeded from `data/products.json` (31 *illustrative* items; seller links are marketplace search pages). Replace them with the team's verified items (backlog T7) by editing `data/build-seed.js` and running `node data/build-seed.js`.
- **Photos and privacy.** `POST /api/analysis-jobs` receives the photo only after the user accepted cloud processing (`consentAcceptedAt` is required). The photo is kept in memory only while the job exists (24 h at most) and is never written to disk. The older `PUT /api/rooms/{roomId}/analysis` endpoint (result computed elsewhere) is kept for compatibility.
- **The AI provider is a mock.** `src/jobs.js` returns a deterministic analysis derived from the photo hash. Replace `buildResult`/`plan` with the Gemini call; keep the outcome shape (`succeeded` with a result, `rejected` with a code, `failed` with `retryable`) and the contract does not change.
- **Cold start.** Render free instances sleep after ~15 minutes. Poll `GET /health` early and compare `bootId`; jobs do not survive a restart (see the contract).
- Rooms are scoped to an anonymous device through the optional `X-Device-Id` header (the app has no accounts).
- Requests are rate limited to 120 per minute per IP.

## Typical flow

```text
POST /api/rooms                              { lengthM: 4, widthM: 3, budgetVnd: 3000000 }
PUT  /api/rooms/{roomId}/analysis            { style: "minimalism", lightLevel: "bright", palette: [...], source: "on-device" }
GET  /api/rooms/{roomId}/recommendations     -> items that fit the room and the remaining budget
POST /api/rooms/{roomId}/saved-items         { productId: "p001" }
POST /api/catalog/products/p001/click        -> seller URL, counts the link open (assumption A6)
```

## Plugging in Gemini

1. Keep the keys in environment variables (`GEMINI_API_KEY`), never in the repository.
2. In `src/jobs.js`, replace the synchronous `plan()`/`buildResult()` pair with a function that starts the Gemini request when the job is created and stores `status`, `result`, `rejection` or `error` on the job when it settles. Map provider errors like this: HTTP 429 -> `AI_RATE_LIMITED`, request timeout (use 45 s) -> `AI_TIMEOUT`, response that fails schema validation -> `AI_INVALID_OUTPUT`, other 5xx -> `UPSTREAM_ERROR` (all `retryable: true`); "not a room / too dark / too blurry" decided by the model or by a pre-check -> `rejected`.
3. Set `source: gemini` in the result and `ENABLE_DEBUG_SCENARIOS=false` on the release build if you do not want testers to force failures.
4. Run `npm test`: the contract tests keep passing if the outcome shapes are unchanged.
