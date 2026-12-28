import { db } from "../lib/store";
import { readFileSync, writeFileSync } from "node:fs";
const tables = [
  "user",
  "session",
  "task",
  "actionLog",
  "outbox",
  "device",
  "membership",
  "attachment",
  "planSnapshot",
  "delivery",
] as const;
const [mode, file] = process.argv.slice(2);
if (!file || !process.env.DATABASE_URL) throw Error("Укажите DATABASE_URL и файл");
if (mode === "backup") {
  const data = await db.$transaction(
    async (tx) => {
      const rows: Record<string, unknown> = {};
      for (const t of tables) {
        const values = await (tx[t] as any).findMany();
        rows[t] =
          t === "attachment"
            ? values.map((v: { content: Uint8Array }) => ({
                ...v,
                content: Buffer.from(v.content).toString("base64"),
              }))
            : values;
      }
      return rows;
    },
    { isolationLevel: "RepeatableRead", timeout: 60000 },
  );
  writeFileSync(file, JSON.stringify(data), { flag: "wx", mode: 0o600 });
} else if (mode === "restore") {
  const data = JSON.parse(readFileSync(file, "utf8"));
  await db.$transaction(
    async (tx) => {
      for (const t of tables) {
        const table = tx[t] as any;
        if (await table.count()) throw Error("Восстановление допускается только в пустую БД");
        data[t] ??= [];
        if (t === "attachment") for (const v of data[t]) v.content = Buffer.from(v.content, "base64");
        await table.createMany({ data: data[t] });
        if ((await table.count()) !== data[t].length) throw Error("Ошибка проверки " + t);
      }
    },
    { timeout: 60000 },
  );
  console.log("Восстановлены и сверены количества строк в 10 таблицах");
} else throw Error("backup или restore");
await db.$disconnect();
