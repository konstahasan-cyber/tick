import { chromium } from "@playwright/test";
import { task, local, iso } from "../lib/domain";
import { db, load, save } from "../lib/store";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
if (!process.env.DATABASE_URL?.endsWith("dayline_test")) throw Error();
const name = "Александр " + Math.floor(Math.random() * 10000),
  password = randomUUID();
const u = await db.user.create({ data: { name, password: await bcrypt.hash(password, 6) } });
const now = local(),
  day = iso(now);
const rows = [
  "Ответить на письмо",
  "Университет",
  "Обсудить проект",
  "Зал",
  "Позвонить Вере",
  "Купить хлеб",
  "Забрать заказ",
  "Проверить билеты",
  "Выпить воды",
  "Отправить документы",
  "Разобрать почту",
].map((title, i) => ({
  ...task(title, i === 0 ? iso(now.minus({ days: 1 })) : day),
  list: [
    "Работа",
    "Личное",
    "Работа",
    "Личное",
    "Личное",
    "Покупки",
    "Входящие",
    "Личное",
    "Личное",
    "Работа",
    "Работа",
  ][i],
  time: [null, "10:00", "14:30", "18:00", "20:00"][i] || null,
  minutes: i === 3 ? 90 : null,
  priority: i === 2 ? 1 : 4,
  done: i > 7,
}));
await db.$transaction(async (tx) => save(tx, await load(tx, u.id), rows, "Dayline", randomUUID()));
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const page = await browser.newPage({
  locale: "ru-RU",
  viewport: { width: 1440, height: 900 },
  colorScheme: "light",
});
page.setDefaultTimeout(60000);
const base = process.env.PWA_URL || "http://localhost:3000";
const login = await page.request.post(base + "/api/v1/login", {
  data: { name, password },
  headers: { "Idempotency-Key": randomUUID() },
});
console.log(login.status());
await page.goto(base + "/today");
await page.getByText("Университет", { exact: true }).first().waitFor();
await page.mouse.move(2, 2);
async function shot(file: string) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: "../screens/" + file + ".png" });
}
await shot("desktop");
await page.locator("aside nav>button").filter({hasText:"Аналитика"}).click();
await shot("analytics");
await page.locator(".user").click();
await shot("openai");
await page.getByText("Настроить меню").click();
await shot("sidebar");
await page.locator("aside nav>button").filter({hasText:"Сегодня"}).click();
await page.getByPlaceholder("Добавить задачу").fill("Что у меня сегодня?");
await shot("command");
await page.getByPlaceholder("Добавить задачу").press("Enter");
await page.locator(".chatPop article").waitFor();
await shot("chat");
await page.keyboard.press("Escape");
await page.setViewportSize({ width: 390, height: 844 });
await shot("iphone");
await page.emulateMedia({ colorScheme: "dark" });
await shot("dark");
await page.emulateMedia({ colorScheme: "light" });
await page.locator("main .title").filter({ hasText: "Зал" }).click();
await page.getByLabel("Уведомить",{exact:true}).check();
await page.locator(".reminder").scrollIntoViewIfNeeded();
await shot("edit");
await page.getByTitle("Закрыть", { exact: true }).last().click();
await page.locator(".bottom").getByText("Ассистент").click();
await page
  .getByLabel("Сообщение")
  .fill("Завтра в десять универ, в шесть вечера зал на полтора часа и купить хлеб");
await page.getByTitle("Отправить").click();
await page.locator("article").nth(1).waitFor();
await shot("assistant");
await page.getByLabel("Сообщение").fill("Второе перенеси на пятницу, время оставь");
await page.getByTitle("Отправить").click();
await page.locator("article").nth(2).waitFor();
await shot("friday");
await page.locator(".bottom").getByText("Календарь").click();
await shot("calendar");
await page.locator(".bottom").getByText("Ещё").click();
await page.locator("main nav").getByText("Виджеты").click();
await page.getByText("Конструктор").waitFor();
await shot("widgets");
await browser.close();
await db.$disconnect();
