import test from "node:test";
import assert from "node:assert/strict";
import { checkWrite } from "../lib/request-guard";
const url = "https://planner.example.org:9443";
const headers = (origin: string, key = crypto.randomUUID() as string) =>
  new Headers({
    Origin: origin,
    "Idempotency-Key": key,
    Host: "127.0.0.1:3876",
    "X-Forwarded-Host": "planner.example.org",
  });
test("Внешний HTTPS на 9443 не зависит от внутреннего порта 3876", () => {
  for (const origin of [url, url + "/", url + ", " + url, url.toUpperCase()]) {
    assert.equal(checkWrite(headers(origin), " " + url + "/ "), null);
  }
  assert.equal(checkWrite(headers("https://example.org"), "https://example.org:443/"), null);
});
test("Чужой источник и другой порт запрещены, даже если подставить Host", () => {
  for (const origin of [
    "null",
    "https://planner.example.org",
    "http://planner.example.org:9443",
    url + "/test",
    url + ", https://untrusted.example.org",
    "https://other.example.org:9443",
    url + "@evil.test",
  ]) {
    const h = headers(origin);
    h.set("host", "planner.example.org:9443");
    h.set("x-forwarded-host", "planner.example.org:9443");
    assert.equal(checkWrite(h, url)?.status, 403);
  }
  assert.equal(checkWrite(headers(url), undefined)?.code, "DAY_APP_URL");
});
test("Ключ обязателен, ошибки различимы, Scriptable без Origin работает", () => {
  assert.equal(checkWrite(new Headers(), url)?.code, "DAY_KEY_MISSING");
  assert.equal(checkWrite(headers(url, "a".repeat(151)), url)?.code, "DAY_KEY_LENGTH");
  assert.equal(checkWrite(new Headers({ "Idempotency-Key": crypto.randomUUID() }), url), null);
});
