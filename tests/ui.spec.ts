import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROMIUM || "/usr/bin/chromium" } });
test("Сегодня, ввод, завершение, обновление и размеры", async ({ page }) => {
  test.setTimeout(120000);
  page.on("pageerror", (e) => console.log(e.message));
  await page.goto((process.env.PWA_URL || "http://localhost:3000") + "/today");
  await page.fill("[name=name]", "tester");
  await page.fill("[name=password]", "test-only-password");
  await page.getByText("Войти", { exact: true }).click();
  const field = page.getByPlaceholder("Добавить задачу");
  await field.waitFor();
  const title = "Задача " + Date.now();
  await field.fill(title);
  await field.press("Enter");
  const row = page.locator(".row").filter({ hasText: title });
  await expect(row).toBeVisible();
  await page.reload();
  await row.getByTitle("Завершить").click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await page.locator(".group").filter({ hasText: "Выполнено" }).click();
  await expect(row).toHaveClass(/done/);
  for (const width of [375, 390, 414, 768, 1440])
    for (const colorScheme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme });
      await expect(field).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: "/tmp/day" + width + colorScheme + ".png" });
    }
});
