import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROMIUM || "/usr/bin/chromium" } });
test("PWA · офлайн, перезапуск и конфликт с сервером", async ({ page, context }) => {
  test.skip(!process.env.PWA_URL, "Требуется production-сервер PWA");
  test.setTimeout(180000);
  const base = process.env.PWA_URL!;
  await page.goto(base + "/today");
  await page.fill("[name=name]", "tester");
  await page.fill("[name=password]", "test-only-password");
  await page.getByText("Войти", { exact: true }).click();
  const field = page.getByPlaceholder("Добавить задачу");
  await field.waitFor();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await field.waitFor();
  const original = "Заметка " + Date.now();
  const mine = "Моя версия " + original,
    theirs = "Серверная версия " + original;
  await field.fill(original);
  await field.press("Enter");
  await page.locator(".row").filter({ hasText: original }).waitFor();
  const tasks = await (await page.request.get(base + "/api/v1/tasks")).json();
  const t = tasks.find((v: any) => v.title === original);
  await context.setOffline(true);
  await page.locator(".title").filter({ hasText: original }).click();
  await page.getByLabel("Название", { exact: true }).fill(mine);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.locator(".title").filter({ hasText: mine }).waitFor();
  await page.reload();
  await page.locator(".title").filter({ hasText: mine }).waitFor();
  const update = await page.request.post(base + "/api/v1/tasks", {
    headers: { "Idempotency-Key": crypto.randomUUID() },
    data: { ...t, title: theirs },
  });
  expect(update.ok()).toBeTruthy();
  await context.setOffline(false);
  await expect(page.locator(".dialog")).toContainText(theirs);
  await expect(page.locator(".dialog")).toContainText(mine);
  await page.locator(".dialog button").filter({ hasText: "Выбрать" }).last().click();
  await expect(page.locator(".dialog")).toHaveCount(0);
  expect((await (await page.request.get(base + "/api/v1/tasks/" + t.id)).json()).title).toBe(mine);
});

test("Две вкладки добавляют личные задачи офлайн без потери очереди", async ({ page, context }) => {
  test.skip(!process.env.PWA_URL, "Требуется production-сервер PWA");
  test.setTimeout(90000);
  const base = process.env.PWA_URL!;
  const login = await page.request.post(base + "/api/v1/login", {
    headers: { "Idempotency-Key": crypto.randomUUID() },
    data: { name: "tester", password: "test-only-password" },
  });
  expect(login.ok()).toBeTruthy();
  const pages = [page, await context.newPage()];
  const names = ["Левая " + Date.now(), "Правая " + Date.now()];
  await Promise.all(
    pages.map(async (p) => {
      await p.goto(base + "/today");
      await p.getByPlaceholder("Добавить задачу").waitFor();
      await p.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
    }),
  );
  await context.setOffline(true);
  await Promise.all(
    pages.map(async (p, i) => {
      const field = p.getByPlaceholder("Добавить задачу");
      await field.fill(names[i]);
      await field.press("Enter");
      await expect(p.locator(".row").filter({ hasText: names[i] })).toContainText("◌");
    }),
  );
  await context.setOffline(false);
  await expect
    .poll(
      async () => {
        const tasks = await (await page.request.get(base + "/api/v1/tasks")).json();
        return names.map((name) => tasks.filter((t: { title: string }) => t.title === name).length);
      },
      { timeout: 25000 },
    )
    .toEqual([1, 1]);
});
