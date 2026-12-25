/* 龍靈森林・素材模組
   只負責「讀圖鑑資料、載入圖片」。不碰班級資料，也不管動畫。
   換圖片：直接覆蓋 icons/ 和 sprites/ 裡同名的 PNG，再把 dragons.json 的 version 加 1（瀏覽器才會抓新圖）。
   加新龍種：在 dragons.json 的 dragons 加一筆。圖片規格不同時，可在那一筆加 "frame"（見 說明.md）。 */
(function (G) {
  'use strict';
  const FRAME = { cell: 256, frames: 8, anchor: [128, 205], lift: 32 };           // 預設：8 欄 × 4 列，每格 256，腳底在 (128,205)，飛行列比站立高 32px
  const ROWS = { takeoff: 0, fly: 1, land: 2, rest: 3 };
  const DUR = { takeoff: [1200, false], fly: [1200, true], land: [1100, false], rest: [3000, true] };

  function create(base) {
    let cat = null, byId = new Map(), loading = null;
    const cache = new Map(), MAX = 48;
    const url = p => base + p + '?v=' + encodeURIComponent(cat.version || 1);

    function use(j) {
      const list = (j.dragons || []).filter(d => d && /^[\w-]{1,40}$/.test(d.id || '') && d.name && d.body && d.habitat);
      const seen = new Set();
      cat = { version: j.version || 1, actions: Object.assign({}, DUR, j.actions || {}), dragons: list.filter(d => !seen.has(d.id) && seen.add(d.id)) };
      byId = new Map(cat.dragons.map(d => [d.id, d]));
      return cat;
    }
    function load() {
      if (cat) return Promise.resolve(cat);
      return loading || (loading = fetch(base + 'dragons.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); })
        .catch(() => { if (G.DragonAtlas) return G.DragonAtlas.catalog; throw new Error('讀不到龍靈圖鑑資料'); })
        .then(use).catch(e => { loading = null; throw e; }));
    }
    const img = src => new Promise((ok, no) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = no; i.src = src; });

    // 圖片缺檔時的備援：用 dragon-atlas.js 直接畫出同一隻龍
    function drawn(d) {
      if (!G.DragonAtlas || !Number.isInteger(d.rendererIndex)) return Promise.reject(new Error('沒有圖片：' + d.id));
      let s = '<svg xmlns="http://www.w3.org/2000/svg" width="2048" height="1024">';
      for (let r = 0; r < 4; r++) for (let f = 0; f < 8; f++) s += `<svg x="${f * 256}" y="${r * 256}" width="256" height="256" viewBox="0 0 256 256">${G.DragonAtlas.spirit(d.rendererIndex, r, f)}</svg>`;
      return img('data:image/svg+xml,' + encodeURIComponent(s + '</svg>'));
    }

    // 量出每個動作實際佔的範圍和休息時的腳底，換上新圖片也能自動對準
    function measure(cv, c, fr) {
      const ax = fr.anchor[0] / fr.cell, def = { x0: -.5, x1: .43, y0: -.55, y1: .02 }, low = { x0: -.5, x1: .45, y0: -.27, y1: .02 };
      const out = { foot: fr.anchor[1] / fr.cell, box: [def, def, def, low], cells: null };
      const n = fr.frames, up = f => f < 2 ? low : { x0: -.5, x1: .43, y0: -.5 - .1 * f / n, y1: .02 - .12 * f / n };   // 直接點開檔案時瀏覽器不給量圖片，用這組概略範圍
      out.cells = [0, 1, 2, 3].map(r => Array.from({ length: n }, (_, f) => r === 0 ? up(f) : r === 2 ? up(n - 1 - f) : out.box[r]));
      let px; try { px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; } catch (e) { return out; }
      const at = (x, y) => px[(y * cv.width + x) * 4 + 3] > 100, raw = [], one = [];
      for (let r = 0; r < 4; r++) {
        let A = c, B = -1, T = c, M = -1; one.push([]);
        for (let f = 0; f < fr.frames; f++) { let a = c, b = -1, t = c, m = -1;
          for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) if (at(f * c + x, r * c + y)) { if (x < a) a = x; if (x > b) b = x; if (y < t) t = y; if (y > m) m = y; }
          one[r].push(b < 0 ? null : [a, b + 1, t, m + 1]); if (b >= 0) { A = Math.min(A, a); B = Math.max(B, b); T = Math.min(T, t); M = Math.max(M, m); } }
        raw.push(B < 0 ? null : [A, B + 1, T, M + 1]);
      }
      if (raw[3] && Math.abs(raw[3][3] / c - out.foot) < .12) out.foot = raw[3][3] / c;
      const rel = q => ({ x0: q[0] / c - ax, x1: q[1] / c - ax, y0: q[2] / c - out.foot, y1: q[3] / c - out.foot });
      raw.forEach((q, r) => { if (q) out.box[r] = rel(q); }); out.cells = one.map((l, r) => l.map(q => q ? rel(q) : out.box[r]));   // 整列的範圍、每一格的範圍
      return out;
    }

    /* 取得一隻龍的動作圖；px 是畫面上需要的大小，會先縮小再存，30 隻同時在場也不吃記憶體 */
    function sheet(id, px) {
      const d = byId.get(id); if (!d) return Promise.reject(new Error('沒有這隻龍：' + id));
      const fr = Object.assign({}, FRAME, d.frame || {}), c = Math.min(fr.cell, px <= 128 ? 128 : px <= 192 ? 192 : 256), key = id + '@' + c;
      if (cache.has(key)) { const p = cache.get(key); cache.delete(key); cache.set(key, p); return p; }
      const p = img(url(d.sprite)).catch(() => drawn(d)).then(im => {
        const cv = document.createElement('canvas'); cv.width = c * fr.frames; cv.height = c * 4;
        const x = cv.getContext('2d', { willReadFrequently: false }); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, cv.width, cv.height);
        const m = measure(cv, c, fr);
        return { id, canvas: cv, cell: c, frames: fr.frames, ax: fr.anchor[0] / fr.cell, foot: m.foot, box: m.box, cells: m.cells, lift: fr.lift / fr.cell, scale: d.scale || 1 };
      });
      cache.set(key, p); p.catch(() => cache.delete(key));
      if (cache.size > MAX) cache.delete(cache.keys().next().value);
      return p;
    }
    return { load, sheet, get: id => byId.get(id) || null, list: () => cat ? cat.dragons : [], icon: d => url(d.icon), actions: () => cat.actions, base,
      bodies: () => [...new Set(cat.dragons.map(d => d.body))] };
  }

  /* 畫一格。x,y 是腳底位置；dir=1 朝右、-1 朝左；up 是額外修正的高度 */
  function draw(ctx, sh, action, t, x, y, size, dir, actions) {
    const [ms, loop] = actions[action], n = sh.frames, q = t * 1000 / ms, f = loop ? Math.floor(q * n) % n : Math.min(n - 1, Math.floor(q * n)), z = size * sh.scale;
    // 起飛、降落每列只有 8 格，抬升會一跳一跳；這裡補上格與格之間的高度，看起來才順
    let up = 0; if (action === 'takeoff') up = (Math.min(1, q) - f / (n - 1)) * sh.lift * z; else if (action === 'land') up = ((1 - Math.min(1, q)) - (1 - f / (n - 1))) * sh.lift * z;
    ctx.save(); ctx.translate(x, y - up); if (dir < 0) ctx.scale(-1, 1);
    ctx.drawImage(sh.canvas, f * sh.cell, ROWS[action] * sh.cell, sh.cell, sh.cell, -sh.ax * z, -sh.foot * z, z, z); ctx.restore();
    return f;
  }
  G.DragonAssets = { create, draw, ROWS };
})(window);
