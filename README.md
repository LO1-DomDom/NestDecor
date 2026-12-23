# NestDecor

AI-assisted interior design and budget-aware shopping recommendations.

NestDecor converts a room photograph and the user's design preferences into a prioritized shopping plan, with product links, alternatives and suggested placement on the original image. The project was developed by team L01-DomDom for CO3043 – Mobile Application Development.

## Features

- Capture or import a room photo, choose a design style, budget and desired item count, and describe additional requirements.
- Review and correct detected objects, specify keep/replace/remove, and confirm shopping needs before searching.
- Recommend products from online shopping results, with progress updates during analysis and search.
- Preview suggested placements, compare alternatives, adjust the shopping list and save plans locally.
- Resume an interrupted analysis when the server-side job is still available.

## Architecture

```mermaid
flowchart LR
    U[Expo / React Native] -->|Photo, consent, preferences| A[Express API]
    A --> J[Analysis job]
    J --> P[Iterative planning]
    P --> G[Gemini]
    P --> S[SerpAPI / Google Shopping]
    A -->|Progress and results| U
    U --> L[Local drafts and saved plans]
```

The mobile flow first uses Gemini to recognize existing objects. The user corrects the list and chooses keep, replace or remove, then sets preferences. Gemini generates ordered shopping needs for confirmation; only after approval does product search begin. The backend reserves part of the remaining budget for pending needs, searches products in price tiers, validates candidates and selects suitable products iteratively. Gemini then suggests placement points on the original photo. A plan may be partial when the requested item count or required needs cannot be satisfied; the response includes warnings. The app displays alternatives and recalculates the total when the user changes selections.

## Quick start

Prerequisites: Node.js 22 or newer and npm. Run the backend commands from the repository root.

### 1. Start the API

```bash
npm ci
npm start
```

Without provider configuration, the server uses mock analysis. This is suitable for testing job handling and basic UI states, not real product recommendations.

For live analysis, stop the server, copy `.env.example` to `.env`, set valid Gemini and SerpAPI keys, and start again:

```bash
npm run start:env
```

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (default 3000). |
| `PROVIDER_MODE` | `live` uses external providers; `mock` uses simulated analysis. |
| `GEMINI_MODEL` | Gemini model ID. Use a model available to the configured key. |
| `GEMINI_API_KEY`, `SERPAPI_API_KEY` | Server-side credentials required in live mode. |
| `MAX_JOBS_PER_10_MIN` | Maximum starts per device per ten minutes (default 10); live retries count too. |
| `ENABLE_DEBUG_SCENARIOS` | Enables simulated failures in mock mode unless set to `false`. |
| `NESTDECOR_LOG` | Set to `1` to enable AI trace files, or `0` to disable them. Tracing defaults to enabled outside production and tests. |

### 2. Start the client

In a second terminal:

```bash
cd mobile
npm ci
npm run web
```

For a phone, set `EXPO_PUBLIC_API_BASE_URL` in `mobile/.env` to a reachable LAN or deployed server URL and run `npm start`. See the [mobile guide](mobile/README.md).

### 3. Run automated checks

From the repository root:

```bash
npm test
cd mobile
npx tsc --noEmit
npm test -- --runInBand
```

Backend tests cover the HTTP contract, job lifecycle and AI pipeline logic. Mobile tests cover telemetry and client-side validation. Live provider calls and native device behavior also require manual integration testing.

## Repository structure

| Path | Responsibility |
| --- | --- |
| `src/app.js`, `src/server.js` | HTTP application and server startup. |
| `src/jobs.js`, `src/liveAnalysis.js` | Job lifecycle, mock analysis and live execution. |
| `src/ai/` | Room interpretation, provider integration, product selection and placement. |
| `src/openapi.yaml` | REST API specification. |
| `mobile/` | Expo Router application, state, UI, persistence and monitoring. |
| `test/` | Backend automated tests. |
| `docs/` | API contract and monitoring documentation. |

## Deployment

`render.yaml` defines a Node.js web service with a live provider configuration and a health check at `/health`. Configure the provider credentials on Render, verify the deployed service, and set the mobile API base URL to the deployed HTTPS origin before building the APK. Do not bundle provider keys into the client.

## Privacy and limitations

Photos and requirements are uploaded after consent for cloud processing. The live backend sends room data to Gemini and product search queries to SerpAPI. Drafts and saved plans are stored on the user's device; server jobs are in memory and are lost on restart. Optional monitoring can send pseudonymous usage events and error reports to external services.

Product prices and availability can change. Placement points are visual suggestions, not physical measurements or guarantees of fit. The default generated selection respects the budget; manual substitutions can exceed it. The app is a recommendation tool, not a checkout service.

## Documentation

- [API and state contract](docs/API_STATE_CONTRACT.md)
- [Mobile client guide](mobile/README.md)
- [Monitoring and user testing](docs/MONITORING.md)
- [AI assistance disclosure](AI_ASSISTANCE.md)
