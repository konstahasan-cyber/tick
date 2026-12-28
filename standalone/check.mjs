import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(4200);
  const errors = [];
  page.on("pageerror", (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  page.on("request", (r) => {
    if (r.url().startsWith("http") && r.url() !== url) errors.push(r.url());
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 150));
  });
  const url = "https://dayline.invalid/";
  await page.route(url, (route) =>
    route.fulfill({ path: "../Dayline.html", contentType: "text/html; charset=utf-8" }),
  );
  await page.goto(url);
  const field = page.getByPlaceholder("Добавить задачу");
  await field.waitFor();
  await page.screenshot({ path: "/tmp/stand.png" });
  await field.fill("Проверить локальную версию");
  await field.press("Enter");
  const row = page.locator(".row").filter({ hasText: "Проверить локальную версию" });
  await row.waitFor();
  await row.getByTitle("Завершить").click();
  await row.waitFor({ state: "hidden" });
  await page.reload();
  await page.locator(".group").filter({ hasText: "Выполнено" }).click();
  assert.match(await row.getAttribute("class"), /done/);
  console.log("Tasks persisted");
  await page.getByTitle("Открыть ассистента").click();
  const send = async (text) => {
    await page.getByLabel("Сообщение").fill(text);
    await page.getByTitle("Отправить").click();
  };
  await send("Завтра в десять универ, в шесть вечера зал на полтора часа и купить хлеб");
  const links = page.locator("article").first().locator("button");
  await links.nth(2).waitFor();
  assert.match(await links.nth(1).innerText(), /19:30/);
  await send("Второе перенеси на пятницу, время оставь");
  await page.locator("article").nth(1).locator("button").waitFor();
  await page.getByText("Отменить", { exact: true }).click();
  console.log("Assistant OK");
  await page.keyboard.press("Escape");
  const nav = (name) => page.locator("aside").getByText(name, { exact: true }).click();
  await nav("Календарь");
  await page.getByText("Составить план", { exact: true }).last().waitFor();
  await nav("Привычки");
  await page.getByText("Новая привычка", { exact: true }).waitFor();
  await nav("Фокус");
  await page.getByText("Начать", { exact: true }).click();
  await page.getByText("Пауза", { exact: true }).click();
  await page.getByText("Продолжить", { exact: true }).waitFor();
  await nav("Аналитика");
  await page.getByText("Как считаются показатели").click();
  await page.getByText(/Первоначальная оценка/).waitFor();
  await page.locator(".user").click();
  page.on("dialog", (d) => d.accept());
  await page.getByText("Начать с чистого листа", { exact: true }).click();
  await page.waitForTimeout(450);
  await field.waitFor();
  assert.equal(await page.locator(".row").count(), 0);
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  assert.deepEqual(errors, []);
  console.log("Calendar, reset and mobile OK. No network calls.");
} finally {
  await browser.close();
}
