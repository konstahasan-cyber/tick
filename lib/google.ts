import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { DateTime as D } from "luxon";
import { db, secret, digest, load, json, save, fail } from "./store";
import { z } from "zod";
import { Task, task, iso } from "./domain";
const e = process.env;
function encrypt(data: any) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", Buffer.from(e.TOKEN_KEY!, "hex"), iv);
  return Buffer.concat([iv, c.update(JSON.stringify(data)), c.final(), c.getAuthTag()]).toString(
    "base64",
  );
}
function decrypt(text: string) {
  const b = Buffer.from(text, "base64"),
    c = createDecipheriv("aes-256-gcm", Buffer.from(e.TOKEN_KEY!, "hex"), b.subarray(0, 12));
  c.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([c.update(b.subarray(12, -16)), c.final()]).toString());
}
export function importEvents(events: any[], links: any, tasks: Task[], tz: string, calendar: string) {
  const changes: Task[] = [];
  for (const event of new Map(events.map((ev) => [ev.id, ev])).values()) {
    const key = digest(calendar + "/" + event.id),
      link = links[key];
    if (link && event.etag === link.etag) continue;
    const old = tasks.find((t) => t.id === link?.id);
    if (
      link &&
      old &&
      event.status !== "cancelled" &&
      event.extendedProperties?.private?.daylineRevision === marker(old) &&
      sameBlock(old, event, tz)
    ) {
      link.version = old.version;
      link.etag = event.etag;
      continue;
    }
    if (link && (!old || old.version !== link.version))
      fail(409, "Событие изменено с двух сторон. Проверьте обе версии.", {
        local: old && { id: old.id, title: old.title, day: old.day, time: old.time },
        remote: { title: event.summary, start: event.start, status: event.status },
      });
    if (event.status === "cancelled" && !old) continue;
    const t = old ? { ...old } : task("Занято");
    t.deleted = event.status === "cancelled";
    if (!t.deleted) {
      const start = D.fromISO(event.start.dateTime || event.start.date, { zone: tz });
      t.title = event.summary || "Занято";
      t.fixed = true;
      if (!old) t.list = "Google Calendar";
      t.day = iso(start);
      t.time = event.start.dateTime ? start.toFormat("HH:mm") : null;
      t.minutes = t.time
        ? Math.min(
            1440,
            Math.max(1, Math.round(D.fromISO(event.end.dateTime).diff(start, "minutes").minutes)),
          )
        : null;
    }
    links[key] = {
      ...link,
      id: t.id,
      event: event.id,
      calendar,
      etag: event.etag,
      version: t.version + 1,
    };
    changes.push(t);
  }
  return changes;
}
type Link = {
  id: string;
  event: string;
  calendar: string;
  etag: string;
  version: number;
  write?: boolean;
};
function marker(t: Task) {
  return digest(t.id + ":" + t.version);
}
function sameBlock(t: Task, event: any, tz: string) {
  if (t.title !== event.summary || !t.day || !event.start || !event.end) return false;
  if (!t.time)
    return t.day === event.start.date && iso(D.fromISO(t.day).plus({ days: 1 })) === event.end.date;
  const start = D.fromISO(t.day + "T" + t.time, { zone: tz });
  return (
    start.toMillis() === D.fromISO(event.start.dateTime).toMillis() &&
    start.plus({ minutes: t.minutes || 30 }).toMillis() === D.fromISO(event.end.dateTime).toMillis()
  );
}
export function googleBlock(t: Task, tz: string) {
  if (!t.day) fail(400, "Для экспорта укажите дату");
  const start = D.fromISO(t.day + "T" + (t.time || "00:00"), { zone: tz });
  if (!start.isValid) fail(400, "Проверьте дату и часовой пояс");
  return {
    summary: t.title,
    start: t.time ? { dateTime: start.toISO(), timeZone: tz } : { date: t.day },
    end: t.time
      ? { dateTime: start.plus({ minutes: t.minutes || 30 }).toISO(), timeZone: tz }
      : { date: iso(start.plus({ days: 1 })) },
    extendedProperties: { private: { daylineRevision: marker(t) } },
  };
}
const base = "https://www.googleapis.com/calendar/v3/";
const endpoint = (calendar: string) => base + "calendars/" + encodeURIComponent(calendar) + "/events";
const readScope = "https://www.googleapis.com/auth/calendar.readonly";
const writeScope = "https://www.googleapis.com/auth/calendar.events";
export async function writeBlock(
  t: Task,
  tz: string,
  calendar: string,
  headers: Record<string, string>,
  link?: Link,
) {
  if (t.deleted || t.archive) fail(400, "Удаление исходных событий в Google отключено");
  const external = link?.event || digest(t.owner + "/" + calendar + "/" + t.id);
  const url = endpoint(calendar),
    target = url + "/" + encodeURIComponent(external);
  const body = googleBlock(t, tz);
  const r = await fetch(link ? target : url, {
    method: link ? "PATCH" : "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      ...(link ? { "If-Match": link.etag } : {}),
    },
    body: JSON.stringify(link ? body : { ...body, id: external }),
    signal: AbortSignal.timeout(15000),
  });
  let event: {
    id: string;
    etag: string;
    summary?: string;
    start?: object;
    extendedProperties?: { private?: { daylineRevision?: string } };
  };
  if (r.status === 409 || r.status === 412) {
    const current = await fetch(target, { headers, signal: AbortSignal.timeout(15000) });
    if (!current.ok) fail(409, "Проверьте событие Google");
    event = await current.json();
    if (event.extendedProperties?.private?.daylineRevision !== marker(t) || !sameBlock(t, event, tz))
      fail(409, "Событие в Google изменено. Синхронизация приостановлена.", {
        local: { title: t.title, day: t.day, time: t.time },
        remote: { title: event.summary, start: event.start },
      });
  } else {
    if (!r.ok)
      fail(r.status === 401 || r.status === 403 ? 403 : 502, "Не удалось обновить календарь Google");
    event = await r.json();
  }
  if (!event.etag || event.id !== external) fail(502, "Google не вернул версию события");
  return { id: t.id, calendar, event: external, etag: event.etag, version: t.version, write: true };
}
export async function google(owner: string, b: any) {
  if (b.disconnect) {
    await db.device.deleteMany({ where: { owner, kind: { in: ["google", "oauth"] } } });
    return {};
  }
  if (!e.TOKEN_KEY || !e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET)
    fail(503, "Подключите Google Calendar");
  const client_id = e.GOOGLE_CLIENT_ID,
    client_secret = e.GOOGLE_CLIENT_SECRET,
    redirect_uri = e.APP_URL + "/google",
    id = digest("google:" + owner);
  const existing = await db.device.findUnique({ where: { id } });

  if ((!existing || b.authorizeWrite === true || b.reconnect === true) && !b.code) {
    const state = secret();
    await db.device.create({
      data: {
        id: digest(state),
        owner,
        kind: "oauth",
        expires: new Date(Date.now() + 600000),
        data: { write: b.authorizeWrite === true },
      },
    });
    return {
      url:
        "https://accounts.google.com/o/oauth2/v2/auth?" +
        new URLSearchParams({
          client_id,
          redirect_uri,
          state,
          response_type: "code",
          scope: b.authorizeWrite === true ? readScope + " " + writeScope : readScope,
          access_type: "offline",
          prompt: "consent",
        }),
    };
  }
  const data = existing ? json(existing.data) : { links: {}, cursors: {} };
  data.calendars ??= {};
  if (b.code) z.string().min(20).parse(b.state);
  const oauth = b.code ? await db.device.findUnique({ where: { id: digest(b.state) } }) : null;
  if (b.code || data.expires < Date.now()) {
    if (
      b.code &&
      !(
        await db.device.deleteMany({
          where: { id: digest(b.state), owner, kind: "oauth", expires: { gt: new Date() } },
        })
      ).count
    )
      fail(403, "Истёк запрос OAuth");
    const params: Record<string, string> = b.code
      ? { grant_type: "authorization_code", code: b.code, redirect_uri }
      : { grant_type: "refresh_token", refresh_token: decrypt(data.token).refresh_token };
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ client_id, client_secret, ...params }),
    });
    if (!res.ok) fail(403, "Переподключите Google");
    const token = await res.json();
    if (b.code) {
      const account = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary", {
        headers: { Authorization: "Bearer " + token.access_token },
      });
      if (!account.ok) fail(403, "Нет доступа к основному календарю");
      const subject = digest((await account.json()).id);
      if (data.subject && data.subject !== subject)
        fail(409, "Выберите прежний аккаунт Google или отключите календарь перед сменой");
      data.subject = subject;
    }
    if (b.code)
      data.write =
        !!json(oauth?.data).write &&
        String(token.scope || "")
          .split(" ")
          .includes(writeScope);
    data.token = encrypt({ ...token, refresh_token: token.refresh_token || params.refresh_token });
    data.expires = Date.now() + token.expires_in * 1000 - 60000;
    if (!b.code && existing) {
      const stored = await db.device.updateMany({
        where: { id, owner, kind: "google", data: { equals: existing.data as any } },
        data: { data },
      });
      if (!stored.count) fail(409, "Подключение Google изменилось");
      existing.data = json(data);
    } else {
      const stored = await db.device.upsert({
        where: { id },
        create: { id, owner, kind: "google", data },
        update: { data },
      });
      if (existing) existing.data = stored.data;
    }
  }
  const headers = { Authorization: "Bearer " + decrypt(data.token).access_token };

  if (!b.calendar) {
    const r = await fetch(base + "users/me/calendarList", { headers });
    if (!r.ok) fail(403, "Проверьте права Google");
    const entries = (await r.json()).items;
    return {
      write: !!data.write,
      calendars: entries.map((x: any) => ({
        id: x.id,
        name: x.summary,
        active: !!data.calendars[digest(x.id)],
        editable: ["owner", "writer"].includes(x.accessRole),
        links: Object.values<Link>(data.links)
          .filter((l) => l.calendar === x.id)
          .map((l) => ({ id: l.id, write: !!l.write })),
      })),
    };
  }
  const calendar = String(b.calendar),
    ck = digest(calendar),
    params = new URLSearchParams({ singleEvents: "true", showDeleted: "true", maxResults: "250" });
  if (b.code) fail(400, "Завершите подключение Google");
  if (!calendar || calendar.length > 500 || calendar === "." || calendar === "..")
    fail(400, "Неверный календарь");
  const persist = async () => {
    const changed = await db.device.updateMany({
      where: { id, owner, kind: "google", data: { equals: existing!.data as any } },
      data: { data },
    });
    if (!changed.count) fail(409, "Подключение изменилось. Повторите синхронизацию");
  };
  if (b.pause === true) {
    delete data.calendars[ck];
    for (const l of Object.values<Link>(data.links)) if (l.calendar === calendar) l.write = false;
    await persist();
    return { reply: "Синхронизация отключена" };
  }
  if (b.select) {
    const sel = z
      .strictObject({ id: z.uuid(), version: z.number().int().positive(), enabled: z.boolean() })
      .parse(b.select);
    const s = await load(db, owner),
      t = s.tasks.find((t) => t.owner === owner && t.id === sel.id);
    if (!t || t.version !== sel.version) fail(409, "Обновите задачу");
    const link = Object.values<Link>(data.links).find((l) => l.id === t.id && l.calendar === calendar);
    if (!sel.enabled) {
      if (link) link.write = false;
    } else {
      if (!data.write) fail(403, "Сначала разрешите запись в Google");
      if (await db.membership.count({ where: { owner, list: t.list } }))
        fail(403, "Экспорт доступен только для личных событий");
      const saved =
        link?.version === t.version
          ? { ...link, write: true }
          : await writeBlock(t, s.profile.zone || "Asia/Yekaterinburg", calendar, headers, link);
      data.links[digest(calendar + "/" + saved.event)] = saved;
      data.calendars[ck] = calendar;
    }
    await persist();
    return { reply: sel.enabled ? "Событие связано с Google" : "Запись события отключена" };
  }
  data.calendars[ck] = calendar;
  if (data.cursors[ck]) params.set("syncToken", data.cursors[ck]);
  else {
    params.set("timeMin", new Date(Date.now() - 86400000 * 31).toISOString());
    params.set("timeMax", new Date(Date.now() + 86400000 * 366).toISOString());
  }
  const events: any[] = [];
  for (;;) {
    const r = await fetch(base + "calendars/" + encodeURIComponent(calendar) + "/events?" + params, {
      headers,
    });
    if (r.status === 410 && params.has("syncToken")) {
      params.delete("syncToken");
      params.delete("pageToken");
      events.length = 0;
      params.set("timeMin", new Date(Date.now() - 86400000 * 31).toISOString());
      params.set("timeMax", new Date(Date.now() + 86400000 * 366).toISOString());
      continue;
    }
    if (r.status === 401 || r.status === 403) fail(403, "Переподключите Google Calendar");
    if (!r.ok) fail(502, "Ошибка чтения Google Calendar");
    const page = await r.json();
    events.push(...page.items);
    if (!page.nextPageToken) {
      data.cursors[ck] = page.nextSyncToken;
      break;
    }
    params.set("pageToken", page.nextPageToken);
  }
  const snapshot = await load(db, owner);
  const updates = events.filter((ev) => data.links[digest(calendar + "/" + ev.id)]?.etag !== ev.etag);
  const incoming = new Set(updates.map((ev) => ev.id));
  if (data.write)
    for (const link of Object.values<Link>(data.links)) {
      if (!link.write || link.calendar !== calendar || incoming.has(link.event)) continue;
      const t = snapshot.tasks.find((t) => t.id === link.id && t.owner === owner);
      if (
        !t ||
        t.deleted ||
        t.archive ||
        !t.day ||
        (await db.membership.count({ where: { owner, list: t.list } }))
      ) {
        link.write = false;
        continue;
      }
      if (t.version === link.version) continue;
      Object.assign(
        link,
        await writeBlock(t, snapshot.profile.zone || "Asia/Yekaterinburg", calendar, headers, link),
      );
    }
  return db.$transaction(
    async (tx) => {
      const s = await load(tx, owner);
      if (await tx.membership.count({ where: { owner, list: "Google Calendar" } }))
        fail(403, "Календарь должен быть личным");
      const changes = importEvents(
        updates,
        data.links,
        s.tasks,
        s.profile.zone || "Asia/Yekaterinburg",
        calendar,
      );
      const result = await tx.device.updateMany({
        where: { id, owner, kind: "google", data: { equals: existing!.data as any } },
        data: { data },
      });
      if (!result.count) fail(409, "Настройки календаря изменились");
      if (!changes.length) return { reply: "Календарь синхронизирован" };
      return save(tx, s, changes, "Google", secret());
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  );
}
