import { get, set, del } from "idb-keyval";
import type { Task } from "./domain";
export async function api(path: string, body?: unknown, key: string = crypto.randomUUID()) {
  const r = await fetch("/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Idempotency-Key": key,
      "Content-Type": body instanceof Blob ? body.type : "application/json",
    },
    body: body instanceof Blob ? body : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.message), { status: r.status, current: data.current });
  return data;
}
export const account = () => localStorage.dayline;
export async function cached() {
  return account() ? get(account()) : undefined;
}
async function clearData() {
  await del(account());
  localStorage.removeItem("dayline");
}
async function enqueue(changes: Task[]) {
  const s = await cached();
  s.queue ??= [];
  s.queue.push({ changes, key: crypto.randomUUID() });
  s.tasks = [
    ...s.tasks.filter((t: Task) => !changes.some((x) => x.id === t.id)),
    ...changes.map((t) => ({ ...t, version: t.version + 1 })),
  ];
  await set(s.owner, s);
  return s;
}
let busy = false;
async function synchronize() {
  if (busy) return;
  busy = true;
  try {
    const state = await api("sync");
    localStorage.dayline = state.owner;
    const old = await get(state.owner);
    if (old?.queue?.length) {
      const localTasks = old.tasks.filter((t: Task) => !t.owner || t.owner === state.owner);
      Object.assign(old, {
        ...state,
        tasks: [...localTasks, ...state.tasks.filter((t: Task) => t.owner !== state.owner)],
      });
      await set(state.owner, old);
    }
    while (old?.queue?.length) {
      const { changes, key } = old.queue[0];
      try {
        const r = await api("tasks/batch", { changes }, key);
        if (r.proposal) throw new Error("Нужно подтверждение в сети");
      } catch (e: any) {
        if (e.status === 409) return { ...old, conflict: { local: changes[0], server: e.current } };
        throw e;
      }
      old.queue.shift();
      await set(state.owner, old);
    }
    const fresh = old?.queue ? await api("sync") : state;
    await set(state.owner, fresh);
    return fresh;
  } finally {
    busy = false;
  }
}
async function resolve(useLocal: boolean) {
  const old = await cached(),
    server = await api("tasks/" + old.queue[0].changes[0].id);
  let version = server.version;
  if (!useLocal) old.queue.shift();
  for (const q of old.queue) {
    const change = q.changes.find((t: Task) => t.id === server.id);
    if (change) change.version = version++;
  }
  await set(old.owner, old);
}
export async function streamChat(body: unknown, key: string | undefined, emit: (text: string) => void) {
  const response = await fetch("/api/v1/ai", {
    method: "POST",
    headers: {
      Accept: "application/x-ndjson",
      "Content-Type": "application/json",
      "Idempotency-Key": key || crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error((await response.json()).message);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) throw Error("Связь прервана. Повторите отправку");
    buffer += chunk.value;
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const r = JSON.parse(line);
      if (r.error) throw Object.assign(Error(r.error.message), r.error);
      if (r.result) return r.result;
      if (r.delta) emit(r.delta);
    }
  }
}

// Avoid losing writes when a second tab refreshes the same offline queue.
async function locked<T>(fn: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request("dayline-local", fn) : await fn();
}
export const clear = () => locked(clearData);
export const offline = (changes: Task[]) => locked(() => enqueue(changes));
export const sync = () => locked(synchronize);
export const resolveConflict = (local: boolean) => locked(() => resolve(local));
