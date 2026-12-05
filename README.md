# SmartSMS — Self-Hosted Edge SMS Gateway

## Part 5 · Integration testing

Run `npm.cmd run test:integration` from the repository root. [Windows setup, suite coverage and physical acceptance](docs/part-5.md).

## Part 4 · Web dashboard

Start with [the Windows dashboard upgrade guide](docs/part-4.md). Sign in with the account that owns your paired phone to view existing history, manage the gateway and queue an SMS.

## Android SIM gateway

Start with [the Windows and OPPO setup guide](docs/part-3.md). This cumulative release contains the Next.js readiness dashboard, Worker/D1 backend, Android Studio project, and a PowerShell console for pairing and testing with consenting numbers.

If Part 2 is already running, copy the complete apps/android folder and scripts/phone.ps1 into your working repository. The Android app uses the existing schema 2 API. Connect the phone by USB, enable the port mapping in the setup guide, and run the Android project. The first real SMS requires you to start the gateway and explicitly confirm the message in the console.

- [Part 2 setup and simulated demo](docs/part-2.md)
- [API reference](docs/api-reference.md)
- [Architecture](docs/architecture.md)
- [Database design](docs/database-design.md)
- [Implementation plan](docs/plan.md)
- [Exact source manifest](MANIFEST.txt)

### Release checklist

- [x] Part 1 foundation and Part 2 backend
- [x] Part 3 Android source, debug-only USB transport, device pairing, SIM and consent controls
- [x] Local journal, multipart callbacks, incoming forwarding and background synchronization
- [x] Android JVM tests, a physical-device journal test and Windows setup guide
- [x] Owner observed outbound delivery on the OPPO
- [ ] Physical inbound SMS acceptance
- [x] Part 4 dashboard, analytics, credential management and browser tests
- [x] Part 5 integration test source and Windows acceptance guide
- [ ] Part 6 deployment and hardening
