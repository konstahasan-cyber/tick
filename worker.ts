import { google } from "./lib/google";
import { db, json } from "./lib/store";
import { notices } from "./lib/brief";
import { iso, local, live } from "./lib/domain";
import { notify } from "./lib/services";
export async function scheduleNotices() {
  const users = await db.user.findMany();
  for (const u of users) {
    const p = json(u.profile);
    if (!p.brief && !p.habits?.length) continue;
    const now = local(p.zone),
      owner = u.id;
    const tasks = (await db.task.findMany({ where: { owner, deleted: false } })).map((row) =>
      json(row.data),
    );
    for (const n of notices(p, tasks, owner, now)) {
      const id = owner + ":notice:" + iso(now) + ":" + n.key;
      await db.outbox.upsert({
        where: { id },
        create: { id, owner, due: new Date(), payload: { notice: n.key } },
        update: {},
      });
    }
  }
}
export async function poll() {
  const now = new Date();
  const jobs = await db.outbox.findMany({
    where: { status: "pending", due: { lte: now } },
    take: 25,
    orderBy: { due: "asc" },
  });
  for (const job of jobs) {
    const claimed = await db.outbox.updateMany({
      where: { id: job.id, status: "pending", due: job.due },
      data: { due: new Date(Date.now() + 180000), tries: { increment: 1 } },
    });
    if (!claimed.count) continue;
    const { id, version, notice } = json(job.payload);
    try {
      const u = await db.user.findUniqueOrThrow({ where: { id: job.owner } }),
        p = json(u.profile);
      const [a, b] = String(p.quiet || "")
          .split("-")
          .map(Number),
        hour = local(p.zone).hour;
      const row = notice ? null : await db.task.findUnique({ where: { id } });
      const current = local(p.zone);
      const message = notice
        ? notices(
            p,
            (await db.task.findMany({ where: { owner: u.id } })).map((t) => json(t.data)),
            u.id,
            current,
          ).find((n) => n.key === notice)
        : null;
      if (
        (!message && (!row || row.version !== version || !live(json(row.data)))) ||
        (a > b ? hour >= a || hour < b : hour >= a && hour < b)
      ) {
        await db.outbox.updateMany({ where: { id: job.id }, data: { status: "skipped" } });
        continue;
      }
      await notify(
        job.owner,
        p.private ? "Dayline · напоминание" : message?.title || row!.title,
        id || "",
        p.channels?.[notice?.startsWith("habit-") ? "habit" : notice ? "brief" : "task"] ||
          p.channel ||
          "Push",
        job.id,
        version,
      );
      await db.outbox.updateMany({ where: { id: job.id }, data: { status: "accepted" } });
    } catch {
      await db.outbox.updateMany({
        where: { id: job.id },
        data: {
          status: job.tries >= 4 ? "failed" : "pending",
          due: new Date(Date.now() + 30000 * 2 ** job.tries),
        },
      });
    }
  }
}
export async function syncCalendars() {
  const accounts = await db.device.findMany({ where: { kind: "google" } });
  for (const account of accounts) {
    for (const calendar of Object.values(json(account.data).calendars || {})) {
      try {
        await google(account.owner, { calendar });
      } catch {
        console.error("Синхронизация Google приостановлена. Проверьте доступ и версии событий.");
      }
    }
  }
}
if (process.argv[1]?.endsWith("worker.ts")) {
  let syncing = false;
  const calendars = async () => {
    if (syncing) return;
    syncing = true;
    try {
      await syncCalendars();
    } catch {
      console.error("Ошибка фоновой синхронизации");
    } finally {
      syncing = false;
    }
  };
  setInterval(calendars, 300000);
  let minute = -1;
  const tick = async () => {
    try {
      const current = Math.floor(Date.now() / 60000);
      if (minute !== current) {
        await db.session.deleteMany({ where: { expires: { lt: new Date() } } });
        await db.device.deleteMany({ where: { expires: { lt: new Date() } } });
        await db.requestLimit.deleteMany({ where: { expires: { lt: new Date() } } });
        await scheduleNotices();
        minute = current;
      }
      await poll();
    } catch {
      console.error("Ошибка очереди");
    }
    setTimeout(tick, 10000);
  };
  tick();
}
