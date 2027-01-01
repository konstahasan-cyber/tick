import { Preferences } from "./preferences";
import {
  Bell,
  Paperclip,
  Clock3,
  ArrowRightLeft,
  CheckCircle2,
  Timer,
  CalendarDays,
} from "lucide-react";
import { Notifications } from "./notifications";
import { Markdown } from "./markdown";
import { useState, useEffect, useRef } from "react";
import { DateTime as D } from "luxon";
import {
  X,
  Maximize2,
  Star,
  Trash2,
  Plus,
  Mic,
  Pause,
  Phone,
  ArrowLeft,
  ArrowRight,
  Check,
} from "lucide-react";
import {
  widgetRows,
  instances,
  Task,
  task,
  live,
  iso,
  zone,
  overdue,
  lists,
  brand,
} from "../lib/domain";
import { habitSeries, stats } from "../lib/metrics";
import { api, clear } from "../lib/client";
export function Editor({ run, s, t, editor, save, projects, expand, all, go, patch, p, error }: any) {
  const [x, set] = useState<Task>(t);
  const [scope, setScope] = useState("future");
  const owner = x.owner || s.owner;
  const participants = [
    { id: s.owner, name: "Я" },
    ...s.members
      .filter((m: any) => m.list === x.list && m.owner === owner)
      .map((m: any) =>
        m.owner === s.owner ? { id: m.member, name: m.name } : { id: m.owner, name: m.ownerName },
      ),
  ];
  function field(k: keyof Task, name: string, type = "text", options?: string[]) {
    const change = (v: any) => set({ ...x, [k]: v });
    if (type === "date" || type === "time") {
      const v = String(x[k] || "");
      return (
        <label htmlFor={k}>
          {name}
          <span className="picker">
            <span>{v ? (type === "date" ? v.split("-").reverse().join(".") : v) : "Не задано"}</span>
            <input id={k} type={type} value={v} onChange={(e) => change(e.target.value || null)} />
          </span>
        </label>
      );
    }
    return (
      <label htmlFor={k}>
        {name}
        {options ? (
          <select id={k} value={String(x[k] || "")} onChange={(e) => change(e.target.value)}>
            {options.map((v) => (
              <option key={v} value={v}>
                {v || "Нет"}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={k}
            type={type}
            value={String(x[k] ?? "")}
            onChange={(e) =>
              change(
                type === "number"
                  ? +e.target.value || null
                  : type === "date" || type === "time"
                    ? e.target.value || null
                    : e.target.value,
              )
            }
          />
        )}
      </label>
    );
  }
  return (
    <>
      <header>
        <button type="button" title="Развернуть" onClick={expand}>
          <Maximize2 />
        </button>
        <strong>Задача</strong>
        <button type="button" title="Избранное" onClick={() => set({ ...x, favorite: !x.favorite })}>
          <Star fill={x.favorite ? "orange" : "none"} />
        </button>
        <button type="button" title="Закрыть" onClick={() => editor(null)}>
          <X />
        </button>
      </header>
      <div className="fields scroll">
        {field("title", "Название")}
        <textarea
          placeholder="Описание · Markdown"
          value={x.note}
          onChange={(e) => set({ ...x, note: e.target.value })}
        />
        <Markdown value={x.note} />
        {owner === s.owner ? (
          field("list", "Список", "text", Array.from(new Set<string>([...projects, x.list])))
        ) : (
          <p>Общий список · {x.list}</p>
        )}
        <div className="pair">
          {field("day", "Дата", "date")}
          {field("time", "Начало", "time")}
          {field("minutes", "Длительность, мин", "number")}
          {x.time && (
            <label>
              Конец
              <span className="picker">
                <span>
                  {x.minutes
                    ? D.fromISO(x.time).plus({ minutes: x.minutes }).toFormat("HH:mm")
                    : "Не задано"}
                </span>
                <input
                  aria-label="Конец"
                  type="time"
                  value={
                    x.minutes ? D.fromISO(x.time).plus({ minutes: x.minutes }).toFormat("HH:mm") : ""
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    const diff = D.fromISO(v).diff(D.fromISO(x.time!), "minutes").minutes;
                    set({ ...x, minutes: v ? (diff <= 0 ? diff + 1440 : diff) : null });
                  }}
                />
              </span>
            </label>
          )}
          {field("deadline", "Дедлайн", "date")}
        </div>
        <label>
          Приоритет
          <select value={x.priority} onChange={(e) => set({ ...x, priority: +e.target.value })}>
            {[1, 2, 3, 4].map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
        <div className="reminder">
          <label className="checkLine">
            <Bell />
            <span>Уведомить</span>
            <input
              type="checkbox"
              checked={!!x.reminders.length}
              onChange={(e) => set({ ...x, reminders: e.target.checked ? [0] : [] })}
            />
          </label>
          {!!x.reminders.length && (
            <>
              <div className="pills">
                {[0, 10, 15, 30, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={x.reminders.includes(m)}
                    onClick={() =>
                      set({
                        ...x,
                        reminders: x.reminders.includes(m)
                          ? x.reminders.filter((v) => v !== m)
                          : [...x.reminders, m],
                      })
                    }
                  >
                    {m ? (m === 60 ? "1 ч" : m + " мин") : "В начале"}
                  </button>
                ))}
              </div>
              <details>
                <summary>Свой интервал</summary>
                <label>
                  Напомнить за … мин, через запятую
                  <input
                    key={x.reminders.join(",")}
                    defaultValue={x.reminders.join(",")}
                    onBlur={(e) => {
                      const val = e.target.value.trim();
                      if (!/^\d+(?:,\s*\d+)*$/.test(val)) {
                        e.target.value = x.reminders.join(",");
                        return error("Введите минуты через запятую");
                      }
                      set({ ...x, reminders: [...new Set(val.split(",").map(Number))] });
                    }}
                  />
                </label>
              </details>
              <small>
                {!s.account
                  ? "Локальный HTML сохраняет выбор без отправки."
                  : !x.day || !x.time
                    ? "Укажите дату и время начала."
                    : "Каналы доставки доступны в настройках."}
              </small>
            </>
          )}
        </div>
        <label>
          Повтор · дни недели через запятую или интервал в днях
          <input list="freq" value={x.repeat} onChange={(e) => set({ ...x, repeat: e.target.value })} />
        </label>
        <datalist id="freq">
          {["Ежедневно", "Ежемесячно", "После выполнения", "1,2,3,4,5", "2,4"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </datalist>
        {x.repeat && (
          <>
            <label>
              До
              <input
                type="date"
                value={x.until}
                onChange={(e) => set({ ...x, until: e.target.value })}
              />
            </label>
            {field("remaining", "Осталось раз · 0 без ограничения", "number")}
          </>
        )}
        <label>
          <input type="checkbox" checked={x.fixed} onChange={() => set({ ...x, fixed: !x.fixed })} />
          Фиксированное время
        </label>
        <label>
          <input type="checkbox" checked={x.split} onChange={() => set({ ...x, split: !x.split })} />
          Разрешить деление на части
        </label>
        {t.repeat && (
          <label>
            Область правки
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="future">Этот и следующие</option>
              <option value="one">Только этот раз</option>
              <option value="all">Вся серия</option>
            </select>
          </label>
        )}
        {field("section", "Секция")}
        <label>
          Исполнитель
          <select value={x.assignee} onChange={(e) => set({ ...x, assignee: e.target.value })}>
            <option value="">Не назначен</option>
            {participants.map((a: any) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Теги
          <input
            defaultValue={x.tags.join(" ")}
            onChange={(e) => set({ ...x, tags: e.target.value.split(" ") })}
          />
        </label>
        <label>
          Родитель
          <select value={x.parent} onChange={(e) => set({ ...x, parent: e.target.value })}>
            <option value="">Нет</option>
            {all
              .filter((a: Task) => a.id !== t.id && a.owner === owner && a.list === x.list && live(a))
              .map((a: Task) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
          </select>
        </label>
        {x.version > 0 && (
          <button
            type="button"
            onClick={() => editor({ ...task("", x.day), owner: x.owner, list: x.list, parent: x.id })}
          >
            Добавить подзадачу
          </button>
        )}
        {x.check.map((c, i) => (
          <footer key={i}>
            <input
              type="checkbox"
              checked={c.done}
              onChange={() =>
                set({ ...x, check: x.check.map((v) => (v === c ? { ...v, done: !v.done } : v)) })
              }
            />
            <input
              value={c.text}
              onChange={(e) =>
                set({ ...x, check: x.check.map((v) => (v === c ? { ...v, text: e.target.value } : v)) })
              }
            />
          </footer>
        ))}
        <button
          type="button"
          onClick={() => set({ ...x, check: [...x.check, { text: "", done: false }] })}
        >
          <Plus />
          Пункт чек-листа
        </button>
        {owner === s.owner &&
          (x.version ? (
            <>
              <label className="attach">
                <Paperclip />
                Прикрепить файл <small>до 8 МБ</small>
                <input
                  type="file"
                  multiple
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []);
                    e.target.value = "";
                    for (const f of files) {
                      if (!f.size || f.size > 8000000) return error("Нужен непустой файл до 8 МБ");
                      if (!(await run("attachments/" + x.id + "?name=" + encodeURIComponent(f.name), f)))
                        break;
                    }
                  }}
                />
              </label>
              {s.attachments
                ?.filter((a: any) => a.task === x.id)
                .map((a: any) => (
                  <footer key={a.id}>
                    <a download={a.name} href={"/api/v1/attachments/" + a.id}>
                      {a.name}
                    </a>
                    <button
                      type="button"
                      aria-label={"Удалить " + a.name}
                      onClick={() => {
                        if (confirm("Удалить файл " + a.name + "?"))
                          run("attachments/" + a.id + "/delete", {});
                      }}
                    >
                      <Trash2 />
                    </button>
                  </footer>
                ))}
            </>
          ) : (
            <p>Сохраните задачу, чтобы прикрепить файлы.</p>
          ))}
        {x.file && (
          <a href={"data:application/octet-stream;base64," + x.file} download="attachment">
            Скачать вложение
          </a>
        )}
        {x.comments.map((c, i) => (
          <p key={i}>{c}</p>
        ))}
        <button
          type="button"
          onClick={() => {
            const c = prompt("Комментарий");
            if (c) set({ ...x, comments: [...x.comments, c] });
          }}
        >
          Комментировать
        </button>
        <button type="button" onClick={() => save({ ...x, id: crypto.randomUUID(), version: 0 })}>
          Дублировать
        </button>
        <button type="button" onClick={() => save({ ...x, archive: !x.archive })}>
          {x.archive ? "Из архива" : "В архив"}
        </button>
      </div>
      <footer>
        <button
          type="button"
          className="red"
          title="Корзина"
          onClick={() => save({ ...x, deleted: !x.deleted })}
        >
          {x.deleted ? "Восстановить" : <Trash2 />}
        </button>
        <button type="button" onClick={() => save({ ...x, done: !x.done })}>
          {x.done ? "Вернуть" : "Завершить"}
        </button>
        <button
          type="button"
          className="primary"
          onClick={async () => {
            if (!t.repeat || owner !== s.owner || !t.version) return save(x);
            if (await run("tasks/batch", { scope, changes: [{ ...x, exception: scope === "one" }] }))
              editor(null);
          }}
        >
          Сохранить
        </button>
      </footer>
    </>
  );
}
export { Calendar } from "./calendar";
type Recognition = {
  lang: string;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
};
export function Voice({ accept, close, s, configure }: any) {
  const recorder = useRef<MediaRecorder | null>(null),
    speech = useRef<Recognition | null>(null),
    [listening, listen] = useState(false),
    [blob, audio] = useState<Blob>(),
    [sec, tick] = useState(0),
    [level, volume] = useState(0),
    [msg, status] = useState(""),
    [text, type] = useState("");
  const cloud = s.settings.ai && s.settings.limit > 0;
  const browser = window as Window &
    Partial<Record<"SpeechRecognition" | "webkitSpeechRecognition", new () => Recognition>>;
  const Recognize = browser.SpeechRecognition || browser.webkitSpeechRecognition;
  function dictate() {
    if (!Recognize || speech.current) return;
    try {
      const session = new Recognize();
      speech.current = session;
      session.lang = "ru-RU";
      session.onresult = (event) => {
        if (speech.current !== session) return;
        const words = Array.from(event.results, (result) => result[0].transcript)
          .join(" ")
          .trim();
        if (words) type((current) => [current.trim(), words].filter(Boolean).join(" "));
        status(words ? "Проверьте текст" : "Речь не распознана. Попробуйте ещё раз.");
      };
      session.onerror = ({ error }) => {
        if (speech.current === session)
          status(
            error === "not-allowed"
              ? "Разрешите доступ к микрофону в браузере."
              : "Речь не распознана. Повторите или используйте микрофон клавиатуры.",
          );
      };
      session.onend = () => {
        if (speech.current !== session) return;
        speech.current = null;
        listen(false);
        status((current) =>
          current === "Слушаю…" ? "Речь не распознана. Попробуйте ещё раз." : current,
        );
      };
      listen(true);
      status("Слушаю…");
      session.start();
    } catch {
      speech.current = null;
      listen(false);
      status("Используйте микрофон клавиатуры или введите текст.");
    }
  }
  async function transcribe(b: Blob) {
    status("Распознаю…");
    try {
      const transcript = (await api("audio/transcriptions", b)).text;
      type(transcript);
      status("Проверьте текст");
    } catch (e: any) {
      status(e.message);
    }
  }
  useEffect(() => {
    let stopped = false,
      ctx: AudioContext,
      timer: any;
    let active: MediaStream | undefined;
    if (!cloud)
      return () => {
        const session = speech.current;
        speech.current = null;
        session?.abort();
      };
    status("Разрешите микрофон");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status("Для микрофона откройте приложение по HTTPS и разрешите доступ в браузере");
      return;
    }
    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((stream) => {
        if (stopped) {
          stream.getTracks().forEach((t) => {
            t.stop();
          });
          return;
        }
        active = stream;
        const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((v) =>
          MediaRecorder.isTypeSupported(v),
        );
        const r = new MediaRecorder(stream, mimeType ? { mimeType } : undefined),
          chunks: Blob[] = [];
        recorder.current = r;
        ctx = new AudioContext();
        const meter = ctx.createAnalyser();
        ctx.createMediaStreamSource(stream).connect(meter);
        const start = Date.now();
        timer = setInterval(() => {
          const a = new Uint8Array(128);
          meter.getByteFrequencyData(a);
          volume(Math.max(...a));
          tick(Math.floor((Date.now() - start) / 1000));
        }, 200);
        let bytes = 0;
        r.ondataavailable = (e) => {
          bytes += e.data.size;
          chunks.push(e.data);
          if (bytes >= 8500000 && r.state === "recording") r.stop();
        };
        r.onstop = () => {
          clearInterval(timer);
          stream.getTracks().forEach((t) => {
            t.stop();
          });
          if (stopped) return;
          const b = new Blob(chunks, { type: r.mimeType });
          if (!b.size || b.size > 9500000) return status("Проверьте микрофон или сократите запись");
          audio(b);
          transcribe(b);
        };
        r.start(1000);
        status("Идёт запись");
      })
      .catch(() => {
        active?.getTracks().forEach((track) => {
          track.stop();
        });
        if (!stopped) status("Микрофон недоступен. Проверьте разрешения");
      });
    return () => {
      stopped = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      active?.getTracks().forEach((track) => {
        track.stop();
      });
      clearInterval(timer);
      ctx?.close();
    };
  }, [cloud]);
  const recording = msg === "Идёт запись";
  const busy = listening || recording || msg === "Распознаю…";
  return (
    <div className="shade">
      <div className="dialog voicePanel" role="dialog" aria-modal="true" aria-label="Диктовка">
        <header>
          <Mic />
          <h2>Диктовка</h2>
          <button type="button" aria-label="Отмена" onClick={close}>
            <X />
          </button>
        </header>
        {recording && (
          <>
            <meter aria-label="Громкость" value={level} max={255} />
            <button type="button" className="primary" onClick={() => recorder.current?.stop()}>
              Остановить
            </button>
            <small>{sec} с</small>
          </>
        )}
        {!cloud &&
          (Recognize ? (
            <>
              <small>Браузер может передать звук своему сервису распознавания.</small>
              <button
                type="button"
                className="softAction"
                onClick={listening ? () => speech.current?.stop() : dictate}
              >
                {listening ? "Остановить" : "Начать диктовку"}
              </button>
            </>
          ) : (
            <small>
              Нажмите на поле и включите микрофон клавиатуры или подключите OpenAI в настройках.
            </small>
          ))}
        {msg && <small role="status">{msg}</small>}
        {blob && !busy && (
          <button type="button" onClick={() => transcribe(blob)}>
            Распознать повторно
          </button>
        )}
        <textarea
          aria-label="Текст сообщения"
          rows={4}
          placeholder="Введите текст"
          value={text}
          readOnly={busy}
          onChange={(e) => type(e.target.value)}
        />
        <div className="actionPair">
          <button
            type="button"
            className="softAction"
            disabled={busy || !text.trim()}
            onClick={() => accept(text, false)}
          >
            В чат
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || !text.trim()}
            onClick={() => accept(text, true)}
          >
            Отправить
          </button>
        </div>
        {!cloud && (
          <button type="button" disabled={listening} onClick={configure}>
            Настроить OpenAI
          </button>
        )}
      </div>
    </div>
  );
}
export function Extras(c: any) {
  return <Modules {...c} />;
}
const templates: Record<string, string> = {
  Сегодня: "S",
  "Мой день": "M",
  Расписание: "L",
  Привычки: "M",
  Прогресс: "S",
  Ассистент: "S",
  Календарь: "L",
  Фокус: "M",
};
export const defaultWidget = () => ({
  id: crypto.randomUUID(),
  name: "Мой день",
  type: "Мой день",
  size: "M",
  filter: "",
  bottom: false,
  list: "",
  hide: true,
  private: false,
  lines: 5,
  font: 14,
  padding: 12,
  color: "#ed642e",
  bg: "#ffffff",
});
function Widgets({ s, p, patch, projects, run, all, today }: any) {
  const [w, set] = useState(defaultWidget),
    [code, show] = useState(""),
    [write, allow] = useState(false);
  const widgets = p.widgets || [];
  const matches = widgetRows(all, s.owner, today, w);
  const rows = matches.filter((t) => !w.hide || !t.done).slice(0, w.lines);
  const done = matches.filter((t) => t.done).length;
  const heading = <b style={{ color: w.color }}>{w.private ? w.type : w.name}</b>;
  return (
    <>
      <h2>Виджеты Scriptable</h2>
      <p>
        Установите Scriptable отдельно.{" "}
        <a href="/Dayline.js" download>
          Скачать Dayline.js
        </a>
      </p>
      <label>
        <input type="checkbox" checked={write} onChange={() => allow(!write)} />
        Разрешить добавление через Siri
      </label>
      <button type="button" onClick={async () => show((await run("devices/pair", { write }))?.code)}>
        Подключить устройство
      </button>
      {code && <p>Код на 10 минут · {code}</p>}
      {widgets.map((v: any) => (
        <footer key={v.id}>
          <button type="button" onClick={() => set(v)}>
            {v.name} · {v.size}
          </button>
          <small>{v.id}</small>
          <button
            type="button"
            onClick={() => patch({ widgets: widgets.filter((a: any) => a.id !== v.id) })}
          >
            Удалить
          </button>
        </footer>
      ))}
      <h2>Конструктор</h2>
      <div className="pair">
        {[false, true].map((dark) => (
          <div
            key={String(dark)}
            style={{
              background: dark ? "#222" : w.bg,
              color: dark ? "white" : "#222",
              border: "1px solid var(--line)",
              padding: w.padding,
              fontSize: w.font,
              borderRadius: 20,
              overflow: "hidden",
            }}
          >
            {!w.bottom && heading}
            {w.private ? (
              <p>Осталось {matches.length - done}</p>
            ) : w.type === "Ассистент" ? (
              <p>◉ Диктовать</p>
            ) : w.type === "Привычки" ? (
              <>
                {(p.habits || []).slice(0, w.lines).map((h: any) => (
                  <p key={h.id}>
                    {h.name} · {h.entries[today] || 0} / {h.goal}
                  </p>
                ))}
                {!p.habits?.length && <p>Нет привычек</p>}
              </>
            ) : w.type === "Фокус" ? (
              <p>{p.focus?.title || "Нет активной сессии"}</p>
            ) : w.type === "Сегодня" ? (
              <p>
                Осталось {matches.length - done} · {rows[0]?.time || "Без времени"}
              </p>
            ) : w.type === "Прогресс" ? (
              <p>
                <progress max={matches.length || 1} value={done} /> {done} из {matches.length}
              </p>
            ) : (
              <>
                {w.type === "Календарь" && (
                  <p>{D.fromISO(today).setLocale("ru").toFormat("d MMMM yyyy")}</p>
                )}
                {rows.map((t) => (
                  <div key={t.id}>
                    {t.day! < today ? "! " : ""}
                    {t.time} {t.title}
                  </div>
                ))}
                {!rows.length && <p>Нет задач</p>}
              </>
            )}
            {w.bottom && heading}
          </div>
        ))}
      </div>
      <label>
        Название
        <input value={w.name} onChange={(e) => set({ ...w, name: e.target.value })} />
      </label>
      <label>
        Шаблон и размер
        <select
          value={w.type}
          onChange={(e) =>
            set({
              ...w,
              type: e.target.value,
              name: e.target.value,
              size: templates[e.target.value],
              lines: e.target.value === "Мой день" ? 5 : 3,
            })
          }
        >
          {Object.entries(templates).map(([k, v]) => (
            <option key={k} value={k}>
              {k} · {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Список
        <select value={w.list} onChange={(e) => set({ ...w, list: e.target.value })}>
          <option value="">Все</option>
          {projects.map((v: string) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <div className="pair">
        <label>
          Сохранённый фильтр
          <select value={w.filter || ""} onChange={(e) => set({ ...w, filter: e.target.value })}>
            <option value="">Все задачи</option>
            {(p.filters || []).map((q: string) => (
              <option key={q}>{q}</option>
            ))}
          </select>
        </label>
        <label>
          Порядок блоков
          <select
            value={w.bottom ? "bottom" : "top"}
            onChange={(e) => set({ ...w, bottom: e.target.value === "bottom" })}
          >
            <option value="top">Сначала заголовок</option>
            <option value="bottom">Сначала данные</option>
          </select>
        </label>
        {(["lines", "font", "padding", "color", "bg", "hide", "private"] as const).map((k, i) => (
          <label key={k}>
            {
              [
                "Строк",
                "Размер текста",
                "Отступ",
                "Акцент",
                "Фон",
                "Скрыть выполненные",
                "Скрыть названия",
              ][i]
            }
            <input
              type={i < 3 ? "number" : i < 5 ? "color" : "checkbox"}
              value={String(w[k])}
              checked={!!w[k]}
              onChange={(e) =>
                set({
                  ...w,
                  [k]:
                    i < 3
                      ? Math.min(i === 0 ? 5 : 24, Math.max(1, +e.target.value))
                      : i < 5
                        ? e.target.value
                        : e.target.checked,
                })
              }
            />
          </label>
        ))}
      </div>
      <footer>
        <button
          type="button"
          className="primary"
          onClick={() => patch({ widgets: [...widgets.filter((v: any) => v.id !== w.id), w] })}
        >
          Сохранить
        </button>
        <button type="button" onClick={() => set(defaultWidget())}>
          Новый
        </button>
        <button
          type="button"
          onClick={() => set({ ...w, id: crypto.randomUUID(), name: w.name + " 2" })}
        >
          Копировать
        </button>
        <button type="button" onClick={() => set({ ...defaultWidget(), id: w.id })}>
          Сбросить
        </button>
      </footer>
    </>
  );
}
function Focus({ p, patch, all, today }: any) {
  const [time, tick] = useState(Date.now()),
    [mins, length] = useState(25),
    [title, select] = useState(""),
    [rest, pause] = useState(5);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const f = p.focus,
    elapsed = f ? Math.max(0, (f.paused || time) - f.start - f.offset) : 0;
  const value = f ? (f.minutes ? Math.max(0, f.minutes * 60000 - elapsed) : elapsed) : mins * 60000;
  function start(minutes: number, task: string) {
    patch({ focus: { minutes, title: task, start: Date.now(), offset: 0, paused: 0 } });
  }
  return (
    <div className="empty focusPanel">
      <h2>{f?.title || "Фокус"}</h2>
      <h1
        style={{
          background: `conic-gradient(var(--accent) ${f?.minutes ? value / (f.minutes * 600) : 100}%, var(--line) 0)`,
        }}
      >
        {String(Math.floor(value / 60000)).padStart(2, "0")}:
        {String(Math.floor(value / 1000) % 60).padStart(2, "0")}
      </h1>
      {f ? (
        <div className="actionPair">
          <button
            className="primary"
            type="button"
            onClick={() =>
              patch({
                focus: f.paused
                  ? { ...f, paused: 0, offset: f.offset + Date.now() - f.paused }
                  : { ...f, paused: Date.now() },
              })
            }
          >
            {f.paused ? "Продолжить" : "Пауза"}
          </button>
          <button
            type="button"
            onClick={() =>
              patch({ sessions: [...(p.sessions || []), { ...f, day: today, elapsed }], focus: null })
            }
          >
            Завершить
          </button>
        </div>
      ) : (
        <>
          <label>
            Задача
            <select value={title} onChange={(e) => select(e.target.value)}>
              <option value="">Без задачи</option>
              {all.filter(live).map((t: Task) => (
                <option key={t.id}>{t.title}</option>
              ))}
            </select>
          </label>
          <div className="actionPair">
            <label>
              Фокус, мин
              <input
                type="number"
                min="1"
                value={mins || ""}
                onChange={(e) => length(Math.max(0, Math.floor(+e.target.value)))}
              />
            </label>
            <label>
              Перерыв, мин
              <input
                type="number"
                min="1"
                value={rest || ""}
                onChange={(e) => pause(Math.max(0, Math.floor(+e.target.value)))}
              />
            </label>
          </div>
          <div className="actionPair">
            <button
              type="button"
              className="primary"
              disabled={!mins}
              onClick={() => start(mins, title)}
            >
              Начать
            </button>
            <button type="button" disabled={!rest} onClick={() => start(rest, "Перерыв")}>
              Перерыв
            </button>
          </div>
          <button type="button" onClick={() => start(0, title)}>
            <Timer />
            Секундомер
          </button>
        </>
      )}
      <button
        type="button"
        onClick={(e) =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : e.currentTarget.parentElement?.requestFullscreen?.()
        }
      >
        <Maximize2 /> На весь экран
      </button>
    </div>
  );
}
function Modules(c: any) {
  const { view, p, s, patch, all, projects, now, today, logout, go, run, error } = c;
  const [googleWrite, grantWrite] = useState(false),
    [calendars, options] = useState<any[]>([]),
    [day, date] = useState(today),
    [end, until] = useState(today),
    [list, choose] = useState(lists[1]),
    [code, show] = useState(""),
    [role, grant] = useState("reader");
  async function calendarAction(body: Record<string, unknown>) {
    const r = await run("google", body);
    if (!r) return;
    if (r.url) {
      location.href = r.url;
      return;
    }
    if (r.calendars) {
      grantWrite(r.write);
      options(r.calendars);
      return;
    }
    if (body.disconnect) {
      options([]);
      grantWrite(false);
      return;
    }
    if (r.reply) error(r.reply);
    const updated = await run("google", {});
    if (updated?.calendars) {
      options(updated.calendars);
      grantWrite(updated.write);
    }
  }
  const habits = p.habits || [],
    pref = p.preferences || [];
  if (view === "Виджеты") return <Widgets {...c} />;
  if (view === "Фокус") return <Focus {...c} />;
  if (view === "Журнал")
    return s.logs.map((a: any) => (
      <p key={a.id}>
        {new Date(a.date).toLocaleString("ru")} · {a.actor} · {a.source} ·{" "}
        {a.changes.map((t: Task) => t.title).join(", ")}
      </p>
    ));
  if (view === "Привычки")
    return (
      <div className="habitPanel">
        <label className="habitDate">
          <CalendarDays />
          Дата
          <input type="date" value={day} max={today} onChange={(e) => date(e.target.value)} />
        </label>
        {habits.map((h: any, i: number) => {
          const update = (obj: any) =>
            patch({ habits: habits.map((x: any) => (x === h ? { ...x, ...obj } : x)) });
          const count = h.entries[day] || 0;
          const { streak, best } = habitSeries(h, today);
          return (
            <section key={i}>
              <h2>{h.name}</h2>
              <details>
                <summary>
                  Календарь отметок · {D.fromISO(day).setLocale("ru").toFormat("LLLL yyyy")}
                </summary>
                <div
                  style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", overflowX: "auto" }}
                >
                  {Array.from({ length: D.fromISO(day).daysInMonth || 0 }, (_, n) => {
                    const d = D.fromISO(day).set({ day: n + 1 }),
                      k = iso(d);
                    return (
                      <button
                        type="button"
                        key={k}
                        style={{ gridColumn: d.weekday }}
                        disabled={k > today || k < h.start}
                        onClick={() => date(k)}
                        className={k === day ? "active" : ""}
                      >
                        {n + 1}
                        {h.skip.includes(k) ? "–" : h.entries[k] >= h.goal ? "✓" : ""}
                      </button>
                    );
                  })}
                </div>
              </details>
              {h.weekly > 0 && (
                <p>
                  За неделю ·{" "}
                  {Object.keys(h.entries)
                    .filter(
                      (d) =>
                        d >= iso(D.fromISO(day).startOf("week")) &&
                        d <= iso(D.fromISO(day).endOf("week")),
                    )
                    .reduce((n, d) => n + h.entries[d], 0)}{" "}
                  из {h.weekly}
                </p>
              )}
              <p>
                Серия {streak} · лучшая {best} · дни {h.days}
              </p>
              <footer>
                {count} / {h.goal} {h.unit}
                {[-1, 1].map((v) => (
                  <button
                    type="button"
                    key={v}
                    disabled={h.paused}
                    onClick={() => update({ entries: { ...h.entries, [day]: Math.max(0, count + v) } })}
                  >
                    {v > 0 ? "+" : "−"}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    update(
                      h.paused
                        ? {
                            paused: false,
                            pauseStart: null,
                            pauses: [...(h.pauses || []), [h.pauseStart || today, today]],
                          }
                        : { paused: true, pauseStart: today },
                    )
                  }
                >
                  {h.paused ? "Продолжить" : "Пауза"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    update({
                      skip: h.skip.includes(day)
                        ? h.skip.filter((d: string) => d !== day)
                        : [...h.skip, day],
                    })
                  }
                >
                  {h.skip.includes(day) ? "Вернуть день" : "Пропуск"}
                </button>
              </footer>
            </section>
          );
        })}
        <form
          className="habitForm"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const days = f.getAll("days").join("");
            const name = String(f.get("name")).trim();
            if (!name || !days) return error("Укажите название и выберите хотя бы один день.");
            patch({
              habits: [
                ...habits,
                {
                  name,
                  unit: f.get("unit"),
                  goal: +String(f.get("goal")),
                  days,
                  remind: f.get("remind"),
                  weekly: Number(f.get("weekly")),
                  start: day,
                  entries: {},
                  skip: [],
                },
              ],
            });
            e.currentTarget.reset();
          }}
        >
          <h2>Новая привычка</h2>
          <label>
            Название
            <input name="name" required placeholder="Например, читать книгу" />
          </label>
          <div className="actionPair">
            <label>
              Цель в день
              <input type="number" name="goal" min={1} defaultValue={1} />
            </label>
            <label>
              Единица
              <select name="unit">
                <option>раз</option>
                <option>мин</option>
                <option>шт</option>
              </select>
            </label>
          </div>
          <fieldset>
            <legend>Дни недели</legend>
            <div className="dayChoices">
              {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((label, i) => (
                <label key={label}>
                  <input type="checkbox" name="days" value={i + 1} defaultChecked />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="actionPair">
            <label>
              Цель за неделю
              <input name="weekly" type="number" min="0" />
            </label>
            <label>
              Напоминание
              <input name="remind" type="time" />
            </label>
          </div>
          <button type="submit" className="primary">
            <Plus />
            Добавить привычку
          </button>
        </form>
      </div>
    );
  if (view === "Аналитика") {
    const range = (v: string) => v >= day && v <= end,
      summary = stats(all, p.history || [], day, end, s.owner, s.snapshots),
      items = summary.rows,
      done = items.filter((t: Task) => t.done);
    return (
      <>
        <footer>
          {["День", "Неделя", "Месяц"].map((v, i) => (
            <button
              type="button"
              key={v}
              onClick={() => {
                date(iso(now.startOf(["day", "week", "month"][i])));
                until(today);
              }}
            >
              {v}
            </button>
          ))}
        </footer>
        <footer>
          <input type="date" value={day} onChange={(e) => date(e.target.value)} />
          <input type="date" value={end} onChange={(e) => until(e.target.value)} />
        </footer>
        {day > end ? (
          <p>Выберите дату окончания не раньше начала.</p>
        ) : (
          <div className="metrics">
            <section className="goalCard">
              <div>
                <small>Выполнение плана</small>
                <h2>{items.length ? done.length + " из " + items.length : "Нет задач"}</h2>
                <small>
                  {items.length ? "Осталось · " + (items.length - done.length) : "На выбранные даты"}
                </small>
              </div>
              {!!items.length && (
                <div
                  className="goalRing"
                  style={{
                    background:
                      "conic-gradient(var(--accent) " +
                      (100 * done.length) / items.length +
                      "%, var(--line) 0)",
                  }}
                >
                  <strong>{Math.round((100 * done.length) / items.length)}%</strong>
                </div>
              )}
            </section>
            {(
              [
                ["Просрочено", items.filter((t: Task) => overdue(t, today)).length, Clock3, "#df6551"],
                ["Переносы", summary.moved, ArrowRightLeft, "#9476ce"],
                [
                  "В плане",
                  items.reduce((n: number, t: Task) => n + (t.minutes || 0), 0) + " мин",
                  CalendarDays,
                  "#4285ce",
                ],
                [
                  "Фокус",
                  Math.round(
                    (p.sessions || [])
                      .filter((f: any) => range(f.day) && f.title !== "Перерыв")
                      .reduce((n: number, f: any) => n + f.elapsed, 0) / 60000,
                  ) + " мин",
                  Timer,
                  "#329b80",
                ],
              ] as const
            ).map(([name, value, Icon, color]) => (
              <section key={name}>
                <Icon style={{ color }} />
                <small>{name}</small>
                <h2>{value}</h2>
              </section>
            ))}
            {!!items.length && (
              <section className="spanCard">
                <strong>Задачи по спискам</strong>
                {Array.from(new Set(items.map((t) => t.list))).map((l) => {
                  const rows = items.filter((t) => t.list === l);
                  return (
                    <div key={l}>
                      <footer>
                        {l}
                        <span className="space" />
                        {rows.filter((t) => t.done).length} из {rows.length}
                      </footer>
                      <progress value={rows.filter((t) => t.done).length} max={rows.length} />
                    </div>
                  );
                })}
              </section>
            )}
            {habits.map((h: any) => (
              <section key={h.name}>
                <CheckCircle2 />
                <small>{h.name}</small>
                <h2>
                  {Object.keys(h.entries)
                    .filter(range)
                    .reduce((n, k) => n + h.entries[k], 0)}{" "}
                  {h.unit}
                </h2>
                <small>
                  {Object.keys(h.entries)
                    .filter(range)
                    .map((k) => k.slice(5) + " × " + h.entries[k])
                    .join(" · ")}
                </small>
              </section>
            ))}
            <details className="spanCard">
              <summary>Как считаются показатели</summary>
              <p>
                Выполнение — доля завершённых задач из назначенных на период, включая сделанные заранее.
                Просрочено — незакрытые с прошедшей датой или сроком. Переносы считаются по исходным
                датам.
              </p>
              <p>
                В плане — сумма оценок. Фокус — время завершённых сессий без перерывов. С учётом прежних
                назначений в плане было {summary.historical} задач по дням. Первоначальная оценка по
                сохранённым версиям · {summary.originalMinutes} мин.
              </p>
            </details>
          </div>
        )}
      </>
    );
  }
  function dropdown(k: string, label: string, opts: string[]) {
    return (
      <label>
        {label}
        <select value={p[k] || opts[0]} onChange={(e) => patch({ [k]: e.target.value })}>
          {opts.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className="settings">
      <Preferences {...c} />
      {s.account && (
        <section className="accountState">
          <strong>{s.name}</strong>
          <p aria-live="polite">
            {c.offlineMode
              ? "Без сети · в очереди " + (s.queue?.length || 0)
              : "Синхронизация включена · устройств с сеансами " + s.account.sessions}
          </p>
          <small>На втором устройстве откройте {location.origin} и введите то же имя и пароль.</small>
          <button
            type="button"
            onClick={async () => {
              await c.refresh();
              if (navigator.onLine) error("Данные запрошены с сервера");
            }}
          >
            Синхронизировать
          </button>
        </section>
      )}
      {dropdown("theme", "Тема", ["Системная", "Светлая", "Тёмная"])}
      <label>
        Акцент
        <input
          type="color"
          defaultValue={p.accent || brand.accent}
          onBlur={(e) => patch({ accent: e.target.value })}
        />
      </label>
      {dropdown("zone", "Часовой пояс", [
        zone,
        ...Intl.supportedValuesOf("timeZone").filter((v) => v !== zone),
      ])}
      {dropdown("pin", "В нижнем меню", ["Списки", "Фокус", "Привычки", "Аналитика", "Виджеты"])}
      <h2>Планирование</h2>
      <p>
        Предположение по умолчанию · 09:00–18:00, без запаса. На задачу без оценки выделяется 30 минут.
      </p>
      {["start", "end", "gap"].map((k, i) => (
        <label key={k}>
          {["Начало в минутах от полуночи", "Конец в минутах от полуночи", "Запас в минутах"][i]}
          <input
            type="number"
            min={0}
            max={1440}
            defaultValue={p.work?.[k] ?? [540, 1080, 0][i]}
            onBlur={(e) => patch({ work: { ...p.work, [k]: +e.target.value } })}
          />
        </label>
      ))}
      {["sleep", "breaks", "weekends", "commute", "prefer"].map((k, i) => (
        <label key={k}>
          {
            [
              "Сон · ЧЧ:ММ-ЧЧ:ММ",
              "Перерывы · интервалы через запятую",
              "Выходные · 1 пн, 7 вс",
              "Дорога вокруг встреч, мин",
              "Предпочтительное начало в минутах от полуночи",
            ][i]
          }
          <input
            type={i < 3 ? "text" : "number"}
            defaultValue={p.work?.[k]}
            onBlur={(e) => patch({ work: { ...p.work, [k]: i < 3 ? e.target.value : +e.target.value } })}
          />
        </label>
      ))}
      <h2>Подключения</h2>
      <Notifications vapid={s.settings.vapid} devices={s.devices} run={run} />
      {Object.entries({
        google: "Google Calendar · события",
        telegram: "Telegram · команды и напоминания",
      }).map(([k, v]) => (
        <footer key={k}>
          {v}
          <button
            type="button"
            onClick={async () => {
              if (!s.settings[k])
                return error("Укажите ключи " + v.split(" ·")[0] + " в .env и перезапустите сервер");

              if (k === "telegram") show((await run("telegram/pair", {}))?.code);
              if (k === "google") {
                await calendarAction({});
              }
              if (k === "ai") {
                if (!s.settings.limit) return error("Задайте положительный OPENAI_LIMIT на сервере");
                go("Ассистент");
              }
            }}
          >
            {s.settings[k] ? "Настроено" : "Подключить"}
          </button>
        </footer>
      ))}
      {!!calendars.length && (
        <section>
          <h2>Календари Google</h2>
          <p>
            При импорте читаются события. В обратную сторону отправляются только название и интервал
            выбранных событий. Для блока без оценки используется 30 минут. Корзина Dayline не удаляет
            оригинал.
          </p>
          {!googleWrite && (
            <button type="button" onClick={() => calendarAction({ authorizeWrite: true })}>
              Разрешить запись в Google
            </button>
          )}
          {calendars.map((v) => (
            <details key={v.id}>
              <summary>
                {v.name} · {v.active ? "Подключён" : "Не выбран"}
              </summary>
              <button type="button" onClick={() => calendarAction({ calendar: v.id })}>
                {v.active ? "Синхронизировать" : "Импортировать"}
              </button>
              {v.active && (
                <button type="button" onClick={() => calendarAction({ calendar: v.id, pause: true })}>
                  Остановить синхронизацию
                </button>
              )}
              {googleWrite && v.editable && (
                <>
                  <h3>Двусторонняя синхронизация</h3>
                  {all
                    .filter(
                      (t: Task) =>
                        t.owner === s.owner &&
                        live(t) &&
                        t.day &&
                        (t.list !== "Google Calendar" || v.links.some((l: any) => l.id === t.id)),
                    )
                    .map((t: Task) => {
                      const link = v.links.find((l: any) => l.id === t.id);
                      return (
                        <label key={t.id}>
                          <input
                            type="checkbox"
                            checked={!!link?.write}
                            onChange={(e) => {
                              const enabled = e.target.checked;
                              if (
                                !enabled ||
                                confirm(
                                  "Передавать изменения «" + t.title + "» в календарь «" + v.name + "»?",
                                )
                              )
                                calendarAction({
                                  calendar: v.id,
                                  select: { enabled, id: t.id, version: t.version },
                                });
                            }}
                          />
                          {t.title} · {t.day} {t.time}
                        </label>
                      );
                    })}
                </>
              )}
            </details>
          ))}
        </section>
      )}
      {s.settings.google && (
        <footer>
          <button type="button" onClick={() => calendarAction({ reconnect: true })}>
            Переподключить Google
          </button>
          <button type="button" onClick={() => calendarAction({ disconnect: true })}>
            Отключить Google
          </button>
        </footer>
      )}
      <p>
        Платные запросы · {p.usage?.count || 0} из {s.settings.limit || 0} в месяц. {s.settings.model}
      </p>
      {s.settings.ai && (
        <>
          <label>
            Модель чата
            <select
              value={p.model || s.settings.model}
              onChange={(e) => patch({ model: e.target.value })}
            >
              {s.settings.models.map((m: string) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <p>
            Диктовка · {p.usage?.["audio/transcriptions"] || 0} / Чат · {p.usage?.ai || 0}
          </p>
          <small>
            Учитываются начатые запросы, включая ошибки. Сумма в валюте не рассчитывается. В OpenAI
            отправляются сообщение и подходящие названия, даты и предпочтения.
          </small>
        </>
      )}
      <h2>Сводки</h2>
      {["morning", "load", "evening", "weekly"].map((k, i) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={!!p.brief?.[k]}
            onChange={(e) => patch({ brief: { ...p.brief, [k]: e.target.checked } })}
          />
          {
            [
              "Утренний план · 08:00",
              "Перегрузка · 08:15",
              "Вечерний обзор · 20:00",
              "За неделю · вс 20:30",
            ][i]
          }
        </label>
      ))}
      <label>
        Максимум сводок за день
        <input
          type="number"
          min="0"
          max="4"
          defaultValue={p.brief?.limit ?? 2}
          onBlur={(e) => patch({ brief: { ...p.brief, limit: +e.target.value } })}
        />
      </label>
      {["task", "habit", "brief"].map((k) => (
        <label key={k}>
          {k === "task" ? "Напоминания задач" : k === "habit" ? "Привычки" : "Сводки"}
          <select
            value={p.channels?.[k] || p.channel || "Push"}
            onChange={(e) => patch({ channels: { ...p.channels, [k]: e.target.value } })}
          >
            {["Push", "Telegram", "Оба"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
      <details>
        <summary>Доставка и ошибки</summary>
        {s.failures?.map((f: any) => (
          <button type="button" key={f.id} onClick={() => run("retry", { id: f.id })}>
            Повторить от {new Date(f.due).toLocaleString("ru")}
          </button>
        ))}
        {!s.deliveries?.length && <p>Ещё нет отправок</p>}
        {s.deliveries?.map((d: any) => (
          <p key={d.id}>
            {d.channel} ·{" "}
            {d.opened ? "Открыто" : d.accepted ? "Принято сервисом" : "Попыток " + d.attempts}{" "}
            {(d.opened || d.accepted) && new Date(d.opened || d.accepted).toLocaleString("ru")}
          </p>
        ))}
      </details>
      <label>
        Тихие часы, например 22-8
        <input defaultValue={p.quiet} onBlur={(e) => patch({ quiet: e.target.value })} />
      </label>
      <label>
        <input type="checkbox" checked={!!p.private} onChange={() => patch({ private: !p.private })} />
        Скрывать текст
      </label>
      {s.devices
        .filter((d: any) => d.kind !== "push")
        .map((d: any) => (
          <button type="button" key={d.id} onClick={() => run("devices/revoke", { id: d.id })}>
            Отключить {d.kind} · {d.id.slice(0, 5)}
          </button>
        ))}
      <h2>Общие списки</h2>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await run("members/join", { code: new FormData(form).get("code") })) form.reset();
        }}
      >
        <label>
          Код приглашения
          <input name="code" required autoComplete="off" />
        </label>
        <button type="submit">Присоединиться</button>
      </form>
      {s.members.map((m: any) => (
        <section key={JSON.stringify([m.member, m.owner, m.list])}>
          <p>
            {m.list} · {m.member === s.owner ? "Владелец " + m.ownerName : m.name}
          </p>
          {m.owner === s.owner ? (
            <footer>
              <select
                aria-label="Права участника"
                value={m.role}
                onChange={(e) =>
                  run("members", { member: m.member, list: m.list, role: e.target.value })
                }
              >
                <option value="editor">Редактор</option>
                <option value="reader">Читатель</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (confirm("Закрыть доступ к списку для " + m.name + "?"))
                    run("members", { member: m.member, list: m.list, role: "remove" });
                }}
              >
                Отозвать доступ
              </button>
            </footer>
          ) : (
            <small>{m.role === "reader" ? "Читатель" : "Редактор"}</small>
          )}
        </section>
      ))}
      <h2>Пригласить участника</h2>
      <select value={list} onChange={(e) => choose(e.target.value)}>
        {projects.slice(1).map((v: string) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      <select value={role} onChange={(e) => grant(e.target.value)}>
        <option value="reader">Читатель</option>
        <option value="editor">Редактор</option>
      </select>
      <button type="button" onClick={async () => show((await run("invite", { list, role }))?.code)}>
        Пригласить
      </button>
      {code && <p>Код на 10 минут · {code}</p>}
      <h2>Память</h2>
      <label>
        <input type="checkbox" checked={!!p.memory} onChange={() => patch({ memory: !p.memory })} />
        Использовать предпочтения
      </label>
      {pref.map((v: any, i: number) => (
        <footer key={i}>
          <input
            defaultValue={v.text}
            onBlur={(e) =>
              patch({
                preferences: pref.map((a: any) => (a === v ? { ...a, text: e.target.value } : a)),
              })
            }
          />
          {v.date} · {v.source || "вручную"}
          <button type="button" onClick={() => patch({ preferences: pref.filter((a: any) => a !== v) })}>
            <X />
          </button>
        </footer>
      ))}
      <button
        type="button"
        onClick={() => {
          const text = prompt("Предпочтение");
          if (text) patch({ preferences: [...pref, { text, date: today }] });
        }}
      >
        Добавить предпочтение
      </button>
      {!matchMedia("(display-mode: standalone)").matches && (
        <p>В Safari выберите «Поделиться» → «На экран Домой» → «Открывать как веб-приложение».</p>
      )}
      <button type="button" onClick={() => go("Виджеты")}>
        Виджеты
      </button>
      {["json", "csv"].map((k) => (
        <button
          type="button"
          key={k}
          onClick={() => {
            const a = document.createElement("a");
            a.download = "dayline." + k;
            a.href = URL.createObjectURL(
              new Blob([
                k === "json"
                  ? JSON.stringify(s)
                  : all
                      .map((t: Task) =>
                        [t.title, t.list, t.day, t.time]
                          .map(
                            (v) =>
                              '"' +
                              String(v || "")
                                .replace(/^[=+@-]/, "'$&")
                                .replaceAll('"', '""') +
                              '"',
                          )
                          .join(","),
                      )
                      .join("\n"),
              ]),
            );
            a.click();
            URL.revokeObjectURL(a.href);
          }}
        >
          Экспорт {k.toUpperCase()}
        </button>
      ))}
      <button type="button" onClick={() => logout()}>
        Выйти
      </button>
      <button type="button" onClick={() => logout(true)}>
        Выйти на всех устройствах
      </button>
      <details>
        <summary>Удаление аккаунта</summary>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const password = new FormData(e.currentTarget).get("password");
            if (
              confirm("Удалить аккаунт и все личные данные без возможности восстановления?") &&
              (await run("erase", { password }))
            ) {
              await clear();
              location.replace("/today");
            }
          }}
        >
          <input type="password" name="password" required placeholder="Подтвердите пароль" />
          <button type="submit" className="red">
            Удалить аккаунт
          </button>
        </form>
      </details>
    </div>
  );
}
export function ProjectTools({ view, projects, patch, p, all, run, s, go }: any) {
  const rows: Task[] = all.filter(
    (t: Task) => t.owner === s.owner && t.list === view && !t.deleted && !t.archive,
  );
  const templates = p.templates || [];
  async function copy(src: Task[]) {
    const list = prompt("Название нового списка")?.trim();
    if (!list || projects.includes(list)) return;
    const map = new Map(src.map((t) => [t.id, crypto.randomUUID()]));
    const changes = src.map((t) => ({
      ...t,
      id: map.get(t.id),
      parent: map.get(t.parent) || "",
      list,
      version: 0,
      done: false,
      comments: [],
      check: t.check.map((c) => ({ ...c, done: false })),
      series: "",
      completed: "",
    }));
    if (await run("project", { list, changes, revision: s.revision })) go(list);
  }
  return (
    <details>
      <summary>Проект · {p.folders?.[view] || view}</summary>
      <button
        type="button"
        onClick={() => {
          const folder = prompt("Папка и проект через /", p.folders?.[view] || "");
          if (folder !== null) patch({ folders: { ...p.folders, [view]: folder } });
        }}
      >
        Изменить папку и проект
      </button>
      <button type="button" onClick={() => copy(rows)}>
        Копировать список
      </button>
      <button
        type="button"
        onClick={() =>
          patch({
            templates: [
              ...templates,
              { name: view, rows: rows.map((t) => ({ ...t, file: "", comments: [] })) },
            ],
          })
        }
      >
        Сохранить шаблон
      </button>
      {templates.map((v: any, i: number) => (
        <button key={i} type="button" onClick={() => copy(v.rows)}>
          Из шаблона · {v.name}
        </button>
      ))}
    </details>
  );
}
