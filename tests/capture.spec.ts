import { test, expect } from "@playwright/test";
test.use({
  launchOptions: { executablePath: process.env.CHROMIUM || "/usr/bin/chromium" },
  viewport: { width: 390, height: 844 },
});
test("Пакет из трёх дел, поправка, отмена и личное вложение", async ({ page }) => {
  test.setTimeout(120000);
  const base = process.env.PWA_URL || "http://localhost:3000";
  async function post(path: string, data: object) {
    const r = await page.request.post(base + "/api/v1/" + path, {
      headers: { "Idempotency-Key": crypto.randomUUID() },
      data,
    });
    expect(r.ok()).toBeTruthy();
    return r.json();
  }
  await post("login", { name: "tester", password: "test-only-password" });
  const { code } = await post("invite", { list: "Тест " + crypto.randomUUID(), role: "reader" });
  await post("login", { code, name: crypto.randomUUID(), password: "fixture-only-pass" });
  await page.goto(base + "/assistant");
  async function send(text: string) {
    await page.getByLabel("Сообщение").fill(text);
    await page.getByTitle("Отправить").click();
  }
  await send("Завтра в десять универ, в шесть вечера зал на полтора часа и купить хлеб");
  const first = page.locator("article").first().locator("button");
  await expect(first).toHaveCount(3);
  await expect(first.nth(1)).toContainText("19:30");
  const original = await first.nth(1).textContent();
  await send("Второе перенеси на пятницу, время оставь");
  await expect(page.locator("article").nth(1).locator("button")).toHaveCount(1);
  await page.getByText("Отменить", { exact: true }).click();
  await expect(first.nth(1)).toHaveText(original!);
  await first.first().click();
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Dayline") });
  await expect(page.getByText("notes.txt", { exact: true })).toBeVisible();
  await page.reload();
  await first.first().click();
  const file = page.getByText("notes.txt", { exact: true });
  const link = await file.getAttribute("href");
  expect(await (await page.request.get(base + link)).text()).toBe("Dayline");
});
