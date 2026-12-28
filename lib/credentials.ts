import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db, fail, json } from "./store";

const ready = () => /^[a-f0-9]{64}$/i.test(process.env.TOKEN_KEY || "");
const idFor = (owner: string) => "openai:" + owner;
export async function credentials(owner: string, reveal = false) {
  const saved = await db.device.findFirst({ where: { id: idFor(owner), owner, kind: "openai" } });
  if (!saved) return { canStore: ready(), personal: false };
  const data = json(saved.data);
  const flags = { canStore: ready(), personal: true, ai: true, limit: Number(data.limit) };
  if (!reveal) return flags;
  if (!ready()) fail(503, "Восстановите TOKEN_KEY на сервере");
  const buf = Buffer.from(data.secret, "base64");
  const d = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(process.env.TOKEN_KEY!, "hex"),
    buf.subarray(0, 12),
  );
  d.setAAD(Buffer.from(saved.id));
  d.setAuthTag(buf.subarray(-16));
  return { ...flags, apiKey: Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]).toString() };
}
export async function configure(tx: Prisma.TransactionClient, owner: string, body: unknown) {
  const id = idFor(owner);
  const input = z
    .union([
      z.strictObject({ remove: z.literal(true) }),
      z.strictObject({ limit: z.number().int().min(0).max(100000) }),
      z.strictObject({
        apiKey: z
          .string()
          .trim()
          .regex(/^sk-[\w-]{16,500}$/),
        limit: z.number().int().min(0).max(100000),
      }),
    ])
    .parse(body);
  if ("remove" in input) await tx.device.deleteMany({ where: { id, owner, kind: "openai" } });
  else if (!("apiKey" in input)) {
    const saved = await tx.device.findFirst({ where: { id, owner, kind: "openai" } });
    if (!saved) fail(400, "Введите API-ключ");
    await tx.device.update({
      where: { id },
      data: { data: { ...json(saved.data), limit: input.limit } },
    });
  } else {
    if (!ready()) fail(503, "Настройте TOKEN_KEY на сервере");
    const iv = randomBytes(12);
    const enc = createCipheriv("aes-256-gcm", Buffer.from(process.env.TOKEN_KEY!, "hex"), iv);
    enc.setAAD(Buffer.from(id));
    const data = {
      limit: input.limit,
      secret: Buffer.concat([iv, enc.update(input.apiKey), enc.final(), enc.getAuthTag()]).toString(
        "base64",
      ),
    };
    await tx.device.upsert({
      where: { id },
      create: { id, owner, kind: "openai", data },
      update: { data },
    });
  }
  await tx.user.update({ where: { id: owner }, data: { revision: { increment: 1 } } });
  return { ok: true };
}
