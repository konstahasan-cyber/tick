import { build } from "esbuild";
import { readFileSync as read, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const file = (p) => read(p, "utf8");
const uri = (p, mime) => "data:" + mime + ";base64," + read(p).toString("base64");
const icon = uri("public/192.png", "image/png");
function replaceBlock(s, start, end, body = "") {
  const a = s.indexOf(start),
    b = s.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw Error(start);
  return s.slice(0, a) + body + s.slice(b);
}
const result = await build({
  stdin: {
    contents: `import {createRoot} from "react-dom/client";import Page from "./app/[[...slug]]/page";import {brand} from "./lib/domain";brand.icon="${icon}";createRoot(document.getElementById("root")).render(<Page/>)`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "browser",
  jsx: "automatic",
  minify: true,
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "local",
      setup(ctx) {
        ctx.onResolve({ filter: /lib\/client$/ }, () => ({ path: resolve("standalone/local.mjs") }));
        ctx.onLoad({ filter: /\/page\.tsx$/ }, ({ path }) => {
          let s = file(path);
          s = replaceBlock(s, '    if ("serviceWorker" in navigator', "    document.addEventListener");
          s = replaceBlock(s, "    const es = new EventSource", "  }, [s?.owner, s?.revision]);");
          s = s
            .replace("if (!navigator.onLine || offlineMode)", "if (false)")
            .replace("⌘ K", "Ctrl K")
            .replace(
              "Скажите или напишите, что нужно сделать. Я разберу задачи и даты.",
              "Напишите несколько дел одной фразой. Для диктовки в Windows нажмите Win + H в поле ввода.",
            )
            .replace(
              '["Что у меня сегодня?", "Покажи план на завтра"]',
              '["Что у меня сегодня?", "Завтра в десять универ, в шесть вечера зал на полтора часа и купить хлеб"]',
            );
          s = s.replaceAll(
            "onClick={() => record(true)}",
            'onClick={e=>{const f=e.currentTarget.closest("form")?.querySelector("input,textarea")||document.querySelector("[aria-label=Сообщение]");f?.focus();error("Для диктовки в Windows нажмите Win + H")}}',
          );
          return { loader: "tsx", contents: s };
        });
        ctx.onLoad({ filter: /\/extras\.tsx$/ }, ({ path }) => {
          let s = file(path);
          s = replaceBlock(
            s,
            "      <p>\n        Установите Scriptable",
            "      {widgets.map",
            "<p>В локальной версии можно настроить виджет и посмотреть, как он будет выглядеть. Подключение iPhone требует сервера.</p>",
          );
          s = replaceBlock(
            s,
            "      <h2>Подключения",
            '      <button type="button" onClick={() => go("Виджеты")}',
            "<h2>Локальный режим</h2><p>Данные хранятся в этом браузере. Для облачной синхронизации, ИИ, напоминаний и подключений нужна серверная версия.</p>",
          );
          s = replaceBlock(
            s,
            '      <button type="button" onClick={() => logout()}',
            "    </div>\n  );\n}\nexport function ProjectTools",
            '<h2>Данные в браузере</h2><button type="button" onClick={()=>run("empty",{})}>Начать с чистого листа</button><button type="button" onClick={()=>run("reset",{})}>Вернуть примеры</button>\n',
          );
          s = s
            .replaceAll("8 МБ", "1 МБ")
            .replace("8000000", "1000000")
            .replace('href={"/api/v1/attachments/" + a.id}', "href={a.url}")
            .replace("Напомнить за … мин, через запятую", "Напоминания · мин (без отправки)");
          return { loader: "tsx", contents: s };
        });
      },
    },
  ],
});
const css = file("app/style.css").replace("/hills.svg", uri("public/hills.svg", "image/svg+xml"));
const js = result.outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script");
writeFileSync(
  "../Dayline.html",
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data: blob:;style-src 'unsafe-inline';script-src 'unsafe-inline';connect-src 'none'"><title>Dayline · Локальная версия</title><link rel="icon" href="${icon}"><style>${css}</style></head><body><div id="root">Откройте этот файл в актуальной версии Edge или Chrome с включённым JavaScript.</div><script>${js}</script></body></html>`,
);
