import { z } from "zod";
import { schema } from "../lib/domain";
import { writeFileSync } from "node:fs";
const paths: Record<string, any> = {};
const task = { $ref: "#/components/schemas/Task" },
  tasks = { type: "array", items: task },
  object = { type: "object", additionalProperties: true };
const result = {
  type: "object",
  properties: {
    action: { type: "string" },
    changes: tasks,
    proposal: { type: "string" },
    reply: { type: "string" },
  },
};
const content = (schema: any) => ({ "application/json": { schema } });
function route(path: string, method: string, input = object, output: any = object) {
  const get = method === "get",
    parameters: any[] = [];
  if (!get)
    parameters.push({
      name: "Idempotency-Key",
      in: "header",
      required: true,
      schema: { type: "string" },
    });
  if (path.includes("{id}"))
    parameters.push({ name: "id", in: "path", required: true, schema: { type: "string" } });
  if (get && path === "tasks") parameters.push({ name: "q", in: "query", schema: { type: "string" } });
  if (["agenda", "availability"].includes(path))
    parameters.push({ name: "day", in: "query", schema: { type: "string", format: "date" } });
  paths["/" + path] ??= {};
  const target = paths["/" + path];
  target[method] = {
    parameters,
    ...(get
      ? {}
      : {
          requestBody: {
            required: true,
            content:
              path === "audio/transcriptions"
                ? { "audio/*": { schema: { type: "string", format: "binary" } } }
                : content(input),
          },
        }),
    responses: {
      200: { description: "Успешно", content: content(output) },
      409: { description: "Конфликт версий" },
      default: {
        description: "Ошибка",
        content: content({
          type: "object",
          properties: {
            requestId: { type: "string" },
            code: { type: "string" },
            message: { type: "string" },
            current: task,
          },
        }),
      },
    },
  };
}
route("integrations/openai","post");
route("attachments/{id}", "get");
route("attachments/{id}", "post");
paths["/attachments/{id}"].post.parameters.push({
  name: "name",
  in: "query",
  required: true,
  schema: { type: "string" },
});
const binary = { "application/octet-stream": { schema: { type: "string", format: "binary" } } };
paths["/attachments/{id}"].post.requestBody.content = binary;
paths["/attachments/{id}"].get.responses[200].content = binary;
for (const name of [
  "occurrences",
  "attachments/{id}/delete",
  "retry",
  "opened",
  "members",
  "members/join",
])
  route(name, "post");
route("tasks", "get", object, tasks);
route("tasks", "post", task as any, result);
route("tasks/{id}", "get", object, task);
route("tasks/{id}", "patch", task as any, result);
route(
  "tasks/batch",
  "post",
  { type: "object", required: ["changes"], properties: { changes: tasks } } as any,
  result,
);
route(
  "assistant/messages",
  "post",
  { type: "object", required: ["text"], properties: { text: { type: "string" } } } as any,
  result,
);
for (const path of [
  "agenda",
  "availability",
  "habits",
  "focus",
  "stats",
  "widgets",
  "widgets/{id}/snapshot",
  "sync",
  "integrations",
])
  route(path, "get");
for (const path of [
  "plans",
  "audio/transcriptions",

  "actions/{id}/confirm",
  "actions/{id}/cancel",
  "actions/{id}/undo",
  "habits",
  "focus",
  "widgets",
  "devices/pair",
  "devices/exchange",
  "push/subscriptions",
  "login",
  "logout",
  "profile",
  "invite",
  "ai",
  "google",
  "shortcut",
  "devices/revoke",
  "push/test",
  "telegram/pair",
  "project",
  "erase",
])
  route(path, "post");
writeFileSync(
  "openapi.json",
  JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: "Dayline", version: "1.0.0" },
      servers: [{ url: "/api/v1" }],
      components: { schemas: { Task: z.toJSONSchema(schema) } },
      paths,
    },
    null,
    2,
  ),
);
