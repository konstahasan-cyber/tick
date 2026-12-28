import { checkWrite, publicOrigin } from "../../../../lib/request-guard";
import { credentials, configure } from "../../../../lib/credentials";
import { replay, logReview, serial } from "../../../../lib/store";
import { profileFields } from "../../../../lib/profile";
import { instances, schema, widgetRows } from "../../../../lib/domain";
import { editSeries } from "../../../../lib/store";
import { join, members, manage } from "../../../../lib/sharing";
import { execute, schedule } from "../../../../lib/assistant";
import { propose, confirmProposal, revert } from "../../../../lib/store";
import { NextRequest, NextResponse } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db, digest, secret, load, save, json, fail, Tx, State } from "../../../../lib/store";
import { interpret, iso, local, plan, Task, zone, live, next, lists } from "../../../../lib/domain";
import { stats } from "../../../../lib/metrics";
import { external, settings } from "../../../../lib/services";
const env = process.env,
  sign = new TextEncoder().encode(env.AUTH_SECRET);

const response = (x: unknown) =>
  NextResponse.json(x, { headers: { "Cache-Control": "private, no-store" } });
async function handle(req: NextRequest) {
  const path = req.nextUrl.pathname.slice(8),
    parts = path.split("/"),
    get = req.method === "GET",
    key = req.headers.get("idempotency-key") || "",
    requestId = crypto.randomUUID();
  try {
    if (sign.length < 32) fail(503, "Укажите AUTH_SECRET");
    const rate =
      (req.headers.get("x-real-ip") || "local") +
      ":" +
      path.split("/")[0] +
      ":" +
      Math.floor(Date.now() / 60000);
    if (!get) {
      const counter = await db.requestLimit.upsert({
        where: { id: digest(rate) },
        create: { id: digest(rate), count: 1, expires: new Date(Date.now() + 120000) },
        update: { count: { increment: 1 } },
      });
      if (counter.count > (["login", "devices/exchange", "members/join"].includes(path) ? 15 : 300))
        fail(429, "Повторите через минуту");
    }
    if (!get && path !== "telegram") {
      const problem = checkWrite(req.headers, env.APP_URL);
      if (problem)
        return NextResponse.json(
          { requestId, code: problem.code, message: problem.message },
          { status: problem.status, headers: { "Cache-Control": "no-store" } },
        );
    }
    if (Number(req.headers.get("content-length")) > 10000000) fail(413, "Файл слишком большой");
    const b = get
      ? {}
      : path === "audio/transcriptions" || (parts[0] === "attachments" && parts[2] !== "delete")
        ? await req.blob()
        : await req.json();
    if (path === "login" && !get) {
      const { name, password, code, remember } = z
        .object({
          name: z.string().trim().min(1).max(60),
          password: z.string().min(10).max(70),
          code: z.string().optional(),
          remember: z.boolean().default(true),
        })
        .parse(b);
      let user = await db.user.findUnique({ where: { name } });
      if (!user && code) {
        const passwordHash = await bcrypt.hash(password, 12);
        user = await db.$transaction(
          async (tx) => {
            const invite = await tx.device.findUnique({ where: { id: digest(code) } });
            if (invite?.kind === "invite" && invite.expires! > new Date()) {
              const u = await tx.user.create({ data: { name, password: passwordHash } });
              await join(tx, u.id, code);
              return u;
            }
            if (code !== env.SETUP_CODE || (await tx.user.count())) fail(403, "Код недействителен");
            return tx.user.create({ data: { name, password: passwordHash } });
          },
          { isolationLevel: "Serializable" },
        );
      }
      if (!user || !(await bcrypt.compare(password, user.password)))
        fail(401, "Проверьте имя, пароль и код");
      const session = await db.session.create({
        data: { owner: user.id, expires: new Date(Date.now() + (remember ? 30 : 1) * 86400000) },
      });
      const token = await new SignJWT({ sid: session.id })
        .setProtectedHeader({ alg: "HS256" })
        .setExpirationTime(remember ? "30d" : "1d")
        .sign(sign);
      const res = response({ ok: true });
      res.cookies.set("dayline", token, {
        httpOnly: true,
        sameSite: "strict",
        secure: publicOrigin(env.APP_URL)?.startsWith("https:"),
        path: "/",
        expires: remember ? session.expires : undefined,
      });
      return res;
    }
    if (path === "devices/exchange" && !get) {
      const token = secret();
      await db.$transaction(async (tx) => {
        const d = await tx.device.findUnique({ where: { id: digest(z.string().min(1).parse(b.code)) } });
        if (!d || d.kind !== "pair" || d.expires! < new Date()) fail(403, "Недействительный код");
        await tx.device.update({
          where: { id: d.id },
          data: { id: digest(token), kind: "widget", expires: null },
        });
      });
      return response({ token });
    }
    const auth = req.headers.get("authorization");
    if (auth) {
      const device = await db.device.findUnique({ where: { id: digest(auth.replace(/^Bearer /, "")) } });
      if (device?.kind !== "widget") fail(401, "Доступ отозван");
      const s = await load(db, device.owner);
      if (path === "shortcut" && !get && json(device.data).write) {
        const r = interpret(b.text, s.tasks, [], local(s.profile.zone));
        if (r.preview || r.changes.some((t) => t.version || t.list !== "Входящие") || !r.changes.length)
          return response({ url: env.APP_URL + "/assistant" });
        return response(
          await db.$transaction(
            async (tx) => {
              const old = await tx.actionLog.findUnique({
                where: { owner_key: { owner: s.owner, key } },
              });
              if (old) return { count: json(old.result).changes.length };
              const result = await save(tx, await load(tx, s.owner), r.changes, "Siri", key);
              return { count: result.changes.length };
            },
            { isolationLevel: "Serializable" },
          ),
        );
      }
      if (!get || !/^widgets\/[^/]+\/snapshot$/.test(path)) fail(403, "Нет доступа");
      const w = s.profile.widgets?.find((w: any) => w.id === parts[1]);
      if (!w) fail(403, "Нет конфигурации");
      const today = iso(local(s.profile.zone)),
        rows = widgetRows(s.tasks, s.owner, today, w);
      const { list, filter, ...display } = w;
      return response({
        w: w.private ? { ...display, name: w.type || "Dayline" } : display,
        today,
        done: rows.filter((t) => t.done).length,
        total: rows.length,
        updated: Date.now(),
        rows: w.private
          ? []
          : rows
              .filter((t) => !w.hide || !t.done)
              .slice(0, w.lines)
              .map(({ id, title, time, day, done }) => ({ id, title, time, day, done })),
        habits:
          !w.private && w.type === "Привычки"
            ? s.profile.habits?.map((h: any) => [h.name, h.entries[today] || 0, h.goal])
            : [],
        focus: w.type === "Фокус" && !w.private ? s.profile.focus : null,
      });
    }
    if (path === "telegram" && !get) return response(await external(path, b, "", req));
    const token = req.cookies.get("dayline")?.value || "";
    const sid = (await jwtVerify(token, sign).catch(() => null))?.payload.sid;
    const session = typeof sid === "string" ? await db.session.findUnique({ where: { id: sid } }) : null;
    if (!session || session.expires < new Date()) fail(401, "Войдите в Dayline");
    const owner = session.owner;
    if (parts[0] === "attachments") {
      const id = z.uuid().parse(parts[1]);
      if (get) {
        const file = await db.attachment.findFirst({ where: { id, owner } });
        if (!file) fail(404, "Нет доступа");
        return new Response(new Uint8Array(file.content), {
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      if (parts[2] === "delete") {
        await db.attachment.deleteMany({ where: { id, owner } });
      } else {
        const bytes = new Uint8Array(await b.arrayBuffer());
        if (!bytes.length || bytes.length > 8000000) fail(413, "Файл должен быть до 8 МБ");
        const fileName = z.string().min(1).max(200).parse(req.nextUrl.searchParams.get("name"));
        if (!(await db.task.count({ where: { id, owner, deleted: false } }))) fail(404, "Нет доступа");
        const attachmentId = digest(owner + ":" + id + ":" + key);
        const fileId =
          attachmentId.slice(0, 8) +
          "-" +
          attachmentId.slice(8, 12) +
          "-4" +
          attachmentId.slice(13, 16) +
          "-b" +
          attachmentId.slice(17, 20) +
          "-" +
          attachmentId.slice(20, 32);
        await db.attachment.upsert({
          where: { id: fileId },
          create: { owner, id: fileId, name: fileName, task: id, content: bytes },
          update: {},
        });
      }
      await db.user.update({ where: { id: owner }, data: { revision: { increment: 1 } } });
      return response({ ok: true });
    }
    if (get) {
      if (path === "events") {
        const stream = new ReadableStream({
          async start(c) {
            let prev = -1;
            for (let i = 0; i < 30 && !req.signal.aborted; i++) {
              if (
                session.expires < new Date() ||
                !(await db.session.count({ where: { id: session.id } }))
              ) {
                c.enqueue(new TextEncoder().encode("event: expired\ndata: 1\n\n"));
                break;
              }
              const u = await db.user.findUnique({ where: { id: owner }, select: { revision: true } });
              if (!u) break;
              if (u.revision !== prev) {
                prev = u.revision;
                c.enqueue(new TextEncoder().encode("data: " + prev + "\n\n"));
              }
              await new Promise((r) => setTimeout(r, 2000));
            }
            c.close();
          },
        });
        return new Response(stream, {
          headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
        });
      }
      const s = await load(db, owner);
      if (path.startsWith("tasks/"))
        return response(s.tasks.find((t) => t.id === parts[1]) || fail(404, "Нет доступа"));
      if (path === "tasks")
        return response(
          s.tasks.filter((t) =>
            (t.title + " " + t.note)
              .toLowerCase()
              .includes(req.nextUrl.searchParams.get("q")?.toLowerCase() || ""),
          ),
        );
      if (path === "agenda")
        return response(s.tasks.filter((t) => t.day === req.nextUrl.searchParams.get("day")));
      if (path === "integrations") return response({ ...settings(), ...(await credentials(owner)) });
      if (path === "availability")
        return response(schedule(s, req.nextUrl.searchParams.get("day") || iso(local(s.profile.zone))));
      if (["habits", "focus", "widgets"].includes(path)) return response(s.profile[path] || null);
      if (path === "stats") {
        const today = iso(local(s.profile.zone));
        const r = stats(
          s.tasks,
          s.profile.history || [],
          req.nextUrl.searchParams.get("from") || today,
          req.nextUrl.searchParams.get("to") || today,
          owner,
          await db.planSnapshot.findMany({ where: { owner } }),
        );
        return response({
          originalMinutes: r.originalMinutes,
          done: r.done,
          total: r.rows.length,
          moved: r.moved,
          historical: r.historical,
        });
      }
      if (path !== "sync") fail(404, "Нет маршрута");
      const logs = await db.actionLog.findMany({
        where: { owner },
        orderBy: { created: "desc" },
        take: 50,
      });
      return response({
        ...s,
        attachments: await db.attachment.findMany({
          where: { owner },
          select: { id: true, name: true, task: true },
        }),
        snapshots: await db.planSnapshot.findMany({
          where: { owner },
          orderBy: { recorded: "asc" },
          select: {
            task: true,
            version: true,
            day: true,
            minutes: true,
            list: true,
            done: true,
            deleted: true,
            recorded: true,
          },
        }),
        deliveries: await db.delivery.findMany({
          where: { owner },
          orderBy: { created: "desc" },
          take: 30,
          select: { id: true, channel: true, accepted: true, opened: true, attempts: true },
        }),
        failures: await db.outbox.findMany({
          where: { owner, status: "failed" },
          select: { id: true, due: true, tries: true },
          take: 30,
        }),
        account: { sessions: await db.session.count({ where: { owner, expires: { gt: new Date() } } }) },
        members: await members(db, owner),
        settings: { ...settings(), ...(await credentials(owner)) },
        devices: (
          await db.device.findMany({
            where: { owner, kind: { in: ["widget", "push", "telegram"] } },
            select: { id: true, kind: true, data: true },
          })
        ).map((d) => ({
          id: d.id,
          kind: d.kind,
          label: d.kind === "push" ? json(d.data).label : undefined,
        })),
        logs: logs
          .filter((l) => !json(l.result).proposal)
          .map((l) => ({
            id: l.id,
            date: l.created,
            actor: json(l.result).actor,
            source: json(l.result).source,
            changes: (json(l.result).changes || [])
              .filter((t: Task) => s.tasks.some((x) => x.id === t.id))
              .map((t: Task) => ({ id: t.id, title: t.title })),
          })),
      });
    }
    if (path === "erase") {
      const u = await db.user.findUniqueOrThrow({ where: { id: owner } });
      if (!(await bcrypt.compare(String(b.password), u.password))) fail(403, "Неверный пароль");
      await serial(async (tx) => {
        const memberships = await tx.membership.findMany({
          where: { OR: [{ owner }, { member: owner }] },
        });
        for (const m of memberships)
          await manage(tx, m.owner, { member: m.member, list: m.list, role: "remove" });
        await tx.device.deleteMany({ where: { owner } });
        await tx.delivery.deleteMany({ where: { owner } });
        await tx.attachment.deleteMany({ where: { owner } });
        await tx.planSnapshot.deleteMany({ where: { owner } });
        await tx.task.deleteMany({ where: { owner } });
        await tx.actionLog.deleteMany({ where: { owner } });
        await tx.outbox.deleteMany({ where: { owner } });
        await tx.session.deleteMany({ where: { owner } });
        await tx.user.delete({ where: { id: owner } });
      });
      const res = response({});
      res.cookies.delete("dayline");
      return res;
    }
    if (path === "logout") {
      await db.$transaction([
        db.session.deleteMany({ where: b.all ? { owner } : { id: session.id } }),
        db.device.deleteMany({
          where: {
            owner,
            kind: "push",
            ...(b.all ? {} : { data: { path: ["binding"], equals: digest(session.id) } }),
          },
        }),
      ]);
      const res = response({});
      res.cookies.delete("dayline");
      return res;
    }
    if (parts[0] === "realtime") fail(404, "Разговор отключён. Используйте диктовку.");
    if (path === "ai" && req.headers.get("accept") === "application/x-ndjson") {
      const stream = new ReadableStream({
        start(controller) {
          let active = true;
          const event = (x: unknown) => {
            if (active)
              try {
                controller.enqueue(new TextEncoder().encode(JSON.stringify(x) + "\n"));
              } catch {
                active = false;
              }
          };
          external(path, b, owner, req, (delta) => event({ delta }))
            .then((result) => event({ result }))
            .catch((err) =>
              event({
                error: {
                  requestId,
                  message: err.status ? err.message : "Ошибка ответа",
                  status: err.status || 500,
                },
              }),
            )
            .finally(() => {
              if (active)
                try {
                  controller.close();
                } catch {
                  active = false;
                }
            });
        },
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "application/x-ndjson",
          "Cache-Control": "no-store",
          "X-Accel-Buffering": "no",
        },
      });
    }
    if (["audio/transcriptions", "ai", "push/test", "google"].includes(path))
      return response(await external(path, b, owner, req));
    const result = await serial(async (tx) => {
      const prior = await replay(tx, owner, key);
      if (prior) return prior;
      if (path === "integrations/openai") {
        const result = await configure(tx, owner, b);
        await tx.actionLog.create({ data: { owner, key, result, before: [] } });
        return result;
      }
      const s = await load(tx, owner),
        p = s.profile,
        now = local(p.zone || zone);
      if (parts[0] === "actions" && parts[2] === "cancel") {
        await tx.device.deleteMany({ where: { id: z.uuid().parse(parts[1]), owner, kind: "proposal" } });
        return {};
      }
      if (path === "members/join") {
        await join(tx, owner, z.string().parse(b.code));
        return {};
      }
      if (path === "members") {
        await manage(tx, owner, b);
        return {};
      }
      if (path === "invite" && ["Google Calendar", "Входящие"].includes(b.list))
        fail(403, "Личный список");
      if (["devices/pair", "invite", "telegram/pair"].includes(path)) {
        const code = secret().slice(0, 12);
        await tx.device.create({
          data: {
            id: digest(code),
            owner,
            kind: path === "invite" ? "invite" : path === "telegram/pair" ? "tgpair" : "pair",
            data:
              path === "invite"
                ? { list: z.string().parse(b.list), role: z.enum(["reader", "editor"]).parse(b.role) }
                : { write: !!b.write },
            expires: new Date(Date.now() + 600000),
          },
        });
        return { code };
      }
      if (path === "retry") {
        await tx.outbox.updateMany({
          where: { id: z.string().parse(b.id), owner, status: "failed" },
          data: { status: "pending", tries: 0, due: new Date() },
        });
        return {};
      }
      if (path === "opened") {
        await tx.delivery.updateMany({
          where: { id: z.uuid().parse(b.delivery), owner, opened: null },
          data: { opened: new Date() },
        });
        return {};
      }
      if (path === "devices/revoke") {
        await tx.device.deleteMany({
          where: {
            owner,
            id: z.string().min(1).parse(b.id),
            kind: { in: ["push", "telegram", "widget"] },
          },
        });
        return {};
      }
      if (path === "push/subscriptions") {
        const endpoint = z
          .url({
            protocol: /^https$/,
            hostname:
              /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/,
          })
          .parse(b.endpoint);
        const parsed = new URL(endpoint);
        if (parsed.username || parsed.password || parsed.port || parsed.hash || parsed.pathname === "/")
          fail(400, "Неверный адрес Push");
        const keys = z
          .object({
            p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
            auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
          })
          .parse(b.keys);
        const data = {
          endpoint,
          keys,
          binding: digest(session.id),
          label: z
            .string()
            .max(70)
            .parse(b.label || "Браузер"),
        };
        await tx.device.upsert({
          where: { id: digest(endpoint) },
          create: { id: digest(endpoint), owner, kind: "push", data },
          update: { owner, data },
        });
        return {};
      }
      if (["profile", "habits", "focus", "widgets"].includes(path)) {
        if (b.revision !== s.revision) fail(409, "Обновите настройки");
        const patch = path === "profile" ? b.patch : { [path]: b.value };
        profileFields.parse(patch);
        if (patch.focus && p.focus && patch.focus.start !== p.focus.start)
          fail(409, "Завершите текущую сессию");
        if (patch.widgets !== undefined)
          z.array(
            z
              .object({
                id: z.uuid(),
                type: z
                  .enum([
                    "Сегодня",
                    "Мой день",
                    "Расписание",
                    "Привычки",
                    "Прогресс",
                    "Ассистент",
                    "Календарь",
                    "Фокус",
                  ])
                  .optional(),
                name: z.string().max(80).optional(),
                size: z.enum(["S", "M", "L"]).optional(),
                list: z.string().max(80).optional(),
                filter: z.string().max(1000).optional(),
                private: z.boolean().optional(),
                hide: z.boolean().optional(),
                bottom: z.boolean().optional(),
                lines: z.number().int().min(1).max(12),
                font: z.number().int().min(1).max(24).optional(),
                padding: z.number().int().min(0).max(24).optional(),
                bg: z
                  .string()
                  .regex(/^#[0-9a-f]{6}$/i)
                  .optional(),
                color: z
                  .string()
                  .regex(/^#[0-9a-f]{6}$/i)
                  .optional(),
              })
              .strict(),
          )
            .max(60)
            .parse(patch.widgets);
        if (patch.channels)
          z.object({
            task: z.enum(["Push", "Telegram", "Оба"]).optional(),
            habit: z.enum(["Push", "Telegram", "Оба"]).optional(),
            brief: z.enum(["Push", "Telegram", "Оба"]).optional(),
          })
            .strict()
            .parse(patch.channels);
        if (patch.model && !settings().models.includes(patch.model)) fail(400, "Модель недоступна");
        if (patch.work)
          z.object({
            start: z.number().int().min(0).max(1440).optional(),
            end: z.number().int().min(0).max(1440).optional(),
            gap: z.number().int().min(0).max(1440).optional(),
            prefer: z.number().int().min(0).max(1440).optional(),
            commute: z.number().int().min(0).max(1440).optional(),
            breaks: z.string().optional(),
            weekends: z.string().optional(),
            sleep: z.string().optional(),
          })
            .strict()
            .parse(patch.work);
        if (patch.zone && !local(patch.zone).isValid) fail(400, "Неверная зона");
        for (const k of [
          "model",
          "zone",
          "theme",
          "accent",
          "lists",
          "habits",
          "focus",
          "sessions",
          "widgets",
          "memory",
          "preferences",
          "work",
          "quiet",
          "private",
          "filters",
          "pin",
          "sidebar",
          "channels",
          "channel",
          "templates",
          "brief",
          "folders",
        ])
          if (k in patch) p[k] = patch[k];
        await tx.user.update({
          where: { id: owner },
          data: { profile: p, revision: { increment: 1 } },
        });
        await tx.actionLog.create({
          data: { owner, key, result: { ok: true, actor: s.name, source: "Настройки" }, before: [] },
        });
        return { ok: true };
      }
      const profilePatch: Record<string, unknown> = {};
      let changes: Task[] = [],
        source = "Dayline",
        preview = false,
        reply = "",
        undo = false;
      if (path === "project") {
        const list = z.string().trim().min(1).max(80).parse(b.list);
        if (s.revision !== b.revision || (p.lists || lists).includes(list)) fail(409, "Обновите списки");
        if (b.changes.some((t: Task) => t.list !== list || t.version)) fail(400, "Нужны новые задачи");
        p.lists = [...(p.lists || lists), list];
        return save(tx, s, b.changes, "Шаблон", key);
      } else if (path === "assistant/messages") {
        const r = interpret(
          z.string().trim().min(1).max(4000).parse(b.text),
          s.tasks,
          p.order || [],
          now,
        );
        changes = r.changes;
        source = "Ассистент";
        preview = r.preview;
        reply = r.reply;
        p.order = r.order;
        p.messages = [
          ...(p.messages || []),
          {
            text: b.text,
            reply,
            ids: preview ? [] : changes.length ? changes.map((t) => t.id) : r.shown || [],
          },
        ].slice(-60);
        if (b.text.toLowerCase() === "отмена")
          await tx.device.deleteMany({ where: { owner, kind: "proposal" } });
      } else if (path === "plans") {
        const r = schedule(s, b.day);
        changes = r.changes;
        preview = true;
        reply = r.miss.join("\n");
      } else if (parts[0] === "actions" && parts[2] === "undo") {
        changes = await revert(tx, owner, parts[1], s);
        undo = true;
        source = "Отмена";
      } else if (parts[0] === "actions" && parts[2] === "confirm") {
        changes = await confirmProposal(tx, s, parts[1], profilePatch);
      } else if (path === "occurrences") {
        const original = s.tasks.find((t) => t.id === b.id && t.owner === owner);
        if (!original) fail(404, "Серия недоступна");
        if (original.version !== b.version) fail(409, "Обновите серию", original);
        const rows = instances(original, now, z.iso.date().parse(b.day));
        if (rows.at(-1)?.day !== b.day) fail(400, "Выберите один из следующих 120 повторов");
        changes = [
          { ...original, expanded: true },
          ...rows.map((t, i) => ({ ...t, expanded: i < rows.length - 1 })),
        ];
        reply = "Добавлены повторы до " + b.day;
      } else if (parts[0] === "tasks") {
        changes = parts[1] === "batch" ? b.changes : [b];
        if (!Array.isArray(changes) || changes.length > 250) fail(400, "Выберите до 250 задач");
        if (changes.length === 1 && b.scope && b.scope !== "one") {
          const whole = z.enum(["future", "all"]).parse(b.scope) === "all";
          changes = editSeries(s, schema.parse(changes[0]), whole);
          preview = whole || changes.length > 1;
          if (preview) reply = "Изменение серии. Завершённые задачи и исключения сохранены.";
        } else if (changes.length === 1 && changes[0].exception) {
          const old = s.tasks.find((t) => t.id === changes[0].id);
          if (old?.repeat && old.owner === owner) {
            const following = next(old, now);
            changes[0] = { ...changes[0], repeat: "", series: old.series || old.id };
            if (following) changes.push(following);
          }
        }
        if (parts[1] && parts[1] !== "batch" && parts[1] !== b.id) fail(400, "Неверная задача");
      } else fail(404, "Неизвестное действие");
      if (!undo && parts[0] !== "actions") {
        const shared = await tx.membership.findMany({ where: { owner } });
        preview ||=
          changes.filter((t) => t.version).length > 1 ||
          changes.some(
            (t) =>
              t.deleted ||
              (t.owner && t.owner !== owner) ||
              shared.some((m) => m.list === t.list) ||
              s.tasks.some((x) => x.id === t.id && x.owner !== owner),
          );
      }
      if (preview && changes.length) {
        return logReview(tx, s, key, changes, reply);
      }
      if (preview) return { reply: reply || "Нет подходящих задач" };
      const r = await save(tx, s, changes, source, key, undo, profilePatch, reply);
      return { ...r, reply };
    });
    return response(result);
  } catch (e: any) {
    const status =
      e.status ||
      (["P2002", "P2025", "P2034"].includes(e.code) ? 409 : e instanceof z.ZodError ? 400 : 500);
    return NextResponse.json(
      {
        requestId,
        code: "DAY_" + status,
        message: e.status
          ? e.message
          : status === 409
            ? "Данные изменились. Обновите список"
            : status === 400
              ? "Проверьте поля"
              : "Не удалось выполнить запрос",
        current: e.current,
      },
      { status },
    );
  }
}
export { handle as GET, handle as POST, handle as PATCH };
