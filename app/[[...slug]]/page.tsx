"use client";
import { isCommand, filterTask } from "../../lib/domain";
import React, { useState as use, useEffect, useLayoutEffect, useRef } from "react";
import { DateTime as D } from "luxon";
import {
  Sun,
  Sunrise,
  Inbox,
  CalendarDays,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Mic,
  ArrowUp,
  Settings,
  PanelLeft,
  SlidersHorizontal,
  MoreHorizontal,
  Sparkles,
  Layers,
  ChartNoAxesColumn,
  Timer,
  CircleCheck,
  Star,
  Trash2,
  Archive,
  X,
  Check,
  Flag,
  Clock3,
  Repeat2,
  SquareCheckBig,
  ListChecks,
  AudioLines,
  LayoutGrid,
  CalendarRange,
  History,
  Menu,
  Maximize2,
  ArrowRight,
  CornerDownLeft,
  GripVertical,
} from "lucide-react";
import { streamChat, api, cached, clear, offline, sync, resolveConflict } from "../../lib/client";
import { brand, local, iso, lists, live, overdue, parse, Task, task } from "../../lib/domain";
import { Extras, Editor, Calendar, Voice, ProjectTools } from "../extras";
const nav: any = {
  Сегодня: Sun,
  Входящие: Inbox,
  Завтра: Sunrise,
  "Следующие 7 дней": CalendarRange,
  Календарь: CalendarDays,
  Ассистент: Sparkles,
  Привычки: CircleCheck,
  Фокус: Timer,
  Аналитика: ChartNoAxesColumn,
  Виджеты: LayoutGrid,
  Избранное: Star,
  "Без даты": Layers,
  Просрочено: Clock3,
  Выполнено: SquareCheckBig,
  Архив: Archive,
  Корзина: Trash2,
  Настройки: Settings,
  Журнал: History,
  Списки: ListChecks,
  Ещё: MoreHorizontal,
};
const labels = Object.keys(nav);
const colors = ["#8f94a0", "#af85d6", "#578ee6", "#45aa88", "#dd9744"];
const dateLabel = (day: string) => D.fromISO(day).setLocale("ru").toFormat("d MMM");
function interval(t: Task) {
  return t.time && t.minutes
    ? t.time + "–" + D.fromISO(t.time).plus({ minutes: t.minutes }).toFormat("HH:mm")
    : t.time;
}
const priority = ["", "#ed544a", "#ed9231", "#4095e1", ""];
export default function Page() {
  const [s, state] = use<any>(),
    [view, screen] = use("Сегодня"),
    [day, date] = use(""),
    [popup, pop] = use(false),
    [literal, asTask] = use(false),
    [collapse, left] = use(false),
    [editing, edit] = use<Task | null>(null),
    [msg, error] = use(""),
    [action, undo] = use(""),
    [proposal, preview] = use<any>(),
    [input, type] = use(""),
    [query, search] = use(""),
    [chat, say] = use(""),
    [show, menu] = use(false),
    [board, kanban] = use(false),
    [selected, select] = use<string[]>([]),
    [closed, fold] = use<string[]>(["Выполнено"]),
    [full, expand] = use(false),
    [voice, record] = use(false),
    [remote, ai] = use(false),
    [offlineMode, network] = use(false);
  const [streaming, writeStream] = use<string | null>(null);
  const [pendingText, pendingMessage] = use("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const chatVisible = popup || view === "Ассистент";
  useLayoutEffect(() => {
    const el = composer.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = el.scrollHeight + "px";
  }, [chat, chatVisible, popup]);
  useLayoutEffect(() => {
    const thread = box.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [
    chatVisible,
    popup,
    s?.profile?.messages?.at(-1)?.text,
    s?.profile?.messages?.length,
    pendingText,
    streaming,
  ]);
  const chatKey = useRef({ text: "", id: "" });
  const add = useRef<HTMLInputElement>(null),
    init = useRef(false),
    touch = useRef<any>({}),
    box = useRef<HTMLDivElement>(null);
  const p = s?.profile || {},
    now = local(p.zone),
    today = iso(now),
    dt = D.fromISO(day || today).setLocale("ru"),
    all: Task[] = s?.tasks || [],
    sharedLists: { owner: string; list: string; role: string; key: string; label: string }[] = (
      s?.members || []
    )
      .filter((m: any) => m.member === s.owner)
      .map((m: any) => ({
        ...m,
        key: "shared/" + m.owner + "/" + m.list,
        label: m.list + " · " + m.ownerName,
      })),
    currentShare = sharedLists.find((m) => m.key === view),
    projects: string[] = Array.from(
      new Set<string>([
        ...(p.lists || lists),

        ...all.filter((t) => t.owner === s?.owner).map((t) => t.list),
      ]),
    ),
    active = currentShare?.list || (projects.includes(view) ? view : lists[0]);
  useEffect(() => {
    if (!msg || !action) return;
    const timer = setTimeout(() => {
      error("");
      undo("");
    }, 7500);
    return () => clearTimeout(timer);
  }, [msg, action]);
  function go(v: string) {
    error("");
    undo("");
    pop(false);
    screen(v);

    edit(null);
    menu(false);
    select([]);
    kanban(false);
    search("");
    if (v === "Сегодня") date(today);
  }
  function editor(t: Task | null) {
    pop(false);
    edit(t);
    expand(false);
  }
  async function refresh() {
    try {
      const a = await sync();
      if (!a) return;
      state(a);
      network(false);
      if (!a.settings.ai || !a.settings.limit) ai(false);
      if (!init.current) {
        ai(
          !!a.settings.ai &&
            a.settings.limit > 0 &&
            localStorage.getItem("localChat:" + a.owner) !== "yes",
        );
        init.current = true;
        date(iso(local(a.profile.zone)));
        const url = location.pathname;
        if (url === "/google") {
          const params = Object.fromEntries(new URLSearchParams(location.search));
          history.replaceState(null, "", "/today");
          go("Настройки");
          if (params.code)
            run("google", params).then((r) => {
              if (r) error("Google подключён. Выберите календарь в настройках");
            });
        }
        if (url.startsWith("/tasks/"))
          editor(a.tasks.find((t: Task) => t.id === url.split("/")[2]) || null);
        if (["/assistant", "/capture/voice"].includes(url)) go("Ассистент");
      }
    } catch (e: any) {
      if (e.status === 401) {
        init.current = false;
        edit(null);
        pop(false);
        record(false);
        preview(null);
        screen("Сегодня");
        say("");
        type("");
        undo("");
        state(null);
        return;
      }
      const a = await cached();
      network(true);
      if (a) {
        state(a);
        date((d) => d || iso(local(a.profile.zone)));
      }
      error(
        e.status
          ? e.message
          : a
            ? "Нет сети. Правки остаются на устройстве"
            : "Не удалось загрузить. Проверьте сеть",
      );
    }
  }
  useEffect(() => {
    refresh();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((reg) =>
          reg.active?.postMessage({
            type: "SHELL",
            paths: [
              ...new Set(
                performance
                  .getEntriesByType("resource")
                  .map((r) => new URL(r.name).pathname)
                  .filter((x) => x.startsWith("/_next/static/")),
              ),
            ],
          }),
        );
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  useEffect(() => {
    if (!s?.owner) return;
    const es = new EventSource("/api/v1/events");
    es.addEventListener("expired", () => {
      es.close();
      refresh();
    });
    es.onmessage = (e) => {
      if (+e.data !== s.revision) refresh();
    };
    return () => es.close();
  }, [s?.owner, s?.revision]);
  useEffect(() => {
    if (
      editing?.owner &&
      editing.owner !== s?.owner &&
      !s?.access?.some((a: any) => a.owner === editing.owner && a.list === editing.list)
    )
      edit(null);
    if (view.startsWith("shared/") && !currentShare) go("Списки");
  }, [s?.revision]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        go("Поиск");
      } else if (e.key === "Escape") {
        if (voice) record(false);
        else if (proposal) cancelReview();
        else if (popup) pop(false);
        else if (view === "Ассистент" && !editing) go("Сегодня");
        else if (editing) edit(null);
        else if (show) menu(false);
      } else if (
        e.key === "n" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
      )
        add.current?.focus();
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  async function run(path: string, b: any, key?: string) {
    error("");
    try {
      if (path === "ai") writeStream("");
      const r =
        path === "ai"
          ? await streamChat(b, key, (delta) => writeStream((prev) => (prev || "") + delta))
          : await api(path, b, key);
      if (r.proposal) {
        preview(r);
        return r;
      }
      preview(null);
      if (r.action) {
        undo(r.changes.length || r.reversible ? r.action : "");
        const result = r.changes.length ? "Сохранено · " + r.changes.length : "";
        error(path === "ai" || path === "assistant/messages" ? result : r.reply || result);
        select([]);
      }
      await refresh();
      return r;
    } catch (e: any) {
      error(e.message);
      if (e.current?.remote)
        preview({
          conflict: {
            server: {
              ...e.current.remote,
              day: e.current.remote.start?.dateTime || e.current.remote.start?.date,
            },
            local: e.current.local,
          },
        });
      else if (e.current) preview({ conflict: { server: e.current, local: b.changes?.[0] } });
      return null;
    } finally {
      if (path === "ai") writeStream(null);
    }
  }
  async function save(...changes: Task[]) {
    if (!changes.length) return;
    if (!navigator.onLine || offlineMode) {
      if (
        changes.length !== 1 ||
        changes[0].deleted ||
        (changes[0].owner && changes[0].owner !== s.owner)
      )
        return error("Для этого нужна сеть");
      state(await offline(changes));
      network(true);
      editor(null);
      type("");
      return;
    }
    if (await run("tasks/batch", { changes })) {
      editor(null);
      type("");
    }
  }
  async function patch(patch: any) {
    return run("profile", { revision: s.revision, patch });
  }
  async function logout(all = false) {
    if (s.queue?.length && !confirm("Удалить неотправленные изменения?")) return;
    if (await run("logout", { all })) {
      await clear();
      location.assign("/today");
    }
  }
  function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    error("");
    const form = new FormData(e.currentTarget);
    api("login", { ...Object.fromEntries(form), remember: form.has("remember") })
      .then(refresh)
      .catch((e) => error(e.message));
  }
  const logo = (
    <div className="logo">
      <img alt="" src={brand.icon} width="32" />
      {brand.name}
    </div>
  );
  if (!s)
    return (
      <main className="login">
        <form onSubmit={login}>
          {logo}
          <div className="land" />
          <h1>{s === null ? "Вход в планировщик" : "Загрузка…"}</h1>
          {s === null && (
            <p>Войдите с тем же именем и паролем на компьютере и телефоне, чтобы видеть общий план.</p>
          )}
          {s === null && (
            <>
              <label>
                Имя пользователя
                <input name="name" autoComplete="username" required />
              </label>
              <label>
                Пароль
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  minLength={10}
                  placeholder="От 10 символов"
                  required
                />
              </label>
              <label className="checkLine">
                <input name="remember" type="checkbox" defaultChecked />
                Запомнить меня на 30 дней
              </label>
              <details>
                <summary>Первый вход или приглашение</summary>
                <input name="code" placeholder="Одноразовый код" />
              </details>
              <button type="submit" className="primary">
                Войти <ArrowRight />
              </button>
            </>
          )}
          {msg && (
            <p role="alert">
              {msg}{" "}
              <button type="button" onClick={refresh}>
                Повторить
              </button>
            </p>
          )}
        </form>
      </main>
    );
  const planned = all.filter(
      (t) => !t.deleted && !t.archive && (t.day === day || (!t.day && t.deadline === day)),
    ),
    finished = planned.filter((t) => t.done).length;
  function matches(t: Task, v: string) {
    if (v === "Корзина") return t.deleted;
    if (t.deleted) return false;
    if (v === "Архив") return t.archive;
    if (t.archive) return false;
    switch (v) {
      case "Сегодня":
        return planned.includes(t) || (day === today && overdue(t, today));
      case "Завтра":
        return t.day === iso(now.plus({ days: 1 }));
      case "Следующие 7 дней":
        return !!t.day && t.day >= today && t.day < iso(now.plus({ days: 7 }));
      case "Выполнено":
        return t.done;
      case "Просрочено":
        return overdue(t, today);
      case "Без даты":
        return !t.day;
      case "Избранное":
        return t.favorite;
      case "Поиск":
        return filterTask(t, query);
      default: {
        const shared = sharedLists.find((m) => m.key === v);
        return shared
          ? t.owner === shared.owner && t.list === shared.list
          : t.owner === s.owner && t.list === v;
      }
    }
  }
  const tasks = all
    .filter((t) => matches(t, view))
    .sort((a, b) => (a.time || "z").localeCompare(b.time || "z") || a.rank - b.rank);
  const sidebar: string[] = (p.sidebar || labels.slice(0, 9)).filter((v: string) =>
    labels.slice(0, 18).includes(v),
  );
  const command = !literal && isCommand(input);
  const drafts =
    !command && input.trim()
      ? parse(
          input,
          now,
          view === "Без даты" || view === "Входящие"
            ? null
            : view === "Завтра"
              ? iso(now.plus({ days: 1 }))
              : day,
          active,
        ).map((t) => (currentShare ? { ...t, owner: currentShare.owner } : t))
      : [];
  function navButton(v: string, mobile = false) {
    const Icon = nav[v],
      count = all.filter((t) => matches(t, v) && !t.done).length;
    return (
      <button
        type="button"
        key={v}
        className={v === view ? "active" : ""}
        onClick={() => go(v)}
        title={v}
      >
        {Icon ? <Icon /> : <i style={{ background: colors[projects.indexOf(v) % 5] }} />}
        <span>{sharedLists.find((m) => m.key === v)?.label || v}</span>
        {!mobile && count > 0 && <small>{count}</small>}
      </button>
    );
  }
  function newList() {
    const v = prompt("Название списка")?.trim();
    if (v && !projects.includes(v) && !nav[v])
      patch({ lists: [...projects, v] }).then((r) => r && go(v));
  }
  function toggle(t: Task) {
    select(selected.includes(t.id) ? selected.filter((id) => id !== t.id) : [...selected, t.id]);
  }
  function row(t: Task) {
    return (
      <div
        className={"row " + (t.done ? "done " : "") + (selected.includes(t.id) ? "picked" : "")}
        key={t.id}
        draggable
        onDragStart={(e) => e.dataTransfer.setData("text/plain", t.id)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const a = all.find((x) => x.id === e.dataTransfer.getData("text/plain"));
          if (a) {
            e.stopPropagation();
            save({ ...a, rank: t.rank - 0.5, section: t.section });
          }
        }}
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, timer: setTimeout(() => toggle(t), 600) };
        }}
        onTouchMove={() => clearTimeout(touch.current.timer)}
        onTouchEnd={(e) => {
          clearTimeout(touch.current.timer);
          const dx = e.changedTouches[0].clientX - touch.current.x;
          if (dx > 70) save({ ...t, done: true });
          if (dx < -70) editor(t);
        }}
      >
        <button
          type="button"
          title={t.done ? "Вернуть" : "Завершить"}
          onClick={() => save({ ...t, done: !t.done })}
        >
          <b className="check" style={{ borderColor: priority[t.priority] }}>
            {t.done && <Check />}
          </b>
        </button>
        <button
          type="button"
          className="title"
          onClick={(e) => (selected.length || e.shiftKey ? toggle(t) : editor(t))}
        >
          <span>{t.title}</span>
          {s.queue?.some((a: any) => a.changes[0].id === t.id) && " ◌"}
          {t.repeat && <Repeat2 />}
          {t.priority < 4 && <Flag color={priority[t.priority]} />}
        </button>
        <button type="button" className="meta" onClick={() => editor(t)}>
          {view !== t.list && (
            <small>
              <i style={{ background: colors[projects.indexOf(t.list) % 5] }} />
              {t.list}
            </small>
          )}
          <span className={overdue(t, today) ? "red" : ""}>
            {t.deadline && !t.day ? "до " : ""}
            {(t.day || t.deadline) && t.day !== day ? dateLabel((t.day || t.deadline)!) + " " : ""}
            {interval(t)}
          </span>
        </button>
        <button type="button" className="dots" title="Выбрать" onClick={() => toggle(t)}>
          <MoreHorizontal />
        </button>
      </div>
    );
  }
  function group(name: string, items: Task[], column = false) {
    if (!column && !items.length) return null;
    return (
      <section
        key={name}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const t = all.find((t) => t.id === e.dataTransfer.getData("text/plain"));
          if (t && column) save({ ...t, section: name });
        }}
      >
        <button
          type="button"
          className={"group " + (name === "Просрочено" ? "red" : "")}
          onClick={() =>
            fold(closed.includes(name) ? closed.filter((x) => x !== name) : [...closed, name])
          }
        >
          {closed.includes(name) ? <ChevronRight /> : <ChevronDown />}
          {name}
          <small>{items.length}</small>
        </button>
        {!closed.includes(name) && items.map(row)}
      </section>
    );
  }
  const picked = all.filter((t) => selected.includes(t.id));
  const ctx = {
    s,
    p,
    all,
    patch,
    run,
    save,
    editor,
    day,
    date,
    now,
    today,
    go,
    projects,
    logout,
    error,
    refresh,
    offlineMode,
    row,
    sidebar,
    sections: labels.slice(0, 18),
    enableAI: (enabled: boolean) => {
      ai(enabled);
      localStorage.setItem("localChat:" + s.owner, enabled ? "no" : "yes");
    },
  };
  function cancelReview() {
    if (proposal?.proposal) return run("actions/" + proposal.proposal + "/cancel", {});
    preview(null);
    return refresh();
  }
  function launchChat() {
    pop(true);
    setTimeout(() => document.querySelector<HTMLTextAreaElement>(".chatPop textarea")?.focus(), 70);
  }
  function settingsAt(id: string) {
    go("Настройки");
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (el instanceof HTMLDetailsElement) el.open = true;
      el?.scrollIntoView({ block: "start" });
    });
  }
  function send(value = chat) {
    const message = value;
    if (!message.trim() || pendingText || streaming !== null) return;
    pendingMessage(message);
    say("");
    if (chatKey.current.text !== message) chatKey.current = { text: message, id: crypto.randomUUID() };
    run(remote ? "ai" : "assistant/messages", { text: message }, chatKey.current.id).then((r) => {
      pendingMessage("");
      if (r) chatKey.current.text = "";
      else say((current) => current || message);
    });
  }
  function assistantTurn(m: { text: string; reply: string; ids: string[] }, index: number) {
    const linked = m.ids
      .map((id) => all.find((t) => t.id === id))
      .filter((t): t is Task => !!t && !t.deleted);
    const agenda =
      m.reply && m.reply.split("\n").every((line) => /^(?:Без времени|\d{2}:\d{2}) · /.test(line));
    const response =
      agenda && linked.length
        ? "Вот ваш план"
        : m.reply || (linked.length ? "Готово" : "Задача больше недоступна");
    return (
      <article key={index}>
        <div className="question">
          <span className="chatSpeaker">Вы. </span>
          {m.text}
        </div>
        <div className="answer">
          <img width="28" height="28" alt={brand.name} src={brand.icon} />
          <div className="bubble">
            <div>{response}</div>
            {m.ids.length > 1 && m.reply?.startsWith("Какую") && (
              <small>Укажите номер задачи или откройте её ниже.</small>
            )}
            {linked.length > 0 && (
              <div className="taskLinks">
                {linked.map((t) => (
                  <button type="button" key={t.id} onClick={() => editor(t)}>
                    <span className={t.done ? "taskMark finished" : "taskMark"}>
                      {t.done ? <Check aria-label="Выполнено" /> : null}
                    </span>
                    <span className="linkedTitle">
                      {t.title}
                      <small>{t.day ? dateLabel(t.day) : "Без даты"}</small>
                    </span>
                    {t.time && <time>{interval(t)}</time>}
                    <ChevronRight />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </article>
    );
  }
  const assistant = (
    <div className="assistant">
      <header>
        <Sparkles className="orange" />
        <strong>Ассистент</strong>
        {s.settings.ai && s.settings.limit > 0 && (
          <button
            type="button"
            className="modeLabel"
            title="Выбрать режим"
            onClick={() => {
              localStorage.setItem("localChat:" + s.owner, remote ? "yes" : "no");
              ai(!remote);
            }}
          >
            {remote ? "OpenAI" : "Локально"}
            <ChevronDown />
          </button>
        )}
        <button
          type="button"
          className="modeLabel"
          title="Настройки OpenAI"
          onClick={() => settingsAt("openai")}
        >
          {s.settings.ai && s.settings.limit > 0 ? <Settings /> : "Подключить OpenAI"}
        </button>
        <button type="button" title="Закрыть" onClick={() => (popup ? pop(false) : go("Сегодня"))}>
          <X />
        </button>
      </header>
      <div className="messages" ref={box}>
        {!p.messages?.length && !pendingText ? (
          <>
            <div className="land" />
            <h2>Чем помочь?</h2>
            <p>Скажите или напишите, что нужно сделать. Я разберу задачи и даты.</p>
            {["Что у меня сегодня?", "Покажи план на завтра"].map((v, i) => (
              <button type="button" className="suggest" key={v} onClick={() => say(v)}>
                {i ? <CalendarDays /> : <Sun />}
                {v}
                <ArrowUp />
              </button>
            ))}{" "}
          </>
        ) : (
          p.messages?.map(assistantTurn)
        )}
        {pendingText && (
          <div className="inFlight">
            <div className="question">{pendingText}</div>
            <div className="answer" aria-live="polite">
              <img width="28" height="28" alt={brand.name} src={brand.icon} />
              <div className="bubble">{streaming || "Думаю…"}</div>
            </div>
          </div>
        )}
      </div>
      <div className="composer">
        <textarea
          ref={composer}
          rows={1}
          maxLength={4000}
          aria-label="Сообщение"
          placeholder="Напишите сообщение…"
          value={chat}
          onChange={(e) => say(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <footer>
          <button type="button" title="Диктовать" onClick={() => record(true)}>
            <Mic />
          </button>
          <button
            disabled={!!pendingText || !chat.trim() || streaming !== null}
            type="button"
            title="Отправить"
            className="primary"
            onClick={() => send()}
          >
            <ArrowUp />
          </button>
        </footer>
      </div>
    </div>
  );
  const isDay = view === "Сегодня",
    isList =
      isDay ||
      !!currentShare ||
      projects.includes(view) ||
      [
        "Поиск",
        "Завтра",
        "Следующие 7 дней",
        "Просрочено",
        "Без даты",
        "Избранное",
        "Выполнено",
        "Архив",
        "Корзина",
      ].includes(view);
  const pending = tasks.filter((t) => !t.done && !(isDay && day === today && overdue(t, today)));
  function resize(side: string) {
    return (e: React.PointerEvent) => {
      const el = e.currentTarget.parentElement!;
      document.onpointermove = (ev) =>
        el.style.setProperty(
          "--" + side,
          Math.max(220, Math.min(520, side === "left" ? ev.clientX : innerWidth - ev.clientX)) + "px",
        );
      document.onpointerup = () => (document.onpointermove = null);
    };
  }
  return (
    <div
      className={
        "shell " +
        (collapse ? "collapsed " : "") +
        (editing ? "withRight " : "") +
        (editing ? "editing " : "") +
        (full ? "full" : "")
      }
      data-theme={p.theme || "Системная"}
      style={{ "--accent": p.accent || brand.accent } as React.CSSProperties}
    >
      <aside>
        {logo}
        <button type="button" className="finder" onClick={() => go("Поиск")}>
          <Search />
          Поиск<kbd>⌘ K</kbd>
        </button>
        <nav>
          {sidebar.map((v) => navButton(v))}
          <button className="editNav" type="button" onClick={() => settingsAt("sidebar")}>
            <SlidersHorizontal />
            Настроить меню
          </button>
          <div className="caption">
            Мои списки
            <button type="button" title="Создать список" onClick={newList}>
              <Plus />
            </button>
          </div>
          {Array.from(new Set(projects.slice(1).map((v) => String(p.folders?.[v] || "")))).map(
            (folder) => (
              <React.Fragment key={folder}>
                {folder && <small>{folder}</small>}
                {projects
                  .slice(1)
                  .filter((v) => (p.folders?.[v] || "") === folder)
                  .map((v) => navButton(v))}
              </React.Fragment>
            ),
          )}
          {!!sharedLists.length && <div className="caption">Со мной поделились</div>}
          {sharedLists.map((m) => navButton(m.key))}
          <details>
            <summary>Ещё</summary>
            {labels
              .slice(0, 18)
              .filter((v) => !sidebar.includes(v))
              .map((v) => navButton(v))}
          </details>
        </nav>
        <button type="button" className="user" onClick={() => go("Настройки")}>
          <b>{s.name[0].toUpperCase()}</b>
          {s.name}
          <Settings />
        </button>
      </aside>
      <div className="handle left" onPointerDown={resize("left")} />
      <main>
        {view === "Ассистент" ? (
          !popup && assistant
        ) : (
          <>
            <header className="top">
              <button type="button" title="Навигация" onClick={() => left(!collapse)}>
                <PanelLeft />
              </button>
              <h1>{currentShare?.label || view}</h1>
              {isDay && (
                <>
                  <span>{dt.toFormat("d MMMM")}</span>
                  <button
                    type="button"
                    title="Предыдущий день"
                    onClick={() => date(iso(dt.minus({ days: 1 })))}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    type="button"
                    title="Следующий день"
                    onClick={() => date(iso(dt.plus({ days: 1 })))}
                  >
                    <ChevronRight />
                  </button>
                </>
              )}
              <div className="space" />
              <button type="button" title="Поиск" onClick={() => go("Поиск")}>
                <Search />
              </button>
              {isList && (
                <button type="button" title="Параметры" onClick={() => menu(!show)}>
                  <SlidersHorizontal />
                </button>
              )}
              {!isList && view !== "Календарь" && (
                <button type="button" title="Открыть ассистента" onClick={launchChat}>
                  <Sparkles />
                </button>
              )}
            </header>
            {show && (
              <footer>
                <button type="button" onClick={() => kanban(!board)}>
                  {board ? "Список" : "Канбан"}
                </button>
                <button type="button" onClick={() => run("plans", { day })}>
                  Составить план
                </button>
                <button type="button" onClick={() => select(tasks.map((t) => t.id))}>
                  Выбрать все
                </button>
              </footer>
            )}
            {offlineMode && (
              <button type="button" onClick={refresh}>
                Офлайн · {s.queue?.length || 0} в очереди · Повторить
              </button>
            )}
            {selected.length > 0 && (
              <footer>
                <button type="button" onClick={() => save(...picked.map((t) => ({ ...t, done: true })))}>
                  Завершить ({picked.length})
                </button>
                <input
                  type="date"
                  onChange={(e) => save(...picked.map((t) => ({ ...t, day: e.target.value })))}
                />
                <button type="button" onClick={() => select([])}>
                  <X />
                </button>
              </footer>
            )}
            <div className="scroll" key={view}>
              {isDay && (
                <>
                  <div className="week">
                    {Array.from({ length: 7 }, (_, i) => {
                      const x = dt.startOf("week").plus({ days: i }),
                        v = iso(x);
                      return (
                        <button
                          type="button"
                          key={v}
                          className={v === day ? "current" : ""}
                          onClick={() => date(v)}
                        >
                          {x.toFormat("ccc")}
                          <strong>{x.day}</strong>
                          <i style={{ opacity: all.some((t) => live(t) && t.day === v) ? 1 : 0 }} />
                        </button>
                      );
                    })}
                  </div>
                  <footer className="progress">
                    <CircleCheck />
                    {planned.length ? finished + " из " + planned.length + " выполнено" : "Нет задач"}
                    <div>
                      <div style={{ width: (100 * finished) / (planned.length || 1) + "%" }} />
                    </div>
                    <button type="button" onClick={() => run("plans", { day })}>
                      <Sparkles />
                      План дня
                    </button>
                  </footer>
                </>
              )}
              {view === "Поиск" && (
                <>
                  <footer>
                    <input
                      autoFocus
                      placeholder="Название, описание, тег · & И · | ИЛИ"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => patch({ filters: [...(p.filters || []), query] })}
                    >
                      Сохранить
                    </button>
                  </footer>
                  {p.filters?.map((v: string) => (
                    <button type="button" key={v} onClick={() => search(v)}>
                      {v}
                    </button>
                  ))}
                </>
              )}
              {projects.includes(view) && <ProjectTools {...ctx} view={view} />}
              {isList ? (
                board ? (
                  <div className="board">
                    {Array.from(
                      new Set(["К работе", "В процессе", "Готово", ...tasks.map((t) => t.section)]),
                    ).map((v) =>
                      group(
                        v,
                        tasks.filter((t) => t.section === v),
                        true,
                      ),
                    )}
                  </div>
                ) : (
                  <>
                    {isDay &&
                      day === today &&
                      group(
                        "Просрочено",
                        tasks.filter((t) => overdue(t, today)),
                      )}
                    {isDay ? (
                      <>
                        {day === today &&
                          group(
                            "Прошедшие часы",
                            pending.filter((t) => t.time && t.time < now.toFormat("HH:mm")),
                          )}
                        {group(
                          "Расписание",
                          pending.filter(
                            (t) => t.time && (day !== today || t.time >= now.toFormat("HH:mm")),
                          ),
                        )}
                        {group(
                          "Без времени",
                          pending.filter((t) => !t.time),
                        )}
                      </>
                    ) : (
                      pending.map(row)
                    )}
                    {view === "Выполнено"
                      ? tasks.map(row)
                      : group(
                          "Выполнено",
                          tasks.filter((t) => t.done),
                        )}
                    {!tasks.length && (
                      <div className="empty">
                        <div className="land" />
                        <h2>{isDay ? "День свободен" : "Здесь пока пусто"}</h2>
                        <p>Добавьте задачу текстом или голосом</p>
                        <button type="button" onClick={() => add.current?.focus()}>
                          <Plus />
                          Добавить задачу
                        </button>
                      </div>
                    )}
                  </>
                )
              ) : view === "Календарь" ? (
                <Calendar {...ctx} />
              ) : ["Списки", "Ещё"].includes(view) ? (
                <nav>
                  {(view === "Списки"
                    ? [...projects, ...sharedLists.map((m) => m.key)]
                    : labels.slice(1, 18)
                  ).map((v) => navButton(v))}
                  <button type="button" onClick={newList}>
                    <Plus />
                    Создать список
                  </button>
                </nav>
              ) : (
                <Extras {...ctx} view={view} />
              )}
            </div>
            {currentShare?.role === "reader" ? (
              <p>Общий список · только чтение</p>
            ) : (
              (isList || view === "Календарь") && (
                <div className="capture">
                  {command && (
                    <footer className="intent">
                      <Sparkles /> Ассистент · {remote ? "OpenAI" : "локально"}
                      <button type="button" onClick={() => asTask(true)}>
                        Как задачу
                      </button>
                    </footer>
                  )}
                  {drafts.length > 0 && (
                    <footer>
                      {drafts.map((t) => (
                        <button type="button" key={t.id} onClick={() => editor(t)}>
                          {t.title} · {t.day || "Без даты"} {t.time} {t.minutes && t.minutes + " мин"}{" "}
                          {t.tags.join(" ")} {t.priority < 4 && "!" + t.priority}
                        </button>
                      ))}
                    </footer>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (command) {
                        if (pendingText || streaming !== null) return;
                        launchChat();
                        say(input);
                        send(input);
                        type("");
                      } else {
                        save(...drafts);
                        asTask(false);
                      }
                    }}
                  >
                    <button
                      type="button"
                      title="Новая задача"
                      onClick={() =>
                        editor({ ...task("", day), list: active, owner: currentShare?.owner })
                      }
                    >
                      <Plus />
                    </button>
                    <input
                      ref={add}
                      placeholder="Добавить задачу"
                      value={input}
                      onChange={(e) => {
                        type(e.target.value);
                        if (!e.target.value) asTask(false);
                      }}
                    />
                    <button
                      type="button"
                      className="inlineChat"
                      title="Открыть ассистента"
                      onClick={() => {
                        if (input) {
                          say(input);
                          type("");
                          asTask(false);
                        }
                        launchChat();
                      }}
                    >
                      <Sparkles />
                    </button>
                    {input ? (
                      <button
                        type="submit"
                        className="primary"
                        title={command ? "Отправить команду" : "Сохранить"}
                      >
                        <ArrowUp />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="primary"
                        title="Микрофон"
                        onClick={() => record(true)}
                      >
                        <Mic />
                      </button>
                    )}
                  </form>
                </div>
              )
            )}
          </>
        )}
      </main>
      <div className="handle right" onPointerDown={resize("right")} />
      <aside className="rightPanel">
        {editing ? <Editor key={editing.id} {...ctx} t={editing} expand={() => expand(!full)} /> : null}
      </aside>
      <nav className="bottom">
        {["Сегодня", "Календарь", "Ассистент", p.pin || "Списки", "Ещё"].map((v) => navButton(v, true))}
      </nav>
      {msg && (
        <footer className={view === "Ассистент" ? "toast chatToast" : "toast"} role="status">
          {msg}
          {action && (
            <button
              type="button"
              onClick={() => {
                run("actions/" + action + "/undo", {});
                undo("");
              }}
            >
              Отменить
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              error("");
              undo("");
            }}
          >
            <X />
          </button>
        </footer>
      )}
      {(proposal || s.conflict) && (
        <div className="shade">
          <div className="dialog">
            {proposal?.proposal ? (
              <>
                <h2>Было → Стало</h2>
                {proposal.reply}
                {proposal.changes.map((t: Task) => {
                  const old = all.find((x) => x.id === t.id);
                  return (
                    <p key={t.id}>
                      {t.title} · {old?.day} {old?.time} →{" "}
                      {t.deleted
                        ? "Корзина"
                        : t.done
                          ? "Выполнено"
                          : (t.day || "Без даты") + " " + (t.time || "")}
                    </p>
                  );
                })}
                <button
                  type="button"
                  className="primary"
                  onClick={() => run("actions/" + proposal.proposal + "/confirm", {})}
                >
                  Подтвердить
                </button>
              </>
            ) : (
              <>
                <h2>Конфликт версий</h2>
                {["server", "local"].map((k, i) => {
                  const t = (proposal?.conflict || s.conflict)[k];
                  return (
                    <p key={k}>
                      {i ? "На устройстве" : "Сервер"} · {t?.title} {t?.note} {t?.day} {t?.time}
                      {s.conflict && (
                        <button type="button" onClick={() => resolveConflict(!!i).then(refresh)}>
                          Выбрать
                        </button>
                      )}
                    </p>
                  );
                })}
              </>
            )}
            <button type="button" onClick={cancelReview}>
              Отмена
            </button>
          </div>
        </div>
      )}
      {popup && (
        <div className="chatCover">
          <button type="button" aria-label="Свернуть чат" onClick={() => pop(false)} />
          <div className="chatPop">{assistant}</div>
        </div>
      )}
      {voice && (
        <Voice
          configure={() => {
            record(false);
            settingsAt("openai");
          }}
          {...ctx}
          close={() => record(false)}
          accept={(text: string, submit: boolean) => {
            record(false);
            say(text);
            if (view !== "Ассистент") launchChat();
            if (submit) send(text);
          }}
        />
      )}
    </div>
  );
}
