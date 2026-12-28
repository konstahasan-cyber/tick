import { DateTime as D } from "luxon";
import { iso, live, Task } from "./domain";
import { stats } from "./metrics";
export function notices(p: any, tasks: Task[], owner: string, now: D) {
  const day = iso(now),
    clock = now.toFormat("HH:mm"),
    output: { key: string; title: string }[] = [];
  for (const [i, h] of (p.habits || []).entries()) {
    if (
      h.remind === clock &&
      !h.paused &&
      h.days.includes(String(now.weekday)) &&
      !h.skip.includes(day) &&
      (h.entries[day] || 0) < h.goal
    )
      output.push({
        key: "habit-" + i,
        title: h.name + " · " + (h.entries[day] || 0) + " из " + h.goal,
      });
  }
  const b = p.brief;
  if (!b) return output;
  const today = stats(tasks, p.history || [], day, day, owner),
    week = stats(tasks, p.history || [], iso(now.startOf("week")), day, owner);
  const left = today.rows.filter(live);
  const minutes = left.reduce((n, t) => n + (t.minutes || 30), 0);
  const hours = (p.work?.end ?? 1080) - (p.work?.start ?? 540);
  const choices = [
    { key: "morning", time: "08:00", title: "Утренний план · осталось " + left.length + " дел" },
    {
      key: "load",
      time: "08:15",
      title:
        "План на " +
        minutes +
        " мин при рабочем дне " +
        hours +
        " мин. Пересмотрите задачи без времени.",
      skip: minutes <= hours,
    },
    {
      key: "evening",
      time: "20:00",
      title: "Итоги дня · выполнено " + today.done + " из " + today.rows.length,
    },
    {
      key: "weekly",
      time: "20:30",
      title:
        "Неделя · выполнено " +
        week.done +
        " из " +
        week.rows.length +
        ", переносов " +
        week.moved +
        ". " +
        (week.moved
          ? "Оставьте один свободный блок на следующей неделе."
          : "Проверьте план понедельника."),
      skip: now.weekday !== 7,
    },
  ];
  return output.concat(
    choices
      .filter((x) => b[x.key] && !x.skip)
      .slice(0, b.limit ?? 2)
      .filter((x) => x.time === clock),
  );
}
