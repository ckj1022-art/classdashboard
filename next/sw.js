/* 班級儀表板：圖片存在這台電腦，第二次打開不用再下載；網路斷掉時也能打開上一次的畫面。
   網頁本身永遠先跟網路拿最新的，圖片有更新時 BUILD 會變，舊的自動清掉。 */
const BUILD = 'ae8a1a75be', IMG = 'cd-img-' + BUILD, DOC = 'cd-doc';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('cd-img-') && k !== IMG).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET' && /^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-[a-z]+\.js$/.test(e.request.url)) {   // 雲端連線用的程式：存一份，開機時網路還沒好也能先準備好，一有網路就接上
    e.respondWith(caches.open('cd-sdk').then(d => d.match(e.request.url).then(h => h || fetch(e.request).then(x => { if (x.ok) { const c = x.clone(); e.waitUntil(d.put(e.request.url, c).catch(() => {})); } return x; }))).catch(() => fetch(e.request))); return; }
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(new URL('./', location.href).pathname)) return;
  if (r.mode === 'navigate') { const key = u.origin + u.pathname;   // 網頁：先拿最新的，拿不到才用存著的
    e.respondWith(fetch(r).then(x => { if (x.ok) { const c = x.clone(); e.waitUntil(caches.open(DOC).then(d => d.put(key, c)).catch(() => {})); } return x; }).catch(() => caches.open(DOC).then(d => d.match(key)).then(x => x || Response.error()))); return; }
  if (/\/(img|xmas|dragon|en)\//.test(u.pathname) && /\.(webp|png|jpg|js|json|css)$/.test(u.pathname) && !r.headers.has('range')) {   // 圖片：存著的先用
    if (/\.(js|json|css)$/.test(u.pathname)) { e.respondWith(fetch(r).then(x => { if (x.ok) { const c = x.clone(); e.waitUntil(caches.open(DOC).then(d => d.put(r.url, c)).catch(() => {})); } return x; }).catch(() => caches.open(DOC).then(d => d.match(r.url)).then(x => x || Response.error()))); return; }
    e.respondWith(caches.open(IMG).then(d => d.match(r.url).then(h => h || fetch(r).then(x => { if (x.ok && x.status === 200) { const c = x.clone(); e.waitUntil(d.put(r.url, c).catch(() => {})); } return x; }))).catch(() => fetch(r))); }
});
