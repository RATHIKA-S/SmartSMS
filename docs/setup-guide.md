# Run the foundation on Windows 10

Extract the zip. In PowerShell, change into the SmartSMS directory containing package.json. Use your existing Node 24.19.0 and npm 11.17.0. npm.cmd also works on systems that restrict PowerShell shim scripts.

~~~powershell
node --version
npm.cmd --version
npm.cmd test
npm.cmd ci
npm.cmd run db:local
npm.cmd run db:seed
npm.cmd run typecheck
npm.cmd run build
npm.cmd run api
~~~

Leave the API running. Open another PowerShell window in the same directory.

~~~powershell
Invoke-RestMethod http://127.0.0.1:8787/api/health
npm.cmd run dashboard
~~~

Visit http://127.0.0.1:3000 and select **Check again**. The API should return service SmartSMS, database ready and schema 2. Part 2 includes registration and the simulated gateway workflow in docs/part-2.md. No Cloudflare login, phone, Android SDK change, emulator, API secret or real SMS is required for these local checks.

npm ci uses the package-lock.json supplied with Part 2 and requires registry access. The tests can also run before installing dependencies. Start the Part 2 demo from another terminal once Wrangler is ready.

### Diagnosis

| Symptom | Check |
|---|---|
| Port 3000 reports unavailable | Start the dashboard from the extracted repository. Next development rewrites /api to the Worker on port 8787. |
| HTTP 503 | Run db:local from the same checkout, then check the D1 binding name DB. |
| Worker returns 404 | Use the exact /api/health route. The root has no API handler. |
| Static export loads with an API error | Static files require an HTTP origin that also routes /api/* to the Worker. Opening out/index.html directly cannot reach D1. |
| Cannot resolve packages | Check npm registry access before changing source files. |
| Wrangler or workerd fails on Windows | Check its reported native runtime prerequisites and Windows build. The SQL tests run independently. |

A physical install comes with the Android module in Part 3. Keep the SDK path C:\Users\HP\AppData\Local\Android\Sdk in local Android Studio configuration. The Android project will use JDK 17 and the installed platform 36.
