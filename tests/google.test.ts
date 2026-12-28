import { test } from "node:test";
import assert from "node:assert/strict";
import { db, load, save, secret } from "../lib/store";
import { task } from "../lib/domain";
import { google, googleBlock, writeBlock } from "../lib/google";
process.loadEnvFile();
test("локальные часы, переход DST и полночь", () => {
  const t = { ...task("Работа", "2026-03-08"), time: "09:00", minutes: 90 };
  assert.match(googleBlock(t, "America/New_York").start.dateTime!, /09:00:00.000-04:00/);
  assert.match(
    googleBlock({ ...t, time: "23:30" }, "Asia/Yekaterinburg").end.dateTime!,
    /2026-03-09T01:00/,
  );
});
test("Google OAuth, экспорт только по выбору, защита от циклов, конфликт и отключение", async () => {
  assert.match(process.env.DATABASE_URL!, /dayline_test$/);
  const u = await db.user.create({ data: { name: secret(), password: "disabled" } });
  const t = task("Встреча", "2027-04-05");
  t.time = "09:00";
  t.minutes = 60;
  t.note = "личное";
  await db.$transaction(async (tx) => save(tx, await load(tx, u.id), [t], "test", secret()));
  const original = global.fetch;
  const env = { ...process.env };
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: "fixture",
    GOOGLE_CLIENT_SECRET: "fixture",
    TOKEN_KEY: secret(),
  });
  let writes = 0,
    event: any;
  global.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token"))
      return Response.json({
        access_token: "abc",
        refresh_token: "refresh",
        expires_in: 3600,
        scope: "https://www.googleapis.com/auth/calendar.events",
      });
    if (url.endsWith("calendars/primary")) return Response.json({ id: "fixture" });
    if (url.endsWith("calendarList"))
      return Response.json({ items: [{ id: "work", accessRole: "owner" }] });
    if (init?.method === "POST" || init?.method === "PATCH") {
      writes++;
      assert.ok(!String(init.body).includes("личное"));
      if (init.method === "PATCH") assert.equal(new Headers(init.headers).get("If-Match"), event.etag);
      event = { ...event, ...JSON.parse(String(init.body)), etag: "v" + writes };
      return Response.json(event);
    }
    return Response.json({ items: event ? [event] : [], nextSyncToken: "cursor" });
  };
  try {
    const result = await google(u.id, { authorizeWrite: true });
    const state = new URL((result as { url: string }).url).searchParams.get("state");
    await google(u.id, { state, code: "abc" });
    await google(u.id, { calendar: "work" });
    assert.equal(writes, 0);
    await google(u.id, { calendar: "work", select: { enabled: true, id: t.id, version: 1 } });
    assert.equal(writes, 1);
    await google(u.id, { calendar: "work" });
    const s = await load(db, u.id);
    assert.equal(s.tasks.length, 1);
    await db.$transaction((tx) =>
      save(tx, s, [{ ...s.tasks[0], title: "Новое время" }], "test", secret()),
    );
    await google(u.id, { calendar: "work" });
    assert.equal(writes, 2);
    await google(u.id, { calendar: "work" });
    assert.equal(writes, 2);
    const next = await load(db, u.id);
    await db.$transaction((tx) =>
      save(tx, next, [{ ...next.tasks[0], title: "Другая версия" }], "test", secret()),
    );
    event.etag = "foreign";
    event.summary = "Правка извне";
    await assert.rejects(() => google(u.id, { calendar: "work" }), /изменено/);
    assert.equal(writes, 2);
    await google(u.id, { disconnect: true });
    assert.equal((await load(db, u.id)).tasks.length, 1);
  } finally {
    global.fetch = original;
    for (const k of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_KEY"])
      if (env[k]) process.env[k] = env[k];
      else delete process.env[k];
    await db.$disconnect();
  }
});
