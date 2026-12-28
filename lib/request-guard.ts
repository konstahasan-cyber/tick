// Only compare to the configured public URL. A reverse proxy may change Host
// and X-Forwarded-* to the internal listener, or repeat an identical Origin.
export function publicOrigin(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function checkWrite(headers: Headers, configuredUrl: string | undefined) {
  const key = headers.get("idempotency-key")?.trim();
  if (!key)
    return {
      status: 403,
      code: "DAY_KEY_MISSING",
      message: "В приложении отсутствует заголовок Idempotency-Key. Проверьте прокси.",
    };
  if (key.length > 150)
    return {
      status: 403,
      code: "DAY_KEY_LENGTH",
      message: "Idempotency-Key длиннее 150 символов. Проверьте повторы заголовка.",
    };
  const origin = headers.get("origin");
  // Non-browser clients such as Scriptable omit Origin, but must supply the key.
  if (origin === null) return null;
  const expected = publicOrigin(configuredUrl);
  if (!expected)
    return {
      status: 503,
      code: "DAY_APP_URL",
      message: "В контейнере app не задан корректный APP_URL.",
    };
  for (const entry of origin.split(",")) {
    const value = entry.trim();
    if (!/^https?:\/\/[^\s/?#@\\]+\/?$/i.test(value) || !publicOrigin(value))
      return {
        status: 403,
        code: "DAY_ORIGIN_INVALID",
        message: "Некорректный Origin. Проверьте передачу заголовка через прокси.",
      };
    if (publicOrigin(value) !== expected)
      return {
        status: 403,
        code: "DAY_ORIGIN_MISMATCH",
        message:
          "Origin не совпадает с APP_URL контейнера app. Проверьте протокол, домен и внешний порт.",
      };
  }
  return null;
}
