const cacheName = "dayline-9";
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cacheName)
      .then((c) => c.addAll(["/today", "/192.png", "/512.png", "/manifest.webmanifest"]))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("dayline-") && k !== cacheName).map((k) => caches.delete(k)),
        ),
      )
      .then(() => clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== "GET" || u.pathname.startsWith("/api/"))
    return;
  if (
    e.request.mode === "navigate" ||
    u.pathname.startsWith("/_next/static/") ||
    u.pathname.endsWith(".png")
  )
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          if (r.ok) {
            const copy = r.clone();
            caches
              .open(cacheName)
              .then((c) => c.put(e.request, copy))
              .catch(() => {});
          }
          return r;
        })
        .catch(async () => (await caches.match(e.request)) || (await caches.match("/today"))),
    );
});
self.addEventListener("push", (e) => {
  const m = e.data.json();
  e.waitUntil(
    self.registration.showNotification(m.title, {
      icon: "/192.png",
      data: { id: m.id, delivery: m.delivery },
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { id, delivery } = e.notification.data;
  e.waitUntil(
    Promise.all([
      clients.openWindow(id ? "/tasks/" + id : "/today"),
      fetch("/api/v1/opened", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ delivery }),
      }),
    ]),
  );
});
self.addEventListener("message", (e) => {
  if (e.data?.type !== "SHELL") return;
  const files = e.data.paths.filter((p) => typeof p === "string" && p.startsWith("/_next/static/"));
  e.waitUntil(caches.open(cacheName).then((c) => c.addAll(files)));
});
