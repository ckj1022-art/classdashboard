/* 龍靈森林・動畫模組
   只負責「龍在森林裡怎麼動」。不認識學生、班級或存檔：外面給一份 [{ key, dragonId, label }]，這裡就把牠們放進場景。
   狀態機：休息 rest → 起飛 takeoff → 飛行 fly → 降落 land → 休息 rest（換場的龍飛出畫面時是 away）
   不重疊的做法：每次起飛前先排好整段航線，和場上每一隻龍「之後的位置」逐格比對，會碰到就換路線，都不行就晚點再飛。 */
(function (G) {
  'use strict';
  const SIZE = 172, STEP = .05, PAD = 6, GAP = .9;
  const NEXT = { rest: 'takeoff', takeoff: 'fly', fly: 'land', land: 'rest' };
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;

  /* 每隻龍自己的個性：由編號固定算出來，所以同一隻龍每次都是同樣的脾氣 */
  function temper(key) { const r = rng(hash(key)); return { speed: mix(105, 205, r()), height: mix(70, 300, r()), stay: mix(9, 34, r()), bob: mix(3, 9, r()), beat: mix(.85, 1.2, r()), size: SIZE * mix(.94, 1.04, r()) }; }

  function bezier(p) {   // 等速走在曲線上：先量出長度表
    const n = 48, xs = [], ys = [], ls = [0];
    for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      xs.push(a * p[0] + b * p[2] + c * p[4] + d * p[6]); ys.push(a * p[1] + b * p[3] + c * p[5] + d * p[7]); if (i) ls.push(ls[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])); }
    return { len: ls[n], at(s) { if (s <= 0) return [xs[0], ys[0]]; if (s >= ls[n]) return [xs[n], ys[n]]; let i = 1; while (ls[i] < s) i++; const k = (s - ls[i - 1]) / (ls[i] - ls[i - 1] || 1); return [mix(xs[i - 1], xs[i], k), mix(ys[i - 1], ys[i], k)]; } };
  }

  function create(canvas, opt) {
    const assets = opt.assets, acts = assets.actions(), TK = acts.takeoff[0] / 1000, LD = acts.land[0] / 1000;
    const scene = opt.scene, perches = scene.perches.map(p => Object.assign({ who: null }, p)), ctx = canvas.getContext('2d');
    const rnd = opt.random || Math.random;
    let actors = [], now = 0, view = { s: 1, ox: 0, oy: 0, x0: 0, x1: scene.width, d: 1 }, raf = 0, last = 0, acc = 0, nextQueue = 0, lastUp = -9, blockers = new Set(), dead = false;

    function resize() {
      const w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio || 1, opt.maxDpr ? opt.maxDpr() : 1.25), s = Math.max(w / scene.width, h / scene.height);
      canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
      view = { s, d, ox: (w - scene.width * s) / 2, oy: h - scene.height * s }; view.x0 = -view.ox / s; view.x1 = (w - view.ox) / s; view.y0 = -view.oy / s;
      draw();
    }
    const pxSize = () => SIZE * view.s * view.d;
    const onScreen = p => p.x > view.x0 + 70 && p.x < view.x1 - 70 && p.y > view.y0 + 60;
    function openPerches(habitat, hidden) {   // hidden：被面板蓋住的先不去
      const r = !hidden && opt.covered ? opt.covered().map(q => [(q.left - view.ox) / view.s, (q.top - view.oy) / view.s, (q.right - view.ox) / view.s, (q.bottom - view.oy) / view.s]) : [];
      return perches.filter(p => (!habitat || p.habitat === habitat) && onScreen(p) && !r.some(q => p.x + 45 > q[0] && p.x - 45 < q[2] && p.y - 8 > q[1] && p.y - 50 < q[3]));
    }
    function usable(habitat) { const v = openPerches(habitat); return v.length > 1 ? v : openPerches(habitat, true); }

    /* ---- 航線 ---- */
    function pos(pl, t) {
      const T = pl.T, a = pl.a, b = pl.b, v = pl.v; let s;
      if (t <= 0) s = 0; else if (t >= T) s = pl.path.len; else if (t < a) s = v * t * t / (2 * a); else if (b && t > T - b) s = pl.path.len - v * (T - t) * (T - t) / (2 * b); else s = v * (t - a / 2);
      const p = pl.path.at(s), w = clamp(Math.min(a ? t / (a * 1.6) : 1, b ? (T - t) / (b * 1.6) : 1), 0, 1);
      return [p[0], p[1] - Math.sin(t * 2.1 * pl.beat + pl.ph) * pl.bob * w * w];
    }
    const rowOf = (pl, t) => pl.a && t < pl.a ? 0 : pl.b && t >= pl.T ? 3 : pl.b && t > pl.T - pl.b ? 2 : 1;
    function boxAt(a, at) {   // 某個時間點，這隻龍佔的範圍（已飛離畫面回傳 null）
      let x, y, r, c = -1, dir = a.dir; const sh = a.sheet, z = a.t.size * sh.scale;
      if (a.plan) { const t = at - a.plan.t0; if (!a.plan.b && t >= a.plan.T) return null; [x, y] = pos(a.plan, t); r = rowOf(a.plan, t); dir = a.plan.dir; const n = sh.frames; if (r === 0) c = clamp(Math.floor(t / a.plan.a * n), 0, n - 1); else if (r === 2) c = clamp(Math.floor((t - a.plan.T + a.plan.b) / a.plan.b * n), 0, n - 1); }
      else if (a.state === 'rest') { x = a.perch.x; y = a.perch.y; r = 3; } else return null;
      const b = c >= 0 && sh.cells ? sh.cells[r][c] : sh.box[r]; return [x + (dir > 0 ? b.x0 : -b.x1) * z, y + b.y0 * z, x + (dir > 0 ? b.x1 : -b.x0) * z, y + b.y1 * z];
    }
    const hit = (p, q, d = PAD) => p && q && p[0] < q[2] + d && p[2] > q[0] - d && p[1] < q[3] + d && p[3] > q[1] - d;
    function clear(me, plan) {
      const o = actors.filter(a => a !== me && a.sheet && a.state !== 'away'); let end = plan.T; const d = me.stuck > 8 ? -9 : PAD;   // 卡很久時不再留間隔，只容許方框邊角擦到（方框四角是透明的，看不出來）
      o.forEach(a => { if (a.plan) end = Math.max(end, a.plan.t0 + a.plan.T - now); });
      const ghost = { sheet: me.sheet, t: me.t, plan, dir: plan.dir, state: 'fly' };
      for (let t = 0; t <= end + STEP; t += STEP) { const m = boxAt(ghost, now + t); if (!m) return true; for (const a of o) if (hit(m, boxAt(a, now + t), d)) { if (a.state === 'rest') blockers.add(a); return false; } }
      return true;
    }
    function route(me, from, to, kind) {   // kind：move 換棲息點、exit 飛離畫面、enter 飛進畫面
      const dx = to.x - from.x, same = Math.abs(dx) < 30, dir = same ? (rnd() < .5 ? -1 : 1) : Math.sign(dx), up = me.t.height * mix(.75, 1.3, rnd());
      const top = clamp(Math.min(from.y, to.y) - up, view.y0 + 95, 9999), c = same ? 260 * dir : dx * .22;
      const y1 = kind === 'enter' ? from.y : mix(from.y, top, 1.25), y2 = kind === 'exit' ? to.y : mix(to.y, top, 1.25);
      const path = bezier([from.x, from.y, from.x + c, y1, to.x - c, y2, to.x, to.y]), a = kind === 'enter' ? 0 : TK, b = kind === 'exit' ? 0 : LD;
      const T = Math.max(path.len / (me.t.speed * mix(.85, 1.15, rnd())) + (a + b) / 2, a + b + 1.2);
      return { kind, path, a, b, T, v: path.len / (T - (a + b) / 2), dir, bob: me.t.bob, beat: me.t.beat, ph: rnd() * 6.28, t0: now, to: to.id ? to : null };
    }
    function edge(y) { const left = rnd() < .5; return { x: left ? view.x0 - 150 : view.x1 + 150, y: clamp(y - mix(60, 260, rnd()), view.y0 + 120, scene.height - 200) }; }
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const flying = () => actors.filter(a => a.plan).length;
    function depart(me, leave) {
      if (now - lastUp < GAP || flying() >= (opt.maxFly ? opt.maxFly() : 4)) return false;   // 兩隻起飛至少隔 0.9 秒
      blockers.clear(); const from = me.perch, free = shuffle(usable(me.dragon.habitat).filter(p => !p.who && p !== from && !(p.hold > now)));
      const goals = leave ? [0, 1, 2, 3, 4, 5] : free.length ? free : [from];
      for (const g of goals) for (let k = 0; k < 3; k++) {
        const pl = leave ? route(me, from, edge(from.y), 'exit') : route(me, from, g, 'move'); if (!clear(me, pl)) continue;
        me.plan = pl; me.dir = pl.dir; if (pl.to !== from) from.who = null; if (pl.to) { pl.to.who = me; me.perch = pl.to; } else me.perch = null;
        lastUp = now; me.stuck = 0; setState(me, 'takeoff'); return true;
      }
      // 借過：連續飛不出去，就請擋路的龍先起飛，並暫時不讓別隻停到那裡
      if (++me.stuck > 3) [...blockers].slice(0, 2).forEach(b => { if (b.wake > now + 2) b.wake = now + rnd(); if (b.perch) b.perch.hold = now + 14; });
      return false;
    }
    function arrive(me) {
      if (flying() >= (opt.maxFly ? opt.maxFly() : 4)) return false;
      for (const g of shuffle(usable(me.dragon.habitat).filter(p => !p.who && !(p.hold > now)))) for (let k = 0; k < 3; k++) {
        const pl = route(me, edge(g.y), g, 'enter'); if (!clear(me, pl)) continue;
        me.plan = pl; me.dir = pl.dir; me.perch = g; g.who = me; setState(me, 'fly'); return true;
      }
      return false;
    }
    function setState(a, s) { a.state = s; a.since = now; if (s === 'rest') a.wake = now + a.t.stay * mix(.6, 1.6, rnd()); if (opt.onState) opt.onState(a, s); }

    /* ---- 上場名額 ---- */
    const stage = () => actors.filter(a => a.state !== 'away');
    const quota = h => Math.max(1, usable(h).length - 1);
    function settle(a) {   // 開場：直接停在棲息點
      for (const p of shuffle(usable(a.dragon.habitat).filter(p => !p.who))) {
        a.perch = p; a.dir = rnd() < .5 ? -1 : 1; a.state = 'rest';
        for (let k = 0; k < 2; k++, a.dir *= -1) if (!actors.some(o => o !== a && o.sheet && o.state !== 'away' && hit(boxAt(a, now), boxAt(o, now)))) { p.who = a; setState(a, 'rest'); a.wake = now + mix(1.5, 1.5 + a.t.stay, rnd()); return true; }
        a.perch = null; a.state = 'away';
      }
      return false;
    }
    function queue() {
      const on = stage(), max = opt.maxOn ? opt.maxOn() : 14;
      const wait = actors.filter(a => a.state === 'away' && a.sheet && !a.gone).sort((a, b) => (b.first | 0) - (a.first | 0) || a.left - b.left);
      for (const a of wait) {
        const h = a.dragon.habitat, same = on.filter(o => o.dragon.habitat === h);
        if (on.length < max && same.length < quota(h)) { if (arrive(a)) { a.first = 0; return; } continue; }
        const rest = (same.length >= quota(h) ? same : on).filter(o => o.state === 'rest' && !o.first && now - o.since > (a.first ? 0 : 12)).sort((x, y) => x.since - y.since);
        if (rest.length && !on.some(o => o.plan && o.plan.kind === 'exit')) { rest.slice(0, 4).some(r => depart(r, true)); return; }   // 停最久的先讓位，飛不出去就換下一隻
      }
    }
    function step(dt) {
      now += dt;
      for (const a of actors) {
        if (a.state === 'away' || !a.sheet) continue;
        if (a.state === 'rest') { if (now >= a.wake || a.gone) { if (!depart(a, a.gone)) a.wake = now + mix(1, 3.5, rnd()); } continue; }
        const t = now - a.plan.t0;
        if (a.state === 'takeoff' && t >= a.plan.a) setState(a, NEXT.takeoff);
        if (a.state === 'fly' && a.plan.b && t >= a.plan.T - a.plan.b) setState(a, NEXT.fly);
        if (t >= a.plan.T) { const out = !a.plan.b; a.plan = null; if (out) { setState(a, 'away'); a.left = now; } else setState(a, NEXT.land); }
      }
      actors = actors.filter(a => !(a.gone && a.state === 'away'));
      if (now > nextQueue) { nextQueue = now + 1.2; queue(); }
    }

    /* ---- 繪圖 ---- */
    function where(a) { return a.plan ? pos(a.plan, now - a.plan.t0) : [a.perch.x, a.perch.y]; }
    function draw() {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(view.s * view.d, 0, 0, view.s * view.d, view.ox * view.d, view.oy * view.d); ctx.imageSmoothingQuality = 'high';
      const list = stage().filter(a => a.sheet && (a.plan || a.perch)).sort((p, q) => (p.plan ? 1 : 0) - (q.plan ? 1 : 0) || (p.perch ? p.perch.y : 0) - (q.perch ? q.perch.y : 0));
      for (const a of list) {
        const [x, y] = where(a), t = a.state === 'land' ? now - (a.plan.t0 + a.plan.T - a.plan.b) : now - a.since;
        if (a.state === 'rest') { ctx.fillStyle = 'rgba(12,48,56,.22)'; ctx.beginPath(); ctx.ellipse(x, y + 1, 50, 5, 0, 0, 7); ctx.fill(); }
        G.DragonAssets.draw(ctx, a.sheet, a.state, (a.state === 'fly' || a.state === 'rest') ? t * a.t.beat : t, x, y, a.t.size, a.dir, acts);
        if (a.label) { ctx.font = '700 17px system-ui,"Microsoft JhengHei",sans-serif'; const w = ctx.measureText(a.label).width + 16, ly = y + (a.state === 'rest' ? 6 : -4); ctx.fillStyle = 'rgba(12,48,56,.78)'; ctx.beginPath(); ctx.roundRect(x - w / 2, ly, w, 23, 11); ctx.fill(); ctx.fillStyle = '#fff4d5'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(a.label, x, ly + 12); }
      }
    }
    function loop(ts) {
      if (dead) return; raf = requestAnimationFrame(loop);
      const dt = Math.min(.1, (ts - last) / 1000 || 0), gap = opt.paused && opt.paused() ? 1e9 : flying() ? (opt.gap ? opt.gap() : 30) : 110;
      if (ts - last < gap && gap < 1e9) return; last = ts; if (gap === 1e9) return;
      step(gap > 100 ? Math.min(.15, (ts - acc) / 1000 || .1) : dt); acc = ts; draw();
    }

    /* ---- 對外 ---- */
    let first = true;
    async function setActors(list) {
      const want = new Map(list.filter(x => assets.get(x.dragonId)).map(x => [x.key + '/' + x.dragonId, x])), add = [];
      actors.forEach(a => { const w = want.get(a.uid); a.gone = !w; if (w) { a.label = w.label || ''; want.delete(a.uid); } });
      for (const [uid, x] of want) { const a = { uid, key: x.key, label: x.label || '', dragon: assets.get(x.dragonId), t: temper(uid), state: 'away', since: now, left: -rnd(), dir: 1, plan: null, perch: null, sheet: null, stuck: 0, first: first ? 0 : 1 }; actors.push(a); add.push(a); }
      const open = first; first = false;
      const max = opt.maxOn ? opt.maxOn() : 14;
      await Promise.all(add.map(a => assets.sheet(a.dragon.id, pxSize()).then(s => { a.sheet = s; if (open && !a.gone && stage().length < max && stage().filter(o => o.dragon.habitat === a.dragon.habitat).length < quota(a.dragon.habitat)) settle(a); }).catch(e => { a.gone = true; console.warn('龍靈圖片載入失敗', a.dragon.id, e); })));
      draw();
    }
    resize(); addEventListener('resize', resize); if (!opt.manual) raf = requestAnimationFrame(loop);
    return { setActors, step, draw, resize, get now() { return now; }, actors: () => actors, perches: () => perches, boxAt: a => boxAt(a, now), where, destroy() { dead = true; cancelAnimationFrame(raf); removeEventListener('resize', resize); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); } };
  }
  G.DragonForest = { create, NEXT };
})(window);
