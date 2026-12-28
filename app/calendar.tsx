import { useEffect, useRef, useState } from "react";
import { DateTime as D } from "luxon";
import { ChevronLeft, ChevronRight, Plus, CalendarDays } from "lucide-react";
import { type Task, live, task, iso, instances } from "../lib/domain";

const views = ["День", "3 дня", "Неделя", "2 недели", "Месяц", "Год", "Повестка"];
const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const color = ["#dd5e35", "#458a74", "#557ed3", "#a16abc", "#bf8041"];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clock = (n: number) =>
  String(Math.floor(n / 60) % 24).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
type Entry = { t: Task; root?: Task; due: boolean };
function lanes(items: Entry[]) {
  const result: { item: Entry; start: number; end: number; lane: number; count: number }[] = [];
  let occupied: number[] = [],
    group = 0;
  for (const item of items) {
    const start = minutes(item.t.time!),
      end = Math.min(1440, start + Math.max(30, item.t.minutes || 30));
    if (occupied.every((e) => e <= start)) {
      occupied = [];
      group = result.length;
    }
    let lane = occupied.findIndex((e) => e <= start);
    if (lane < 0) lane = occupied.length;
    occupied[lane] = end;
    result.push({ item, start, end, lane, count: occupied.length });
    for (let i = group; i < result.length; i++) result[i].count = occupied.length;
  }
  return result;
}
export function Calendar({ s, day, date, all, editor, row, save, run, now, projects }: any) {
  const [view, change] = useState(() => {
    const saved = localStorage.getItem("calendar:" + s.owner);
    return saved && views.includes(saved) ? saved : innerWidth < 760 ? "Повестка" : "Месяц";
  });
  const [filter, choose] = useState("");
  const [current, setCurrent] = useState(now as D);
  useEffect(() => {
    const timer = setInterval(() => setCurrent(D.now().setZone(now.zoneName)), 30000);
    return () => clearInterval(timer);
  }, [now.zoneName]);
  const d = D.fromISO(day, { zone: now.zoneName }).setLocale("ru"),
    today = iso(current);
  const month = view === "Месяц",
    year = view === "Год",
    agenda = view === "Повестка",
    grid = month || view === "2 недели";
  const count = month
    ? Math.ceil((d.startOf("month").weekday - 1 + d.daysInMonth!) / 7) * 7
    : view === "День"
      ? 1
      : view === "3 дня"
        ? 3
        : view === "2 недели"
          ? 14
          : 7;
  const start = year
    ? d.startOf("year")
    : month
      ? d.startOf("month").startOf("week")
      : view === "Неделя" || grid
        ? d.startOf("week")
        : d;
  const end = year ? start.endOf("year") : start.plus({ days: count - 1 });
  const days = range(count).map((i) => start.plus({ days: i }));
  const book = new Map<string, Entry[]>();
  function index(t: Task, root?: Task) {
    for (const stamp of new Set([t.day, t.deadline])) {
      if (!stamp || stamp < iso(start) || stamp > iso(end)) continue;
      const list = book.get(stamp) || [];
      list.push({ t, root, due: stamp !== t.day });
      book.set(stamp, list);
    }
  }
  for (const t of all as Task[]) {
    if (!live(t) || (filter && filter !== t.list)) continue;
    index(t);
    if (t.repeat && t.owner === s.owner) for (const n of instances(t, now, iso(end))) index(n, t);
  }
  for (const list of book.values()) list.sort((a, b) => (a.t.time || "").localeCompare(b.t.time || ""));
  const scroller = useRef<HTMLDivElement>(null);
  const isHours = !grid && !year && !agenda;
  useEffect(() => {
    if (!scroller.current) return;
    if (grid) {
      const selected = scroller.current.querySelector<HTMLElement>(".chosenDay");
      if (selected)
        scroller.current.scrollTop = Math.max(
          0,
          selected.offsetTop + selected.offsetHeight - scroller.current.clientHeight,
        );
      return;
    }
    if (!isHours) return;
    const early = Math.min(
      480,
      ...Array.from(book.values())
        .flat()
        .filter((e) => !e.due && e.t.time)
        .map((e) => minutes(e.t.time!)),
    );
    scroller.current.scrollTop = Math.max(0, early - 45);
  }, [view, day, filter]);
  function mode(v: string) {
    change(v);
    try {
      localStorage.setItem("calendar:" + s.owner, v);
    } catch {}
  }
  function open(x: D, v = "День") {
    date(iso(x));
    mode(v);
  }
  function move(n: number) {
    date(iso(d.plus(year ? { years: n } : month ? { months: n } : { days: count * n })));
  }
  function create(x: D, time: string | null = null) {
    editor({ ...task("", iso(x)), time, minutes: time ? 30 : null, list: filter || "Входящие" });
  }
  async function edit({ t, root }: Entry) {
    if (!root) return editor(t);
    if (!confirm("Создать повторы до " + t.day + " включительно и открыть выбранный?")) return;
    const r = await run("occurrences", { id: root.id, version: root.version, day: t.day });
    if (r?.action) editor(r.changes.at(-1));
  }
  function drop(e: React.DragEvent, x: D, time?: string) {
    e.preventDefault();
    e.stopPropagation();
    const resize = e.dataTransfer.getData("application/x-dayline-end");
    const id = resize || e.dataTransfer.getData("text/plain");
    const t = (all as Task[]).find((t) => t.id === id);
    if (!t) return;
    if (resize) {
      if (time && t.time && iso(x) === t.day && time > t.time)
        save({ ...t, minutes: minutes(time) - minutes(t.time) });
      return;
    }
    save({ ...t, day: iso(x), time: time || t.time });
  }
  function event(item: Entry, block = false) {
    const { t, root, due } = item;
    const label =
      (root ? "↻ " : "") +
      (due
        ? "Срок · "
        : t.time
          ? t.time + (block && t.minutes ? "–" + clock(minutes(t.time) + t.minutes) : "") + " "
          : "") +
      t.title;
    return (
      <button
        key={t.id}
        type="button"
        title={label}
        className={"calEvent" + (block ? " block" : "")}
        style={
          {
            "--ink":
              due || t.priority === 1 ? color[0] : color[Math.max(0, projects.indexOf(t.list)) % 5],
          } as React.CSSProperties
        }
        draggable={!root && !due}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
        onClick={() => edit(item)}
      >
        <span>{label}</span>
      </button>
    );
  }
  const title = year
    ? d.toFormat("yyyy")
    : month
      ? d.toFormat("LLLL yyyy")
      : count === 1
        ? d.toFormat("d MMMM yyyy")
        : start.toFormat(
            start.year !== end.year ? "d MMM yyyy" : start.month === end.month ? "d" : "d MMM",
          ) +
          " – " +
          end.toFormat("d MMM yyyy");
  return (
    <div className="cal">
      <div className="calTools">
        <button type="button" aria-label="Назад" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
        <strong>{title}</strong>
        <button type="button" aria-label="Вперёд" onClick={() => move(1)}>
          <ChevronRight />
        </button>
        <button type="button" className="calToday" onClick={() => date(today)}>
          Сегодня
        </button>
        <select aria-label="Список календаря" value={filter} onChange={(e) => choose(e.target.value)}>
          <option value="">Все списки</option>
          {projects.map((v: string) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      <div className="calTabs">
        {views.map((v) => (
          <button type="button" key={v} aria-pressed={v === view} onClick={() => mode(v)}>
            {v}
          </button>
        ))}
      </div>
      <div key={view + day} className="calPane" ref={scroller}>
        {year ? (
          <div className="calYear">
            {range(12).map((i) => {
              const m = start.plus({ months: i }),
                first = m.startOf("week");
              return (
                <button key={i} type="button" onClick={() => open(m, "Месяц")}>
                  <strong>{m.toFormat("LLLL")}</strong>
                  <span>
                    {weekdays.map((w) => (
                      <small key={w}>{w}</small>
                    ))}
                    {range(42).map((j) => {
                      const x = first.plus({ days: j }),
                        v = iso(x);
                      return (
                        <span key={j} className={v === today ? "calNow" : book.has(v) ? "calBusy" : ""}>
                          {x.month === m.month ? x.day : ""}
                        </span>
                      );
                    })}
                  </span>
                </button>
              );
            })}
          </div>
        ) : grid ? (
          <div className={month ? "calMonth" : "calMonth fortnight"}>
            {weekdays.map((w) => (
              <b key={w}>{w}</b>
            ))}
            {days.map((x) => {
              const v = iso(x),
                items = book.get(v) || [],
                limit = month ? (items.length > 3 ? 2 : 3) : 7;
              return (
                <div
                  key={v}
                  className={
                    "calCell " +
                    (month && x.month !== d.month ? "mutedDay " : "") +
                    (v === day ? "chosenDay" : "")
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => drop(e, x)}
                >
                  <div>
                    <button
                      type="button"
                      aria-label={x.toFormat("d MMMM")}
                      className={v === today ? "calNow" : ""}
                      onClick={() => open(x)}
                    >
                      {x.day}
                    </button>
                    <button type="button" title="Добавить задачу" onClick={() => create(x)}>
                      <Plus />
                    </button>
                  </div>
                  {items.slice(0, limit).map((it) => event(it))}
                  {items.length > limit && (
                    <button className="calMore" type="button" onClick={() => open(x)}>
                      Ещё {items.length - limit}
                    </button>
                  )}
                  <button type="button" className="tinyCount" onClick={() => open(x)}>
                    {items.length || ""}
                  </button>
                </div>
              );
            })}
          </div>
        ) : agenda ? (
          days.map((x) => {
            const v = iso(x),
              items = book.get(v) || [];
            return (
              <div
                key={v}
                className="calAgenda"
                onDrop={(e) => drop(e, x)}
                onDragOver={(e) => e.preventDefault()}
              >
                <div>
                  <button type="button" onClick={() => open(x)} className={v === today ? "orange" : ""}>
                    {x.toFormat("ccc, d MMMM")}
                  </button>
                  <button title="Добавить задачу" type="button" onClick={() => create(x)}>
                    <Plus />
                  </button>
                </div>
                {items.length ? (
                  items.map((it) => (it.root || it.due ? event(it) : row(it.t)))
                ) : (
                  <small>Нет задач</small>
                )}
              </div>
            );
          })
        ) : (
          <div
            className="calHours"
            style={{ gridTemplateColumns: "52px repeat(" + count + ",minmax(105px,1fr))" }}
          >
            <div className="calHead">
              <CalendarDays />
            </div>
            {days.map((x) => (
              <div
                key={iso(x)}
                className="calHead"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => drop(e, x)}
              >
                <button
                  type="button"
                  onClick={() => open(x)}
                  className={iso(x) === today ? "active" : ""}
                >
                  {x.toFormat("ccc d")}
                </button>
                {(book.get(iso(x)) || []).filter((it) => !it.t.time || it.due).map((it) => event(it))}
              </div>
            ))}
            <div className="calScale">
              {range(24).map((h) => (
                <span key={h}>{clock(h * 60)}</span>
              ))}
            </div>
            {days.map((x) => (
              <div className="calTrack" key={iso(x)}>
                {range(24).map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-label={x.toFormat("d MMMM") + " " + clock(60 * h)}
                    onClick={() => create(x, clock(60 * h))}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => drop(e, x, clock(60 * h))}
                  />
                ))}
                {lanes((book.get(iso(x)) || []).filter((it) => it.t.time && !it.due)).map(
                  ({ item, lane, count: cols, start, end }) => (
                    <div
                      className="calSlot"
                      key={item.t.id}
                      style={{
                        top: start,
                        height: end - start,
                        left: (lane * 100) / cols + "%",
                        width: 100 / cols + "%",
                      }}
                    >
                      {event(item, true)}
                      {!item.root && (
                        <button
                          className="calEdge"
                          type="button"
                          draggable
                          onDragStart={(e) =>
                            e.dataTransfer.setData("application/x-dayline-end", item.t.id)
                          }
                          onClick={() => edit(item)}
                          title="Изменить время окончания"
                        />
                      )}
                    </div>
                  ),
                )}
                {iso(x) === today && (
                  <i className="calLine" style={{ top: current.hour * 60 + current.minute }} />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="calPlan" onClick={() => run("plans", { day })}>
        Составить план
      </button>
    </div>
  );
}
