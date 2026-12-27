/* Quaderno service worker: keeps the app's own files so it opens offline, and opens notes from reminders.
   Notes themselves are never cached here: they live in IndexedDB and OneDrive.
   Every file is asked to the server first, bypassing the browser's short-term cache: otherwise, right after
   an update, a new index.html could run with an old app.js / app.css (buttons without style that do nothing). */
const CACHE = "quaderno-v2";
const SHELL = ["./", "index.html", "app.css", "app.js", "cloud.js", "config.js", "i18n.js", "i18n-en.js", "parole-eff.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (/^\/postit(\/|$)/.test(u.pathname)) return;           // Quaderno.exe's post-it answers: never kept
  const key = u.origin + u.pathname;                       // saved without ?v=… or ?nota=…
  const req = e.request.mode === "navigate" ? e.request : new Request(e.request, { cache: "no-cache" });
  // Network first, so a new version arrives at once; the saved copy when offline.
  e.respondWith(
    fetch(req)
      .then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); } return r; })
      .catch(() => caches.match(key).then((r) => r || (e.request.mode === "navigate" ? caches.match(new URL("./", self.location).href) : Response.error())))
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const id = e.notification.data && e.notification.data.noteId;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs[0];
    if (c) { c.focus(); if (id) c.postMessage({ openNote: id }); return undefined; }
    return self.clients.openWindow("./" + (id ? "?nota=" + encodeURIComponent(id) : ""));
  }));
});
