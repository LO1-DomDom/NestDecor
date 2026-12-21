# NestDecor – Application Monitoring (Assignment 3, section 4.3)

Task T2-04. Owner: Thịnh. Code: `mobile/src/monitoring/`.

## 1. What we want to learn

| Question about the product | Aspect (spec 4.3) | Metric |
| --- | --- | --- |
| Can people complete the main flow (photo → consent → analyze → result)? | User interaction | Task completion rate, funnel drop-off |
| Where do they get stuck or make unsuccessful attempts? | Usability problems | Drop-off step, blocked upload attempts (double tap, missing consent), retries |
| Does the app survive real interruptions (the Design for Interruption work)? | Interaction + reliability | Interruption → resume rate |
| Does the AI analysis work and how long does it take? | Reliability + performance | Analysis success / rejected / failed rate, failure codes, p50 / p95 time to result |
| Does the backend answer? | Reliability + performance | API error rate by status, p50 / p95 latency, slow calls (Render cold start), network errors |
| Does the app crash? | Reliability | Crash-free sessions and crash list (Sentry) |

Minimum required by the spec: one interaction metric and one reliability metric. We cover both and add performance.

## 2. Tools

| Tool | Role | Why |
| --- | --- | --- |
| **Sentry** (`@sentry/react-native`) | Crashes, JS errors, failed API requests, crash-free sessions | Named in the spec; free tier; works in Expo |
| **PostHog** (HTTP `/batch/` API, no native SDK) | Interaction events and funnels | Free tier; funnel and percentile views; works in Expo Go and in the APK |
| **Local log** (on device, last 500 events) | Fallback evidence and raw data export | Works offline; lets us compute the same metrics without a dashboard (`summary.ts`) |

Both cloud tools are optional: with no keys the app still records the local log.

## 3. Event catalogue

All events carry `anonId` (random per install), `sessionId` (random per app launch) and a timestamp. Only the property keys below are allowed to leave the device (`ALLOWED_PROP_KEYS` in `types.ts`); anything else is dropped by `sanitizeProps`.

| Event | When | Properties |
| --- | --- | --- |
| `app_opened` | App starts | `cold_start`, `app_version` |
| `draft_restored` | A saved draft is restored | `step`, `image_missing` |
| `photo_selected` | Photo chosen | `step` |
| `consent_accepted` | Consent given | – |
| `analyze_tapped` | Analyze accepted by the state machine | `has_prompt`, `has_budget` |
| `upload_blocked` | Analyze/retry rejected (double tap, no consent, no image) | `reason`, `step` |
| `retry_tapped` | Retry accepted | `from_step` |
| `flow_interrupted` | App paused while Uploading or Analyzing | `step` |
| `flow_resumed` | Flow resumed | `to_step` |
| `analysis_finished` | Succeeded / rejected / failed | `outcome`, `error_code`, `total_ms`, `polls` |
| `api_request` | Every HTTP call | `endpoint` (ids removed), `method`, `status` (0 = no response), `ok`, `duration_ms`, `attempt`, `error_code`, `replayed`, `slow`, `scenario` |
| `result_viewed` | Result screen shown | – |
| `item_action`, `plan_saved`, `product_link_opened` | Result-screen interactions (call `track` from the result UI) | `action` |
| `server_restart_detected` | `bootId` from `/health` changed | – |

### Privacy

- Never sent: photo or file URI, prompt text, budget value, name, email, device id, IP (Sentry `sendDefaultPii: false`; PostHog `$process_person_profile: false`).
- Error codes pass a strict `^[A-Z][A-Z0-9_]+$` filter, so free-text error messages never leave the device.
- `anonId` is random and resets on reinstall. It cannot be linked to a person.
- **Add this sentence to the participant consent form:** "The app records anonymous usage events (which screens you use, whether requests succeed, how long they take) and crash reports. They contain no photos, no text you type and no personal information."
- Opt-out: `setMonitoringEnabled(false)` stops all sinks.

## 4. Metric definitions (used by `summarizeEvents`)

| Metric | Definition |
| --- | --- |
| Task completion rate | Sessions with `result_viewed` ÷ sessions with `analyze_tapped` |
| Funnel | Distinct sessions that reached `photo_selected` → `consent_accepted` → `analyze_tapped` → `result_viewed` |
| Biggest drop-off | Adjacent funnel pair that loses the most sessions |
| Blocked upload attempts | Count and reasons of `upload_blocked` |
| Interruption resume rate | `flow_resumed` ÷ `flow_interrupted` |
| Analysis success rate | `succeeded` ÷ all `analysis_finished` |
| Analysis failure rate | `failed` ÷ all `analysis_finished` (technical failures only; `rejected` photos such as TOO_DARK are the system working as designed and are reported separately) |
| Time to result | p50 / p95 of `total_ms` for succeeded analyses (nearest-rank percentile) |
| API error rate | `api_request` with `ok=false` ÷ all `api_request` |
| Slow calls | `api_request` with `duration_ms` > 8 s (likely Render cold start) |
| Crash-free sessions | Sentry → Releases → crash-free session rate |

Sessions that used a debug failure scenario (`X-Debug-Scenario`) are excluded automatically (`excludeDebugSessions`, default true). Run real user tests with the scenario set to **off**.

## 5. Setup (one time)

1. **Sentry**: create a project (platform React Native). Copy the DSN.
2. **PostHog**: create a project (free). Copy the Project API key and note the region host (`https://us.i.posthog.com` or `https://eu.i.posthog.com`).
3. Create `mobile/.env` (git-ignored; template in `mobile/.env.example`):
   ```
   EXPO_PUBLIC_SENTRY_DSN=...
   EXPO_PUBLIC_POSTHOG_KEY=...
   EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
   EXPO_PUBLIC_APP_VERSION=1.0.0
   EXPO_PUBLIC_API_BASE_URL=https://nestdecor-api.onrender.com
   ```
   `analysisApi.ts` defaults to `http://localhost:3000`, which a real phone cannot reach, so the APK needs `EXPO_PUBLIC_API_BASE_URL` set (no `/api` suffix).
   `EXPO_PUBLIC_*` values are bundled into the app. A Sentry DSN and a PostHog project key are designed to be public, but do not commit `.env`, and never put any private key (Sentry auth token, PostHog personal key) in an `EXPO_PUBLIC_*` variable.
4. Install the dependencies (repo rule: use `expo install`):
   ```
   cd mobile
   npx expo install @sentry/react-native
   npx expo install --dev jest jest-expo @types/jest
   ```
   Add `"test": "jest"` to `package.json` scripts. `jest.config.js` and `jest.setup.js` are already in `mobile/`.
5. Wire it in (see section 6).
6. Build the APK with the variables set. For EAS, add them as EAS environment variables or put the `.env` in place before `eas build`. Expo Go catches JS errors only; **native crashes and crash-free session rate need the APK (or a development build)**.
7. Optional, for readable stack traces: add `"@sentry/react-native/expo"` to `plugins` in `app.json` and upload source maps with an auth token kept in EAS secrets.

## 6. Wiring into the app

Three small changes. They touch files Bảo is editing, so apply them on top of his latest code.

**`App.tsx`**
```tsx
import { initMonitoring, loadConfig, wrapRootComponent } from './src/monitoring';

function App() {
  useEffect(() => { void initMonitoring(); }, []);
  // ... existing code ...
}

export default wrapRootComponent(App, loadConfig());   // replaces `export default function App`
```

**`useRoomFlow.ts`**: compute the transition from a ref instead of inside the `setDraft` updater, then report it:
```ts
import { createFlowTelemetry, track } from '../monitoring';
const telemetry = useRef(createFlowTelemetry(track)).current;
const draftRef = useRef(initialDraft);          // always the latest draft

const dispatch = useCallback((event: FlowEvent): boolean => {
  const prev = draftRef.current;
  const result = transitionDraft(prev, event);
  telemetry.onTransition(prev, event, result);
  if (result.draft !== prev) { draftRef.current = result.draft; setDraft(result.draft); }
  return result.accepted;
}, []);
```
This also fixes a bug in the current `dispatch`: `wasAccepted` is assigned inside the state updater, which React runs later, so the function returns `false` almost every time. In `triggerUpload`, call `telemetry.onTransition(...)` after the `START_UPLOAD` and failure transitions, and pass the API error code as `reason`. Return `telemetry` from the hook so the status poller can call `telemetry.onPoll()` and the result screen can call `telemetry.onResultViewed()`.

**API client** (T1-04): wrap each HTTP call.
```ts
import { track, withApiTelemetry } from '../monitoring';

const job = await withApiTelemetry(
  track,
  { method: 'POST', path: '/api/analysis-jobs', attempt, scenario: debugScenario },
  () => client.createJob(form, key),
  (r) => ({ status: r.status, replayed: r.replayed })
);
```
`ApiRequestError` in `mobile/src/services/analysisApi.ts` (and `ApiError` in `docs/nestdecor-client.ts`) already carries `status` and `code`, which `withApiTelemetry` reads on failure. Wrap the calls inside `analysisApi.ts` (`uploadRoomJob`, `retryAnalysisJob`, `fetchHealth`, `fetchJobStatus`) so there is one place to maintain. For `fetchJobStatus` pass `skipSuccess: true` (polling runs every 2 s; only failed polls are recorded) and call `telemetry.onPoll()` per poll instead. Pass `scenario: debugScenario` on every call so debug sessions are excluded from the metrics.

Other screens: call `track('item_action', { action: 'replace' })`, `track('plan_saved')`, `track('product_link_opened')`, and `captureError(err, { step })` in `catch` blocks.

The hidden `MonitoringDebugPanel` shows the metrics on the phone and exports the raw log (use it after each test session, behind a debug flag or long-press).

## 7. Verify before the user tests (≈15 min)

| Check | How | Expected |
| --- | --- | --- |
| Local log works | Run the flow once, open the debug panel | Funnel counts > 0 |
| PostHog receives events | PostHog → Activity | `app_opened`, `photo_selected`… within about 10 s |
| Failed request reaches Sentry | Set debug scenario `http_503`, tap Analyze | Sentry issue `api_request_failed` with tags endpoint/status |
| Crash reporting | In a build, call `throw new Error('monitoring test')` from a debug button, reopen the app | Issue in Sentry; session marked crashed |
| Double tap is counted | Tap Analyze twice quickly | One `upload_blocked` (`ALREADY_UPLOADING`) |
| Interruption is counted | Press Home during Analyzing and return | `flow_interrupted`, then `flow_resumed` |
| Privacy | PostHog → event properties | No URI, text or budget |

Delete the test data afterwards (or filter by date) so the report only contains real-participant sessions.

## 8. Analysis template for the report (what the lecturer grades)

For every metric: **why we chose it → value observed → interpretation → action**. Example structure:

1. *Task completion*: X of Y participants reached a result (Z%). Biggest drop-off between `<step>` and `<step>`. Cross-check with the observation sheet from user testing to explain why.
2. *Reliability*: analysis failure rate, top failure codes, API error rate, crash-free sessions. Link each problem to an issue in the GitHub tracker.
3. *Performance*: p50 / p95 time to result and slow-call count, and what that means for the user (cold start).
4. *Improvement (T3-05)*: choose one problem with evidence, change it, then re-measure the same metric (before / after).

### Limitations to state honestly

- Very small sample (5–10 participants): rates are indicative, not statistically significant. Report counts next to percentages.
- Sessions are facilitated and short; real continued usage (retention) is not measured.
- The AI provider is currently a mock, so analysis time and failure codes reflect the simulation, not production AI. Say which scenario settings were used.
- Render free tier cold starts inflate latency; p95 mostly reflects wake-up time.
- Expo Go sessions do not report native crashes; only APK sessions count for crash-free rate.
- Offline events are queued up to 200 and the local log keeps the last 500; heavy offline use can lose data.
- `anonId` resets on reinstall, so one person may appear as two users.
- Free-tier quotas (Sentry events, PostHog events) can drop data under load.

## 9. AI assistance (for `AI_ASSISTANCE.md`)

| Path | Description | Level | What the student did and verified | Owner |
| --- | --- | --- | --- | --- |
| `mobile/src/monitoring/` | Monitoring module (event layer, Sentry/PostHog/local sinks, flow and API telemetry, metric summary) | L2 *(update if different)* | Chose metrics and tools, reviewed the code, ran the unit tests (36), configured accounts, tested on a real device | Thịnh |
| `docs/MONITORING.md` | Metric definitions, setup, analysis template | L2 *(update if different)* | Checked against spec 4.3 and the real dashboards | Thịnh |
