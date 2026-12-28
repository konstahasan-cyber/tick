import { test } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { db, load, save, secret } from "../lib/store";
import { execute, tools, parseCall, context } from "../lib/assistant";
import { task, interpret, zone } from "../lib/domain";
process.loadEnvFile();
assert.match(process.env.DATABASE_URL!, /dayline_test$/);
test("модель не получает подтверждения и произвольных полей", () => {
  assert.ok(tools.length >= 25);
  assert.ok(tools.every((t) => t.parameters.additionalProperties === false && t.strict));
  assert.throws(() => parseCall({ name: "apply_changes", arguments: "{}" }));
  assert.throws(() =>
    parseCall({ name: "get_agenda", arguments: JSON.stringify({ day: "2026-02-31", owner: "x" }) }),
  );
});
test("локальный поиск и уточнение по названию", () => {
  const now = DateTime.fromISO("2026-01-12T16:00", { zone });
  const rows = [task("Зал", "2026-01-12"), task("Зал", "2026-01-15")];
  const r = interpret("Перенеси зал на пятницу", rows, [], now);
  assert.equal(r.changes.length, 0);
  assert.equal(r.shown.length, 2);
  const move = interpret("Вторую на пятницу", rows.reverse(), r.order, now);
  assert.equal(move.changes[0].id, r.shown[1]);
  assert.equal(move.changes[0].day, "2026-01-16");
});
test("общие средства чата и разговора, идемпотентность, приватность, отмена", async () => {
  const u = await db.user.create({
    data: { name: secret(), password: "disabled", profile: { memory: true } },
  });
  const call = (name: string, args: unknown, key = secret()) =>
    execute(u.id, key, "Запомни", { name, arguments: JSON.stringify(args) }, "", "Разговор");
  let a = await call("save_preference", { text: "Зал после обеда" });
  assert.equal(context(await load(db, u.id), "После обеда зайду в зал").preferences.length, 1);
  assert.equal(context(await load(db, u.id), "Список покупок").preferences.length, 0);
  await call("undo_action", {});
  assert.equal((await load(db, u.id)).profile.preferences, null);
  const key = secret(),
    input = { tasks: [{ title: "Зал", day: "2026-01-12", time: "18:00", minutes: 90, deadline: null }] };
  const created = await call("create_tasks", input, key);
  assert.equal((await call("create_tasks", input, key)).action, created.action);
  const t = created.changes[0],
    ref = { id: t.id, version: 1 };
  const moved = await call("move_tasks", { tasks: [ref], day: "2026-01-16" });
  assert.equal(moved.changes[0].minutes, 90);
  await assert.rejects(() => call("complete_task", { task: ref }), /изменена/);
  const review = await call("trash_tasks", { tasks: [{ ...ref, version: 2 }] });
  assert.ok(review.proposal);
  assert.equal((await load(db, u.id)).tasks[0].deleted, false);
  await assert.rejects(() => call("get_task", { id: crypto.randomUUID() }), /доступа/);
  await call("start_focus", { minutes: 25, taskId: t.id });
  await assert.rejects(() => call("start_focus", { minutes: 25, taskId: null }), /запущен/);
  await call("stop_focus", {});
  assert.equal((await load(db, u.id)).profile.sessions.length, 1);
});
