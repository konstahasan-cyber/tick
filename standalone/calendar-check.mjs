import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: "/usr/bin/chromium" });
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, offline: true, locale: "ru" });
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => console.log(e.message));
  const url = "https://dayline.invalid/";
  await p.route(url, (r) =>
    r.fulfill({ path: "../Dayline.html", contentType: "text/html; charset=utf-8" }),
  );
  await p.goto(url);
  await p.locator("aside").first().getByText("Календарь", { exact: true }).click();
  for (const [name, width] of [
    ["Месяц", 1440],
    ["Неделя", 1440],
    ["Год", 1440],
    ["3 дня", 390],
    ["День", 375],
    ["2 недели", 414],
    ["Повестка", 768],
  ]) {
    await p.setViewportSize({ width, height: 900 });
    await p.getByRole("button", { name, exact: true }).click();
    await p.waitForTimeout(320);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    await p.screenshot({ path: "../screens/cal-" + name + ".png" });
  }
} finally {
  await b.close();
}
