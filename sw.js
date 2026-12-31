// 화면 파일·기사 목록은 네트워크 우선(새 기사가 바로 보이게), 판별 기사 본문·글꼴은 캐시 우선.
const CACHE = "news-v15";
const SHELL = ["./", "index.html", "style.css", "app.js", "manifest.json", "icon-192.png", "work-icon.svg"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  const sticky = u.pathname.includes("/enc/e-") || u.host.includes("fonts.");
  if (sticky) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    })));
  } else if (u.origin === location.origin) {
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => {   // 브라우저 임시 저장(10분)도 건너뛰고 늘 최신 확인
      const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r;
    }).catch(() => caches.match(e.request)));
  }
});
