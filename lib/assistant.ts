import { z } from "zod";
import { DateTime as D } from "luxon";
import { instances, live, lists, task, Task, iso, local, plan, schema } from "./domain";
import { stats } from "./metrics";
import { serial, fail, load, save, logReview, replay, revert, json, State, Tx } from "./store";

const title = z.string().trim().min(1).max(300),
  day = z.iso.date(),
  time = z.iso.time({ precision: -1 });
const id = z.uuid(),
  ref = z.strictObject({ id, version: z.number().int().positive() }),
  many = z.array(ref).min(1).max(100);
const name = z.string().trim().min(1).max(80);
const taskInput = z.strictObject({
  title,
  day: day.nullable(),
  time: time.nullable(),
  minutes: z.number().int().min(1).max(1440).nullable(),
  deadline: day.nullable(),
});
const ids = { tasks: many };
const formats = {
  get_current_context: z.strictObject({}),
  search_tasks: z.strictObject({ query: title }),
  get_task: z.strictObject({ id }),
  get_agenda: z.strictObject({ day }),
  find_free_slots: z.strictObject({ day, minutes: z.number().int().min(1).max(1440) }),
  create_tasks: z.strictObject({ tasks: z.array(taskInput).min(1).max(30) }),
  update_task: z.strictObject({
    task: ref,
    field: z.enum(["title", "day", "deadline", "time", "minutes", "priority", "list"]),
    value: z.string().nullable(),
  }),
  complete_task: z.strictObject({ task: ref }),
  move_tasks: z.strictObject({ ...ids, day }),
  trash_tasks: z.strictObject(ids),
  restore_tasks: z.strictObject(ids),
  create_project: z.strictObject({ name, list: name }),
  create_list: z.strictObject({ name }),
  add_subtasks: z.strictObject({ parent: ref, titles: z.array(title).min(1).max(30) }),
  set_recurrence: z.strictObject({
    task: ref,
    rule: z.string().regex(/^(Ежедневно|Ежемесячно|После выполнения|[1-7](,[1-7])+|[1-9]\d{0,2})$/),
  }),
  set_reminders: z.strictObject({
    task: ref,
    minutesBefore: z.array(z.number().int().min(0).max(525600)).max(12),
  }),
  propose_schedule: z.strictObject({ day }),
  preview_changes: z.strictObject({ ...ids, day }),
  undo_action: z.strictObject({}),
  create_habit: z.strictObject({
    name,
    goal: z.number().int().min(1).max(100000),
    unit: z.enum(["раз", "мин", "шт"]),
  }),
  log_habit: z.strictObject({ name, amount: z.number().int().positive().max(100000), day }),
  start_focus: z.strictObject({ minutes: z.number().int().min(0).max(1440), taskId: id.nullable() }),
  stop_focus: z.strictObject({}),
  get_stats: z.strictObject({ from: day, to: day }),
  save_preference: z.strictObject({ text: title }),
  list_preferences: z.strictObject({}),
  forget_preference: z.strictObject({ text: title }),
};
type ToolName = keyof typeof formats;
const descriptions: Partial<Record<ToolName, string>> = {
  create_tasks:
    "Только явно порученные новые задачи. Срок в deadline, отсутствие времени обозначай null.",
  move_tasks: "Перенести рабочую дату, сохранить время, длительность и крайний срок.",
  preview_changes: "Только предварительная таблица переноса.",
  find_free_slots: "Первое свободное окно в минутах по местному времени.",
  undo_action: "Отменить последнее действие этого чата только по явной просьбе.",
  save_preference: "Сохранить явно указанное предпочтение. Не делать выводов по поведению.",
  get_current_context: "Дата, часовой пояс и показанные задачи в исходном порядке.",
  set_recurrence: "Интервал в днях или номера дней через запятую, понедельник 1.",
};
export const tools = (Object.keys(formats) as ToolName[]).map((name) => {
  const { $schema, ...parameters } = z.toJSONSchema(formats[name]);
  return {
    type: "function" as const,
    name,
    strict: true,
    description: descriptions[name] || name.replaceAll("_", " "),
    parameters,
  };
});
export const realtimeTools = tools.map(({ name, description, parameters, type }) => ({
  name,
  description,
  parameters,
  type,
}));
export function decode(args: string) {
  return formats.create_tasks
    .parse(JSON.parse(args))
    .tasks.map((x) => schema.parse({ ...task(x.title), ...x }));
}
function brief(t: Task) {
  return {
    id: t.id,
    version: t.version,
    title: t.title,
    day: t.day,
    time: t.time,
    minutes: t.minutes,
    deadline: t.deadline,
    done: t.done,
    list: t.list,
  };
}
export function context(s: State, text: string) {
  const now = local(s.profile.zone);
  const words = text.toLowerCase().match(/[а-яёa-z]{4,}/g) || [];
  const preferences = s.profile.memory
    ? (s.profile.preferences || [])
        .filter((p: { text: string }) => words.some((w) => p.text.toLowerCase().includes(w.slice(0, 5))))
        .slice(-5)
        .map((p: { text: string }) => p.text)
    : [];
  const order = (s.profile.order || [])
    .map((id: string) => s.tasks.find((t) => t.id === id && !t.deleted))
    .filter(Boolean)
    .slice(0, 30)
    .map(brief);
  const related = s.tasks
    .filter((t) => !t.archive && words.some((w) => t.title.toLowerCase().includes(w)))
    .slice(0, 15)
    .map(brief);
  return { now: now.toISO(), zone: now.zoneName, order, related, preferences };
}
export function schedule(s: State, date: string, minutes?: number) {
  const w = s.profile.work || {},
    now = local(s.profile.zone);
  day.parse(date);
  const tasks = s.tasks.filter((t) => t.fixed || t.time || (!minutes && t.owner === s.owner));
  const end = iso(D.fromISO(date).plus({ days: 1 }));
  for (const t of s.tasks) {
    if (!t.repeat || (!t.fixed && !t.time)) continue;
    tasks.push(...instances(t, now, end));
  }
  if (minutes) tasks.push({ ...task("Окно", date), minutes });
  return plan(
    tasks,
    date,
    Math.max(w.start ?? 540, date === iso(now) ? now.hour * 60 + now.minute + 1 : 0),
    w.end,
    w.gap,
    w,
  );
}
export type AssistantCall = { name: string; arguments: string };
export function parseCall(call: AssistantCall) {
  if (!Object.hasOwn(formats, call.name)) fail(400, "Неизвестный инструмент");
  const name = call.name as ToolName;
  let args: unknown;
  try {
    args = JSON.parse(call.arguments);
  } catch {
    fail(400, "Проверьте параметры действия");
  }
  return { name, args: formats[name].parse(args) };
}
export async function command(tx: Tx, s: State, call: AssistantCall, text: string) {
  const { name, args } = parseCall(call);
  const a = json(args),
    p = s.profile,
    now = local(p.zone),
    today = iso(now);
  const changes: Task[] = [],
    shown: Task[] = [],
    patch: Record<string, unknown> = {};
  let reply = "",
    preview = false,
    undo = false;
  const get = (r: { id: string; version?: number }) => {
    const t = s.tasks.find((t) => t.id === r.id);
    if (!t) fail(404, "Нет доступа к задаче");
    if (r.version !== undefined && r.version !== t.version) fail(409, "Задача уже изменена", t);
    return t;
  };
  switch (name) {
    case "get_current_context":
      reply = now.setLocale("ru").toFormat("cccc, d MMMM yyyy · HH:mm") + " · " + now.zoneName;
      break;
    case "search_tasks":
      shown.push(
        ...s.tasks
          .filter(
            (t) =>
              !t.deleted &&
              (t.title + " " + t.note + " " + t.tags.join(" "))
                .toLowerCase()
                .includes(a.query.toLowerCase()),
          )
          .slice(0, 50),
      );
      break;
    case "get_task":
      shown.push(get(a));
      break;
    case "get_agenda":
      shown.push(
        ...s.tasks
          .filter((t) => live(t) && (t.day === a.day || t.deadline === a.day))
          .sort((a, b) => (a.time || "z").localeCompare(b.time || "z")),
      );
      break;
    case "find_free_slots": {
      const r = schedule(s, a.day, a.minutes);
      reply = r.changes.length
        ? a.day + " · " + r.changes[0].time + " · " + a.minutes + " мин"
        : r.miss.join("\n");
      break;
    }
    case "create_tasks":
      changes.push(...decode(call.arguments));
      break;
    case "update_task": {
      const t = get(a.task);
      const value =
        ["priority", "minutes"].includes(a.field) && a.value !== null ? Number(a.value) : a.value;
      changes.push(schema.parse({ ...t, [a.field]: value }));
      break;
    }
    case "complete_task":
      changes.push({ ...get(a.task), done: true });
      break;
    case "preview_changes":
    case "move_tasks":
    case "trash_tasks":
    case "restore_tasks":
      for (const r of a.tasks) {
        const t = get(r);
        changes.push(
          name === "move_tasks" || name === "preview_changes"
            ? { ...t, day: a.day }
            : { ...t, deleted: name === "trash_tasks" },
        );
      }
      preview = name === "preview_changes";
      break;
    case "add_subtasks": {
      const t = get(a.parent);
      if (t.owner !== s.owner) fail(403, "Добавлять подзадачи может владелец");
      for (const title of a.titles) changes.push({ ...task(title), list: t.list, parent: t.id });
      break;
    }
    case "set_recurrence":
      changes.push({ ...get(a.task), repeat: a.rule });
      preview = true;
      break;
    case "set_reminders": {
      const t = get(a.task);
      if (!t.time || !t.day) reply = "Во сколько начнётся задача?";
      else changes.push({ ...t, reminders: a.minutesBefore });
      break;
    }
    case "propose_schedule": {
      const r = schedule(s, a.day);
      changes.push(...r.changes);
      reply = r.miss.join("\n");
      preview = true;
      break;
    }
    case "undo_action": {
      if (!p.lastAction) fail(404, "Нет действия для отмены");
      changes.push(...(await revert(tx, s.owner, p.lastAction, s)));
      undo = true;
      reply = "Действие отменено";
      break;
    }
    case "create_list":
    case "create_project": {
      const list = a.list || a.name;
      if ((p.lists || lists).includes(list)) fail(409, "Список уже существует");
      patch.lists = [...(p.lists || lists), list];
      if (a.list) patch.folders = { ...p.folders, [list]: a.name };
      reply = "Создан список «" + list + "»";
      break;
    }
    case "create_habit":
      if ((p.habits || []).some((h: { name: string }) => h.name === a.name))
        fail(409, "Привычка уже существует");
      patch.habits = [
        ...(p.habits || []),
        { ...a, start: today, days: "1234567", skip: [], entries: {} },
      ];
      reply = "Добавлена привычка «" + a.name + "»";
      break;
    case "log_habit": {
      const found = (p.habits || []).filter((h: { name: string }) => h.name === a.name);
      if (found.length !== 1 || found[0].paused || a.day > today) fail(400, "Проверьте привычку и дату");
      patch.habits = p.habits.map((h: (typeof found)[number]) =>
        h === found[0]
          ? { ...h, entries: { ...h.entries, [a.day]: (h.entries[a.day] || 0) + a.amount } }
          : h,
      );
      reply = "Отметка сохранена · " + a.name;
      break;
    }
    case "start_focus":
      if (p.focus) fail(409, "Фокус уже запущен");
      patch.focus = {
        minutes: a.minutes,
        title: a.taskId ? get({ id: a.taskId }).title : "Фокус",
        taskId: a.taskId,
        start: Date.now(),
        offset: 0,
        paused: 0,
      };
      reply = "Фокус начат";
      break;
    case "stop_focus":
      if (!p.focus) fail(400, "Нет активной сессии");
      patch.sessions = [
        ...(p.sessions || []),
        {
          ...p.focus,
          day: today,
          elapsed: Math.max(0, (p.focus.paused || Date.now()) - p.focus.start - p.focus.offset),
        },
      ];
      patch.focus = null;
      reply = "Фокус завершён";
      break;
    case "get_stats": {
      const r = stats(s.tasks, p.history || [], a.from, a.to, s.owner);
      reply = "Выполнено " + r.done + " из " + r.rows.length + " · переносов " + r.moved;
      break;
    }
    case "save_preference":
    case "forget_preference":
    case "list_preferences": {
      if (!p.memory) fail(400, "Память выключена в настройках");
      const prefs = p.preferences || [];
      if (name === "list_preferences")
        reply = prefs.map((x: { text: string }) => x.text).join("\n") || "Нет предпочтений";
      else if (name === "save_preference") {
        if (!/запомни|сохрани предпочтени/i.test(text))
          fail(400, "Скажите «Запомни» и укажите предпочтение");
        patch.preferences = [...prefs, { text: a.text, date: today, source: "Ассистент" }];
        reply = "Предпочтение сохранено";
      } else {
        patch.preferences = prefs.filter((x: { text: string }) => x.text !== a.text);
        reply = "Удалить предпочтение «" + a.text + "»?";
        preview = true;
      }
      break;
    }
  }
  if (!changes.length && !reply)
    reply = shown.length ? "Найдено · " + shown.length : "Нет подходящих задач";
  return { changes, shown, reply, preview, patch, undo };
}
export async function execute(
  owner: string,
  key: string,
  text: string,
  call: AssistantCall | undefined,
  message: string,
  source: string,
  revision?: number,
) {
  return serial(async (tx) => {
    const old = await replay(tx, owner, key);
    if (old) return old;
    const s = await load(tx, owner),
      p = s.profile;
    if (revision !== undefined && s.revision !== revision)
      fail(409, "Планы изменились. Повторите запрос");
    const r = call
      ? await command(tx, s, call, text)
      : { changes: [], shown: [], reply: message, patch: {}, undo: false, preview: false };
    const { changes, shown, reply, patch, undo } = r;
    const shared = await tx.membership.findMany({ where: { owner } });
    const needsReview =
      r.preview ||
      changes.filter((t) => t.version).length > 1 ||
      changes.some(
        (t) =>
          t.deleted ||
          t.fixed ||
          (t.owner && t.owner !== owner) ||
          shared.some((m) => m.list === t.list),
      );
    if (needsReview && !undo && (changes.length || Object.keys(patch).length)) {
      return logReview(tx, s, key, changes, reply, patch);
    }
    const ids = (shown.length ? shown : changes).map((t) => t.id);
    if (ids.length && (shown.length || changes.every((t) => !t.version))) p.order = ids;
    p.messages = [...(p.messages || []), { text, reply, ids }].slice(-60);
    const result = await save(tx, s, changes, source, key, undo, patch, reply);
    return { ...result, reply, shown: shown.map(brief) };
  });
}
