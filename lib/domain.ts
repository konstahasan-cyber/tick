import { DateTime as D } from "luxon";
import { z } from "zod";
export const brand = { name: "Dayline", icon: "/192.png", accent: "#ed642e" };
export const zone = "Asia/Yekaterinburg";
export const lists = ["Входящие", "Личное", "Работа", "Покупки"];
const date = z.iso.date().nullable(),
  time = z.iso.time({ precision: -1 });
export const schema = z
  .object({
    id: z.uuid(),
    version: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(300),
    list: z.string().min(1).max(80),
    day: date,
    time: time.nullable(),
    deadline: date,
    minutes: z.number().int().min(1).max(1440).nullable(),
    done: z.boolean(),
    deleted: z.boolean(),
    priority: z.number().int().min(1).max(4),
    tags: z.array(z.string()),
    note: z.string(),
    reminders: z.array(z.number().int().nonnegative()),
    favorite: z.boolean(),
    archive: z.boolean(),
    parent: z.string(),
    section: z.string(),
    rank: z.number(),
    repeat: z.string(),
    until: z.string(),
    remaining: z.number().int().nonnegative(),
    check: z.array(z.object({ text: z.string(), done: z.boolean() })),
    assignee: z.string(),
    completed: z.string(),
    series: z.string(),
    comments: z.array(z.string()),
    fixed: z.boolean(),
    split: z.boolean(),
    owner: z.string().optional(),
    file: z.string().max(670000).optional(),
    exception: z.boolean().optional(),
    expanded: z.boolean().optional(),
    anchor: z.number().int().min(1).max(31).optional(),
  })
  .refine((t) => !t.time || t.day);
export type Task = z.infer<typeof schema>;
export function task(title: string, day: string | null = null): Task {
  return {
    id: crypto.randomUUID(),
    title,
    version: 0,
    day,
    time: null,
    deadline: null,
    minutes: null,
    list: lists[0],
    done: false,
    deleted: false,
    priority: 4,
    tags: [],
    note: "",
    reminders: [],
    favorite: false,
    archive: false,
    parent: "",
    section: "К работе",
    rank: Date.now(),
    repeat: "",
    until: "",
    remaining: 0,
    check: [],
    assignee: "",
    completed: "",
    series: "",
    comments: [],
    fixed: false,
    split: false,
  };
}
export const local = (tz = zone) => D.now().setZone(tz);
export const iso = (d: D) => d.toFormat("yyyy-MM-dd");
export const live = (t: Task) => !t.deleted && !t.done && !t.archive;
export const overdue = (t: Task, day: string) =>
  live(t) && [t.day, t.deadline].some((d) => d && d < day);
const weekdays = ["понедель", "вторни", "сред", "четвер", "пятниц", "суббот", "воскресен"];
function when(s: string, d: D) {
  const n = weekdays.findIndex((w) => s.includes(w));
  return iso(
    d.plus({
      days: s.includes("послезавтра")
        ? 2
        : s.includes("завтра")
          ? 1
          : n < 0
            ? 0
            : (n + 8 - d.weekday) % 7 || 7,
    }),
  );
}
export function parse(raw: string, d: D = local(), day: string | null = iso(d), list = lists[0]) {
  let base = day;
  return raw
    .toLowerCase()
    .replace(/,?\s*нет,?\s*в\s+([а-яё\d:]+)/g, (_, h) => " поправка" + h)
    .split(/[,;\n]+|\s+и\s+(?=купить|позвон|в |завтра|сделать|забрать|отправ|напис|сдать|заказ)/)
    .filter((s) => s.trim())
    .map((s) => {
      const t = task("", base);
      t.list = list;
      s = s
        .replace(
          /(?:до |на )?(?:послезавтра|сегодня|завтра|понедельник|вторник|сред[ау]|четверг|пятниц[ауы]|суббот[ау]|воскресенье)/g,
          (m) => {
            if (m.startsWith("до ")) {
              t.deadline = when(m, d);
              t.day = null;
            } else t.day = base = when(m, d);
            return "";
          },
        )
        .replace(/#([\p{L}\d_-]+)/gu, (_, v) => {
          t.tags.push(v);
          return "";
        })
        .replace(/!([1-4])/g, (_, v) => {
          t.priority = +v;
          return "";
        })
        .replace(/(?:на )?(полтора|\d+)\s*(минут[аы]?|мин|час[аов]*)/g, (_, v, u) => {
          t.minutes = v === "полтора" ? 90 : +v * (u.startsWith("ч") ? 60 : 1);
          return "";
        })
        .replace(
          /(?:в |поправка)(одиннадцать|двенадцать|десять|девять|восемь|семь|шесть|пять|четыре|три|два|час|\d{1,2})(?::(\d\d))?(?: (вечера|дня|утра))?|(?:^|\s)(\d{1,2}):(\d\d)/g,
          (_, h, m, p, a, b) => {
            let hour =
              Number(a || h) ||
              " час два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать"
                .split(" ")
                .indexOf(h);
            if (hour < 12 && (p === "вечера" || p === "дня" || raw.includes("вечера, нет"))) hour += 12;
            t.time = String(hour).padStart(2, "0") + ":" + (m || b || "00");
            t.day ??= iso(d);
            return "";
          },
        )
        .trim()
        .replace(/^универ$/, "университет")
        .replace(/\s+/g, " ");
      t.title = s.charAt(0).toUpperCase() + s.slice(1);
      return t;
    });
}
export function isCommand(text: string) {
  return /^(?:(?:добавь|создай|сделай|отметь|запиши|запланируй|поставь|напомни|найди|поищи|поиск|заверши|выполни|удали|перенеси|восстанови|покажи|что|какие|когда|сколько|отмена|отмени|мой план|первое|первую|второе|вторую|третье|третью)(?:[\s,:.!?]|$))|\?$/iu.test(
    text.trim(),
  );
}
export function interpret(input: string, all: Task[], ids: string[], d: D) {
  input = input
    .trim()
    .replace(/^отметь\s+(?:(?:как )?выполненн(?:ой|ым|ую) )?/i, "заверши ")
    .replace(/\s+(?:как )?выполненн(?:ой|ым|ую)$/i, "");
  const s = input.toLowerCase(),
    today = iso(d),
    tomorrow = iso(d.plus({ days: 1 }));
  let shown: string[] = [];
  let changes: Task[] = [],
    reply = "",
    preview = false,
    order = ids;
  if (/до выхода/.test(s)) reply = "Во сколько вы выходите?";
  else if (/отмена|отмени/.test(s)) reply = "Изменения не применены";
  else if (s.includes("всё на завтра")) {
    changes = all.filter((t) => live(t) && !t.fixed).map((t) => ({ ...t, day: tomorrow }));
    preview = true;
  } else if (/удали.*просроч/.test(s)) {
    changes = all.filter((t) => overdue(t, today)).map((t) => ({ ...t, deleted: true }));
    preview = true;
  } else if (
    /^(найди|поищи|поиск|заверши|выполни|удали|перенеси|восстанови)\s+/.test(s) &&
    !/(перв(ое|ую)|втор(ое|ую)|треть(е|ю))/.test(s)
  ) {
    const verb = s.split(" ")[0],
      q = s
        .slice(verb.length)
        .trim()
        .replace(/^задач[уи] /, "")
        .replace(
          / (?:на )?(сегодня|завтра|послезавтра|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)(?: .*)?$/,
          "",
        )
        .replace(/[«»"]/g, "");
    const search = ["найди", "поищи", "поиск"].includes(verb);
    const matches = all.filter(
      (t) =>
        (verb === "восстанови" ? t.deleted : search ? !t.deleted : live(t)) &&
        (t.title + (search ? " " + t.note : "")).toLowerCase().includes(q),
    );
    if (matches.length === 0) reply = "Не нашёл задачу. Уточните название.";
    else if (search || matches.length > 1) {
      order = shown = matches.map((t) => t.id);
      reply = search ? "Найдено · " + shown.length : "Какую из задач вы имеете в виду?";
    } else {
      const t = matches[0];
      order = [t.id];
      if (
        verb === "перенеси" &&
        !/сегодня|завтра|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье/.test(s)
      )
        reply = "На какой день перенести?";
      else
        changes = [
          verb === "перенеси"
            ? { ...t, day: when(s, d) }
            : verb === "удали" || verb === "восстанови"
              ? { ...t, deleted: verb === "удали" }
              : { ...t, done: true },
        ];
    }
  } else if (
    /перв(ое|ую)|втор(ое|ую)|треть(е|ю)/.test(s) &&
    /перен|позже|раньше|на |удали|заверши|выполни/.test(s)
  ) {
    const t = all.find((t) => t.id === ids[s.includes("перв") ? 0 : s.includes("втор") ? 1 : 2]);
    if (!t) reply = "Какую задачу перенести?";
    else if (/заверши|выполни/.test(s)) changes = [{ ...t, done: true }];
    else if (/удали/.test(s)) changes = [{ ...t, deleted: true }];
    else if (/позже|раньше/.test(s)) {
      if (!t.time) reply = "На какое время поставить задачу?";
      else {
        const x = D.fromISO(t.day + "T" + t.time).plus({ hours: s.includes("позже") ? 1 : -1 });
        changes = [{ ...t, day: iso(x), time: x.toFormat("HH:mm") }];
      }
    } else changes = [{ ...t, day: when(s, d) }];
  } else if (/^(покажи|что|какие|мой план)|\?$/.test(s)) {
    const rows = all
      .filter((t) => live(t) && t.day === when(s, d))
      .sort((a, b) => (a.time || "z").localeCompare(b.time || "z"));
    order = shown = rows.map((t) => t.id);
    reply = rows.map((t) => (t.time || "Без времени") + " · " + t.title).join("\n") || "Нет задач";
  } else {
    const title = input
      .replace(/^(?:добавь|создай|сделай|запиши|запланируй|поставь)(?:\s+задач[уи])?[, :]+/iu, "")
      .trim();
    if (isCommand(input) && title === input)
      reply = "Уточните поручение или подключите OpenAI в настройках.";
    else changes = parse(title, d);
    order = changes.map((t) => t.id);
  }
  preview ||= changes.some((t) => t.deleted || t.fixed);
  return { changes, reply, preview, order, shown };
}
export function next(t: Task, now: D) {
  if (t.expanded || !t.repeat || !t.day || t.remaining === 1) return;
  let d = t.repeat === "После выполнения" ? now : D.fromISO(t.day, { zone: now.zoneName! });
  if (t.repeat === "Ежемесячно") {
    d = d.plus({ months: 1 });
    d = d.set({ day: Math.min(t.anchor || D.fromISO(t.day).day, d.daysInMonth || 28) });
  } else if (/^\d+$/.test(t.repeat)) d = d.plus({ days: Math.max(1, +t.repeat) });
  else {
    const days = t.repeat.split(",").map(Number);
    do {
      d = d.plus({ days: 1 });
    } while (days.some((x) => x >= 1 && x <= 7 && Number.isInteger(x)) && !days.includes(d.weekday));
  }
  if (!d.isValid || (t.until && iso(d) > t.until)) return;
  return {
    ...t,
    anchor: t.anchor || D.fromISO(t.day).day,
    comments: [],
    file: "",
    exception: false,
    expanded: false,
    id: crypto.randomUUID(),
    series: t.series || t.id,
    day: iso(d),
    remaining: Math.max(0, t.remaining - 1),
    done: false,
    completed: "",
    version: 0,
    check: t.check.map((c) => ({ ...c, done: false })),
  };
}
export type Work = {
  sleep?: string;
  breaks?: string;
  weekends?: string;
  commute?: number;
  prefer?: number;
};
export function plan(all: Task[], day: string, start = 540, end = 1080, gap = 0, work: Work = {}) {
  const off = work.weekends?.includes(String(D.fromISO(day).weekday));
  const free = Array.from({ length: 1440 }, (_, i) => !off && i >= start && i < end);
  for (const v of [work.sleep, work.breaks]) {
    for (const interval of (v || "").split(",")) {
      const [from, to] = interval
        .trim()
        .split("-")
        .map((h) => D.fromFormat(h, "HH:mm"));
      if (!from?.isValid || !to?.isValid) continue;
      const a = from.hour * 60 + from.minute,
        b = to.hour * 60 + to.minute;
      if (a > b) {
        free.fill(false, a);
        free.fill(false, 0, b);
      } else free.fill(false, a, b);
    }
  }
  const buffer = Math.max(0, gap) + (work.commute || 0);
  const previous = iso(D.fromISO(day).minus({ days: 1 }));
  const following = iso(D.fromISO(day).plus({ days: 1 }));
  for (const t of all.filter(
    (t) => live(t) && (t.day === day || t.day === previous || t.day === following),
  )) {
    if (!t.time) {
      if (t.fixed && t.day === day) free.fill(false);
      continue;
    }
    const [h, m] = t.time.split(":").map(Number),
      a = h * 60 + m + (t.day === previous ? -1440 : t.day === following ? 1440 : 0);
    free.fill(false, Math.max(0, a - buffer), Math.max(0, a + (t.minutes || 30) + buffer));
  }
  const changes: Task[] = [],
    miss: string[] = [];
  const order = free
    .map((_, i) => i)
    .sort((a, b) => Math.abs(a - (work.prefer ?? start)) - Math.abs(b - (work.prefer ?? start)));
  for (const t of all
    .filter((t) => live(t) && !t.fixed && !t.time && (!t.day || t.day === day))
    .sort((a, b) => (a.deadline || "z").localeCompare(b.deadline || "z") || a.priority - b.priority)) {
    const len = t.minutes || 30;
    const candidate = free.slice(),
      parts: Task[] = [];
    let remaining = len;
    while (remaining > 0) {
      const min = t.split ? Math.min(15, remaining) : remaining;
      const i = order.find(
        (i) =>
          candidate[i] && i + min <= Math.min(end, 1440) && candidate.slice(i, i + min).every(Boolean),
      );
      if (i === undefined) break;
      let size = min;
      while (size < remaining && candidate[i + size]) size++;
      candidate.fill(false, Math.max(0, i - gap), i + size + gap);
      parts.push({
        ...t,
        ...(parts.length
          ? {
              id: crypto.randomUUID(),
              version: 0,
              parent: t.id,
              repeat: "",
              title: t.title + " · часть " + (parts.length + 1),
            }
          : {}),
        day,
        time: String(Math.floor(i / 60)).padStart(2, "0") + ":" + String(i % 60).padStart(2, "0"),
        minutes: size,
      });
      remaining -= size;
    }
    if (remaining) {
      miss.push(
        t.title +
          " · нужно " +
          len +
          " мин, свободно " +
          free.filter(Boolean).length +
          " мин" +
          (off ? " · выходной" : t.split ? "" : " · нужен непрерывный блок"),
      );
      continue;
    }
    changes.push(...parts);
    free.splice(0, free.length, ...candidate);
  }
  return { changes, miss, available: free.filter(Boolean).length };
}

// Project at most a bounded window. Only an explicit expansion persists rows.
export function instances(root: Task, now: D, through: string, limit = 120) {
  const result: Task[] = [];
  if (!live(root) || root.repeat === "После выполнения" || !root.day || root.day >= through)
    return result;
  let current = root;
  for (let i = 0; i < limit; i++) {
    const following = next(current, now);
    if (!following || following.day > through) break;
    result.push(following);
    current = following;
  }
  return result;
}

export function filterTask(t: Task, query: string) {
  const text = [t.title, t.note, ...t.tags, t.list].join(" ").toLowerCase();
  return query
    .split("|")
    .some((or) => or.split("&").every((q) => text.includes(q.trim().toLowerCase())));
}
export function widgetRows(
  tasks: Task[],
  owner: string,
  today: string,
  w: { type: string; list?: string; filter?: string },
) {
  return tasks
    .filter(
      (t) =>
        t.owner === owner &&
        !t.deleted &&
        !t.archive &&
        (!w.list || t.list === w.list) &&
        (!w.filter || filterTask(t, w.filter)) &&
        (t.day === today || (w.type === "Расписание" && t.day && t.day < today && !t.done)),
    )
    .sort((a, b) => (a.day + (a.time || "z")).localeCompare(b.day + (b.time || "z")));
}
