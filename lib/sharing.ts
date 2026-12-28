import { z } from "zod";
import { Tx, fail, json, digest } from "./store";
import type { Task } from "./domain";

export async function join(tx: Tx, member: string, code: string) {
  const invite = await tx.device.findUnique({ where: { id: digest(code.trim()) } });
  if (
    !invite ||
    invite.kind !== "invite" ||
    !invite.expires ||
    invite.expires <= new Date() ||
    invite.owner === member
  )
    fail(403, "Приглашение недействительно");
  const owner = invite.owner,
    { list, role } = json(invite.data);
  const where = { owner_member_list: { owner, member, list } };
  if (await tx.membership.findUnique({ where })) fail(409, "Вы уже в этом списке");
  await tx.membership.create({ data: { owner, member, list, role } });
  await tx.device.delete({ where: { id: invite.id } });
  await tx.user.updateMany({
    where: { id: { in: [member, owner] } },
    data: { revision: { increment: 1 } },
  });
}
export async function members(tx: Tx, owner: string) {
  const rows = await tx.membership.findMany({ where: { OR: [{ owner }, { member: owner }] } });
  const users = await tx.user.findMany({
    where: { id: { in: rows.flatMap((r) => [r.owner, r.member]) } },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({ ...r, name: names.get(r.member), ownerName: names.get(r.owner) }));
}
export async function manage(tx: Tx, owner: string, body: unknown) {
  const { member, list, role } = z
    .strictObject({
      member: z.uuid(),
      list: z.string().min(1),
      role: z.enum(["reader", "editor", "remove"]),
    })
    .parse(body);
  const where = { owner_member_list: { owner, member, list } };
  if (!(await tx.membership.findUnique({ where }))) fail(403, "Нет прав на этот список");
  if (role === "remove") {
    await tx.membership.delete({ where });
    const rows = await tx.task.findMany({ where: { owner, list } });
    const revoked = new Set(rows.map((t) => t.id));
    for (const row of rows) {
      const t = json(row.data) as Task;
      if (t.assignee === member) {
        t.assignee = "";
        t.version++;
        await tx.task.update({ where: { id: t.id }, data: { version: t.version, data: json(t) } });
        const jobs = await tx.outbox.findMany({
          where: { id: { startsWith: t.id + ":" }, status: "pending" },
        });
        for (const j of jobs)
          await tx.outbox.update({
            where: { id: j.id },
            data: { payload: { ...json(j.payload), version: t.version } },
          });
      }
    }
    const u = await tx.user.findUniqueOrThrow({ where: { id: member } });
    const profile = json(u.profile);
    profile.messages = (profile.messages || []).filter(
      (m: { ids: string[] }) => !m.ids.some((id) => revoked.has(id)),
    );
    profile.order = (profile.order || []).filter((id: string) => !revoked.has(id));
    await tx.user.update({ where: { id: member }, data: { profile } });
    await tx.device.deleteMany({ where: { owner: member, kind: "proposal" } });
    const logs = await tx.actionLog.findMany({
      where: { owner: member },
      select: { id: true, result: true },
    });
    await tx.actionLog.deleteMany({
      where: {
        id: {
          in: logs
            .filter((l) => json(l.result).changes?.some((t: Task) => revoked.has(t.id)))
            .map((l) => l.id),
        },
      },
    });
  } else await tx.membership.update({ where, data: { role } });
  await tx.user.updateMany({
    where: { id: { in: [owner, member] } },
    data: { revision: { increment: 1 } },
  });
}
