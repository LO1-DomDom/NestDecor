# API and State Contract

The REST API accepts room photographs and design requirements, runs asynchronous analysis and exposes progress and results. The machine-readable contract is [src/openapi.yaml](../src/openapi.yaml), served at `/openapi.json` with Swagger UI at `/docs`.

## Endpoints

| Method | Path | Successful response |
| --- | --- | --- |
| GET | `/health` | 200: uptime, boot ID and active stored job count. |
| POST | `/api/analysis-jobs` | 202: new job; 200: idempotent replay. |
| GET | `/api/analysis-jobs/{jobId}` | 200: current job snapshot. |
| POST | `/api/analysis-jobs/{jobId}/retry` | 202: another attempt; 200: existing running or succeeded job. |

The client sends `X-Device-Id` on job requests. IDs scope jobs and idempotency keys to a device; this mechanism is not user authentication. The creation endpoint also requires an `Idempotency-Key` of 16–64 letters, digits, underscores or hyphens.

## Create request

Content type: `multipart/form-data`.

| Field | Required | Constraints |
| --- | --- | --- |
| `photo` | Yes | JPEG, PNG or WebP, at most 3 MiB. |
| `consentAcceptedAt` | Yes | ISO 8601 date-time; up to five minutes of forward clock skew allowed. |
| `budgetVnd` | Except observe | Integer from 100,000 to 1,000,000,000, sent as digits. |
| `minItems`, `maxItems` | Except observe | Integers from 1 to 12; minimum must not exceed maximum. |
| `style` | No | `auto` (API default), `minimalism`, `scandinavian`, `vintage`. |
| `prompt` | No | At most 500 characters. |
| `keepItems`, `replaceItems`, `excludeItems`, `addItems` | No | Comma-separated descriptions, at most 4200 characters per field. |

The same creation endpoint supports three mobile phases through the multipart field `phase`:

| Phase | Context (JSON string) | Terminal result |
| --- | --- | --- |
| `observe` | None | Detected objects only. |
| `needs` | `{ detectedObjects }` with corrected IDs and labels | Detected objects, design and ordered needs. |
| `plan` | `{ detectedObjects, design, needs }` from confirmed needs | Selected products, alternatives and placement. |

The photo and consent accompany each request; the client persists the context and sends a new idempotency key for each phase. Context is limited to 20,000 characters and validated before live selection. The existing API default (`full`) remains compatible with callers that want a single job without interactive review. Mock mode uses fixture data and does not produce actual shopping offers.

The client sends descriptive labels rather than observation IDs for existing-object actions, because IDs are specific to an analysis. Its initial preferences are 3,000,000 VND, 4–6 items and minimalism. Additional shopping wishes can be expressed in the prompt.

## Job response

A running job may return a snapshot such as:

```json
{
  "jobId": "9a558c13-9320-4f49-8234-e9e79c807338",
  "status": "running",
  "clientState": "Analyzing",
  "attempt": 1,
  "stage": "analyzing",
  "pollAfterMs": 2000,
  "elapsedMs": 1000,
  "createdAt": "2026-12-20T09:00:00.000Z",
  "updatedAt": "2026-12-20T09:00:01.000Z",
  "expiresAt": "2026-12-21T09:00:00.000Z"
}
```

Job responses are not cached. Creation returns a `Location` header and an `Idempotent-Replayed` indicator; nonterminal snapshots include a polling hint in `Retry-After`.

Live progress may include ordered needs, the current need and search attempt, search completion counts, candidate count, remaining budget, selected offers and skipped needs. Progress phases are `planning`, `searching`, `comparing` and `placing`.

A terminal snapshot has `stage: done` and `pollAfterMs: 0`, plus one of:

- `result`: completed analysis. Live results contain detected objects, design and shopping needs as appropriate to the phase, and the final plan contains items, totals, alternatives, placement points and warnings. Mock results contain synthetic detected objects or needs, not a real shopping plan.
- `rejection`: a rejected photo, with code and message.
- `error`: a failed analysis, with code, message and retryability.

Placement coordinates are normalized from 0 to 1 across the original image, with origin at the upper left. Uncertain placements may have null coordinates. A successful job can contain a partial plan; warnings identify unmet needs or a shortfall in item count.

## Client state and recovery

| Server condition | Client behavior |
| --- | --- |
| Creation request in flight | `Uploading`; block concurrent submissions and persist the request key. |
| `queued` or `running` | `Analyzing`; poll and display progress. |
| `succeeded` | For observation/needs, show the review state and clear the previous job/key. For final plan, show `Succeeded` and retain the local photo. |
| `rejected` | `Rejected`; explain the rejection and allow a new photo or request. |
| `failed` | `Failed`; offer retry when allowed. |
| App offline or backgrounded | Suspend polling; resume when active and connected. |
| Lost or expired job | Clear the old job reference and ask the user to submit again, if the local image is available. |

`Editing`, `ConsentPending` and `Ready` are local preparation states. `Paused` is also supported by the state model; saved interrupted drafts are restored to the appropriate preparation or analysis state.

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant P as AI and search providers
    C->>A: POST photo and preferences, key K
    A-->>C: 202 job ID J
    A->>P: Analyze and select products
    loop Until terminal or interrupted
        C->>A: GET job J
        A-->>C: Status and progress
    end
    P-->>A: Result
    C->>A: GET job J
    A-->>C: Terminal result
```

### Idempotency and retry

- Same device, key and content return the same existing job, without another provider call.
- Same device and key with different content return `422 IDEMPOTENCY_KEY_REUSED`. The client clears the reused key.
- A failed job can be retried without re-uploading if it is retryable. A running or succeeded job returned by the retry endpoint is unchanged.
- Live mode allows at most three attempts per job. Photos for retryable failures remain in server memory for up to 120 seconds; otherwise they are released when the attempt finishes. After retry expiry, submit a new request with a new key.
- Job metadata and results expire after 24 hours (the expiry is refreshed on retry). A server restart loses all job state. The health endpoint exposes a boot ID for diagnostics; the current mobile client detects lost jobs from HTTP 404 rather than proactively polling health.

## Errors

| HTTP status | Representative codes | Handling |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR`, `PHOTO_REQUIRED`, `CONSENT_REQUIRED`, `IDEMPOTENCY_KEY_REQUIRED` | Correct the request. |
| 404 | `JOB_NOT_FOUND` | Submit again if the image remains available. |
| 409 | `JOB_NOT_RETRYABLE` | Start a new analysis if appropriate. |
| 413 | `PHOTO_TOO_LARGE` | Reduce image size. |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Choose a supported image. |
| 422 | `IDEMPOTENCY_KEY_REUSED` | Generate a new key for changed content. |
| 429 | `TOO_MANY_REQUESTS`, `TOO_MANY_JOBS` | Respect retry guidance. |
| 5xx | Service or transport failure | Retry when appropriate; preserve request identity. |

Terminal job errors are distinct from HTTP failures: `AI_TIMEOUT`, `AI_RATE_LIMITED`, `AI_INVALID_OUTPUT`, `UPSTREAM_ERROR`, `NO_SUITABLE_BUNDLE`, `INVALID_IMAGE` and `INVALID_PREFERENCES`. The last three are non-retryable. Rejections use `TOO_DARK`, `TOO_BLURRY` or `NOT_A_ROOM`.

The API rate limit is 120 requests per minute per IP, plus the configurable per-device job limit (default 10 job starts per ten minutes, including each separate mobile phase). Live mode additionally limits concurrent retained photos to eight.

## Polling and test scenarios

The normal polling hint is 2 seconds. The mobile poller uses 2-second updates when progress is available; otherwise it backs off by a factor of 1.5 to 8 seconds, while honoring longer server hints. GET and retry requests default to a 30-second timeout; the web upload uses a 60-second timeout.

Mock mode can simulate the following scenarios through `X-Debug-Scenario` on creation or retry requests. These are API-level test controls, not exposed as a scenario selector in the current UI. They are ignored in live mode and disabled when `ENABLE_DEBUG_SCENARIOS=false`.

| Scenario | Outcome |
| --- | --- |
| `slow` | Simulated processing delay multiplied by five. |
| `ai_timeout`, `ai_rate_limited`, `ai_invalid_output`, `upstream_error` | Failed job. |
| `rejected_dark`, `rejected_blurry`, `rejected_not_room` | Rejected job. |
| `http_429`, `http_503`, `http_504` | Creation request fails without creating a job. |

Run `npm test` from the repository root for automated contract checks. The server implementation is in [app.js](../src/app.js), [jobs.js](../src/jobs.js) and [liveAnalysis.js](../src/liveAnalysis.js); the client is in [analysisApi.ts](../mobile/src/services/analysisApi.ts) and [useJobPoller.ts](../mobile/src/hooks/useJobPoller.ts).
