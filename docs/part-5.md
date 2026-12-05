# SmartSMS Part 5 — Integration testing

Run these checks from VS Code on the Windows PC. The upgrade ZIP contains project-relative paths. Extract its contents directly into your existing SmartSMS root, alongside package.json. If you have edited a listed file, merge your changes before replacing it. The upgrade contains test sources, npm scripts and documentation. It requires no APK installation, re-pairing, database migration or second phone.

## First run

Stop the dashboard development server during the static build. Keep any local API on port 8787 running if you use it for your phone. In a separate PowerShell terminal:

~~~powershell
Set-Location 'D:\project\smart-sms\SmartSMS'
npm.cmd run test:integration
~~~

Use your existing Part 4 dependencies. For a fresh checkout run npm.cmd ci once. The command runs the Worker and SQL regression suite, dashboard and API TypeScript checks, a production dashboard build and the HTTP integration test. That final test uses Playwright's HTTP client, which works without a browser installation. The test runner starts its own local Wrangler on port 4173 (inspector 9241) and applies migrations to a temporary D1 directory. Keep those two ports free. Tests use generated accounts and a simulated handset. They never call Android telephony. Successful completion ends with “1 passed” for the HTTP scenario.

## What the checks exercise

| Boundary | Stimulus | Observable acceptance condition |
|---|---|---|
| Dashboard → queue | Create a message before pairing any test gateway | Browser history shows one queued message with zero attempts |
| Device readiness | Paired handset sends a stopped heartbeat, then an enabled one | Empty job list while stopped, exactly one job after start |
| Claim / acknowledgement | Replay the accepted request as if its response was lost | Same lease and attempt, only the first acknowledgement authorizes dispatch |
| Carrier callbacks → Worker | Report a delivery segment early, complete both sent results, then report and replay the missing delivery | Submitted until delivery is confirmed for both parts, one final delivered message |
| Incoming → inbox | Upload the same event twice after a simulated reconnect | Same incoming ID, one reply in the inbox |
| Database reopen | Close and reopen a file-backed SQLite connection at three send boundaries | Persisted job, session and lease survive; repeated callbacks leave one attempt |
| Ambiguous dispatch | Existing gateway regression suite expires an acknowledged dispatch, then supplies late results | Unknown is reconciled without issuing a second send |

The Node persistence test runs the Worker handler with its SQLite test binding. The separate HTTP test runs the Worker in Wrangler with local D1. Replaying successful requests models a lost response. Manual USB disconnection tests the physical transport separately.

## Browser acceptance

The full dashboard suite includes the new scenario that enters the SMS through the form, watches it queue, and reads the final delivery and incoming reply. From the root:

~~~powershell
npx.cmd playwright install chromium
npm.cmd run test:dashboard
~~~

If you already have a compatible Chrome or Edge executable, you can set SMARTSMS_CHROMIUM to its full path in this PowerShell window and skip the browser download. Clear the variable if you later switch to Playwright's bundled browser.

## Use the real Kotlin HTTP client with a simulated modem

This optional run uses the project's production Kotlin Api and Dispatch classes in a JVM test against the same test Worker. It passes an expiring test pairing code to Gradle and records the dispatch in memory. The browser test also supports this mode. Start with the HTTP scenario above; then, from the repository root:

~~~powershell
Push-Location .\apps\android
.\gradlew.bat :app:compileDebugUnitTestKotlin
Pop-Location
$env:SMARTSMS_KOTLIN = '1'
try {
    npx.cmd playwright test --grep 'HTTP integration'
} finally {
    Remove-Item Env:SMARTSMS_KOTLIN -ErrorAction SilentlyContinue
}
~~~

Warm Gradle before pairing because the code expires in five minutes. Retain your working Gradle 8.13 wrapper settings. The optional JUnit test skips during ordinary Android test runs when there is no test pairing code. This checks Kotlin JSON fields, bearer authentication, job polling, lease replay, multipart callbacks and inbound replay. Android OS permissions, SMS broadcasts, WorkManager scheduling and the carrier require separate device checks.

## Physical acceptance record

- Already observed on your OPPO: the dashboard queued “hi” while the gateway was stopped. After USB connectivity was restored and the gateway was started, the dashboard reported delivered.
- Still to verify: enable incoming forwarding and its permission in the app, allow the consenting sender in the app's settings, and send a distinct reply from that sender to the OPPO SIM. Compare the app's Received view with Dashboard → Inbox. Record one row with matching text, sender and gateway.
- Optional USB outage check: keep the gateway stopped, disconnect USB, queue one message to your own or a consenting number and confirm zero attempts. Reconnect, run adb reverse tcp:8787 tcp:8787, check connection, start the gateway and refresh history. Follow the original row. A submitted message can remain submitted when the carrier provides no delivery report.

## Files in the upgrade

- package.json adds the integration command.
- tests/gateway.test.mjs adds file-backed restart coverage.
- tests/browser/integration.spec.ts implements the HTTP and browser round trips and Kotlin test launcher.
- apps/android/app/src/test/java/dev/smartsms/gateway/WorkerIntegrationTest.kt implements the Kotlin transport scenario.
- README.md, MANIFEST.txt and this guide record the release.
- Part 6 covers deployment and security hardening.
