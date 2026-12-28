import type { Task } from "./domain";
export function stats(
  tasks: Task[],
  history: { day: string; id: string; to: string }[],
  from: string,
  to: string,
  owner: string,
  snapshots: {
    task: string;
    day: Date | string | null;
    minutes: number | null;
    deleted: boolean;
    version: number;
  }[] = [],
) {
  const range = (d: string | null) => d && d >= from && d <= to;
  const rows = tasks.filter((t) => !t.deleted && t.owner === owner && range(t.day));
  const moves = history.filter((v) => range(v.day));
  const previous = new Set(moves.map((v) => v.day + ":" + v.id));
  const first = new Map<string, (typeof snapshots)[number]>();
  for (const item of snapshots) {
    const day = item.day instanceof Date ? item.day.toISOString().slice(0, 10) : item.day?.slice(0, 10);
    if (!day || item.deleted || !range(day)) continue;
    const key = day + ":" + item.task;
    previous.add(key);
    if ((first.get(key)?.version ?? Infinity) > item.version) first.set(key, item);
  }
  for (const t of rows) previous.delete(t.day + ":" + t.id);
  return {
    rows,
    originalMinutes: Array.from(first.values()).reduce((n, r) => n + (r.minutes || 0), 0),
    moved: moves.length,
    historical: rows.length + previous.size,
    done: rows.filter((t) => t.done).length,
  };
}

import { DateTime } from "luxon";
type HabitHistory = {
  start: string;
  days: string;
  entries: Record<string, number>;
  skip: string[];
  goal: number;
  pauseStart?: string;
  pauses?: [string, string][];
};
export function habitSeries(h: HabitHistory, today: string) {
  let streak = 0,
    best = 0;
  const skipped = new Set(h.skip);
  const dates = Object.keys(h.entries)
    .filter((k) => h.entries[k] >= h.goal && k >= h.start && k <= today)
    .sort();
  const scheduled = (day: string) =>
    h.days.includes(String(DateTime.fromISO(day, { zone: "utc" }).weekday)) &&
    !skipped.has(day) &&
    !(h.pauseStart && day >= h.pauseStart) &&
    !h.pauses?.some(([a, b]) => day >= a && day < b);
  let prev = "";
  for (const day of [...dates, today]) {
    if (day === prev || (day !== today && !scheduled(day))) continue;
    if (prev) {
      let d = DateTime.fromISO(prev, { zone: "utc" }).plus({ days: 1 });
      while (d.isValid && d.toISODate()! < day) {
        if (scheduled(d.toISODate()!)) {
          streak = 0;
          break;
        }
        d = d.plus({ days: 1 });
      }
    }
    if (scheduled(day) && h.entries[day] >= h.goal) best = Math.max(best, ++streak);
    prev = day;
  }
  return { streak, best };
}
