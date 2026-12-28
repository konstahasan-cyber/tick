import { task, iso, local, interpret, schema, instances, plan, next, lists } from "../lib/domain";
const key = "dayline.local.v1",
  uid = () => crypto.randomUUID(),
  copy = structuredClone;
function seed(examples = true) {
  const now = local(),
    day = iso(now),
    tomorrow = iso(now.plus({ days: 1 }));
  const data = {
    owner: "local",
    name: "Локальная версия",
    revision: 0,
    settings: {},
    devices: [],
    members: [],
    access: [],
    logs: [],
    snapshots: [],
    attachments: [],
    tasks: [],
    profile: { lists, habits: [] },
  };
  if (!examples) return data;
  const items = [
    ["Ответить на письмо", 2, null, iso(now.minus({ days: 1 }))],
    ["Университет", 1, "10:00"],
    ["Обсудить проект", 2, "14:30"],
    ["Зал", 1, "18:00"],
    ["Позвонить Вере", 1, "20:00"],
    ["Купить хлеб", 3],
    ["Забрать заказ", 1],
    ["Проверить билеты", 0],
    ["Разобрать почту", 2],
    ["Полить цветы", 1],
    ["Записаться к врачу", 1, null, tomorrow],
    ["Подготовить презентацию", 2, "12:00", tomorrow],
    ["Выбрать подарок", 1, null, iso(now.plus({ days: 3 }))],
    ["Посмотреть новый фильм", 1, null, null],
  ];
  data.tasks = items.map(([title, n, time = null, date = day], i) => ({
    ...task(title, date),
    owner: "local",
    version: 1,
    time,
    list: lists[n],
    rank: i,
    done: i === 8 || i === 9,
    priority: i === 2 ? 1 : 4,
    minutes: i === 3 ? 90 : null,
    favorite: i === 1,
    section: i === 2 ? "В процессе" : "К работе",
    check:
      i === 2
        ? [
            { text: "Собрать вопросы", done: true },
            { text: "Отправить материалы", done: false },
          ]
        : [],
  }));
  data.profile.habits = ["Чтение", "Прогулка"].map((name, i) => ({
    name,
    unit: "мин",
    goal: i ? 30 : 15,
    entries: { [day]: i ? 10 : 15 },
    days: "1234567",
    start: day,
    skip: [],
  }));
  return data;
}
let state,
  memory = false,
  proposal,
  last;
function write(s) {
  if (!memory)
    try {
      localStorage.setItem(key, JSON.stringify(s));
    } catch {
      throw Error("Недостаточно места в браузере. Удалите вложение или экспортируйте данные.");
    }
  state = s;
}
try {
  state = JSON.parse(localStorage.getItem(key));
  if (!state) write(seed());
} catch {
  memory = true;
  state = seed();
  state.name = "Без сохранения";
  alert("Браузер запретил локальное хранение. Изменения сохранятся только до закрытия страницы.");
}
export async function sync() {
  return copy(state);
}
export const cached = sync,
  offline = sync,
  clear = sync,
  resolveConflict = sync,
  streamChat = sync;
export async function api(path, b) {
  if (path === "reset" || path === "empty") {
    if (
      confirm(
        "Заменить все локальные данные " +
          (path === "reset" ? "задачами из примера?" : "пустым планом?"),
      )
    ) {
      write(seed(path === "reset"));
      location.reload();
    }
    return {};
  }
  const s = copy(state),
    p = s.profile,
    now = local(p.zone),
    parts = path.split("/"),
    id = parts[1];
  let changes = [],
    reply = "",
    review = false,
    undo = false,
    chat = null;
  if (path === "profile") Object.assign(p, b.patch);
  else if (path === "project") {
    p.lists.push(b.list);
    changes = b.changes;
  } else if (path.startsWith("attachments/")) {
    if (parts[2] === "delete") s.attachments = s.attachments.filter((a) => a.id !== id);
    else {
      if (b.size > 1000000) throw Error("Для локальной версии выберите файл до 1 МБ");
      const url = await new Promise((ok, no) => {
        const reader = new FileReader();
        reader.onload = () => ok(reader.result);
        reader.onerror = no;
        reader.readAsDataURL(new Blob([b], { type: "application/octet-stream" }));
      });
      s.attachments.push({
        id: uid(),
        name: new URLSearchParams(id.split("?")[1]).get("name"),
        task: id.split("?")[0],
        url,
      });
    }
  } else if (path === "assistant/messages") {
    const r = interpret(b.text, s.tasks, p.order || [], now);
    changes = r.changes;
    reply = r.reply;
    review = r.preview;
    chat = {
      text: b.text,
      reply,
      ids: changes.length ? changes.map((t) => t.id) : r.shown || [],
      order: r.order,
    };
  } else if (path === "plans") {
    const w = p.work || {},
      r = plan(
        s.tasks,
        b.day,
        Math.max(w.start ?? 540, b.day === iso(now) ? now.hour * 60 + now.minute + 1 : 0),
        w.end,
        w.gap,
        w,
      );
    changes = r.changes;
    review = true;
    reply =
      r.miss.join("\n") || (!changes.length ? "Нет задач для распределения" : "Проверьте расписание");
  } else if (path === "occurrences") {
    const root = s.tasks.find((t) => t.id === b.id),
      rows = instances(root, now, b.day);
    changes = [
      { ...root, expanded: true },
      ...rows.map((t, i) => ({ ...t, expanded: i < rows.length - 1 })),
    ];
  } else if (path === "tasks/batch") {
    changes = copy(b.changes);
    const edit = changes[0],
      old = s.tasks.find((t) => t.id === edit?.id);
    if (b.scope === "one" && old?.repeat) {
      const n = next(old, now);
      edit.repeat = "";
      edit.series = old.series || old.id;
      if (n) changes.push(n);
    } else if (b.scope && old?.repeat) {
      review = b.scope === "all";
      const fields = [
        "title",
        "note",
        "time",
        "minutes",
        "priority",
        "tags",
        "repeat",
        "list",
        "reminders",
      ].filter((k) => JSON.stringify(old[k]) !== JSON.stringify(edit[k]));
      for (const t of s.tasks)
        if (
          t.id !== old.id &&
          !t.done &&
          !t.deleted &&
          t.repeat &&
          (t.series || t.id) === (old.series || old.id) &&
          (review || t.day >= old.day)
        )
          changes.push({ ...t, ...Object.fromEntries(fields.map((k) => [k, edit[k]])) });
    }
  } else if (parts[0] === "actions") {
    if (parts[2] === "cancel") {
      proposal = null;
      return {};
    }
    if (parts[2] === "undo") {
      if (last?.id !== id) throw Error("Действие уже изменилось");
      changes = copy(last.before);
      undo = true;
      reply = "Действие отменено";
    } else {
      if (proposal?.id !== id || proposal.rev !== s.revision)
        throw Error("Составьте предложение заново");
      changes = proposal.changes;
      chat = proposal.chat;
      proposal = null;
    }
  } else throw Error("Эта функция доступна в серверной версии");
  if (
    parts[0] !== "actions" &&
    changes.length &&
    (review || changes.some((t) => t.deleted) || changes.filter((t) => t.version).length > 1)
  ) {
    proposal = { id: uid(), changes, chat, rev: s.revision };
    return { proposal: proposal.id, changes, reply };
  }
  if (chat) {
    const { order, ...message } = chat;
    p.order = order;
    p.messages = [...(p.messages || []), message].slice(-60);
  }
  const before = [],
    saved = [];
  for (const raw of changes) {
    const result = schema.safeParse(raw);
    if (!result.success) throw Error("Проверьте название, дату, время и длительность задачи");
    const t = result.data,
      index = s.tasks.findIndex((x) => x.id === t.id),
      old = s.tasks[index];
    if (!undo && t.version !== (old?.version || 0)) throw Error("Задача изменилась. Откройте её снова.");
    if (!undo && t.done && !old?.done) {
      t.completed = now.toISO();
      const n = next(t, now);
      if (n) {
        changes.push(n);
        t.expanded = true;
      }
    }
    if (!t.done) t.completed = "";
    if (old?.day && old.day !== t.day) (p.history ??= []).push({ day: old.day, id: t.id, to: t.day });
    before.push(old || { ...t, deleted: true });
    t.owner = s.owner;
    t.version = (old?.version || 0) + 1;
    if (index < 0) s.tasks.push(t);
    else s.tasks[index] = t;
    if (old && !s.snapshots.some((v) => v.task === t.id)) s.snapshots.push({ ...old, task: t.id });
    s.snapshots.push({
      task: t.id,
      version: t.version,
      day: t.day,
      deleted: t.deleted,
      minutes: t.minutes,
    });
    saved.push(t);
  }
  for (const t of saved) {
    let parent = t.parent;
    const seen = new Set([t.id]);
    while (parent) {
      if (seen.has(parent)) throw Error("Подзадача не может ссылаться на себя");
      seen.add(parent);
      parent = s.tasks.find((a) => a.id === parent)?.parent;
    }
  }
  const action = uid();
  if (saved.length)
    s.logs = [
      {
        id: action,
        actor: "Я",
        source: undo ? "Отмена" : chat ? "Ассистент" : "Dayline",
        date: now.toISO(),
        changes: saved.map((t) => ({ title: t.title })),
      },
      ...s.logs,
    ].slice(0, 80);
  s.revision++;
  write(s);
  if (saved.length) last = undo ? null : { id: action, before };
  return { action: saved.length || reply ? action : null, changes: saved, reply };
}
