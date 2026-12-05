# Implementation plan

## Dependency matrix

| Component | Selected line | Decision |
|---|---|---|
| Workstation | Windows 10, Node 24.19.0, npm 11.17.0 | npm workspaces and native Node tests. Existing VS Code and Android Studio. |
| Dashboard | Next 16, React/DOM 19, TypeScript 5.9 | App Router, local rewrite, production static export. Same-origin API. |
| CSS | Tailwind 3.4, PostCSS 8 | Standard PostCSS plugin; no CDN dependency. |
| Reporting | Recharts 3, planned Part 4 | Chart real server aggregates; no chart package installed until needed. |
| Worker | Wrangler 4, workers-types 4, D1 | Prepared SQL and transactional batches. No always-on server or queue consumer. |
| Android builds | AGP 8.11.1, Gradle 8.13, Kotlin 2.2.21, JDK 17 | Planned compatible line. Set compile/target 36 and buildToolsVersion 36.0.0 to use installed tools. |
| Android runtime | CPH2603, Android 16 | Native Kotlin, Material, AndroidX WorkManager, Room, coroutines and OkHttp. Confirm dependency resolution when the Android module is introduced. |
| Physical transport | Active SIM, subscription-specific SmsManager | Select the subscription explicitly on dual-SIM phones and reassess when the SIM changes. |
| Test runner | Node built-in test and SQLite | Exercises real SQL and Worker handlers. Wrangler, UI tests and Android transport tests are additional acceptance steps. |

Part 2 includes a resolved npm lockfile. The Worker and dashboard were built on Linux, and the local simulated handset workflow passed against Wrangler/D1. Windows and physical handset acceptance remain separate.

## Directory plan

| Path | Responsibility | First part |
|---|---|---|
| apps/dashboard/app | Next routes, root layout and styling | 1 |
| apps/dashboard/components, hooks, services, types | Dashboard forms, data loading and typed API access | 4 |
| packages/contracts/src | Shared TypeScript API shapes | 1 |
| services/api/src/routes, repositories | Worker entry point, route handlers and D1 access | 1 |
| services/api/src/middleware, validators, services, queue, routing | Authentication, validation, ownership, job fencing and selection | 2 |
| database/migrations, database/seeds | Numbered SQL and optional local fixtures | 1 |
| apps/android/app/src/main | Android manifest, Kotlin gateway and Material screens | 3 |
| apps/android/app/src/test, androidTest | JVM and physical device tests | 3–5 |
| apps/android/gradle | Wrapper and version catalog | 3 |
| tests | Integration and regression suites | 1–6 |
| docs | Design, API reference, setup, deployment and testing | 1–6 |

Only directories containing implementation are shipped. Shared contracts sit outside both clients. No separate queue broker is required for the first version. The manifest gives exact paths present in this release.

## Phase gates

1. **Foundation.** Apply SQL to an empty database, reject cross-tenant references and serve actual readiness to the browser.
2. **Backend.** Implement registration, login, HttpOnly sessions, logout, same-origin write protection, rate limits, per-tenant API keys, expiring single-use pairing, heartbeat, idempotent enqueue, claim and acknowledgement, per-part result reconciliation, incoming deduplication and analytics. Test concurrent claims, pairing races, ambiguous outcomes and revoked tokens.
3. **Android.** Pair only after the user confirms the HTTPS server origin. Keep device credentials protected by Android Keystore. Implement manual and QR pairing, a local durable journal, consent and runtime permissions, explicit start/stop, foreground polling while visible and constrained background synchronization. Persist callbacks before network work. Build and exercise with a fake telephony adapter.
4. **Dashboard.** Add authentication, send, history, inbox, devices, pairing, keys, analytics, settings and profile. Use actual paginated tenant data and surface unknown and partial outcomes. Check keyboard navigation and small screens.
5. **Integration.** Run browser → Worker → D1 and simulated handset flows, race simultaneous claims, disconnect at each dispatch boundary, replay callbacks in reverse order, test partial multipart delivery. No automated run invokes a real modem.
6. **Security and deployment.** Pin resolved versions, configure HTTPS origin and private registration, review log redaction and retention, exercise migration recovery, deploy to a private Cloudflare project, verify a signed APK and complete manual OPPO acceptance using consented test numbers.

## Physical and regulatory limitations

SEND_SMS and RECEIVE_SMS require grants and are hard-restricted permissions subject to installer allowlisting. On a private sideload, inspect actual grant state. Disable unavailable features and show the reason. SMS_RECEIVED can notify an eligible non-default app. SMS_DELIVER is reserved for the default SMS app. Some messages are platform-filtered. Reading the historical SMS provider is a different permission and is unnecessary for future broadcast forwarding. Play distribution has a separate default-handler or approved exception policy.

Use visible polling for interactive demos. Periodic WorkManager jobs have at least a 15-minute interval and OS-managed scheduling. Battery saver, Doze, force-stop, missing connectivity and OPPO background settings can delay execution. A stale heartbeat means last seen, not proof that the SIM is broken. Test screen-off and foreground modes separately. Check sent and delivery callbacks for each multipart segment; recipient network support varies.

For India, use your own or explicitly consenting test numbers. For commercial A2P traffic, coordinate with a registered telecom provider on the applicable TRAI/DLT principal entity, header, message template and consent requirements. A personal SIM demo does not supply these registrations. Do not use it for unsolicited or unrestricted bulk sends.

### Deployment ownership

The planned Cloudflare topology serves the static export and /api on one HTTPS origin. The Cloudflare account owner manages access, worker deployment and D1 data. Cloudflare operates the infrastructure. A fully self-hosted VPS variant would serve the export via Caddy or Nginx, adapt the Worker request handler to a server runtime, replace the D1 binding with a transactional SQLite or PostgreSQL repository, and provide backups, TLS, process supervision and monitoring. The handset protocol can stay the same.

### Primary references

- https://developer.android.com/build/releases/agp-8-11-0-release-notes
- https://kotlinlang.org/docs/gradle-configure-project.html
- https://developer.android.com/reference/android/Manifest.permission
- https://developer.android.com/reference/android/provider/Telephony.Sms.Intents
- https://developer.android.com/reference/android/telephony/SmsManager
- https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work
- https://support.google.com/googleplay/android-developer/answer/10208820
- https://trai.gov.in/advice-to-senders
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://nextjs.org/docs/app/getting-started/installation
