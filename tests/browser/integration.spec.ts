import { test, expect, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

// Both transports exercise the same isolated Worker and disposable dashboard account.
const peer = "+12025550100";
const outgoing = "SmartSMS integration " + "A".repeat(160);
const incoming = "Simulated two-way integration reply";

async function simulatedPhone(request: APIRequestContext, code: string) {
  const response = await request.post("/api/devices/pair", { data: { code } });
  expect(response.status()).toBe(201);
  const { id, token } = await response.json();
  const headers = { authorization: "Bearer " + token };
  async function post(path: string, data: object, status = 200) {
    const result = await request.post("/api/" + path, { headers, data });
    expect(result.status(), path).toBe(status);
    return result.json();
  }
  async function poll() {
    const result = await request.get("/api/gateway/jobs", { headers });
    expect(result.status()).toBe(200);
    return (await result.json()).items;
  }
  const heartbeat = (enabled: boolean) => post("devices/" + id + "/heartbeat",
    { enabled, simReady: true, network: "wifi" });
  await heartbeat(false);
  expect(await poll()).toEqual([]);
  await heartbeat(true);
  const jobs = await poll();
  expect(jobs).toHaveLength(1);
  const messageId = jobs[0].id;
  const job = "gateway/jobs/" + messageId;
  const lease = randomUUID();
  // Repeat as if the first successful response was lost in transit.
  await post(job + "/claim", { lease });
  const claim = await post(job + "/claim", { lease });
  expect(claim).toMatchObject({ attempt: 1, recipient: peer, body: outgoing });
  const ack = () => post("devices/" + id + "/acknowledge", { messageId, lease, parts: 2 });
  expect((await ack()).fresh).toBe(true);
  expect((await ack()).fresh).toBe(false);
  expect(await poll()).toEqual([]);
  const report = (kind: string, part: number) =>
    post(job + "/result", { kind, part, outcome: "ok", lease });
  await report("delivery", 1);
  await report("sent", 1);
  expect((await report("sent", 0)).state).toBe("submitted");
  expect((await report("delivery", 0)).state).toBe("delivered");
  expect((await report("delivery", 0)).state).toBe("delivered");
  const reply = { eventKey: randomUUID(), sender: peer, body: incoming,
    receivedAt: Math.floor(Date.now() / 1000) };
  const original = await post("gateway/incoming-sms", reply, 201);
  expect(await post("gateway/incoming-sms", reply)).toEqual(original);
}

async function kotlinPhone(code: string) {
  const windows = process.platform === "win32";
  const args = [":app:testDebugUnitTest", "--tests",
    "dev.smartsms.gateway.WorkerIntegrationTest", "--rerun-tasks"];
  const child = spawn(windows ? "cmd.exe" : "sh",
    windows ? ["/d", "/c", "gradlew.bat", ...args] : ["gradlew", ...args], {
      cwd: resolve("apps/android"), stdio: "inherit",
      env: { ...process.env, SMARTSMS_TEST_PAIR: code },
    });
  await new Promise<void>((done, fail) => {
    child.once("error", fail);
    child.once("exit", status => status === 0 ? done() : fail(Error("Gradle exit " + status)));
  });
}

test("queue while offline, reconnect, reconcile callbacks and read the reply", async ({ page, request }) => {
  const kotlin = process.env.SMARTSMS_KOTLIN === "1";
  if (kotlin) test.setTimeout(600_000);
  await page.goto("/register/");
  await page.getByLabel("Email address").fill(randomUUID() + "@integration.invalid");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Gateway overview" })).toBeVisible();

  await page.goto("/send/");
  await page.getByLabel("Recipient number").fill(peer);
  await page.getByLabel("Message", { exact: true }).fill(outgoing);
  await page.getByRole("button", { name: "Review message" }).click();
  await page.getByRole("button", { name: "Confirm and queue SMS" }).click();
  await page.getByRole("link", { name: "View message history" }).click();
  const row = page.getByRole("row").filter({ hasText: peer });
  await expect(row.getByRole("cell", { name: /^queued$/i })).toBeVisible();
  await expect(row.getByRole("cell", { name: "0", exact: true })).toBeVisible();

  const pairing = await page.request.post("/api/devices/pairing", {
    headers: { "x-smartsms-client": "cli" }, data: { label: "Integration handset" }
  });
  expect(pairing.status()).toBe(201);
  const { code } = await pairing.json();
  if (kotlin) await kotlinPhone(code);
  else await simulatedPhone(request, code);

  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("cell", { name: /^delivered$/i })).toBeVisible();
  await expect(row.getByRole("cell", { name: "1", exact: true })).toBeVisible();
  await page.goto("/inbox/");
  await expect(page.getByText(incoming, { exact: true })).toHaveCount(1);
});

test("HTTP integration uses persistent D1 and returns one recorded reply", async ({ request, playwright, baseURL }) => {
  if (process.env.SMARTSMS_KOTLIN === "1") test.setTimeout(600_000);
  const headers = { "x-smartsms-client": "cli" };
  const data = { email: randomUUID() + "@http.invalid", password: randomUUID() };
  expect((await request.post("/api/auth/register", { headers, data })).status()).toBe(201);
  expect((await request.post("/api/auth/login", { headers, data })).status()).toBe(200);
  const msg = await request.post("/api/messages", {
    headers: { ...headers, "idempotency-key": randomUUID() }, data: { recipient: peer, body: outgoing }
  });
  expect(msg.status()).toBe(202);
  const offer = await request.post("/api/devices/pairing", { headers, data: { label: "HTTP fixture" } });
  expect(offer.status()).toBe(201);
  const handset = await playwright.request.newContext({ baseURL });
  try {
    const { code } = await offer.json();
    if (process.env.SMARTSMS_KOTLIN === "1") await kotlinPhone(code);
    else await simulatedPhone(handset, code);
  } finally { await handset.dispose(); }
  const summary = await request.get("/api/analytics/overview");
  expect(await summary.json()).toMatchObject({ total: 1, submitted: 1, delivered: 1, incoming: 1, pending: 0 });
});
