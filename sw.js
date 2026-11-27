// Offline support: keeps the app's files cached so it opens without a connection.
// Bump VERSION whenever you upload changed files so devices pick up the new copy.
const VERSION = "pp-v3";
const SHELL = [
  "./", "index.html", "config.js", "manifest.webmanifest",
  "icon-192.png", "icon-512.png", "maskable-512.png", "apple-touch-icon.png", "favicon-32.png",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js"
];

self.addEventListener("install", (e) => {
  // Wait to take over until the app's "Reload" button asks, so an open app never changes under you.
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(u, { cache: "reload" }).catch(() => {})))));
});
self.addEventListener("message", (e) => { if (e.data === "skip-waiting") self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const CACHEABLE = (url) =>
  url.origin === self.location.origin ||
  url.href.startsWith("https://www.gstatic.com/firebasejs/") ||
  url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com";

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (!CACHEABLE(url) || url.pathname.startsWith("/__/")) return; // never touch database or sign-in traffic

  // App files: try the network first so updates arrive, fall back to cache offline.
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match("index.html"))));
    return;
  }
  // Libraries and fonts: cache first.
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return res;
  })));
});
