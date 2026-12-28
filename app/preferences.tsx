import { useState } from "react";
import { ArrowUp, ArrowDown, Sparkles, SlidersHorizontal } from "lucide-react";
export function Preferences({ s, sidebar, sections, patch, run, enableAI }: any) {
  const [message, note] = useState("");
  const [pending, wait] = useState(false);
  const { ai, limit, personal, canStore } = s.settings;
  function shift(i: number, delta: number) {
    const copy = [...sidebar];
    copy.splice(i + delta, 0, ...copy.splice(i, 1));
    patch({ sidebar: copy });
  }
  return (
    <>
      <section className="pref" id="openai">
        <h2>
          <Sparkles /> OpenAI API
        </h2>
        {!s.account ? (
          <p>
            Вы открыли локальный HTML. Для ChatGPT и диктовки запустите серверную версию Dayline, войдите
            и вставьте API-ключ здесь, в «Настройки» → «OpenAI API». В HTML ключи не сохраняются. Для
            системной диктовки нажмите Win + H.
          </p>
        ) : (
          <>
            <strong>
              {personal ? "Личный ключ сохранён" : ai ? "Ключ задан на сервере" : "Подключить ChatGPT"}
            </strong>
            <p>
              Для текстовых ответов и диктовки нужен{" "}
              <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">
                ключ OpenAI API
              </a>
              . Запросы оплачиваются отдельно от подписки ChatGPT. Ключ шифруется на сервере и действует
              только для вашего аккаунта.
            </p>
            {canStore ? (
              <form
                autoComplete="off"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget,
                    data = new FormData(form);
                  wait(true);
                  note("");
                  const r = await run("integrations/openai", {
                    apiKey: data.get("apiKey") || undefined,
                    limit: Number(data.get("limit")),
                  });
                  wait(false);
                  if (r) {
                    form.reset();
                    enableAI(Number(data.get("limit")) > 0);
                    note("Сохранено. Проверка ключа произойдёт при первом запросе.");
                  }
                }}
              >
                <label>
                  {personal ? "Новый API-ключ · оставьте пустым для смены лимита" : "API-ключ OpenAI"}
                  <input
                    name="apiKey"
                    type="password"
                    autoComplete="new-password"
                    placeholder="sk-…"
                    required={!personal}
                    minLength={19}
                    maxLength={503}
                  />
                </label>
                <label>
                  Лимит обращений в месяц · 0 отключает запросы
                  <input
                    key={String(personal) + limit}
                    name="limit"
                    type="number"
                    min="0"
                    max="100000"
                    required
                    defaultValue={personal ? limit : 0}
                  />
                </label>
                <button className="primary" disabled={pending} type="submit">
                  {personal ? "Сохранить изменения" : "Сохранить ключ"}
                </button>
                {personal && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={async () => {
                      if (
                        confirm(
                          "Удалить личный ключ? Если настроен общий ключ сервера, он останется доступен.",
                        )
                      ) {
                        wait(true);
                        if (await run("integrations/openai", { remove: true })) {
                          enableAI(false);
                          note("Личный ключ удалён.");
                        }
                        wait(false);
                      }
                    }}
                  >
                    Удалить ключ
                  </button>
                )}
              </form>
            ) : (
              <p>
                Для сохранения личного ключа задайте TOKEN_KEY в файле .env на сервере и перезапустите
                приложение. Можно указать OPENAI_API_KEY и OPENAI_LIMIT прямо в .env.
              </p>
            )}
            <small aria-live="polite">{message}</small>
            {ai && (
              <p>
                {limit
                  ? "Лимит запросов в месяц · " + limit
                  : "Платные операции отключены. Укажите положительный лимит."}
              </p>
            )}
          </>
        )}
      </section>
      <details id="sidebar" className="pref">
        <summary>
          <SlidersHorizontal /> Боковое меню
        </summary>
        <p>Скрытые разделы останутся в меню «Ещё».</p>
        {[...sidebar, ...sections.filter((v: string) => !sidebar.includes(v))].map(
          (v: string, i: number) => (
            <div className="navChoice" key={v}>
              <label>
                <input
                  type="checkbox"
                  checked={sidebar.includes(v)}
                  onChange={(e) =>
                    patch({
                      sidebar: e.target.checked
                        ? [...sidebar, v]
                        : sidebar.filter((x: string) => x !== v),
                    })
                  }
                />
                {v}
              </label>
              {i < sidebar.length && (
                <>
                  <button
                    type="button"
                    aria-label={v + " выше"}
                    disabled={!i}
                    onClick={() => shift(i, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    aria-label={v + " ниже"}
                    disabled={i === sidebar.length - 1}
                    onClick={() => shift(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                </>
              )}
            </div>
          ),
        )}
        <button type="button" onClick={() => patch({ sidebar: sections.slice(0, 9) })}>
          Сбросить меню
        </button>
      </details>
    </>
  );
}
