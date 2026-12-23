# Application Monitoring and User Testing

Assignment 3, section 4.3 · NestDecor · Monitoring module: [mobile/src/monitoring/](../mobile/src/monitoring/)

## Objectives

Evaluate whether users complete the room-design flow, recover from interruptions and receive results reliably. Collect interaction and performance metrics alongside qualitative observations from user testing.

## Architecture

| Sink | Responsibility |
| --- | --- |
| Local log | Stores the last 500 events on the device and supports summary and JSON export. |
| PostHog | Optional usage analytics via the HTTP batch API. |
| Sentry | Optional error reporting, failed API requests and session tracking. |
| Console | Development diagnostics. |

The monitoring module initializes when the app starts. Flow transitions and API calls produce events, which are sanitized before delivery to the configured sinks. Both successful and unsuccessful polling requests are recorded to preserve the API error-rate denominator.

## Configuration

Copy `mobile/.env.example` to `mobile/.env` and configure the optional services:

```dotenv
EXPO_PUBLIC_SENTRY_DSN=
EXPO_PUBLIC_POSTHOG_KEY=
EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
EXPO_PUBLIC_MONITORING_DEBUG=true
```

Use the actual Sentry DSN, PostHog project key and correct regional host if cloud monitoring is required. Empty credentials disable their respective sinks; local monitoring still works. Dependencies are already declared in `mobile/package.json`; run `npm ci` rather than reinstalling them individually.

**Open the local monitoring panel:** tap the NestDecor title on the home screen in a development build, or in a test build with `EXPO_PUBLIC_MONITORING_DEBUG=true`. Use **Cập nhật** to calculate metrics, **Xuất log** to share the JSON event log, and **Xóa log** to clear local records. Export and verify the log before clearing it.

Public Expo variables are embedded in the client. Never use a Sentry authentication token, personal PostHog key or AI provider secret in these variables. Disable the debug panel for the normal release.

## Recorded events

Events include a timestamp, a pseudonymous installation ID and a session ID.

| Event | Meaning |
| --- | --- |
| `app_opened`, `draft_restored` | App startup and draft restoration. |
| `photo_selected`, `consent_accepted` | Preparation milestones. |
| `analyze_tapped`, `upload_blocked`, `retry_tapped` | Submission, rejected transition and retry. Submissions carry the phase. |
| `flow_interrupted`, `flow_resumed` | Background interruption and return. |
| `analysis_finished` | Terminal job outcome, phase, duration and poll count. |
| `api_request` | API endpoint, method, status, success, duration and sanitized error code. |
| `result_viewed`, `plan_saved` | Result view and local plan save. |

The event type also defines `item_action`, `product_link_opened` and `server_restart_detected`; these are not emitted by the current production flow. Do not report these as measured interactions without adding and verifying instrumentation.

## Metrics

The local summary is calculated in [summary.ts](../mobile/src/monitoring/summary.ts).

| Metric | Definition |
| --- | --- |
| Task completion proxy | Sessions with a result view divided by sessions with an analyze tap. |
| Funnel | Distinct sessions reaching photo selection, consent, analyze and result view. |
| Largest drop-off | Largest decrease between adjacent funnel counts. |
| Blocked submissions | Count grouped by rejection reason. |
| Interruption resume rate | Resume events divided by interruption events. |
| Analysis success rate | Succeeded outcomes divided by all terminal analysis events. |
| Analysis failure rate | Failed outcomes divided by all terminal analysis events; rejected photos are counted separately. |
| Analysis duration | p50/p95 of successful analysis durations. |
| API error rate | Unsuccessful API events divided by all API events, including polls. |
| API latency | p50/p95 of API request duration; slow calls exceed 8 seconds. |
| Network errors | API events with status zero. |
| Crash-free sessions | Sentry dashboard metric, only after verified native instrumentation. |

Observe, needs and plan jobs are recorded separately using the phase property. Local analysis counts and durations aggregate all jobs, not whole end-to-end user flows; filter by phase for stage-specific analysis. Percentiles use the nearest-rank method. Ratios with zero denominators are unavailable. The funnel counts are session-level proxies rather than a matched per-task cohort; restored jobs may cross sessions. Use participant observation for actual task completion rates. Sessions tagged with debug scenarios are excluded by the default local summary.

## User-testing procedure

1. Record the app version, backend provider mode, device type and build used. For actual shopping recommendations, use live mode with valid provider credentials.
2. Obtain participant consent for cloud photo processing and optional analytics; explain the data collected and who receives it.
3. Before collecting participant data, run the complete flow on the target APK and check local logging. Configure cloud dashboards only if needed, and verify event arrival and native error reporting rather than assuming setup implies success.
4. Observe participants selecting a photo, configuring requirements, submitting, reviewing alternatives and saving a plan. Test interruption and recovery separately, including returning after a job has expired.
5. Export logs after each testing session. Keep simulated failures, developer activity and participant data separate.
6. Report counts and denominators, observed timings, failure codes, qualitative feedback and recommended improvements. Re-measure the same indicators after changes.

Mock failure scenarios are documented in the [API contract](API_STATE_CONTRACT.md). They test client recovery without paid AI calls, but do not establish live-provider reliability. Native crashes and crash-free session reporting require testing a native build.

## Privacy and limitations

- Usage event properties are allowlisted by the monitoring module. Do not put photographs, photo URIs, prompts, budget amounts or personal information in event properties.
- Installation IDs are random pseudonymous identifiers rather than verified anonymous participant identities. Sentry disables default PII collection and PostHog disables person-profile processing; these settings alone do not guarantee that providers never process IP addresses or that crash reports contain no sensitive data. Inspect actual payloads and provider privacy settings.
- Cloud photo processing is separate from telemetry: the backend receives the image and requirements after consent and uses external AI and search providers.
- The current UI does not provide a participant-facing monitoring opt-out switch. Leave cloud credentials unset when cloud telemetry is not authorized. The local debug panel flag controls panel visibility, not telemetry collection.
- The local event log retains 500 entries; the PostHog in-memory queue retains at most 200. Logs may be incomplete during long or offline sessions. Export them promptly and restrict access.
- Small course-project samples are descriptive, not statistically representative. Cold starts, connectivity, API quotas and provider mode can materially change observed latency and outcomes.

## Verification

Run from `mobile/`:

```bash
npx tsc --noEmit
npm test -- --runInBand
```

The monitoring tests cover event handling, API and flow telemetry, local storage, Sentry/PostHog adapters and metric summaries. Actual dashboard receipt, crash capture and user-testing outcomes must be verified separately.
