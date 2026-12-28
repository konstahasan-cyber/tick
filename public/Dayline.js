// Dayline · импортируйте в Scriptable. В параметре виджета укажите только ID.
const key = "dayline.device";
const fm = FileManager.local();
const cache = fm.joinPath(fm.libraryDirectory(), "dayline-cache");
const clean = () => {
  if (fm.fileExists(cache)) fm.remove(cache);
};
async function request(url, path, token, body) {
  const r = new Request(url + "/api/v1/" + path);
  r.timeoutInterval = 12;
  r.headers = { "Content-Type": "application/json", "Idempotency-Key": UUID.string() };
  if (token) r.headers = { ...r.headers, Authorization: "Bearer " + token };
  if (body) {
    r.method = "POST";
    r.body = JSON.stringify(body);
  }
  const result = await r.loadString();
  if ([401, 403].includes(r.response.statusCode)) {
    clean();
    if (r.response.statusCode === 401 && Keychain.contains(key)) Keychain.remove(key);
    throw Error("Нет доступа");
  }
  if (r.response.statusCode >= 400) throw Error("Проверьте подключение");
  return JSON.parse(result);
}
async function pair() {
  const a = new Alert();
  a.title = "Подключить Dayline";
  a.addTextField("https://ваш-домен");
  a.addSecureTextField("Одноразовый код");
  a.addAction("Подключить");
  a.addCancelAction("Отмена");
  if ((await a.presentAlert()) < 0) return;
  const url = a.textFieldValue(0).trim().replace(/\/$/, "");
  if (!/^https:\/\/[a-zA-Z0-9.:-]+$/.test(url)) throw Error("Укажите адрес HTTPS");
  const data = await request(url, "devices/exchange", null, { code: a.textFieldValue(1).trim() });
  clean();
  Keychain.set(key, JSON.stringify({ url, token: data.token }));
}
async function widget(device) {
  const id = args.widgetParameter || "";
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Введите ID виджета");
  const file = fm.joinPath(cache, id);
  let data,
    stale = false;
  try {
    data = await request(device.url, "widgets/" + id + "/snapshot", device.token);
    if (!fm.fileExists(cache)) fm.createDirectory(cache);
    fm.writeString(file, JSON.stringify(data));
  } catch (e) {
    if (!fm.fileExists(file)) throw e;
    data = JSON.parse(fm.readString(file));
    stale = true;
  }
  const { w, rows, total, done, today } = data;
  const v = new ListWidget(),
    root = device.url,
    small = config.widgetFamily === "small";
  v.url = root + (w.type === "Ассистент" ? "/capture/voice" : "/today");
  v.backgroundColor = Color.dynamic(new Color(w.bg), new Color("#1e2024"));
  v.setPadding(w.padding, w.padding, w.padding, w.padding);
  function line(s, bold = false, url = null, size = w.font) {
    const t = v.addText(String(s));
    t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.7;
    t.textColor = bold ? new Color(w.color) : Color.dynamic(Color.black(), Color.white());
    if (!small && url) t.url = root + url;
    return t;
  }
  if (!w.bottom) line(w.name, true, "/today");
  v.addSpacer(5);
  if (w.private) line("Осталось " + (total - done));
  else if (w.type === "Ассистент") line("◉ Диктовать", true, "/capture/voice", 18);
  else if (w.type === "Фокус") {
    const f = data.focus;
    line(f ? f.title || "Фокус" : "Нет сессии");
    if (f)
      line(
        f.paused
          ? "Пауза"
          : f.minutes
            ? "До " +
              new Date(f.start + f.offset + f.minutes * 60000).toLocaleTimeString("ru-RU").slice(0, 5)
            : "Секундомер",
      );
  } else if (w.type === "Привычки") {
    for (const h of (data.habits || []).slice(0, w.lines)) line(h[0] + "  " + h[1] + " / " + h[2]);
  } else if (w.type === "Прогресс") {
    const ctx = new DrawContext();
    ctx.size = new Size(72, 72);
    ctx.opaque = false;
    for (let i = 0; i < 100; i++) {
      ctx.setFillColor(new Color(total && i < (100 * done) / total ? w.color : "#cccccc"));
      ctx.fillEllipse(
        new Rect(33 + 30 * Math.sin((i * Math.PI) / 50), 33 - 30 * Math.cos((i * Math.PI) / 50), 6, 6),
      );
    }
    const img = v.addImage(ctx.getImage());
    img.imageSize = new Size(44, 44);
    line(done + " / " + total);
  } else if (w.type === "Сегодня") {
    line(String(total - done), true, null, 26);
    line(rows[0]?.time || "Без времени");
  } else {
    if (w.type === "Календарь") {
      const d = new Date(today + "T12:00:00"),
        a = new Date(d.getFullYear(), d.getMonth(), 1);
      let days = "   ".repeat((a.getDay() + 6) % 7);
      while (a.getMonth() === d.getMonth()) {
        days += String(a.getDate()).padStart(2, " ") + " ";
        a.setDate(a.getDate() + 1);
      }
      for (const part of days.match(/.{1,21}/g)) line(part).font = Font.regularMonospacedSystemFont(12);
    }
    for (const t of rows)
      line((t.day < today ? "! " : "") + (t.time || "—") + "  " + t.title, false, "/tasks/" + t.id);
    if (!rows.length) line("Нет задач");
  }
  if (w.bottom) line(w.name, true, "/today");
  v.addSpacer();
  line(
    (stale ? "Устарело · " : "") + new Date(data.updated).toLocaleString("ru-RU"),
    false,
    null,
    10,
  ).textOpacity = 0.65;
  v.refreshAfterDate = new Date(Date.now() + 900000);
  Script.setWidget(v);
}
if (config.runsInWidget) {
  try {
    await widget(JSON.parse(Keychain.get(key)));
  } catch (e) {
    const w = new ListWidget();
    w.addText("Dayline · " + (Keychain.contains(key) ? e.message : "Подключите устройство"));
    Script.setWidget(w);
  }
} else if (args.shortcutParameter) {
  const d = JSON.parse(Keychain.get(key));
  const r = await request(d.url, "shortcut", d.token, { text: String(args.shortcutParameter) });
  Script.setShortcutOutput(r.url || "Создано задач: " + r.count);
} else await pair();
Script.complete();
