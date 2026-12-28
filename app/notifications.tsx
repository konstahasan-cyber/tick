import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
interface Device {
  id: string;
  kind: string;
  label?: string;
}
type Props = {
  vapid: string;
  devices: Device[];
  run: (path: string, data: unknown) => Promise<unknown>;
};
async function fingerprint(sub: PushSubscription) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.endpoint));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}
export function Notifications({ vapid, devices, run }: Props) {
  const [active, setActive] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone =
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone;
  const unavailable = !vapid
    ? "На сервере не настроены ключи VAPID."
    : ios && !standalone
      ? "В Safari выберите «Поделиться» → «На экран Домой». Включите «Открывать как веб-приложение» и откройте Dayline с иконки."
      : !isSecureContext
        ? "Откройте сайт по HTTPS."
        : !("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)
          ? "Push не поддерживается. Можно подключить Telegram."
          : Notification.permission === "denied"
            ? "Разрешите уведомления в настройках браузера или iPhone и обновите страницу."
            : "";
  const subscriptions = devices.filter((d) => d.kind === "push");
  const here = subscriptions.some((d) => d.id === active);
  useEffect(() => {
    if (!unavailable)
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => reg?.pushManager.getSubscription())
        .then(async (sub) => setActive(sub ? await fingerprint(sub) : ""))
        .catch(() => setMessage("Не удалось проверить подписку"));
  }, [unavailable]);
  async function attempt(job: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await job();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Не удалось подключить устройство");
    } finally {
      setBusy(false);
    }
  }
  async function enable() {
    if ((await Notification.requestPermission()) !== "granted")
      throw Error("Разрешение не получено. Проверьте настройки уведомлений.");
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.active) throw Error("Модуль уведомлений ещё не запущен. Обновите страницу и повторите.");
    const key = Uint8Array.from(atob(vapid.replace(/-/g, "+").replace(/_/g, "/")), (v) =>
      v.charCodeAt(0),
    );
    let sub = await reg.pushManager.getSubscription();
    if (
      sub &&
      sub.options.applicationServerKey &&
      new Uint8Array(sub.options.applicationServerKey).toString() !== key.toString()
    ) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    if (
      await run("push/subscriptions", {
        ...sub.toJSON(),
        label: ios ? "iPhone / iPad" : navigator.platform || "Браузер",
      })
    ) {
      setActive(await fingerprint(sub));
      setMessage("Уведомления включены. Отправьте тест на это устройство.");
    }
  }
  return (
    <section className="accountState">
      <strong>
        <Bell /> Уведомления
      </strong>
      <p>
        Получайте напоминания, когда приложение закрыто. Укажите дату, время и за сколько минут напомнить
        в карточке задачи. Для отправки в момент начала укажите 0.
      </p>
      {unavailable ? (
        <p>{unavailable}</p>
      ) : here ? (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            attempt(async () => {
              if (await run("push/test", { id: active }))
                setMessage("Push-сервис принял сообщение. Проверьте уведомления на устройстве.");
            })
          }
        >
          Тестовое уведомление
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={() => attempt(enable)}>
          Включить на этом устройстве
        </button>
      )}
      <div role="status">{busy ? "Проверяю…" : message}</div>
      {subscriptions.map((d) => (
        <div key={d.id}>
          <small>
            {d.id === active ? "Это устройство" : d.label || "Браузер"} · {d.id.slice(0, 5)}
          </small>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              attempt(async () => {
                if (!(await run("devices/revoke", { id: d.id }))) return;
                if (d.id === active) {
                  const reg = await navigator.serviceWorker.getRegistration();
                  await (await reg?.pushManager.getSubscription())?.unsubscribe();
                  setActive("");
                }
                setMessage("Доставка прекращена");
              })
            }
          >
            Отключить
          </button>
        </div>
      ))}
    </section>
  );
}
