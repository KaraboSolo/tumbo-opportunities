// TUMBO Bets service worker: makes the site installable, keeps a copy of the app shell for when the
// connection drops, and shows push notifications for new matches.
const SHELL = "tumbo-shell-v1";
const ASSETS = "tumbo-assets-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/icon-192.png", "/badge-96.png"])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (![SHELL, ASSETS].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.hostname === "localhost") return;

  // Pages: always the network first, so people get the latest version. Offline, the saved shell.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(SHELL).then((c) => c.put("/", copy)).catch(() => {});
        return res;
      }).catch(() => caches.match("/").then((r) => r || Response.error())),
    );
    return;
  }
  // Built files have a hash in their name and never change: keep them once fetched.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(ASSETS).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || "TUMBO Bets";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "You have new matches.",
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    tag: data.tag || "tumbo",
    renotify: !!data.tag,
    data: { url: data.url || "/matches" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/matches", self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) {
        await w.focus();
        if ("navigate" in w) await w.navigate(target).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
