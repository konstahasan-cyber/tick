import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROMIUM || "/usr/bin/chromium" } });
test("Фокус сохраняет прошедшее время после перезапуска", async ({ page }) => {
  test.setTimeout(120000);
  const base = process.env.PWA_URL || "http://localhost:3000";
  async function call(route: string, data: Record<string, string>) {
    const r = await page.request.post(base + "/api/v1/" + route, {
      data,
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    expect(r.ok()).toBeTruthy();
    return r.json();
  }
  await call("login", { name: "tester", password: "test-only-password" });
  const { code } = await call("invite", { list: "Тест фокуса", role: "reader" });
  await call("login", { name: crypto.randomUUID(), password: "test-focus-only", code });
  const now = new Date("2026-01-12T11:00:00Z");
  await page.clock.setFixedTime(now);
  await page.goto(base + "/today");
  const focus = page.locator("aside").first().getByText("Фокус", { exact: true });
  await focus.click();
  await page.getByText("Начать", { exact: true }).click();
  await page.getByText("Пауза", { exact: true }).waitFor();
  await page.clock.setFixedTime(new Date(+now + 125000));
  await page.reload();
  await focus.click();
  await expect(page.locator(".empty h1")).toHaveText("22:55");
  await page.getByText("Пауза", { exact: true }).click();
  await page.getByText("Продолжить", { exact: true }).waitFor();
  await page.clock.setFixedTime(new Date(+now + 240000));
  await page.reload();
  await focus.click();
  await expect(page.locator(".empty h1")).toHaveText("22:55");
});
