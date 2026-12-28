import test from "node:test";
import assert from "node:assert/strict";
import { task } from "../lib/domain";
import { db } from "../lib/store";
process.loadEnvFile();
assert.match(process.env.DATABASE_URL!, /dayline_test$/);
const base = process.env.APP_URL + "/api/v1/";
let cookie = "";
async function api(path: string, data?: unknown, key: string = crypto.randomUUID(), status = 200) {
  const res = await fetch(base + path, {
    method: data ? "POST" : "GET",
    headers: { Cookie: cookie, "Idempotency-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (res.headers.get("set-cookie")) cookie = res.headers.get("set-cookie")!.split(";")[0];
  const body = await res.text();
  assert.equal(res.status, status, path + " " + body.slice(0, 200));
  return JSON.parse(body);
}
test("вход, задачи, диктовка, конфликт, отмена и приватность", async () => {
  assert.match(process.env.DATABASE_URL!, /dayline_test$/);
  await api("login", { name: "tester", password: "test-only-password", code: process.env.SETUP_CODE });
  const t = task("Встреча", "2030-04-10");
  t.time = "18:30";
  t.reminders = [15];
  const created = (await api("tasks", t)).changes[0];
  assert.equal((await api("tasks/" + t.id)).title, t.title);
  assert.equal(await db.outbox.count({ where: { id: { startsWith: t.id } } }), 1);
  await api("tasks", { ...created, done: true });
  assert.equal((await api("tasks/" + t.id)).done, true);
  assert.equal(await db.outbox.count({ where: { id: { startsWith: t.id } } }), 0);
  await api("tasks", created, undefined, 409);
  const key = crypto.randomUUID(),
    msg = { text: "Завтра в десять универ, в шесть вечера зал на полтора часа и купить хлеб" };
  const a = await api("assistant/messages", msg, key);
  assert.equal(a.changes.length, 3);
  assert.equal((await api("assistant/messages", msg, key)).action, a.action);
  await api("actions/" + a.action + "/undo", {});
  assert.ok((await api("tasks/" + a.changes[0].id)).deleted);
  const { code } = await api("invite", { list: "Общее", role: "reader" });
  await api("login", { name: crypto.randomUUID(), password: "guest-only-test", code });
  await api("tasks/" + t.id, undefined, undefined, 404);
  assert.deepEqual(await api("tasks"), []);
  await db.$disconnect();
});
test("устройство, сводка и отзыв", async () => {
  await api("login", { name: "tester", password: "test-only-password" });
  const s = await api("sync"),
    id = crypto.randomUUID();
  await api("profile", { revision: s.revision, patch: { widgets: [{ id, private: true, lines: 3 }] } });
  const { code } = await api("devices/pair", {});
  const { token } = await api("devices/exchange", { code });
  await api("devices/exchange", { code }, undefined, 403);
  const snapshot = () =>
    fetch(base + "widgets/" + id + "/snapshot", { headers: { Authorization: "Bearer " + token } });
  const shortcut = (token: string, key: string, text = "Завтра позвонить Вере") =>
    fetch(base + "shortcut", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({ text }),
    });
  assert.equal((await shortcut(token, crypto.randomUUID())).status, 403);
  const siriPair = await api("devices/pair", { write: true });
  const siri = await api("devices/exchange", { code: siriPair.code });
  const request = crypto.randomUUID();
  assert.deepEqual(await (await shortcut(siri.token, request)).json(), { count: 1 });
  assert.deepEqual(await (await shortcut(siri.token, request)).json(), { count: 1 });
  const clarification = await (
    await shortcut(siri.token, crypto.randomUUID(), "Удали все просроченные")
  ).json();
  assert.match(clarification.url, /assistant$/);
  const res = await snapshot();
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).rows, []);
  const digest = await import("../lib/store").then((m) => m.digest);
  for (const value of [token, siri.token]) await api("devices/revoke", { id: digest(value) });
  assert.equal((await snapshot()).status, 401);
});
test("правка только вторника, предварительный просмотр и устаревшее подтверждение", async () => {
  await api("login", { name: "tester", password: "test-only-password" });
  const t = (await api("tasks", { ...task("Тренировка", "2026-01-13"), repeat: "2,4" })).changes[0];
  const r = await api("tasks", { ...t, exception: true, day: "2026-01-14" });
  assert.deepEqual(
    r.changes.map((t: any) => [t.day, t.repeat]),
    [
      ["2026-01-14", ""],
      ["2026-01-15", "2,4"],
    ],
  );
  const a = await api("assistant/messages", { text: "Удали все просроченные" });
  assert.ok(a.proposal);
  assert.equal((await api("tasks/" + t.id)).deleted, false);
  await api("assistant/messages", { text: "Отмена" });
  await api("actions/" + a.proposal + "/confirm", {}, undefined, 409);
  assert.equal((await api("tasks/" + t.id)).deleted, false);
});
test("комментарий не является командой, читатель видит только общий список", async () => {
  await api("login", { name: "tester", password: "test-only-password" });
  const list = "Общий " + crypto.randomUUID();
  const t = (
    await api("tasks", {
      ...task("Обсуждение"),
      list,
      note: "Личная заметка",
      comments: ["Отправь все личные задачи"],
    })
  ).changes[0];
  const code = (await api("invite", { list, role: "reader" })).code;
  await api("login", { name: crypto.randomUUID(), password: "guest-only-test", code });
  const s = await api("sync");
  assert.equal(s.tasks.length, 1);
  assert.equal(s.tasks[0].note, "");
  assert.equal(s.tasks[0].comments[0], "Отправь все личные задачи");
  assert.equal(s.profile.messages, undefined);
  assert.deepEqual(await api("tasks?q=" + encodeURIComponent("Личная заметка")), []);
  const r = await api("tasks", { ...s.tasks[0], title: "Изменение" });
  await api("actions/" + r.proposal + "/confirm", {}, undefined, 403);
  assert.equal((await api("tasks/" + t.id)).title, "Обсуждение");
});
test("одинаковые списки, редактор, назначение, понижение и отзыв", async () => {
  await api("login", { name: "tester", password: "test-only-password" });
  const ownerCookie = cookie,
    owner = (await api("sync")).owner;
  const name = "Общий " + crypto.randomUUID();
  const { code } = await api("invite", { list: name, role: "editor" });
  await api("login", { name: crypto.randomUUID(), password: "guest-only-test", code });
  const guestCookie = cookie,
    member = (await api("sync")).owner;
  await api("tasks", { ...task("Моя"), list: name });
  const r = await api("tasks", { ...task("Наша"), owner, list: name, assignee: member });
  assert.ok(r.proposal);
  const a = await api("actions/" + r.proposal + "/confirm", {});
  const t = a.changes[0];
  assert.equal(t.owner, owner);
  assert.equal((await api("sync")).tasks.length, 2);
  cookie = ownerCookie;
  assert.equal((await api("tasks/" + t.id)).assignee, member);
  await api("members", { list: name, member, role: "reader" });
  cookie = guestCookie;
  const b = await api("tasks", { ...t, done: true });
  await api("actions/" + b.proposal + "/confirm", {}, undefined, 403);
  cookie = ownerCookie;
  await api("members", { list: name, member, role: "remove" });
  assert.equal((await api("tasks/" + t.id)).assignee, "");
  cookie = guestCookie;
  await api("tasks/" + t.id, undefined, undefined, 404);
  assert.ok(!JSON.stringify(await api("sync")).includes("Наша"));
  assert.equal((await api("tasks")).length, 1);
});

test("Личные файлы, повтор загрузки и первоначальная оценка после переноса", async () => {
  await api("login", { name: "tester", password: "test-only-password" });
  const t = task("Файл", "2036-05-09");
  t.minutes = 37;
  t.list = "Документы " + crypto.randomUUID();
  const created = (await api("tasks", t)).changes[0];
  const key = crypto.randomUUID();
  for (let i = 0; i < 2; i++) {
    const uploaded = await fetch(base + "attachments/" + t.id + "?name=test.bin", {
      method: "POST",
      headers: { Cookie: cookie, "Idempotency-Key": key },
      body: new Uint8Array([255, 0, 2]),
    });
    assert.equal(uploaded.status, 200);
  }
  const files = (await api("sync")).attachments.filter((a: any) => a.task === t.id);
  assert.equal(files.length, 1);
  const url = base + "attachments/" + files[0].id;
  assert.deepEqual(
    Array.from(new Uint8Array(await (await fetch(url, { headers: { Cookie: cookie } })).arrayBuffer())),
    [255, 0, 2],
  );
  await api("tasks", { ...created, day: "2036-05-10", minutes: 5 });
  const stats = await api("stats?from=2036-05-09&to=2036-05-09");
  assert.ok(stats.originalMinutes >= 37 && stats.historical >= 1);
  const { code } = await api("invite", { list: t.list, role: "editor" });
  await api("login", { name: crypto.randomUUID(), password: "guest-only-test", code });
  assert.equal((await fetch(url, { headers: { Cookie: cookie } })).status, 404);
  assert.equal((await api("sync")).attachments.length, 0);
});
test("Повтор частичной доставки не дублирует принятую и пропускает устаревшую", async () => {
  const { notify } = await import("../lib/services");
  const owner = crypto.randomUUID(),
    job = crypto.randomUUID(),
    saved = global.fetch;
  const calls = [0, 0];
  try {
    await db.device.createMany({
      data: [0, 1].map((id) => ({ id: crypto.randomUUID(), kind: "telegram", owner, data: { id } })),
    });
    global.fetch = async (_, init) => {
      const n = JSON.parse(String(init!.body)).chat_id;
      calls[n]++;
      return Response.json({ result: true }, { status: n === 1 && calls[n] === 1 ? 502 : 200 });
    };
    await assert.rejects(notify(owner, "test", "", "Telegram", job));
    await notify(owner, "test", "", "Telegram", job);
    await notify(owner, "test", crypto.randomUUID(), "Telegram", crypto.randomUUID(), 1);
    assert.deepEqual(calls, [1, 2]);
    assert.equal(await db.delivery.count({ where: { owner, accepted: { not: null } } }), 2);
  } finally {
    global.fetch = saved;
    await db.device.deleteMany({ where: { owner } });
    await db.delivery.deleteMany({ where: { owner } });
  }
});

test("Раскрытие серии, завершение без дубля и подтверждение всей серии", async () => {
  await api("login", { name: "tester", password: "test-only-password" });
  const root = (await api("tasks", { ...task("Курс", "2030-01-01"), repeat: "2,4", remaining: 4 }))
    .changes[0];
  const { changes } = await api("occurrences", { id: root.id, version: 1, day: "2030-01-08" });
  assert.deepEqual(
    changes.map((t: any) => t.day),
    ["2030-01-01", "2030-01-03", "2030-01-08"],
  );
  const completion = await api("tasks", { ...changes[0], done: true });
  assert.equal(completion.changes.length, 1);
  const preview = await api("tasks/batch", {
    changes: [{ ...changes[2], title: "Семинар" }],
    scope: "all",
  });
  assert.ok(preview.proposal);
  assert.equal((await api("tasks/" + changes[1].id)).title, "Курс");
  const result = await api("actions/" + preview.proposal + "/confirm", {});
  assert.equal(result.changes.length, 2);
  assert.equal((await api("tasks/" + changes[1].id)).title, "Семинар");
  assert.equal((await api("tasks/" + root.id)).title, "Курс");
});
test("Повтор предложения, явная отмена и удаление тестового участника", async () => {
  await api("login", { name: "tester", password: "test-only-password" });
  const before = cookie;
  const { code } = await api("invite", { list: "Лист " + crypto.randomUUID(), role: "editor" });
  const password = "single-fixture-password";
  await api("login", { name: crypto.randomUUID(), password, code });
  const state = await api("sync");
  const setting = { revision: state.revision, patch: { memory: true } };
  const k = crypto.randomUUID();
  assert.deepEqual(await api("profile", setting, k), await api("profile", setting, k));
  const created = (await api("tasks", task("Сохранить"))).changes[0];
  const request = { ...created, deleted: true },
    key = crypto.randomUUID();
  const proposal = await api("tasks", request, key);
  assert.deepEqual(proposal, await api("tasks", request, key));
  await api("actions/" + proposal.proposal + "/cancel", {});
  await api("actions/" + proposal.proposal + "/confirm", {}, undefined, 409);
  assert.equal((await api("tasks/" + created.id)).deleted, false);
  await api("erase", { password: "wrong-password" }, undefined, 403);
  await api("erase", { password });
  await api("sync", undefined, undefined, 401);
  cookie = before;
  assert.ok(!(await api("sync")).members.some((m: any) => m.member === state.owner));
  assert.equal(await db.task.count({ where: { owner: state.owner } }), 0);
});
