import { isDeepStrictEqual } from "node:util";
import { PrismaClient, Prisma } from "@prisma/client";
import { DateTime as D } from "luxon";
import { createHash, randomBytes } from "node:crypto";
import { iso, live, local, next, schema, Task, zone } from "./domain";
const g = globalThis as typeof globalThis & { db?: PrismaClient };
g.db ??= new PrismaClient();
export const db = g.db;
export type Tx = Prisma.TransactionClient;
export const digest = (v: string) => createHash("sha256").update(v).digest("hex");
export const secret = () => randomBytes(32).toString("hex");
export const json = (x: unknown) => JSON.parse(JSON.stringify(x));
export function fail(status: number, message: string, current?: unknown): never {
  throw Object.assign(new Error(message), { status, current });
}
export async function load(tx: Tx, owner: string) {
  const user = await tx.user.findUniqueOrThrow({ where: { id: owner } });
  const profile = json(user.profile);
  const access = await tx.membership.findMany({ where: { member: owner } });
  const rows = await tx.task.findMany({
    where: { OR: [{ owner }, ...access.map(({ owner, list }) => ({ owner, list }))] },
    orderBy: { created: "asc" },
  });
  const tasks = rows.map((row) => {
    const t = row.data as unknown as Task;
    return row.owner === owner ? t : { ...t, note: "", file: "", reminders: [] };
  });
  return { owner, profile, access, tasks, name: user.name, revision: user.revision };
}
export type State = Awaited<ReturnType<typeof load>>;
export async function save(
  tx: Tx,
  s: State,
  input: Task[],
  source: string,
  key: string,
  undo = false,
  patch: Record<string, unknown> = {},
  reply = "",
) {
  const { owner, profile, tasks } = s,
    now = local(profile.zone || zone),
    changes = input.map((t) => schema.parse(t));
  const before: Task[] = [],
    saved: Task[] = [];
  const map = new Map([...tasks, ...changes].map((t) => [t.id, t]));
  if (new Set(changes.map((t) => t.id)).size !== changes.length) fail(400, "Повтор задачи");
  for (const t of changes) {
    const old = tasks.find((x) => x.id === t.id);
    if (!old && t.version) fail(404, "Задача недоступна");
    if ((old?.version || 0) !== t.version) fail(409, "Задача уже изменена", old);
    const user = old?.owner || t.owner || owner;
    if (
      t.assignee &&
      t.assignee !== user &&
      !(await tx.membership.findUnique({
        where: { owner_member_list: { owner: user, member: t.assignee, list: t.list } },
      }))
    )
      fail(400, "Исполнитель должен быть участником списка");
    t.owner = user;
    if (user === owner) t.file = old?.file || "";
    if (user !== owner) {
      if (
        !s.access.some((a) => a.owner === user && a.list === t.list && a.role === "editor") ||
        (old && old.list !== t.list)
      )
        fail(403, "Доступ только для чтения");
      const original = old
        ? json((await tx.task.findUniqueOrThrow({ where: { id: t.id } })).data)
        : { note: "", reminders: [] };
      t.note = original.note;
      t.reminders = original.reminders;
      t.file = original.file || "";
    }
    let p = t;
    const seen = new Set<string>();
    while (p.parent) {
      seen.add(p.id);
      const parent = map.get(p.parent);
      if (
        !parent ||
        seen.has(parent.id) ||
        parent.list !== t.list ||
        (parent.owner && parent.owner !== user)
      )
        fail(400, "Проверьте связь подзадач");
      p = parent;
    }
    if (!undo && t.done && !old?.done) {
      t.completed = now.toUTC().toISO()!;
      const following = next(t, now);
      if (following && user === owner) {
        t.expanded = true;
        changes.push(following);
      }
    }
    if (!t.done) t.completed = "";
    if (old?.day && old.day !== t.day && user === owner) {
      profile.history = [
        ...(profile.history || []),
        { id: t.id, day: old.day, to: t.day, at: iso(now) },
      ];
    }
    before.push(old || { ...t, deleted: true });
    t.version++;
    const taskZone =
      user === owner
        ? now.zoneName!
        : json((await tx.user.findUniqueOrThrow({ where: { id: user } })).profile).zone || zone;
    const start = t.time
      ? D.fromISO(t.day + "T" + t.time, { zone: taskZone })
          .toUTC()
          .toJSDate()
      : null;
    const data = {
      id: t.id,
      owner: user,
      title: t.title,
      day: t.day ? new Date(t.day) : null,
      start,
      deadline: t.deadline ? new Date(t.deadline) : null,
      list: t.list,
      version: t.version,
      done: t.done,
      deleted: t.deleted,
      data: json(t),
    };
    if (old)
      await tx.planSnapshot.createMany({
        data: [
          {
            task: old.id,
            owner: user,
            version: old.version,
            day: old.day ? new Date(old.day) : null,
            minutes: old.minutes,
            list: old.list,
            done: old.done,
            deleted: old.deleted,
          },
        ],
        skipDuplicates: true,
      });
    await tx.planSnapshot.create({
      data: {
        task: t.id,
        owner: user,
        version: t.version,
        day: data.day,
        minutes: t.minutes,
        list: t.list,
        done: t.done,
        deleted: t.deleted,
      },
    });
    if (old) await tx.task.update({ where: { id: t.id, version: old.version }, data });
    else await tx.task.create({ data });
    await tx.outbox.deleteMany({
      where: { owner: user, id: { startsWith: t.id + ":" }, status: "pending" },
    });
    if (start && live(t))
      for (const offset of new Set(t.reminders)) {
        const due = new Date(+start - offset * 60000);
        if (+due > Date.now())
          await tx.outbox.create({
            data: {
              id: t.id + ":" + t.version + ":" + offset,
              owner: user,
              due,
              payload: { id: t.id, version: t.version },
            },
          });
      }
    saved.push(user === owner ? t : { ...t, note: "", file: "", reminders: [] });
  }
  const impacted = new Set(saved.map((t) => t.owner).filter((u): u is string => !!u && u !== owner));
  for (const m of await tx.membership.findMany({
    where: {
      owner: { in: [owner, ...impacted] },
      list: { in: [...saved, ...before].map((t) => t.list) },
    },
  })) {
    if (m.member !== owner) impacted.add(m.member);
  }
  if (impacted.size)
    await tx.user.updateMany({
      where: { id: { in: [...impacted] } },
      data: { revision: { increment: 1 } },
    });
  const previous = Object.fromEntries(Object.keys(patch).map((k) => [k, profile[k] ?? null]));
  Object.assign(profile, patch);
  const reversible = !!(saved.length || Object.keys(patch).length);
  const action = crypto.randomUUID(),
    result = { action, changes: saved, source, actor: s.name, reply, reversible };
  if (reversible && ["Ассистент", "OpenAI", "Разговор"].includes(source))
    profile.lastAction = undo ? null : action;
  await tx.actionLog.create({
    data: {
      id: action,
      owner,
      key,
      before: json(Object.keys(patch).length ? { tasks: before, previous, patch } : before),
      result: json(result),
    },
  });
  await tx.user.update({
    where: { id: owner },
    data: { revision: { increment: 1 }, profile: json(profile) },
  });
  return result;
}
export async function propose(
  tx: Tx,
  s: State,
  changes: Task[],
  revision = s.revision,
  patch: Record<string, unknown> = {},
) {
  const id = crypto.randomUUID();
  await tx.device.create({
    data: {
      id,
      owner: s.owner,
      kind: "proposal",
      expires: new Date(Date.now() + 300000),
      data: json({
        changes,
        revision,
        patch,
        versions: s.tasks.map((t) => t.id + ":" + t.version).sort(),
      }),
    },
  });
  return id;
}
export async function confirmProposal(
  tx: Tx,
  s: State,
  id: string,
  patch: Record<string, unknown> = {},
): Promise<Task[]> {
  const a = await tx.device.findFirst({
    where: { id, owner: s.owner, kind: "proposal", expires: { gt: new Date() } },
  });
  if (
    !a ||
    json(a.data).revision !== s.revision ||
    JSON.stringify(json(a.data).versions) !==
      JSON.stringify(s.tasks.map((t) => t.id + ":" + t.version).sort())
  )
    fail(409, "Предложение устарело, составьте заново");
  await tx.device.delete({ where: { id } });
  Object.assign(patch, json(a.data).patch);
  return json(a.data).changes;
}
export async function revert(tx: Tx, owner: string, id: string, s?: State): Promise<Task[]> {
  const a = await tx.actionLog.findFirst({ where: { id, owner } });
  if (!a || json(a.result).proposal || !json(a.result).action) fail(404, "Нет операции");
  const snapshot = json(a.before);
  if (!Array.isArray(snapshot)) {
    if (!s) fail(403, "Действие недоступно");
    for (const k of Object.keys(snapshot.patch)) {
      if (!isDeepStrictEqual(s.profile[k] ?? null, snapshot.patch[k]))
        fail(409, "Настройки уже изменились");
    }
    Object.assign(s.profile, snapshot.previous);
  }
  if (s?.profile.lastAction === id) s.profile.lastAction = null;
  return (Array.isArray(snapshot) ? snapshot : snapshot.tasks).map((t: Task, i: number) => ({
    ...t,
    version: json(a.result).changes[i].version,
  }));
}

export function editSeries(s: State, edit: Task, whole: boolean) {
  const old = s.tasks.find((t) => t.id === edit.id);
  if (!old?.repeat || old.owner !== s.owner || !old.day || !edit.day)
    fail(400, "Выберите личную серию с датой");
  if (edit.version !== old.version) fail(409, "Обновите запись", old);
  const delta = D.fromISO(edit.day, { zone: "utc" }).diff(
    D.fromISO(old.day, { zone: "utc" }),
    "days",
  ).days;
  const patch: Partial<Task> = {};
  for (const k of [
    "title",
    "list",
    "time",
    "minutes",
    "note",
    "tags",
    "priority",
    "repeat",
    "until",
    "reminders",
    "section",
    "assignee",
    "fixed",
    "split",
  ] as const) {
    if (!isDeepStrictEqual(old[k], edit[k])) Object.assign(patch, { [k]: edit[k] });
  }
  return s.tasks
    .filter(
      (t) =>
        t.id !== old.id &&
        t.owner === s.owner &&
        live(t) &&
        t.repeat &&
        !t.exception &&
        (t.series || t.id) === (old.series || old.id) &&
        t.day &&
        (whole || t.day >= old.day!),
    )
    .map((t) => ({ ...t, ...patch, day: iso(D.fromISO(t.day!, { zone: "utc" }).plus({ days: delta })) }))
    .concat([{ ...edit, day: edit.day }]);
}

// Retry only rolled-back database work. Never repeat external provider calls.
export async function serial<T>(write: (tx: Tx) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(write, { isolationLevel: "Serializable", timeout: 15000 });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2034" || attempt >= 3)
        throw e;
      await new Promise((resolve) => setTimeout(resolve, (20 + Math.random() * 40) * 2 ** attempt));
    }
  }
}

export async function logReview(
  tx: Tx,
  s: State,
  key: string,
  changes: Task[],
  reply: string,
  patch: Record<string, unknown> = {},
) {
  const proposal = await propose(tx, s, changes, s.revision, patch);
  const result = { proposal, changes, reply };
  await tx.actionLog.create({ data: { owner: s.owner, key, before: [], result: json(result) } });
  return result;
}

// A retry can retrieve a preview only while its single-use grant is still valid.
export async function replay(tx: Tx, owner: string, key: string) {
  const old = await tx.actionLog.findUnique({ where: { owner_key: { owner, key } } });
  if (!old) return null;
  const result = json(old.result);
  if (result.source === "Настройки" && result.ok) return { ok: true };
  if (
    result.proposal &&
    !(await tx.device.count({
      where: { id: result.proposal, owner, kind: "proposal", expires: { gt: new Date() } },
    }))
  )
    fail(409, "Предложение закрыто");
  const foreign: Task[] = (result.changes || []).filter(
    (v: Task) => v.owner && v.owner !== owner && v.version,
  );
  if (foreign.length) {
    const visible = await load(tx, owner);
    if (foreign.some((t) => !visible.tasks.some((v) => t.id === v.id))) fail(403, "Нет доступа");
  }
  return result;
}
