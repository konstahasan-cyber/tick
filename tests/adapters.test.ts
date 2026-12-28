import { test } from "node:test";
import assert from "node:assert/strict";
import { importEvents } from "../lib/google";
import { decode, external, notify } from "../lib/services";
import { db, digest, json, secret } from "../lib/store";
import { poll } from "../worker";
process.loadEnvFile();
test("Google: повторная доставка, локальный конфликт и отмена", () => {
  const ev = {
    id: "g1",
    etag: "v1",
    summary: "Событие",
    start: { dateTime: "2026-01-13T10:00:00Z" },
    end: { dateTime: "2026-01-13T11:00:00Z" },
  };
  const links = {},
    tz = "Asia/Yekaterinburg";
  const [t] = importEvents([ev], links, [], tz, "main");
  assert.equal(t.time, "15:00");
  assert.equal(t.minutes, 60);
  t.version = 1;
  assert.equal(importEvents([ev], links, [t], tz, "main").length, 0);
  const cancel = { ...ev, etag: "v2", status: "cancelled" };
  assert.throws(() => importEvents([cancel], links, [{ ...t, version: 2 }], tz, "main"));
  assert.ok(importEvents([cancel], links, [t], tz, "main")[0].deleted);
});
test("OpenAI: строгое предложение без дополнительных полей", () => {
  const t = { title: "Письмо", day: "2026-01-12", time: null, minutes: null, deadline: null };
  assert.equal(decode(JSON.stringify({ tasks: [t] }))[0].title, t.title);
  assert.throws(() => decode(JSON.stringify({ tasks: [{ ...t, owner: "other" }] })));
});
test("Telegram с фикстурой и worker с повторной проверкой", async () => {
  assert.match(process.env.DATABASE_URL!, /dayline_test$/);
  const u = await db.user.create({ data: { name: secret(), password: "disabled" } });
  const id = Math.floor(Math.random() * 1000000000) + 1;
  await db.device.create({
    data: { id: digest("telegram:" + id), kind: "telegram", owner: u.id, data: { id } },
  });
  process.env.TELEGRAM_BOT_TOKEN = "fixture";
  process.env.TELEGRAM_WEBHOOK_SECRET = "fixture";
  const req = new Request("https://localhost", {
    headers: { "x-telegram-bot-api-secret-token": "fixture" },
  });
  const input = {
    update_id: 12,
    message: { chat: { id, type: "private" }, from: { id }, text: "/add молоко" },
  };
  const original = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return Response.json({ result: {} });
  };
  try {
    await external("telegram", input, "", req);
    await external("telegram", input, "", req);
    assert.equal(calls, 1);
    const [t] = await db.task.findMany({ where: { owner: u.id } });
    assert.equal(await db.task.count({ where: { owner: u.id } }), 1);
    const job = {
      id: secret(),
      owner: u.id,
      due: new Date(),
      payload: { id: t.id, version: t.version + 1 },
    };
    await db.outbox.create({ data: job });
    await poll();
    assert.equal((await db.outbox.findUniqueOrThrow({ where: { id: job.id } })).status, "skipped");
    assert.equal(calls, 1);
  } finally {
    global.fetch = original;
    await db.$disconnect();
  }
});
test("распознавание аудио, текстовый ответ, Responses и квота без реальных вызовов", async () => {
  assert.match(process.env.DATABASE_URL!, /dayline_test$/);
  const u = await db.user.create({ data: { name: secret(), password: "disabled" } });
  const original = global.fetch,
    token = process.env.OPENAI_API_KEY,
    limit = process.env.OPENAI_LIMIT;
  process.env.OPENAI_API_KEY = "test-fixture";
  process.env.OPENAI_LIMIT = "2";
  const requests: string[] = [];
  const req = new Request("https://localhost", { headers: { "idempotency-key": secret() } });
  global.fetch = async (input, init) => {
    // OpenAI SDK probes local FormData support with a data URI before uploading.
    if (input === "data:,") return original(input);
    const path = new URL(input instanceof Request ? input.url : input.toString()).pathname;
    requests.push(path);
    if (path === "/v1/audio/transcriptions") return Response.json({ text: "Завтра в десять универ" });
    if (path === "/v1/responses") {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.tools[0].strict, true);
      return Response.json({
        output: [
          {
            type: "function_call",
            name: "create_tasks",
            arguments: JSON.stringify({
              tasks: [
                {
                  title: "Университет",
                  day: "2026-01-13",
                  time: "10:00",
                  minutes: null,
                  deadline: null,
                },
              ],
            }),
          },
        ],
      });
    }
    throw Error("Неожиданный запрос");
  };
  try {
    const a = await external(
      "audio/transcriptions",
      new Blob(["fixture"], { type: "audio/webm" }),
      u.id,
      req,
    );
    assert.equal((a as { text: string }).text, "Завтра в десять универ");
    await assert.rejects(() => external("realtime/session", {}, u.id, req), /отключён/);
    const result = await external("ai", a, u.id, req);
    assert.equal((result as { changes: { title: string }[] }).changes[0].title, "Университет");
    await assert.rejects(
      () => external("audio/transcriptions", new Blob(["audio"]), u.id, req),
      /лимит/,
    );
    assert.deepEqual(requests, [
      "/v1/audio/transcriptions",

      "/v1/responses",
    ]);
  } finally {
    global.fetch = original;
    if (token === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = token;
    if (limit === undefined) delete process.env.OPENAI_LIMIT;
    else process.env.OPENAI_LIMIT = limit;
    await db.$disconnect();
  }
});

import { generateVAPIDKeys, generateRequestDetails } from "web-push";
import { randomBytes } from "node:crypto";
test("Web Push · один адресат, VAPID, шифрование, квитанция без повторной отправки", async () => {
  assert.match(process.env.DATABASE_URL!, /dayline_test$/);
  const original = { ...process.env },
    owner = secret(),
    job = secret(),
    server = generateVAPIDKeys();
  Object.assign(process.env, {
    VAPID_PUBLIC_KEY: server.publicKey,
    VAPID_PRIVATE_KEY: server.privateKey,
    VAPID_SUBJECT: "mailto:fixture@example.org",
  });
  const ids = [secret(), secret()];
  try {
    for (const id of ids)
      await db.device.create({
        data: {
          id,
          owner,
          kind: "push",
          data: {
            endpoint: "https://web.push.apple.com/" + id,
            keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") },
          },
        },
      });
    let count = 0;
    for (let i = 0; i < 2; i++) {
      await notify(
        owner,
        "Dayline fixture",
        "",
        "Push",
        job,
        undefined,
        ids[0],
        async (sub, payload, options) => {
          count++;
          const details = generateRequestDetails(sub, String(payload), options);
          assert.equal(details.endpoint, sub.endpoint);
          assert.ok(!details.body.includes("Dayline fixture"));
          assert.ok(Object.keys(details.headers).some((k) => k.toLowerCase() === "authorization"));
          return { body: "", headers: {}, statusCode: 201 };
        },
      );
    }
    assert.equal(count, 1);
    const rows = await db.delivery.findMany({ where: { owner } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].device, ids[0]);
    assert.ok(rows[0].accepted);
    assert.equal(rows[0].opened, null);
  } finally {
    for (const k of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"])
      if (original[k] === undefined) delete process.env[k];
      else process.env[k] = original[k];
    await db.delivery.deleteMany({ where: { owner } });
    await db.device.deleteMany({ where: { owner } });
  }
});

import { configure, credentials } from "../lib/credentials";
test("Личный ключ зашифрован, привязан к владельцу и удаляется", async () => {
  assert.match(process.env.DATABASE_URL!, /dayline_test$/);
  const user = await db.user.create({ data: { name: secret(), password: "disabled" } });
  const old = process.env.TOKEN_KEY;
  process.env.TOKEN_KEY = secret();
  const apiKey = "sk-fixture-" + secret();
  try {
    await configure(db, user.id, { apiKey, limit: 5 });
    const data = await db.device.findFirstOrThrow({ where: { owner: user.id, kind: "openai" } });
    assert.ok(!JSON.stringify(data).includes(apiKey));
    assert.ok(!JSON.stringify(await credentials(user.id)).includes(apiKey));
    assert.equal((await credentials(secret(), true)).personal, false);
    await configure(db, user.id, { limit: 3 });
    const creds = await credentials(user.id, true);
    assert.ok("apiKey" in creds && creds.apiKey === apiKey && creds.limit === 3);
    await configure(db, user.id, { remove: true });
    assert.equal((await credentials(user.id)).personal, false);
  } finally {
    if (old === undefined) delete process.env.TOKEN_KEY;
    else process.env.TOKEN_KEY = old;
    await db.device.deleteMany({ where: { owner: user.id } });
    await db.user.delete({ where: { id: user.id } });
  }
});
