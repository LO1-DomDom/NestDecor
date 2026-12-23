# NestDecor Mobile

Expo Router application using React Native and React Native Web. Android, iOS and web share the same TypeScript source code; native platform behavior and permissions must be tested separately.

## Development

Install dependencies from this directory:

```bash
npm ci
```

Copy `.env.example` to `.env` and configure the API base URL.

| Environment variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_API_BASE_URL` | Backend origin, e.g. `http://192.168.1.10:3000` for a local phone test or the deployed HTTPS URL for a release. |
| `EXPO_PUBLIC_SENTRY_DSN` | Optional Sentry project DSN. |
| `EXPO_PUBLIC_POSTHOG_KEY` | Optional PostHog public project key. |
| `EXPO_PUBLIC_POSTHOG_HOST` | PostHog ingestion origin; defaults to the US host. |
| `EXPO_PUBLIC_APP_VERSION` | Optional telemetry version override; defaults to the package version. |
| `EXPO_PUBLIC_MONITORING_DEBUG` | Set to `true` for the monitoring panel in a non-development test build. |

The development web client defaults to `http://localhost:3000`. On a phone, localhost refers to the phone itself; use an explicit reachable URL. Release builds have no localhost fallback. All `EXPO_PUBLIC_*` values are bundled into the app, so never place secret provider credentials here.

| Command | Purpose |
| --- | --- |
| `npm start` | Start Expo development server. |
| `npm run web` | Open the web client. |
| `npm run android` | Open Android development client. |
| `npm run ios` | Open iOS development client. |
| `npx tsc --noEmit` | Type checking. |
| `npm test -- --runInBand` | Run Jest tests. |

## Source structure

| Path | Responsibility |
| --- | --- |
| `src/app/` | Expo Router entry and root layout. |
| `App.tsx` | Screen coordination, user actions and job lifecycle. |
| `src/ui/` | Home, saved plans, preferences, progress, products and placement visualization. |
| `src/state/`, `src/hooks/` | Flow state machine, draft auto-save and job polling. |
| `src/services/` | API transport, image preparation and draft storage. |
| `src/types/` | Drafts, preferences, plan models and validation. |
| `src/monitoring/` | Usage events, API telemetry, error reporting and local summaries. |

## User flow and persistence

1. Capture or import a photo. The app converts it to JPEG, reducing the longest side to at most 1536 pixels.
2. Accept cloud processing and analyze the photo. Correct detected object names, remove mistaken detections or add missing objects, and choose keep, replace or remove.
3. Set budget, item count, style and design instructions. Submit to generate shopping needs.
4. Review the design and needs. Confirm to start the iterative product search; changing preferences regenerates needs before searching.
5. Review products, alternatives and placement. Adjust selections and save locally.

Drafts retain the device ID, image, current phase, confirmed object list, generated needs, requirements, consent and job identifiers. Each phase is a separate asynchronous job with its own request key. Polling stops when offline or in the background and resumes when possible. A lost job requires resubmission; a missing local photo requires selecting another image. Saved plans remain local rather than being synchronized to an account.

## Release checklist

- Deploy a working live backend and configure its HTTPS URL before bundling the app.
- Review app name, identifier, version, permissions and icons in `app.json`.
- Configure Android build and signing credentials for the team's chosen build workflow; this snapshot does not include an EAS build profile or Android package identifier.
- Run type checking and Jest; test the installed APK on a physical device.
- Verify capture/import, consent, live analysis, network interruption, return from background, retry, alternatives and saved plans.
- For a user-testing build, enable the monitoring panel if needed and verify local log export and any configured dashboards. Disable the panel for a normal release.
- Keep API keys, signing credentials and participant data out of Git.

See the [API contract](../docs/API_STATE_CONTRACT.md) and [monitoring guide](../docs/MONITORING.md).
