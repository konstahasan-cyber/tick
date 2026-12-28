import test from "node:test";
import assert from "node:assert/strict";
import { DateTime as D } from "luxon";
import { interpret, parse, task, plan, next, zone } from "../lib/domain";
const d = D.fromISO("2026-01-12T16:00", { zone });
test("1–2: несколько дел и ссылка по номеру", () => {
  const a = interpret(
    "Завтра в десять универ, в шесть вечера зал на полтора часа и купить хлеб",
    [],
    [],
    d,
  );
  assert.deepEqual(
    a.changes.map((t) => [t.title, t.day, t.time, t.minutes]),
    [
      ["Университет", "2026-01-13", "10:00", null],
      ["Зал", "2026-01-13", "18:00", 90],
      ["Купить хлеб", "2026-01-13", null, null],
    ],
  );
  const [b] = interpret(
    "Второе перенеси на пятницу, время оставь",
    a.changes.reverse(),
    a.order,
    d,
  ).changes;
  assert.deepEqual([b.title, b.day, b.time, b.minutes], ["Зал", "2026-01-16", "18:00", 90]);
});
test("3–6: поправка, уточнение, просмотр", () => {
  assert.equal(parse("Позвони Вере в семь вечера, нет, в восемь", d)[0].time, "20:00");
  assert.match(interpret("Напомни за полчаса до выхода", [], [], d).reply, /Во сколько/);
  for (const s of ["Покажи, что будет, если перенести всё на завтра", "Удали все просроченные"])
    assert.ok(interpret(s, [], [], d).preview);
  assert.equal(parse("Сдать отчёт до пятницы", d)[0].day, null);
  assert.equal(parse("завтра 18:30 зал 90 мин #спорт !1", d)[0].minutes, 90);
});
test("8,16: повтор и нехватка времени", () => {
  const t = { ...task("дело", "2026-01-13"), repeat: "2,4", minutes: 180 };
  assert.equal(next(t, d)?.day, "2026-01-15");
  assert.equal(plan([t], t.day!, 540, 630).miss.length, 1);
});
test("перерыв, деление и исходный день месяца", () => {
  const t = { ...task("работа", "2026-01-31"), minutes: 90, repeat: "Ежемесячно" };
  const feb = next(t, d)!;
  assert.equal(feb.day, "2026-02-28");
  assert.equal(next(feb, d)!.day, "2026-03-31");
  const work = { breaks: "10:00-10:30" };
  assert.equal(plan([t], t.day!, 540, 660, 0, work).miss.length, 1);
  assert.deepEqual(
    plan([{ ...t, split: true }], t.day!, 540, 660, 0, work).changes.map((t) => t.minutes),
    [60, 30],
  );
});

import { habitSeries } from "../lib/metrics";
test("Серия сохраняется в дни вне расписания, пропуски и на паузе", () => {
  const h = {
    start: "2026-01-02",
    days: "12345",
    goal: 1,
    entries: { "2026-01-02": 1, "2026-01-08": 1 },
    skip: ["2026-01-05"],
    pauses: [["2026-01-06", "2026-01-08"] as [string, string]],
  };
  assert.deepEqual(habitSeries(h, "2026-01-09"), { best: 2, streak: 2 });
  assert.deepEqual(habitSeries(h, "2026-01-12"), { best: 2, streak: 0 });
});
test("Вчерашняя встреча заканчивается в 00:30, буфер занимает ещё 10 минут", () => {
  const fixed = { ...task("Встреча", "2026-01-12"), time: "23:30", minutes: 60, fixed: true };
  const flexible = { ...task("Утро", "2026-01-13"), minutes: 15 };
  assert.equal(plan([fixed, flexible], flexible.day!, 0, 60, 10).changes[0].time, "00:40");
});
import { isCommand } from "../lib/domain";
test("Смешанный ввод отличает поручения от названий", () => {
  assert.equal(isCommand("Позвонить в хлебничную"), false);
  for (const value of [
    "Добавь купить хлеб",
    "Отметь купить хлеб",
    "Что у меня сегодня?",
    "Второе перенеси на пятницу",
  ])
    assert.equal(isCommand(value), true);
  const [bread] = interpret("Добавь купить хлеб", [], [], d).changes;
  assert.equal(bread.title, "Купить хлеб");
  assert.equal(interpret("Отметь купить хлеб", [bread], [], d).changes[0].done, true);
});
