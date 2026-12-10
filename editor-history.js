/* ===== 全域上一步／下一步：整個專案共用一份紀錄（所有素材、時間軸、裁切、去背、色彩、影格、動畫、保存） ===== */
(() => {
  const U = [], R = [], ids = new WeakMap();
  let n = 0, last = null, dirty = 0, down = 0, lock = 0, timer = 0;
  /* 最近算過的去背結果（最多 4 份），上一步／下一步來回切換時不用重算 */
  const memo = new Map();
  const id = (o) => (o ? ids.get(o) || (ids.set(o, ++n), n) : 0);
  const busy = () => lock || down || EX.run || GE.busy || PB || S.loading || S.st || S.drag;
  const same = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
  const sameMap = (a, b) => a === b || (!!a && !!b && a.size === b.size && [...a].every(([k, v]) => b.has(k) && String(b.get(k)) === String(v)));
  const fr = (a) => a && a.map((f) => ({ d: f.d, ms: f.ms }));
  const json = (o) => (o === undefined ? o : JSON.parse(JSON.stringify(o)));
  /* 目前素材的完整狀態；沒變的筆刷資料沿用上一份，省記憶體。去背運算結果不存，還原後重算 */
  function live(old) {
    const o = old && old.snap && old.snap.snap;
    return {
      kf: kfSave(), w: S.w, h: S.h, name: S.name, state: stateStr(),
      fx: $$('#fxp input,#fxp select,#fmt,#q').filter((e) => e.id).map((e) => [e.id, e.value, e.checked]),
      snap: {
        fr: fr(S.fr), cur: S.cur, sel: gS(), A: [], OB: [], PR: [], FB: [], A2: [], SMc: [],
        ov: Array.from(S.ov || [], (a, i) => a && (o && same(a, o.ov[i]) ? o.ov[i] : a.slice())),
        col: Array.from(S.col || [], (m, i) => m && (o && sameMap(m, o.col[i]) ? o.col[i] : new Map(m))),
      },
    };
  }
  function take() {
    return {
      cur: curId, TL: [...TL],
      clips: clips.map((c) => {
        const old = last && last.clips.find((x) => x.id === c.id);
        return { ...c, tr: json(c.tr), snap: c.id === curId && S.fr.length ? live(old) : c.snap };
      }),
    };
  }
  /* 判斷有沒有「真的改到內容」：切換素材、換格、播放、縮放畫面都不算一步 */
  const frSig = (a) => a && a.map((f) => [id(f.d), f.ms]);
  const sig = (p) =>
    JSON.stringify([p.TL, p.clips.map((c) => {
      const s = c.snap;
      return [c.id, c.name, c.len, c.st, c.tr, frSig(c.bk), frSig(s ? s.snap.fr : c.frames),
        s && [s.state, s.fx, s.kf.on, s.kf.dur, s.kf.items, s.snap.ov.map(id), s.snap.col.map(id)]];
    })]);
  /* 只保留 60 步，且影像資料總量約 600MB 以內 */
  function trim() {
    while (U.length > 60) U.shift();
    const seen = new Set();
    let size = 0;
    for (let i = U.length - 1; i >= 0; i--) {
      for (const c of U[i].clips)
        for (const f of [...(c.snap ? c.snap.snap.fr : c.frames), ...(c.bk || [])])
          if (!seen.has(f.d)) seen.add(f.d), (size += f.d.data.length);
      if (size > 6e8 && i < U.length - 1) return U.splice(0, i + 1);
    }
  }
  function commit_() {
    if (busy()) return;
    dirty = 0;
    const now = take();
    if (last && sig(now) !== sig(last)) {
      U.push(last);
      R.length = 0;
      trim();
    }
    last = now;
    histUI();
  }
  /* 快速路徑：這一步只有筆刷痕跡不同（橡皮擦、補回），直接改回那一小塊，不重新載入也不重算 */
  function brushOnly(p) {
    const strip = (x) => sig({ TL: x.TL, clips: x.clips.map((c) => (c.id === curId && c.snap ? { ...c, snap: { ...c.snap, snap: { ...c.snap.snap, ov: [], col: [] } } } : c)) });
    const c = p.clips.find((x) => x.id === curId);
    if (!c || !c.snap || !S.fr.length || strip(p) !== strip(last)) return false;
    const { ov, col } = c.snap.snap, W = S.w;
    S.ov = S.ov || [];
    S.col = S.col || [];
    for (let i = 0; i < S.fr.length; i++) {
      const a = S.ov[i], b = ov[i], m = S.col[i], t = col[i];
      let x0 = W, y0 = S.h, x1 = -1, y1 = -1;
      const hit = (q) => {
        const x = q % W, y = (q / W) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      };
      if (a || b) for (let q = 0; q < W * S.h; q++) if ((a ? a[q] : 0) !== (b ? b[q] : 0)) hit(q);
      for (const [x, y] of [[m, t], [t, m]]) if (x) for (const [q, v] of x) if (!y || String(y.get(q)) !== String(v)) hit(q);
      if (x1 < 0) continue;
      S.ov[i] = b && b.slice();
      S.col[i] = t && new Map(t);
      patch(i, [x0, y0, x1, y1]);
    }
    draw();
    return true;
  }
  function go(from, to) {
    if (busy()) return;
    commit_();
    if (!from.length) return;
    lock = 1;
    try {
      to.push(last);
      const p = from.pop(), keep = curId;
      if (brushOnly(p)) {
        last = take();
        return;
      }
      /* 先留住已經算好的去背結果；還原後影格沒變就直接沿用 */
      const old = S.fr.map((f) => f.d), done = new Map(LRU);
      if (S.sgFull != null && S.A.some(Boolean))
        done.set(S.sgFull, { A: S.A.slice(), OB: S.OB.slice(), PR: S.PR.slice(), FB: S.FB.slice(), sg: { ob: S.sgOB, fb: S.sgFB, pr: S.sgPR } });
      const tag = (a) => a.map(id).join() + '|';
      if (old.length)
        for (const [k, v] of done) {
          const key = tag(old) + k;
          memo.delete(key);
          memo.set(key, { k, v });
        }
      while (memo.size > 4) memo.delete(memo.keys().next().value);
      clips = p.clips.map((c) => ({ ...c, tr: json(c.tr), thd: 0 }));
      TL = [...p.TL];
      /* 有改動的素材優先打開，讓使用者看得到變化 */
      const one = (x, i) => sig({ TL: [], clips: x.clips.filter((c) => c.id === i) });
      const changed = p.clips.filter((c) => one(p, c.id) !== one(last, c.id)).map((c) => c.id);
      const next = changed.includes(keep) ? keep : changed[0] || (gc(keep) ? keep : p.cur || (p.clips[0] || {}).id);
      curId = 0;
      if (gc(next)) open0(next, 1);
      else {
        bgStop();
        S.fr = [];
        $('#cv').getContext('2d').clearRect(0, 0, $('#cv').width, $('#cv').height);
        $('#drop').classList.remove('hide');
        $('#fbar').classList.add('hide');
        gfBuild();
      }
      const now = S.fr.length ? tag(S.fr.map((f) => f.d)) : '',
        hits = now ? [...memo].filter(([key]) => key.startsWith(now)) : [];
      if (hits.length) {
        bgStop();
        for (const [, { k, v }] of hits) lruPut(k, v);
        S.sgFull = null;
        S.A = [];
        swapMatte();
        S.P0 = [];
        S.F = [];
        S.cache = [];
        busyUI();
        bgPump();
        draw();
      }
      renderAll();
      pvDraw();
      last = take();
    } finally {
      lock = 0;
      dirty = 0;
      histUI(); /* 按鈕狀態立刻更新 */
    }
  }
  const open0 = openClip;
  openClip = (i, force) => {
    if (lock || i === curId) return open0(i, force);
    commit_();
    open0(i, force);
    if (curId === i) last = take(); /* 第一次打開素材不算一步 */
    histUI();
  };
  const gUn = () => go(U, R), gRe = () => go(R, U);
  const histUI = () => {
    for (const b of ['#undo', '#kfun']) $(b).disabled = !U.length;
    for (const b of ['#redo', '#kfrd']) $(b).disabled = !R.length;
  };
  $('#undo').onclick = $('#kfun').onclick = gUn;
  $('#redo').onclick = $('#kfrd').onclick = gRe;
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y') || e.target.matches('input[type=number],input[type=text],textarea')) return;
    e.preventDefault();
    k === 'y' || e.shiftKey ? gRe() : gUn();
  }, true);
  window.HIST = {
    reset() {
      U.length = R.length = 0;
      dirty = 0;
      last = take();
    },
  };
  /* 點按類操作很快記錄；拖拉桿、打字、滾輪等連續操作停下來才記 */
  const mark = (e) => {
    dirty = 1;
    clearTimeout(timer);
    timer = setTimeout(commit_, /^(click|change|pointerup|drop)$/.test(e.type) ? 60 : 450);
  };
  for (const e of ['change', 'click', 'input', 'pointerup', 'pointercancel', 'keyup', 'drop', 'wheel'])
    addEventListener(e, mark, { capture: true, passive: true });
  /* 下一個動作開始前，先把上一個動作記下來，連續兩筆不會併成一步 */
  addEventListener('pointerdown', () => {
    if (dirty) commit_();
    down = 1;
  }, true);
  for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, () => (down = 0), true);
  setInterval(() => dirty && commit_(), 1000); /* 匯入、保存等非同步操作完成後補記 */
  last = take();
})();

/* ===== 各素材的狀態存取（切換素材、匯出、自動暫存共用） ===== */
function saveCur() {
  const c = gc(curId);
  if (!c || !S.fr.length) return;
  syncThumb();
  c.snap = {
    kf: kfSave(),
    snap: gfSnap(),
    w: S.w,
    h: S.h,
    name: S.name,
    state: stateStr(),
    fx: $$('#fxp input,#fxp select,#fmt,#q')
      .filter((e) => e.id)
      .map((e) => [e.id, e.value, e.checked]),
  };
}
function pRestore(b) {
  bgStop();
  S.lt = (S.lt || 0) + 1;
  EX.s1 = null;
  clearTimeout(S.tm);
  S.w = b.w;
  S.h = b.h;
  S.name = b.name;
  S.fr = b.snap.fr.map((f) => ({ d: f.d, ms: f.ms }));
  S.cur = cl(b.snap.cur, 0, S.fr.length - 1);
  S.last = null;
  S.raw = null;
  S.A = [];
  S.OB = [];
  S.PR = [];
  S.FB = [];
  S.A2 = [];
  S.SMc = [];
  S.ov = [];
  S.col = [];
  S.P0 = [];
  S.F = [];
  S.cache = [];
  LRU.clear();
  restoreState(b.state);
  b.fx.forEach(([id, v, c]) => {
    const e = $('#' + id);
    if (e) {
      e.value = v;
      e.checked = c;
    }
  });
  LRU.clear();
  bgStop();
  for (const k of GSHARE) S[k] = b.snap[k].slice();
  S.ov = b.snap.ov.map((o) => o && o.slice());
  S.col = b.snap.col.map((m) => m && new Map(m));
  S.P0 = [];
  S.F = [];
  S.cache = [];
  const g = sigs();
  S.sgFull = g.full;
  S.sgOB = g.ob;
  S.sgFB = g.fb;
  S.sgPR = g.pr;
  S.pend = 0;
  labels();
  center();
  syncCrop(1);
  fxInfo();
  fxOut();
  fmtUI();
  $('#drop').classList.add('hide');
  gfAfter(b.snap.sel, b.snap.cur);
}
/* ===== 保存（烘焙）：去背／裁切／色彩／動畫一次存下 ===== */
const shrink = (cv) => {
  const k = Math.min(1, 720 / Math.max(cv.width, cv.height)),
    o = document.createElement('canvas');
  o.width = Math.max(1, (cv.width * k) | 0);
  o.height = Math.max(1, (cv.height * k) | 0);
  o.getContext('2d').drawImage(cv, 0, 0, o.width, o.height);
  return o.getContext('2d').getImageData(0, 0, o.width, o.height);
};
async function bakeClip(id) {
  if (!id || EX.run || GE.busy || PB) return;
  EX.run = 1;
  GE.busy = 1;
  xpShow(true);
  try {
    const c = gc(id);
    openClip(id, 1);
    await waitReady();
    const s1 = await exStage1(
        'gif',
        true,
        (p, t) => xpSet(p, '保存中｜' + (t || '')),
        Math.min(1, 720 / Math.max(...baseSize()))
      ),
      tb = s1.tb;
    const fr = s1.bs.map((b, j) => {
      if (tb) {
        const o = document.createElement('canvas');
        o.width = tb.w;
        o.height = tb.h;
        o.getContext('2d').drawImage(b, tb.x, tb.y, tb.w, tb.h, 0, 0, tb.w, tb.h);
        b = o;
      }
      return { d: shrink(b), ms: s1.bs.length === 1 ? 1000 : s1.ms[j] };
    });
    EX.s1 = null;
    c.bk = fr;
    c.th = thumb(fr[0].d);
    msg('已保存目前的修改（' + fr.length + ' 格）。之後再改動，請再按一次保存。');
  } catch (e) {
    msg(e.message || String(e), 1);
  } finally {
    EX.run = 0;
    GE.busy = 0;
    renderAll();
    pvDraw();
    setTimeout(() => {
      if (!EX.run) xpShow(false);
    }, 1200);
  }
}
$('.tg2').insertAdjacentHTML(
  'beforeend',
  '<button type="button" id="bkSave" title="保存目前素材的修改">💾保存</button>'
);
$('#bkSave').onclick = () => bakeClip(curId);
/* ===== 自動暫存到瀏覽器（IndexedDB）：像素只寫一次，設定每次覆寫 ===== */
(() => {
  const GL = [
    'fmt',
    'q',
    'ow',
    'oh',
    'lk',
    'nn',
    'mk',
    'mku',
    'trim',
    'jc',
    'lpm',
    'lpn',
    'gfit',
    'gsort',
    'gpos',
    'gnms',
    'gms',
    'gfps',
    'gspd',
    'gdn',
    'gkeep',
    'mgs',
  ];
  let db,
    ready = 0,
    dirty = 0,
    busy = 0,
    warned = 0,
    n = 0,
    have = new Set();
  const ids = new WeakMap(),
    pre = Date.now().toString(36) + '-';
  const req = (r) =>
    new Promise((ok, no) => {
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  const open = () =>
    new Promise((ok, no) => {
      const r = indexedDB.open('image-editor-autosave', 1);
      r.onupgradeneeded = () => {
        // 不假設資料庫一定是全新建立，避免舊版／中斷建立的資料庫造成升級失敗。
        if (!r.result.objectStoreNames.contains('meta')) r.result.createObjectStore('meta');
        if (!r.result.objectStoreNames.contains('pix')) r.result.createObjectStore('pix');
      };
      r.onsuccess = () => {
        r.result.onversionchange = () => r.result.close();
        ok(r.result);
      };
      r.onerror = () => no(r.error);
      r.onblocked = () => console.warn('自動暫存資料庫正被另一個分頁占用；請關閉其他編輯器分頁後重試。');
    });
  async function flush() {
    if (!ready || !dirty || busy || EX.run || GE.busy || PB || S.st || S.drag || S.loading || S.pend) return;
    busy = 1;
    dirty = 0;
    try {
      saveCur();
      const used = new Map(),
        ref = (f) => {
          let k = ids.get(f.d);
          if (!k) {
            k = pre + ++n;
            ids.set(f.d, k);
          }
          used.set(k, f.d);
          return { k, ms: f.ms };
        },
        list = (a) => a && a.map(ref);
      const meta = {
        TL: TL.slice(),
        curId,
        uid,
        PH,
        TAB,
        g: GL.map((i) => {
          const e = $('#' + i);
          return e && [i, e.value, e.checked];
        }).filter(Boolean),
        clips: clips.map((c) => {
          const o = { ...c, frames: list(c.frames), bk: list(c.bk) };
          if (c.snap) {
            const s = { ...c.snap.snap, fr: list(c.snap.snap.fr) };
            for (const k of GSHARE) s[k] = [];
            o.snap = { ...c.snap, snap: s };
          }
          return o;
        }),
      };
      const t = db.transaction(['meta', 'pix'], 'readwrite'),
        P = t.objectStore('pix'),
        done = new Promise((ok, no) => {
          t.oncomplete = ok;
          t.onerror = t.onabort = () => no(t.error);
        });
      for (const [k, d] of used) if (!have.has(k)) P.put(d, k);
      for (const k of have) if (!used.has(k)) P.delete(k);
      t.objectStore('meta').put(meta, 'state');
      await done;
      have = new Set(used.keys());
      warned = 0;
    } catch (e) {
      dirty = 1;
      if (!warned) {
        warned = 1;
        msg('自動暫存失敗（瀏覽器空間可能不足），重新整理前請先匯出作品。', 1);
        toast('自動暫存失敗（瀏覽器空間可能不足）。重新整理頁面前，請先匯出作品。', 1, 12000);
      }
      console.warn(e);
    } finally {
      busy = 0;
    }
  }
  async function restore(m) {
    const P = db.transaction('pix').objectStore('pix'),
      keys = await req(P.getAllKeys()),
      vals = await req(db.transaction('pix').objectStore('pix').getAll()),
      map = new Map(keys.map((k, i) => [k, vals[i]]));
    for (const [k, d] of map) ids.set(d, k);
    have = new Set(keys);
    const list = (a) =>
      a &&
      a.map((f) => {
        const d = map.get(f.k);
        if (!d) throw Error('缺少影格資料');
        return { d, ms: f.ms };
      });
    clips = m.clips.map((c) => {
      const o = { ...c, frames: list(c.frames), bk: list(c.bk) };
      if (c.snap) o.snap = { ...c.snap, snap: { ...c.snap.snap, fr: list(c.snap.snap.fr) } };
      return o;
    });
    TL = m.TL;
    uid = m.uid;
    PH = m.PH || 0;
    curId = 0;
    const c = gc(m.curId) || clips[0];
    if (!S.crop) S.crop = { x: 0, y: 0, w: 1, h: 1 };
    PB = 0;
    openClip(c.id, 1);
    await waitReady();
    for (const [i, v, k] of m.g) {
      const e = $('#' + i);
      if (e) {
        e.value = v;
        e.checked = k;
      }
    }
    labels();
    fmtUI();
    fxOut();
    setTab(m.TAB || 'crop');
    renderAll();
    center();
    draw();
  }
  function ask(m) {
    PB = 1;
    const w = document.createElement('dialog');
    w.id = 'rsdlg';
    w.innerHTML =
      '<h3>發現未儲存的資料</h3><p>上次的編輯內容還在。要復原，還是重置？</p><div><button type="button" data-r="0">重置</button><button type="button" data-r="1" autofocus>復原</button></div>';
    document.body.appendChild(w);
    w.addEventListener('cancel', (e) => e.preventDefault());
    w.showModal();
    w.onclick = async (e) => {
      const r = e.target.dataset.r;
      if (r === undefined) return;
      if (r === '0') {
        if (!confirm('確定要重置嗎？上次的資料會永久刪除。')) return;
        const t = db.transaction(['meta', 'pix'], 'readwrite');
        t.objectStore('meta').clear();
        t.objectStore('pix').clear();
        t.oncomplete = () => {
          w.remove();
          PB = 0;
          ready = 1;
        };
        return;
      }
      w.remove();
      try {
        await restore(m);
        HIST.reset(); /* 復原網頁資料是起點，不能被上一步清掉 */
        ready = 1;
        msg('已復原上次的編輯狀態。');
      } catch (err) {
        PB = 0;
        console.warn(err);
        msg('復原失敗：' + (err.message || err) + '。暫存資料仍保留，請重新整理再試。', 1);
      }
    };
  }
  // 事件在 capture 階段發生時，編輯器自己的 handler 尚未完成；
  // 延後一小段時間再寫入，避免把操作前的舊狀態存進資料庫。
  let saveTimer = 0;
  function markDirty() {
    dirty = 1;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => flush(), 350);
  }
  for (const ev of [
    'change', 'click', 'input', 'pointerup', 'pointercancel',
    'keyup', 'drop', 'wheel', 'compositionend',
  ]) {
    document.addEventListener(ev, markDirty, { capture: true, passive: true });
  }
  let seen = '';
  setInterval(() => {
    const s = clips.length + ':' + uid + ':' + EX.run;
    if (s !== seen) {
      seen = s;
      dirty = 1;
    }
    flush();
  }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(saveTimer);
      flush();
    }
  });
  addEventListener('pagehide', () => {
    clearTimeout(saveTimer);
    flush();
  });
  addEventListener('freeze', () => {
    clearTimeout(saveTimer);
    flush();
  });
  (async () => {
    try {
      db = await open();
      const m = await req(db.transaction('meta').objectStore('meta').get('state'));
      if (m && m.clips.length) ask(m);
      else ready = 1;
      navigator.storage && navigator.storage.persist && navigator.storage.persist();
    } catch (e) {
      console.warn(e);
      msg('此瀏覽器無法使用自動暫存。', 1);
    }
  })();
})();
