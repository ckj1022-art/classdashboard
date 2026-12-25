/* 龍靈森林・圖鑑介面
   只負責畫面。學生選了誰，一律透過 store 讀寫（store 由 bridge.js 提供），這裡不直接碰班級資料。 */
(function (G) {
  'use strict';
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), ACT = [['takeoff', '起飛'], ['fly', '飛行'], ['land', '降落'], ['rest', '休息']];
  function create(opt) {
    const { assets, store } = opt; let el, body = '', cur = null, picking = false, raf = 0, pv = null, onlyMine = false;
    const $ = q => el.querySelector(q);
    function build() {
      el = document.createElement('div'); el.id = 'dragonBook'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '龍靈圖鑑');
      el.innerHTML = `<header><div class="db-t"><h2>龍靈圖鑑</h2><p id="dbSum"></p></div><button type="button" class="db-x" data-x="close" aria-label="關閉圖鑑">✕</button></header>
        <nav id="dbBody" aria-label="依身形分類"></nav><div id="dbGrid"></div>
        <section id="dbView" hidden><div class="dv-card"><div class="dv-stage"><canvas id="dbCv" width="960" height="720"></canvas><button type="button" data-x="prev" aria-label="上一隻">‹</button><button type="button" data-x="next" aria-label="下一隻">›</button></div>
        <div class="dv-info"><button type="button" class="db-x" data-x="back" aria-label="關閉預覽">✕</button><div id="dvText"></div><div class="dv-acts" id="dvActs">${ACT.map(a => `<button type="button" data-act2="${a[0]}">${a[1]}</button>`).join('')}</div>
        <button type="button" class="dv-pick" data-x="pick">選為代表龍</button><div id="dvSeats" hidden></div></div></div></section>`;
      document.body.appendChild(el);
      el.addEventListener('click', click);
      addEventListener('keydown', e => { if (el.hidden) return; e.stopImmediatePropagation(); if (e.key === 'Escape') { if (cur) shut(); else close(); } else if (cur && e.key === 'ArrowRight') go(1); else if (cur && e.key === 'ArrowLeft') go(-1); }, true);
    }
    const owners = () => { const m = new Map(); store.list().forEach(s => { if (s.id) (m.get(s.id) || m.set(s.id, []).get(s.id)).push(s.seat); }); return m; };
    const shown = () => { const o = owners(); return assets.list().filter(d => (!body || d.body === body) && (!onlyMine || o.has(d.id))); };
    const no = d => (d.id.match(/\d+$/) || [d.id])[0];
    function sum() { const l = store.list(), n = l.filter(s => s.id).length; $('#dbSum').textContent = `共 ${assets.list().length} 隻，${assets.bodies().length} 種身形。全班 ${l.length} 人，已有 ${n} 人選好代表龍`; }
    function tabs() {
      const c = {}; assets.list().forEach(d => c[d.body] = (c[d.body] || 0) + 1);
      $('#dbBody').innerHTML = `<button type="button" data-body="" class="${!body && !onlyMine ? 'on' : ''}">全部身形</button>` + assets.bodies().map(b => `<button type="button" data-body="${esc(b)}" class="${b === body ? 'on' : ''}">${esc(b)}<i>${c[b]}</i></button>`).join('') + `<button type="button" data-x="mine" class="mine ${onlyMine ? 'on' : ''}">已有同學選的龍</button>`;
    }
    function grid(top) {
      const o = owners(), l = shown(), g = $('#dbGrid');
      g.innerHTML = l.length ? l.map(d => { const w = o.get(d.id); return `<button type="button" class="dc" data-id="${esc(d.id)}"><img src="${esc(assets.icon(d))}" alt="" loading="lazy" decoding="async"><b>${esc(d.name)}</b><small>No.${esc(no(d))}　${esc(d.habitat)}</small>${w ? `<span class="who">${w.slice(0, 3).map(n => n + ' 號').join('、')}${w.length > 3 ? ` 等 ${w.length} 人` : ''}</span>` : ''}</button>`; }).join('') : '<p class="db-empty">還沒有同學選代表龍。點一隻龍，按「選為代表龍」就可以開始。</p>';
      if (top) g.scrollTop = 0;
    }
    function text() {
      const w = owners().get(cur.id); $('#dvText').innerHTML = `<small>No.${esc(no(cur))}</small><h3>${esc(cur.name)}</h3><dl><dt>身形</dt><dd>${esc(cur.body)}</dd><dt>棲息</dt><dd>${esc(cur.habitat)}</dd><dt>代表</dt><dd>${w ? w.map(n => n + ' 號').join('、') : '還沒有人選'}</dd></dl>`;
      $('[data-x=pick]').textContent = picking ? '收起座號' : '選為代表龍';
      const s = $('#dvSeats'); s.hidden = !picking; if (!picking) return;
      s.innerHTML = `<p>點自己的座號。再點一次可以取消。</p><div>${store.list().map(x => { const d = x.id && assets.get(x.id); return `<button type="button" data-seat="${x.seat}" class="${x.id === cur.id ? 'on' : ''}" title="${d ? '目前：' + esc(d.name) : '還沒選'}">${d ? `<img src="${esc(assets.icon(d))}" alt="">` : ''}<b>${x.seat}</b></button>`; }).join('')}</div>`;
    }
    /* ---- 放大預覽 ---- */
    function play(a) { if (!pv) return; pv.act = a; pv.t0 = performance.now(); el.querySelectorAll('[data-act2]').forEach(b => b.classList.toggle('on', b.dataset.act2 === a)); }
    function view(id) {
      cur = assets.get(id); if (!cur) return; const v = $('#dbView'); v.hidden = false; text(); cancelAnimationFrame(raf);
      const cv = $('#dbCv'), x = cv.getContext('2d'), me = pv = { act: 'rest', t0: performance.now(), sh: null }; play('rest'); x.clearRect(0, 0, cv.width, cv.height);
      assets.sheet(id, 256).then(s => { if (pv === me) me.sh = s; }).catch(() => { if (pv === me) $('#dvText').insertAdjacentHTML('beforeend', '<p>這隻龍的動作圖載入失敗，請檢查網路後再打開一次。</p>'); });
      const acts = assets.actions(); let sky = 0;
      const tick = n => { if (pv !== me) return; raf = requestAnimationFrame(tick); if (n - (me.n || 0) < 30) return; const dt = Math.min(.1, (n - (me.n || n)) / 1000); me.n = n; if (!me.sh) return;
        let t = (n - me.t0) / 1000; const [ms, loop] = acts[me.act];
        if (!loop && t * 1000 >= ms) { play(me.act === 'takeoff' ? 'fly' : 'rest'); t = 0; }      // 起飛完接著飛行、降落完接著休息
        const q = Math.min(1, t * 1000 / acts[me.act][0]), e = q * q * (3 - 2 * q), want = me.act === 'takeoff' ? e : me.act === 'land' ? 1 - e : me.act === 'fly' ? 1 : 0;
        sky = me.act === 'fly' || me.act === 'rest' ? sky + (want - sky) * Math.min(1, dt * 6) : me.act === 'takeoff' ? Math.max(sky, want) : Math.min(sky, want);
        if (me.act === 'rest' && sky < .01) sky = 0;
        const k = Math.min(devicePixelRatio || 1, 2), w = Math.round(cv.clientWidth * k), h = Math.round(cv.clientHeight * k); if (!w || !h) return; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        const z = Math.min(w * .95, h * 1.02), g = h * .83, y = g - sky * z * .2 + (me.act === 'fly' ? Math.sin(n / 480) * z * .012 * sky : 0);
        x.clearRect(0, 0, w, h); x.fillStyle = `rgba(12,48,56,${.3 - sky * .18})`; x.beginPath(); x.ellipse(w / 2, g + 3, z * (.24 - sky * .07), z * .018, 0, 0, 7); x.fill();
        x.imageSmoothingQuality = 'high'; G.DragonAssets.draw(x, me.sh, me.act, t, w / 2 + z * .03, y, z, 1, acts); };
      raf = requestAnimationFrame(tick);
    }
    function shut() { cur = null; pv = null; picking = false; cancelAnimationFrame(raf); $('#dbView').hidden = true; }
    function go(k) { const l = shown(); const i = l.findIndex(d => d.id === cur.id), d = l[(i + k + l.length) % l.length]; if (d) view(d.id); }
    function refresh() { if (!el || el.hidden) return; sum(); tabs(); const g = $('#dbGrid'), y = g.scrollTop; grid(); g.scrollTop = y; if (cur) text(); }
    async function click(e) {
      const b = e.target.closest('button'); if (!b) { if (e.target.id === 'dbView') shut(); return; }
      const x = b.dataset.x;
      if (x === 'close') close(); else if (x === 'back') shut(); else if (x === 'prev') go(-1); else if (x === 'next') go(1);
      else if (x === 'pick') { picking = !picking; text(); if (picking) $('#dvSeats').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      else if (x === 'mine') { onlyMine = !onlyMine; body = ''; tabs(); grid(true); }
      else if ('body' in b.dataset) { body = b.dataset.body; onlyMine = false; tabs(); grid(true); }
      else if (b.dataset.act2) play(b.dataset.act2);
      else if (b.dataset.seat) { const id = cur.id; if (await store.choose(+b.dataset.seat, id) !== false && cur && cur.id === id) { refresh(); } }
      else if (b.dataset.id) view(b.dataset.id);
    }
    function open() { if (!el) build(); body = ''; onlyMine = false; el.hidden = false; sum(); tabs(); grid(true); if (opt.onOpen) opt.onOpen(); }
    function close() { shut(); el.hidden = true; if (opt.onClose) opt.onClose(); }
    return { open, close, refresh, view, play, isOpen: () => !!el && !el.hidden };
  }
  G.DragonBook = { create };
})(window);
