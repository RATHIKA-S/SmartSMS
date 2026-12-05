# Part 4 · Web dashboard

## Upgrade the working Part 3 installation on Windows

Your account, paired device, messages and delivery confirmations are stored in the existing local D1 database under services/api/.wrangler. Run the dashboard from that same project to see the message you sent with the OPPO. The web login uses the email and password you entered in PowerShell when pairing your real handset.

Stop the old Next and Wrangler development terminals with Ctrl+C before installing packages. Save SmartSMS-Part-4-Upgrade.zip in Downloads. Run in PowerShell:

~~~powershell
cd 'D:\project\smart-sms\SmartSMS'
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\SmartSMS-Part-4-Upgrade.zip" -DestinationPath . -Force
npm.cmd ci
npm.cmd run api
~~~

In another terminal:

~~~powershell
cd 'D:\project\smart-sms\SmartSMS'
npm.cmd run dashboard
~~~

Open http://127.0.0.1:3000 and sign in. Use Messages to inspect the previously delivered SMS and Devices to inspect your OPPO. No phone connection is required to view recorded history. Device readiness reflects the latest heartbeat.

The upgrade ZIP contains project-relative dashboard source, workspace package metadata, browser tests, documentation and the updated manifest. Applying it updates the dashboard in place. It does not contain Android files, local databases or environment settings. If you edited a dashboard file yourself, review your changes before replacing it.

SmartSMS-Part-4.zip is the cumulative repository with the previous APIs, migrations, native app and Part 3 debug APK. A fresh extraction has a separate local database; run npm ci and npm run db:local there for a new installation. Part 4 uses database schema 2 and the Part 2 endpoints.

## Use the dashboard

| Page | Operations |
|---|---|
| Login / registration | Same-origin HttpOnly session cookie, private deployment invitation when required |
| Overview | Six live counts, volume chart, gateway health and recent outgoing messages |
| Send SMS | Validate a consenting E.164 recipient, review text, confirm queueing and open history |
| Messages | Paginate, inspect message ID, attempts, device, state and timestamps; cancel eligible jobs and retry eligible pre-dispatch failures |
| Inbox | Read paginated replies forwarded by a paired device |
| Devices / Pair | Inspect readiness, last heartbeat, network, SIM, battery and events; change priority, revoke or pair using an expiring code/QR |
| API keys | Generate, view usage and revoke credentials; newly issued secrets appear once |
| Analytics | Daily, weekly and monthly UTC buckets, accessible chart tables, device activity and outcome rates |
| Settings / Profile | Per-account browser refresh interval, backend readiness, account ID and registration date |

All operational data comes from the authenticated API. Browser authorization is enforced by the Worker for every protected endpoint. The overview chart displays up to 14 recent nonempty buckets; Analytics shows up to 90. Each chart uses the UTC bucket label directly. Device and message timestamps elsewhere follow the browser's locale.

For a USB-paired phone, keep port 8787 mapped with adb reverse and the gateway running when testing a new send. A queued message can be transmitted later by an eligible phone. No physical phone is needed to browse the dashboard. For the outstanding incoming handset check, enable forwarding, send a reply from an allowed number and compare the app's Received screen with the browser Inbox.

## Duplicate prevention

The confirmation action saves the request payload and idempotency key in tab-scoped sessionStorage before issuing the POST. If the browser loses the response, reopening Send SMS in the same tab restores the request. Retrying uses the original key. Discarding that request or closing the tab can lose the key. Inspect history before composing again. Successful creation clears the saved request. Account sign-out clears that account's saved request. API and device secrets are never stored by the dashboard.

## Verification commands

From the repository root:

~~~powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:dashboard
~~~

The browser suite builds the static dashboard, starts a separate local Wrangler on port 4173 with a temporary D1 directory, and exercises synthetic accounts/devices. Inspector port 9241 must also be free. SMARTSMS_CHROMIUM can point at an existing compatible Chromium executable for these tests. The browser suite uses simulated device requests and requires no modem. The normal dashboard server on port 3000 talks to your real local Worker on port 8787.

If your previous message is missing, check the login email and which project directory started Wrangler. If sign-in says the server is unavailable, check http://127.0.0.1:8787/api/health. The next stage is integration and failure testing across the dashboard, Worker and Android gateway.

### Release checks

Verified on Linux with Node 24: both workspace TypeScript checks, the production static build, 20 backend tests, and five Playwright/Chromium browser scenarios passed. The browser scenarios cover authentication errors, mobile navigation, durable request replay, cancellation, QR pairing, device heartbeat, incoming SMS, key revocation, analytics and confirmed multipart delivery display. A separate development-server smoke check verified browser registration, session login and pairing through Next's local proxy, including the USB-compatible QR origin http://127.0.0.1:8787. No live SIM was used. Physical inbound SMS verification remains pending on the user's handset.
