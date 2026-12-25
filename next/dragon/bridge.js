/* 龍靈森林・橋接模組
   唯一會碰到班級儀表板資料的檔案：讀寫學生的 dragonId、接上原本的雲端同步、決定何時載入動畫和圖鑑。
   每位學生只多存兩個欄位：dragonId（選了哪隻）、dragonAt（什麼時候選的，用來判斷哪台比較新）。 */
const Dragon = (() => {
  const base = (/\/subject\//.test(location.pathname) ? '../' : '') + 'dragon/';
  let assets = null, forest = null, book = null, starting = null, wantBook = false;
  const okId = s => typeof s === 'string' && /^[\w-]{1,40}$/.test(s);

  /* ---- 班級資料 ---- */
  const store = {
    list: () => state.students.map((s, i) => ({ seat: i + 1, id: s.dragonId || '' })).filter(x => !isEmptySeat(x.seat)),
    async choose(seat, id) {
      const st = state.students[seat - 1]; if (!st || pubLocked()) return false;
      const old = st.dragonId && assets.get(st.dragonId), next = assets.get(id), off = st.dragonId === id;
      if (old && !off && !(await confirmBox(`${seat} 號換代表龍？`, `${seat} 號現在是「${old.name}」，要換成「${next.name}」嗎？`, '換這隻'))) return false;
      st.dragonId = off ? '' : id; st.dragonAt = Math.max(Date.now(), (+st.dragonAt || 0) + 1); saveNow(); send([seat]); changed();
      toast(off ? `${seat} 號已取消代表龍` : `${seat} 號的代表龍是「${next.name}」`); return true;
    }
  };

  /* ---- 雲端同步：和打卡放在同一份文件（cd/checks 的 dr 欄位），每個座號分開存、比較新的那次為準 ---- */
  const sent = {};
  function send(seats) {
    const S = cdxSync; if (!S || !S.drSeen || !seats.length) return; const dr = {};
    seats.forEach(n => { const s = state.students[n - 1]; dr[n] = { i: s.dragonId || '', t: +s.dragonAt || 0 }; sent[n] = { t: dr[n].t, at: Date.now() }; });
    Promise.resolve(cdx.api.setP(`${cdxBase(S.cid)}/cd/checks`, { dr }, true)).catch(() => seats.forEach(n => delete sent[n]));   // 沒送出去：下一輪再送
  }
  function fromCloud(doc) {
    const S = cdxSync; if (!S || pubLocked()) return; const first = !S.drSeen; S.drSeen = true; S.drDoc = doc; const dr = (doc && doc.dr) || {}, up = []; let n = 0;
    if (state.dragonCid !== S.cid) {   // 這台改連另一個班：不把原本班級的代表龍帶過去
      if (state.dragonCid) state.students.forEach(s => { if (s.dragonAt) { s.dragonId = ''; s.dragonAt = 0; n++; } });
      state.dragonCid = S.cid; n++;
    }
    state.students.forEach((s, i) => { const c = dr[i + 1], ct = c && +c.t || 0, lt = +s.dragonAt || 0;
      if (ct > lt) { s.dragonId = okId(c.i) ? c.i : ''; s.dragonAt = ct; n++; }
      else if (lt > ct && !(sent[i + 1] && sent[i + 1].t === lt && Date.now() - sent[i + 1].at < 8000 && !first)) up.push(i + 1); });
    if (n) { save(); changed(); } send(up);
  }
  setInterval(() => { try { if (cdxSync && cdxSync.drSeen) fromCloud(cdxSync.drDoc); } catch (e) {} }, 5000);

  /* ---- 森林 ---- */
  function cast() {
    const l = store.list().filter(s => s.id && assets.get(s.id)).map(s => ({ key: 's' + s.seat, dragonId: s.id, label: s.seat + ' 號' }));
    const wild = assets.bodies().map((b, i) => { const a = assets.list().filter(d => d.body === b); return { key: 'wild' + i, dragonId: a[(i * 3) % a.length].id, label: '' }; });
    return l.concat(wild.slice(0, Math.max(0, 9 - l.length)));   // 選的人還不多時，用沒有座號的野生龍補到 9 隻，森林才不會空空的
  }
  function changed() { chip(); if (forest) forest.setActors(cast()); if (book) book.refresh(); }
  function chip() { const c = document.getElementById('dragonCount'); if (c) { const l = store.list(); c.textContent = `${l.filter(s => s.id).length}/${l.length}`; } }
  const COVER = ['#taskPanel', '#centerPanel', '#ambPanel', '#bottomNav', '#marquee', '#tankChip', '#hourBtn', '.screen.active .sheet', '.screen.active .panel', '#feedTankPanel'];
  function covered() { if (uiHidden) return []; const out = []; COVER.forEach(q => document.querySelectorAll('#ui ' + q).forEach(e => { if (!e.offsetParent) return; const r = e.getBoundingClientRect(); if (r.width > 20 && r.height > 20) out.push(r); })); return out; }
  const script = f => new Promise((ok, no) => { const s = document.createElement('script'); s.src = base + f + '?v=1'; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(f)); }; document.head.appendChild(s); });
  function start() {   // 只有切到龍靈森林才下載，其他版面不受影響
    return starting || (starting = (async () => {
      if (!document.getElementById('dragonCss')) { const l = document.createElement('link'); l.id = 'dragonCss'; l.rel = 'stylesheet'; l.href = base + 'dragon.css?v=1'; document.head.appendChild(l); }
      await Promise.all(['dragon-atlas.js', 'scene/scene.js', 'assets.js', 'forest.js', 'book.js'].map(f => script(f)));
      assets = DragonAssets.create(base); await assets.load();
      const scene = window.DRAGON_SCENE;
      document.getElementById('scene').style.setProperty('--dragon-bg', `url("${new URL(base + scene.image, location.href).href}")`);
      forest = DragonForest.create(document.getElementById('dragonCanvas'), { assets, scene, covered,
        maxOn: () => PERF === 'high' ? 14 : 10, maxFly: () => PERF === 'high' ? 4 : 2, gap: () => perfNow() === 'high' ? 15 : 38, maxDpr: () => PERF === 'high' ? 1.25 : 1,
        paused: () => perfNow() === 'min' || document.hidden || (window.OV && OV.cur) || (book && book.isOpen()) });
      book = DragonBook.create({ assets, store });
      chip(); await forest.setActors(cast());
    })().catch(e => { starting = null; console.warn('龍靈森林載入失敗', e); toast('龍靈森林載入失敗，請檢查網路後重新整理', 'bad'); throw e; }));
  }
  async function open() { try { await start(); book.open(); } catch (e) {} }
  function theme() { if (!isDragon()) return; document.getElementById('homeName').textContent = '龍靈森林'; chip(); start().catch(() => {}); }

  document.getElementById('navDragon').addEventListener('click', open);
  document.getElementById('tankChip').addEventListener('click', e => { if (isDragon()) { e.stopImmediatePropagation(); open(); } }, true);
  theme();
  return { theme, fromCloud, open, store, get forest() { return forest; }, get book() { return book; }, get assets() { return assets; } };
})();
window.Dragon = Dragon;
if (cdxSync && cdxSync.ckRaw !== undefined) Dragon.fromCloud(cdxSync.ckRaw);   // 雲端比橋接模組早到
