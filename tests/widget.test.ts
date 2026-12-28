import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
test("Scriptable · автономная сводка и отказ с очисткой", async () => {
  const source = readFileSync("widgets/Dayline.js", "utf8");
  assert.equal(source, readFileSync("public/Dayline.js", "utf8"));
  const files = new Map<string, string>(),
    lines: string[] = [];
  let status = 200,
    linked = true;
  const summary = {
    w: {
      lines: 5,
      bottom: false,
      type: "Мой день",
      font: 14,
      padding: 10,
      name: "Мой день",
      bg: "#ffffff",
      color: "#ed642e",
    },
    updated: Date.now(),
    total: 3,
    done: 1,
    focus: { title: "Семинар", paused: true },
    habits: [["Чтение", 1, 2]],
    today: "2026-01-12",
    rows: [{ title: "Университет", time: "10:00", id: "x" }],
  };
  class Color {
    static dynamic() {}
    static black() {}
    static white() {}
  }
  class Widget {
    addImage() {
      return {};
    }
    setPadding() {}
    addSpacer() {}
    addText(s: string) {
      lines.push(s);
      return {};
    }
  }
  const env = {
    config: { runsInWidget: true, widgetFamily: "medium" },
    args: { widgetParameter: "12345678-1234-1234-1234-123456789012" },
    Keychain: {
      contains: () => linked,
      get: () => JSON.stringify({ url: "https://test.invalid", token: "fixture" }),
      remove: () => {
        linked = false;
      },
    },
    UUID: { string: () => crypto.randomUUID() },
    FileManager: {
      local: () => ({
        libraryDirectory: () => "",
        joinPath: (a: string, b: string) => a + "/" + b,
        fileExists: (f: string) => files.has(f),
        writeString: (f: string, v: string) => files.set(f, v),
        readString: (f: string) => files.get(f),
        createDirectory: (f: string) => files.set(f, ""),
        remove: () => files.clear(),
      }),
    },
    Request: class {
      response = { statusCode: status };
      async loadString() {
        if (!status) throw Error("offline");
        return JSON.stringify(summary);
      }
    },
    ListWidget: Widget,
    Color,
    Size: class {},
    Rect: class {},
    DrawContext: class {
      setFillColor() {}
      fillEllipse() {}
      getImage() {
        return {};
      }
    },
    Font: { regularMonospacedSystemFont: () => {}, boldSystemFont: () => {}, systemFont: () => {} },
    Script: { setWidget: () => {}, complete: () => {} },
  };
  async function run() {
    lines.length = 0;
    await runInNewContext("(async()=>{" + source + "})()", env, { timeout: 1000 });
    return lines.join(" ");
  }
  assert.match(await run(), /Университет/);
  for (const [name, pattern] of Object.entries({
    Сегодня: /2 10:00/,
    Расписание: /Университет/,
    Привычки: /Чтение.*1 \/ 2/,
    Прогресс: /1 \/ 3/,
    Фокус: /Семинар Пауза/,
    Ассистент: /Диктовать/,
    Календарь: /31.*Университет/,
  })) {
    summary.w.type = name;
    assert.match(await run(), pattern);
  }
  summary.w.type = "Мой день";
  summary.w.bottom = true;
  assert.match(await run(), /Университет.*Мой день/);
  status = 0;
  assert.match(await run(), /Университет.*Устарело/);
  status = 401;
  assert.doesNotMatch(await run(), /Университет/);
  assert.equal(files.size, 0);
  assert.equal(linked, false);
});
