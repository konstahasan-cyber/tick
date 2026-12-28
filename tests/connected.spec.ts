import { test, expect, type Page } from "@playwright/test";
import { generateVAPIDKeys } from "web-push";
import { randomBytes } from "node:crypto";
test.use({ launchOptions: { executablePath: process.env.CHROMIUM || "/usr/bin/chromium" } });
const base = process.env.PWA_URL || "http://localhost:3000";
async function post(page: Page, path: string, data: object) {
  const res = await page.request.post(base + "/api/v1/" + path, {
    headers: { "Idempotency-Key": crypto.randomUUID() },
    data,
  });
  expect(res.ok(), path + " " + res.status()).toBeTruthy();
  return res.json();
}
test("Два устройства, изменения в обе стороны, подписка и выход", async ({ page, browser }) => {
  test.setTimeout(100000);
  const second = await browser.newContext({ viewport: { width: 390, height: 844 } }),
    phone = await second.newPage();
  try {
    await post(page, "login", { name: "tester", password: "test-only-password" });
    const { code } = await post(page, "invite", {
      list: "Тест связи " + crypto.randomUUID(),
      role: "reader",
    });
    const account = { name: crypto.randomUUID(), password: crypto.randomUUID() };
    await post(page, "login", { ...account, code });
    await post(phone, "login", account);
    const title = "Проверить расписание";
    for (const tab of [page, phone]) {
      await tab.goto(base + "/today");
      await tab.getByPlaceholder("Добавить задачу").waitFor();
    }
    const field = page.getByPlaceholder("Добавить задачу");
    await field.fill(title);
    await field.press("Enter");
    const remote = phone.locator(".row").filter({ hasText: title });
    await expect(remote).toBeVisible();
    await remote.getByTitle("Завершить").click();
    await expect(page.locator(".row").filter({ hasText: title })).toHaveCount(0);
    await post(phone, "push/subscriptions", {
      label: "iPhone",
      endpoint: "https://web.push.apple.com/" + crypto.randomUUID(),
      keys: { auth: randomBytes(16).toString("base64url"), p256dh: generateVAPIDKeys().publicKey },
    });
    const sync = async () => (await page.request.get(base + "/api/v1/sync")).json();
    const state = await sync();
    expect(state.account.sessions).toBe(2);
    expect(state.devices[0].label).toBe("iPhone");
    expect(state.devices[0].data).toBeUndefined();
    await post(phone, "logout", {});
    expect((await sync()).devices).toHaveLength(0);
    expect((await phone.request.get(base + "/api/v1/sync")).status()).toBe(401);
  } finally {
    await second.close();
  }
});
test("Календарь, виды и быстрый вызов чата", async ({ page }) => {
  test.setTimeout(80000);
  await post(page, "login", { name: "tester", password: "test-only-password" });
  await page.goto(base + "/today");
  await page.locator("aside").first().getByText("Календарь", { exact: true }).click();
  for (const mode of ["Месяц", "Год", "2 недели", "3 дня", "Неделя", "День", "Повестка"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await expect(page.locator(".calTabs [aria-pressed=true]")).toHaveText(mode);
  }
  await page.getByRole("button", { name: "Открыть ассистента" }).click();
  await expect(page.getByLabel("Сообщение")).toBeVisible();
  await page.getByTitle("Закрыть", { exact: true }).click();
  await page.getByRole("button", { name: "Неделя", exact: true }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Открыть ассистента" }).click();
  await expect(page.locator(".chatPop textarea")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".chatPop")).toHaveCount(0);
  await expect(page.locator(".calHours")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test("Диктовка с тестовым аудиопотоком, исправление текста и сохранение без озвучки", async ({
  page,
}) => {
  test.setTimeout(65000);
  const routes: string[] = [];
  await post(page, "login", { name: "tester", password: "test-only-password" });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const ctx = new AudioContext();
        const dst = ctx.createMediaStreamDestination();
        const source = ctx.createConstantSource();
        source.connect(dst);
        source.start();
        await ctx.resume();
        return dst.stream;
      },
    });
  });
  await page.route("**/api/v1/sync", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.settings.ai = true;
    json.settings.limit = 2;
    await route.fulfill({ response, json });
  });
  await page.route("**/api/v1/audio/transcriptions", async (route) => {
    routes.push(route.request().headers()["content-type"]);
    await route.fulfill({ json: { text: "Завтра забрать книгу" } });
  });
  await page.route("**/api/v1/ai", (route) => route.abort());
  page.on("request", (r) => {
    if (r.url().includes("realtime")) routes.push("realtime");
  });
  await page.goto(base + "/today");
  await page.getByTitle("Открыть ассистента").click();
  await page.getByTitle("Выбрать режим").click();
  await page.keyboard.press("Escape");
  await page.getByTitle("Микрофон").click();
  await expect(page.getByText("Идёт запись")).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByText("Остановить", { exact: true }).click();
  const input = page.getByPlaceholder("Введите текст");
  await expect(input).toHaveValue("Завтра забрать книгу");
  const label = "Забрать книги " + Date.now();
  await input.fill("Завтра " + label);
  await page.locator(".dialog").getByText("Отправить", { exact: true }).click();
  await expect(page.locator("article").last()).toContainText(label);
  expect(routes).toHaveLength(1);
  expect(routes[0]).toContain("audio/");
  await page.unrouteAll({ behavior: "wait" });
});
test("Запоминание входа, команды, меню, напоминание и личный ключ", async ({ page, browser }) => {
  test.setTimeout(100000);
  await post(page, "login", { name: "tester", password: "test-only-password" });
  const { code } = await post(page, "invite", {
    list: "Настройки " + crypto.randomUUID(),
    role: "reader",
  });
  const user = { name: crypto.randomUUID(), password: crypto.randomUUID() };
  await post(page, "login", { ...user, code });
  const saved = await page.context().storageState();
  expect(saved.cookies.find((c) => c.name === "dayline")!.expires).toBeGreaterThan(
    Date.now() / 1000 + 29 * 86400,
  );
  const ctx = await browser.newContext({ storageState: saved });
  try {
    const tab = await ctx.newPage();
    await tab.goto(base + "/today");
    const field = tab.getByPlaceholder("Добавить задачу");
    await expect(tab.locator(".assistant")).toHaveCount(0);
    await field.fill("Позвонить в хлебничную");
    await field.press("Enter");
    const row = tab.locator(".row").filter({ hasText: "Позвонить в хлебничную" });
    await row.locator(".title").click();
    await tab.getByLabel("Уведомить", { exact: true }).check();
    await tab.getByText("15 мин", { exact: true }).click();
    await tab.locator(".rightPanel .primary").last().click();
    await expect(tab.locator(".fields")).toHaveCount(0);
    await field.fill("Отметь позвонить в хлебничную");
    await field.press("Enter");
    await expect(tab.locator(".chatPop article")).toHaveCount(1);
    await tab.keyboard.press("Escape");
    await expect(row).toHaveCount(0);
    await tab.getByText("Настроить меню").click();
    await tab.locator("#sidebar").getByLabel("Завтра", { exact: true }).click();
    await expect(tab.locator("aside nav>button").filter({ hasText: "Завтра" })).toHaveCount(0);
    await tab.reload();
    await tab.locator(".user").click();
    await expect(tab.locator("aside nav>button").filter({ hasText: "Завтра" })).toHaveCount(0);
    const config = await (await tab.request.get(base + "/api/v1/integrations")).json();
    if (config.canStore) {
      const token = "sk-fixture-" + crypto.randomUUID();
      await tab.getByPlaceholder("sk-…").fill(token);
      await tab.locator("[name=limit]").fill("5");
      await tab.getByText("Сохранить ключ", { exact: true }).click();
      await expect(tab.getByText("Личный ключ сохранён", { exact: true })).toBeVisible();
      const sync = await (await tab.request.get(base + "/api/v1/sync")).json();
      expect(JSON.stringify(sync)).not.toContain(token);
      expect(sync.settings.limit).toBe(5);
      expect(sync.tasks.find((t: any) => t.title === "Позвонить в хлебничную").reminders).toEqual([
        0, 15,
      ]);
      await post(tab, "integrations/openai", { remove: true });
    }
    await post(tab, "login", { ...user, remember: false });
    expect((await ctx.cookies()).find((c) => c.name === "dayline")!.expires).toBe(-1);
  } finally {
    await ctx.close();
  }
});
