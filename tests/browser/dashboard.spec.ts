import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
async function register(page: Page) {
  const email = randomUUID() + "@ui.invalid",
    password = "test-" + randomUUID();
  await page.goto("/register/");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("heading", { name: "Gateway overview" }),
  ).toBeVisible();
  return { email, password };
}
test("private routes require a session; register, logout and login with error recovery", async ({
  page,
}) => {
  await page.goto("/messages/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const { email, password } = await register(page);
  await expect(page.getByText("No gateway paired yet.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("incorrect");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "incorrect",
  );
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Gateway overview" }),
  ).toBeVisible();
});
test("queue confirmation, uncertain response replay, history and cancellation", async ({
  page,
}) => {
  await register(page);
  await page.goto("/send/");
  await page.getByLabel("Recipient number").fill("+12025550100");
  await page.getByLabel("Message", { exact: true }).fill("Browser queue test");
  await page.getByRole("button", { name: "Review message" }).click();
  await page.route(
    "**/api/messages",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Confirm and queue SMS" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "same request key",
  );
  await page.reload();
  await page.getByRole("button", { name: "Review saved request" }).click();
  await page.getByRole("button", { name: "Confirm and queue SMS" }).click();
  await expect(
    page.getByRole("heading", { name: "Message accepted" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "View message history" }).click();
  const recipient = page.getByRole("button", { name: "+12025550100" });
  await expect(recipient).toHaveCount(1);
  await recipient.click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Cancel SMS" }).click();
  await expect(
    page.getByRole("dialog").getByText("cancelled", { exact: true }),
  ).toBeVisible();
});
test("pairing QR, device heartbeat, incoming SMS, keys and analytics", async ({
  page,
  request,
}) => {
  await register(page);
  await page.goto("/pair/");
  await page.getByLabel("Device name").fill("Test gateway");
  await page.getByRole("button", { name: "Generate pairing code" }).click();
  const code = await page.getByLabel("Manual pairing code").innerText();
  await expect(
    page.getByRole("img", { name: "One-time gateway pairing QR code" }),
  ).toBeVisible();
  const result = await request.post("/api/devices/pair", { data: { code } });
  expect(result.status()).toBe(201);
  const { id, token } = await result.json();
  const headers = { authorization: "Bearer " + token };
  expect(
    (
      await request.post("/api/devices/" + id + "/heartbeat", {
        headers,
        data: { enabled: true, simReady: true, network: "wifi", battery: 80 },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (
      await request.post("/api/gateway/incoming-sms", {
        headers,
        data: {
          eventKey: randomUUID(),
          sender: "+12025550100",
          body: "Simulated reply",
          receivedAt: Math.floor(Date.now() / 1000),
        },
      })
    ).status(),
  ).toBe(201);
  await page.getByRole("link", { name: "Check device list" }).click();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Details" }).click();
  await page.getByLabel("Routing priority").fill("3");
  await page.getByRole("button", { name: "Save priority" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.goto("/inbox/");
  await expect(page.getByText("Simulated reply")).toBeVisible();
  await page.goto("/keys/");
  await page.getByLabel("Key label").fill("CI");
  await page.getByRole("button", { name: "Generate key" }).click();
  await expect(page.locator("output")).toContainText("sms_key_");
  await page.getByRole("button", { name: "Done" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Revoke", exact: true }).click();
  await expect(page.getByText("Revoked", { exact: true })).toBeVisible();
  await page.goto("/analytics/");
  await page.getByRole("button", { name: "week", exact: true }).click();
  await expect(page.getByText("Test gateway")).toBeVisible();
});
test("mobile navigation and refresh preference survive reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page);
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Automatic refresh").selectOption("0");
  await page.reload();
  await expect(page.getByLabel("Automatic refresh")).toHaveValue("0");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
});

test("a confirmed multipart delivery appears in overview and chart data", async ({
  page,
  request,
}) => {
  await register(page);
  // Simulate callbacks under a disposable account. All requests hit the test Worker.
  const ownerHeaders = { "x-smartsms-client": "cli" };
  const offer = await page.request.post("/api/devices/pairing", {
    headers: ownerHeaders,
    data: { label: "Chart fixture" },
  });
  expect(offer.status()).toBe(201);
  const paired = await request.post("/api/devices/pair", {
    data: { code: (await offer.json()).code },
  });
  const phone = await paired.json(),
    headers = { authorization: "Bearer " + phone.token };
  expect(
    (
      await request.post("/api/devices/" + phone.id + "/heartbeat", {
        headers,
        data: { enabled: true, simReady: true, network: "wifi" },
      })
    ).ok(),
  ).toBeTruthy();
  const created = await page.request.post("/api/messages", {
    headers: { ...ownerHeaders, "idempotency-key": randomUUID() },
    data: { recipient: "+12025550100", body: "Chart fixture" },
  });
  expect(created.status()).toBe(202);
  const msg = await created.json(),
    lease = randomUUID(),
    job = "/api/gateway/jobs/" + msg.id;
  expect(
    (await request.post(job + "/claim", { headers, data: { lease } })).ok(),
  ).toBeTruthy();
  expect(
    (
      await request.post("/api/devices/" + phone.id + "/acknowledge", {
        headers,
        data: { messageId: msg.id, parts: 2, lease },
      })
    ).ok(),
  ).toBeTruthy();
  for (const part of [0, 1])
    for (const kind of ["sent", "delivery"]) {
      expect(
        (
          await request.post(job + "/result", {
            headers,
            data: { lease, kind, part, outcome: "ok" },
          })
        ).ok(),
      ).toBeTruthy();
    }
  await page.reload();
  await expect(page.locator(".metric.delivered strong")).toHaveText("1");
  await expect(
    page.getByRole("img", {
      name: "Outgoing, delivered and failed messages by period",
    }),
  ).toBeVisible();
  await page.getByText("View chart data · UTC").click();
  await expect(page.locator("details tbody tr")).toHaveCount(1);
  await expect(
    page.getByRole("cell", { name: "Chart fixture", exact: true }),
  ).toBeVisible();
});
