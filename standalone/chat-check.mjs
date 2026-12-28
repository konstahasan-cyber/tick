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
  await p.getByTitle("Открыть ассистента").click();
  const field = p.getByLabel("Сообщение");
  async function send(value) {
    await field.fill(value);
    await field.press("Enter");
    await p.waitForFunction(
      () => !document.querySelector(".inFlight") && !!document.querySelector("article"),
    );
  }
  await send("Завтра в десять универ, в шесть вечера зал на полтора часа и купить хлеб");
  await send("Второе перенеси на пятницу, время оставь");
  await p.locator("article").nth(1).waitFor();
  const closeToast = p.locator(".toast button").last();
  if (await closeToast.isVisible()) await closeToast.click();
  for (const width of [1440, 375, 390, 414, 768]) {
    await p.setViewportSize({ width, height: width > 800 ? 900 : 812 });
    await field.fill("Длинная строка ".repeat(40));
    assert.ok((await field.boundingBox()).height > 44);
    await field.fill("");
    const input = await field.boundingBox(),
      mic = await p.getByTitle("Диктовать").boundingBox();
    assert.equal(input.height, 44);
    assert.ok(Math.abs(input.y - mic.y) < 2 && Math.abs(input.x + input.width - mic.x) < 2);
    assert.equal(await p.locator(".messages").evaluate((el) => el.scrollWidth - el.clientWidth), 0);
    await p.waitForTimeout(300);
    if (width === 1440 || width === 375)
      await p.screenshot({ path: "../screens/chat-" + width + ".png" });
    if (width === 375) {
      await p.emulateMedia({ colorScheme: "dark" });
      await p.waitForTimeout(420);
      await p.screenshot({ path: "../screens/chat-dark.png" });
      await p.emulateMedia({ colorScheme: "light" });
    }
  }
  await send("Что у меня сегодня?");
  await p.locator("article").nth(2).waitFor();
  assert.equal(
    await p
      .locator("article")
      .last()
      .locator(".bubble")
      .first()
      .innerText()
      .then((t) => t.includes("Без времени ·")),
    false,
  );
  console.log("Chat layout and message grouping OK");
} finally {
  await b.close();
}
