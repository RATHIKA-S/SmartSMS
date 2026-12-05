# Part 2 · Backend and gateway protocol

### Upgrade your existing local project

1. Stop both running dev servers with Ctrl+C. Extract the cumulative archive into a temporary folder.
2. In File Explorer, copy the contents of its SmartSMS folder into the working SmartSMS folder that contains your root package.json. Replace matching source files. Keep services/api/.wrangler for your existing local database. Allow the shipped package-lock.json to replace the previous dependency lockfile. Migration 0001 is unchanged. Migration 0002 extends your existing database.
3. Open the working folder in VS Code. Use the commands below. A fresh extraction uses its own local D1 database. npm ci uses the shipped lockfile.

~~~powershell
npm.cmd ci
npm.cmd test
npm.cmd run db:local
npm.cmd run api
~~~

Open a second terminal in the same project:

~~~powershell
Invoke-RestMethod http://127.0.0.1:8787/api/health
npm.cmd run demo
npm.cmd run dashboard
~~~

Health returns schema 2. The demo creates a private local test account with disposable credentials, simulates a handset completing a message and uploading a reply, revokes the test handset, then logs out. Expected totals include submitted 1, delivered 1, incoming 1. Demo rows remain isolated under that generated account. With REGISTRATION_SECRET set, run the demo in an unshared local dev configuration with that secret unset. The localhost URL is the only CLI demo destination. The dashboard still provides the health check; account and messaging screens ship in Part 4.

### How to read the code

Start at services/api/src/index.ts for the HTTP route table. Follow POST /messages into routes/messages.ts, then read queue/jobs.ts in claim, acknowledge and result order. Finally read the late-callback and race tests in tests/gateway.test.mjs. The modem boundary always requires a durable device journal in Part 3.

Migration 0002 adds part_count, a unique lease digest, a pairing redemption device ID, queue and attempt indexes, and lifecycle audit triggers. Pairing redemption writes both consumption and device creation in a single database batch. Result handling batches individual part writes and aggregate updates. The new QR encoder in services/api/src/vendor/qr runs locally and includes its upstream licenses. Pairing images contain the one-time code; handle them like credentials.

Device priority is a user-managed value. For equal-priority devices the smallest last-assignment sequence wins, with never-assigned devices first. Poll results are advisory. A conditional database update repeats eligibility checks on claim. Phones become ineligible after their last heartbeat ages out. A revoked phone's unacknowledged lease can expire safely. After dispatch acknowledgement, a loss of contact requires reconciliation.

### Environment and verification

Production registration defaults to closed. In a separate Cloudflare deployment configure REGISTRATION_SECRET as a Worker secret and APP_ORIGIN as the exact public HTTPS origin serving the dashboard and API. Use server-generated random invitation material. Development uses the existing loopback endpoints. HTTP on a LAN address is rejected. Never ship a registration secret with a dashboard or handset build. Device and key tokens carry 256 bits of random material. The database stores SHA-256 digests. Password records use per-user random salt and Web Crypto PBKDF2-SHA256 at 100,000 iterations. Review the password work factor and measure CPU budgets on the chosen Workers plan before public deployment.

Automated tests exercise the Worker request handler with Node's native SQLite and a D1 adapter with transactional batch rollback. The adapter uses a fixed clock per test in the gateway suite. These tests do not measure distributed D1 latency, Worker CPU limits, Windows native runtime behavior or carrier behavior. Wrangler and dashboard build checks on your workstation:

~~~powershell
npm.cmd run typecheck
npm.cmd run build
~~~

See docs/api-reference.md for every route, limits, examples, states and retry rules. Part 3 adds the native Android client. Keep this cumulative archive as the baseline.

Verified on Linux with Node 24.22.3: 20 automated tests passed, both workspace TypeScript checks passed, the Next production export built, Wrangler applied both local migrations and the live demo ran over HTTP against local Wrangler/D1. The restricted build host required an explicit Wrangler inspector port for its startup probe. Remote Cloudflare deployment and handset behavior remain for later parts.
