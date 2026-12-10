/* ===== 動圖編輯：多張圖片／動圖 → 逐格編輯（刪格、換順序、複製、倒序、降幀、每格時長、速度、循環）→ 輸出 GIF／APNG／WebP ===== */
const PERF = ['A', 'OB', 'PR', 'FB', 'A2', 'SMc', 'ov', 'col', 'P0', 'F', 'cache'],
  GSHARE = ['A', 'OB', 'PR', 'FB', 'A2', 'SMc'],
  DROP0 = $('#drop').textContent;
const gS = () => [...GE.sel].filter((i) => i < S.fr.length).sort((a, b) => a - b),
  gAll = () => [...S.fr.keys()];
/* 快照（還原／重做用）：影格＋每格的去背結果、筆刷痕跡；去背結果是「依影格編號」存的，所以刪格／換序時要一起搬 */
function gfSnap() {
  const s = { fr: S.fr.map((f) => ({ d: f.d, ms: f.ms })), cur: S.cur, sel: gS() };
  for (const k of GSHARE) s[k] = (S[k] || []).slice();
  s.ov = (S.ov || []).map((o) => o && o.slice());
  s.col = (S.col || []).map((m) => m && new Map(m));
  return s;
}
function gfLoad(s) {
  bgStop();
  S.fr = s.fr.map((f) => ({ d: f.d, ms: f.ms }));
  for (const k of GSHARE) S[k] = s[k].slice();
  S.ov = s.ov.map((o) => o && o.slice());
  S.col = s.col.map((m) => m && new Map(m));
  S.P0 = [];
  S.F = [];
  S.cache = [];
  gfAfter(s.sel, s.cur);
}
/* 影格表改變後的收尾（soft＝只是切回這個分頁，不動快取） */
function gfAfter(sel, cur, soft) {
  GE.spdBase = null;
  $('#gspd').value = 100;
  labels();
  if (!soft) LRU.clear();
  S.last = null;
  S.raw = null;
  const n = S.fr.length;
  S.cur = cl(cur == null ? 0 : cur, 0, Math.max(0, n - 1));
  GE.sel = new Set((sel || [S.cur]).filter((i) => i >= 0 && i < n));
  if (!GE.sel.size && n) GE.sel.add(S.cur);
  GE.anchor = S.cur;
  GE.plays = 0;
  GE.sig = '';
  GE.ok = [];
  $('#fs').max = Math.max(0, n - 1);
  $('#fs').value = S.cur;
  $('#fbar').classList.toggle('hide', n < 2);
  gfBuild();
  if (n) {
    bgPump();
    draw();
    fl();
    if (n > 1) tick();
  }
  gfUI();
}
/* idx：新的影格順序（舊影格編號，或 {d,ms} 新影格）。可以刪、可以重複、可以換序 */
function gfRemap(idx, sel) {
  bgStop();
  const used = new Set(),
    nfr = [],
    N = {};
  for (const k of PERF) N[k] = [];
  idx.forEach((o, p) => {
    if (typeof o === 'number') {
      const f = S.fr[o],
        dup = used.has(o);
      used.add(o);
      nfr.push({ d: f.d, ms: f.ms });
      for (const k of GSHARE) N[k][p] = S[k] && S[k][o];
      const ov = S.ov && S.ov[o],
        cc = S.col && S.col[o];
      N.ov[p] = ov ? (dup ? ov.slice() : ov) : undefined;
      N.col[p] = cc ? (dup ? new Map(cc) : cc) : undefined;
      if (!dup) {
        N.P0[p] = S.P0 && S.P0[o];
        N.F[p] = S.F && S.F[o];
        N.cache[p] = S.cache && S.cache[o];
      }
    } else nfr.push({ d: o.d, ms: o.ms });
  });
  S.fr = nfr;
  for (const k of PERF) S[k] = N[k];
  gfAfter(sel, sel && sel.length ? sel[0] : 0);
}
/* ---- 縮圖列 ---- */
function gfBuild() {
  const st = $('#strip'),
    n = S.fr.length;
  st.innerHTML = '';
  GE.ok = [];
  if (!n) {
    st.innerHTML =
      '<span class="hint" style="padding:8px">還沒有影格：按右側「＋ 加入圖片」，或把圖片（可多張）拖到畫面上。</span>';
    return;
  }
  const dpr = Math.min(2, devicePixelRatio || 1),
    th = 72,
    tw = Math.round(cl((th * S.w) / S.h, 36, 220)),
    fr = document.createDocumentFragment();
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.className = 'th';
    d.draggable = true;
    d.dataset.i = i;
    const c = document.createElement('canvas');
    c.width = Math.round(tw * dpr);
    c.height = Math.round(th * dpr);
    c.style.width = tw + 'px';
    c.style.height = th + 'px';
    d.appendChild(c);
    const a = document.createElement('i');
    a.textContent = i + 1;
    d.appendChild(a);
    const b = document.createElement('b');
    b.textContent = Math.round(S.fr[i].ms) + 'ms';
    d.appendChild(b);
    fr.appendChild(d);
  }
  st.appendChild(fr);
  gfMark();
}
function gfLabels() {
  const t = $('#strip').children;
  for (let i = 0; i < t.length && i < S.fr.length; i++) {
    const b = t[i].querySelector('b');
    if (b) b.textContent = Math.round(S.fr[i].ms) + 'ms';
  }
}
function gfMark() {
  const st = $('#strip'),
    t = st.children;
  if (!S.fr.length) return;
  for (let i = 0; i < t.length; i++) {
    t[i].classList.toggle('sel', GE.sel.has(i));
    t[i].classList.toggle('cur', i === S.cur);
  }
  const e = t[S.cur];
  if (e) {
    const l = e.offsetLeft,
      r = l + e.offsetWidth;
    if (l < st.scrollLeft) st.scrollLeft = l - 8;
    else if (r > st.scrollLeft + st.clientWidth) st.scrollLeft = r - st.clientWidth + 8;
  }
}
/* 縮圖用「去背＋色彩調整後」的畫面；還沒算好的格先空著，算好了再補 */
function gfThumbs() {
  if (MODE !== 'gif' || !S.fr.length || S.fast || S.pend || S.loading) return;
  if ($('#cuton').checked) bgPump();
  const sig = fxId(S.cache) + '|' + fxId(S.P0) + '|' + fxId(S.F) + '|' + S.fr.length;
  if (sig !== GE.sig) {
    GE.sig = sig;
    GE.ok = [];
  }
  const st = $('#strip').children,
    t0 = performance.now();
  for (let i = 0; i < st.length && i < S.fr.length; i++) {
    if (GE.ok[i] || !ready(i)) continue;
    const c = st[i].firstChild;
    try {
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(getRes(i), 0, 0, c.width, c.height);
    } catch (e) {}
    GE.ok[i] = 1;
    if (performance.now() - t0 > 14) break;
  }
}
setInterval(gfThumbs, 120);
function gfUI() {
  const n = S.fr.length,
    tot = S.fr.reduce((a, f) => a + f.ms, 0),
    s = gS().length;
  $('#ginfo').textContent = n
    ? '共 ' +
      n +
      ' 格｜總長 ' +
      (tot / 1000).toFixed(2) +
      ' 秒｜平均 ' +
      ((n / tot) * 1000).toFixed(1) +
      ' fps｜已選 ' +
      s +
      ' 格'
    : '還沒有影格。';
  const c = fxCfg();
  $('#gwarn').textContent =
    c.on && fxActive(c)
      ? '⚠ 「動畫加工」目前是開啟的，輸出時會套用在這些影格上。要逐格編輯加工後的結果，請按「烘焙」。'
      : '';
  $('#gmulti').textContent = (GE.multi ? '☑' : '☐') + ' 多選模式';
  const f = S.fr[gS()[0]];
  if (f) {
    $('#gms').value = Math.round(f.ms * 10) / 10;
    $('#gfps').value = +(1000 / f.ms).toFixed(2);
  }
  $('#gloop').value = $('#lpm').value;
  $('#gloopr').classList.toggle('hide', $('#lpm').value !== 'n');
  $('#gloopn').value = $('#lpn').value;
}
function gSel(i, e) {
  S.play = 0;
  $('#play').textContent = '▶';
  if (e && e.shiftKey) {
    const a = Math.min(GE.anchor, i),
      b = Math.max(GE.anchor, i);
    GE.sel = new Set();
    for (let k = a; k <= b; k++) GE.sel.add(k);
  } else if ((e && (e.ctrlKey || e.metaKey)) || GE.multi) {
    if (GE.sel.has(i) && GE.sel.size > 1) GE.sel.delete(i);
    else GE.sel.add(i);
    GE.anchor = i;
  } else {
    GE.sel = new Set([i]);
    GE.anchor = i;
  }
  S.cur = i;
  $('#fs').value = i;
  fl();
  draw();
  gfMark();
  gfUI();
}
const strip = $('#strip');
strip.onclick = (e) => {
  const t = e.target.closest('.th');
  if (t) gSel(+t.dataset.i, e);
};
strip.ondragstart = (e) => {
  const t = e.target.closest('.th');
  if (!t) return;
  GE.drag = +t.dataset.i;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', 'frame');
};
const gClr = () => [...strip.children].forEach((x) => x.classList && x.classList.remove('dl', 'dr'));
strip.ondragover = (e) => {
  e.preventDefault();
  gClr();
  const t = e.target.closest('.th');
  if (t && GE.drag != null) {
    const r = t.getBoundingClientRect();
    t.classList.add(e.clientX < r.left + r.width / 2 ? 'dl' : 'dr');
  }
};
strip.ondragleave = (e) => {
  if (!strip.contains(e.relatedTarget)) gClr();
};
strip.ondragend = () => {
  GE.drag = null;
  gClr();
};
strip.ondrop = (e) => {
  e.preventDefault();
  e.stopPropagation();
  gClr();
  if (e.dataTransfer.files && e.dataTransfer.files.length && GE.drag == null) return gfAdd(e.dataTransfer.files);
  if (GE.drag == null || !S.fr.length) return;
  const t = e.target.closest('.th'),
    to = t ? +t.dataset.i : S.fr.length - 1;
  let after = true;
  if (t) {
    const r = t.getBoundingClientRect();
    after = e.clientX >= r.left + r.width / 2;
  }
  const mv = GE.sel.has(GE.drag) ? gS() : [GE.drag];
  GE.drag = null;
  if (mv.includes(to)) return;
  const rest = gAll().filter((i) => !mv.includes(i)),
    pos = rest.indexOf(to) + (after ? 1 : 0);
  gfRemap(
    rest.slice(0, pos).concat(mv, rest.slice(pos)),
    mv.map((_, k) => pos + k)
  );
};
/* ---- 影格操作 ---- */
function gDel() {
  const s = gS();
  if (!s.length) return;
  const set = new Set(s);
  if (set.size >= S.fr.length) return msg('至少要保留一格。', 1);
  const idx = gAll().filter((i) => !set.has(i));
  gfRemap(idx, [Math.min(s[0], idx.length - 1)]);
  msg('已刪除 ' + s.length + ' 格。');
}
$('#gdel').onclick = gDel;
$('#gkeepsel').onclick = () => {
  const s = gS();
  if (!s.length || s.length === S.fr.length) return;
  gfRemap(
    s,
    s.map((_, k) => k)
  );
  msg('只保留選取的 ' + s.length + ' 格。');
};
$('#gdup').onclick = () => {
  const s = gS();
  if (!s.length) return;
  const last = s[s.length - 1],
    a = gAll(),
    idx = a.slice(0, last + 1).concat(s, a.slice(last + 1));
  gfRemap(
    idx,
    s.map((_, k) => last + 1 + k)
  );
};
$('#grev').onclick = () => {
  const s = gS();
  if (s.length < 2) return msg('先選 2 格以上；要整段倒過來請按「全部倒序」。', 1);
  const o = gAll(),
    r = s.slice().reverse();
  s.forEach((p, k) => (o[p] = r[k]));
  gfRemap(o, s);
};
$('#grevall').onclick = () => {
  if (S.fr.length < 2) return;
  gfRemap(gAll().reverse(), [0]);
};
$('#gpp').onclick = () => {
  const n = S.fr.length;
  if (n < 2) return;
  const a = gAll(),
    r = a
      .slice()
      .reverse()
      .slice(1, n > 2 ? -1 : undefined);
  gfRemap(a.concat(r), [S.cur]);
  msg('已加上倒放，變成來回播放。');
};
$('#gsa').onclick = () => {
  GE.sel = new Set(gAll());
  gfMark();
  gfUI();
};
$('#gsi').onclick = () => {
  const s = new Set(gS());
  GE.sel = new Set(gAll().filter((i) => !s.has(i)));
  if (!GE.sel.size) GE.sel.add(S.cur);
  gfMark();
  gfUI();
};
$('#gmulti').onclick = () => {
  GE.multi = !GE.multi;
  gfUI();
};
const gN = () => Math.max(2, Math.round(+$('#gdn').value || 2));
$('#gdec').onclick = () => {
  const n = gN(),
    a = gAll(),
    idx = a.filter((i) => i % n === 0);
  if (idx.length === a.length) return;
  const ms = idx.map((i) => S.fr.slice(i, i + n).reduce((x, f) => x + f.ms, 0));
  gfRemap(idx, [0]);
  if ($('#gkeep').checked) S.fr.forEach((f, k) => (f.ms = ms[k]));
  gfLabels();
  gfUI();
  msg('降幀：' + a.length + ' → ' + idx.length + ' 格。');
};
$('#gdrop').onclick = () => {
  const n = gN(),
    a = gAll(),
    idx = a.filter((i) => (i + 1) % n !== 0);
  if (!idx.length || idx.length === a.length) return;
  const ms = idx.map(() => 0);
  let k = -1;
  a.forEach((i) => {
    if ((i + 1) % n !== 0) {
      k++;
      ms[k] += S.fr[i].ms;
    } else if (k >= 0) ms[k] += S.fr[i].ms;
    else ms[0] += S.fr[i].ms;
  });
  gfRemap(idx, [0]);
  if ($('#gkeep').checked) S.fr.forEach((f, j) => (f.ms = ms[j]));
  gfLabels();
  gfUI();
  msg('已抽掉 ' + (a.length - idx.length) + ' 格。');
};
/* ---- 時長／速度 ---- */
$('#gms').oninput = () => {
  const v = +$('#gms').value;
  if (v > 0) $('#gfps').value = +(1000 / v).toFixed(2);
};
$('#gfps').oninput = () => {
  const v = +$('#gfps').value;
  if (v > 0) $('#gms').value = +(1000 / v).toFixed(1);
};
const gMs = () => Math.max(1, +$('#gms').value || 100);
function gSetMs(ix, v) {
  if (!ix.length) return;
  GE.spdBase = null;
  $('#gspd').value = 100;
  labels();
  for (const i of ix) S.fr[i].ms = v;
  gfLabels();
  gfUI();
  EX.s1 = null;
  S.plays = 0;
}
$('#gmsel').onclick = () => gSetMs(gS(), gMs());
$('#gmall').onclick = () => gSetMs(gAll(), gMs());
/* 整體速度：拉桿即時生效（以拉之前的每格時長為基準，所以可以來回拉、數字跟著變） */
$('#gspd').oninput = () => {
  if (!S.fr.length) return;
  if (!GE.spdBase) {
    GE.spdBase = S.fr.map((f) => f.ms);
  }
  const k = +$('#gspd').value / 100;
  S.fr.forEach((f, i) => (f.ms = Math.max(1, GE.spdBase[i] / k)));
  labels();
  gfLabels();
  gfUI();
};
/* 循環設定：和「⑤ 輸出」的播放次數同步 */
const gLoopSet = () => {
  $('#lpm').value = $('#gloop').value;
  $('#lpn').value = $('#gloopn').value;
  $('#lpm').onchange();
  gfUI();
  GE.plays = 0;
};
$('#gloop').onchange = gLoopSet;
$('#gloopn').onchange = gLoopSet;
/* ---- 匯入 ---- */
/* ===== 記憶體預算 =====
   影格解碼後是 ImageData（每像素 4 bytes），動圖很容易吃掉數百 MB。
   匯入前先用「影格數 × 寬 × 高 × 4」估算；加上目前已載入的素材超過 MEM_MAX 就取消，超過 MEM_WARN 則提醒。 */
const MEM_WARN = 1.0e9,
  MEM_MAX = 1.8e9;
function pixBytes() {
  const seen = new Set();
  let n = 0;
  const add = (f) => {
    const d = f && f.d;
    if (d && !seen.has(d)) {
      seen.add(d);
      n += d.data.byteLength;
    }
  };
  for (const c of clips) {
    (c.frames || []).forEach(add);
    (c.bk || []).forEach(add);
    if (c.snap) c.snap.snap.fr.forEach(add);
  }
  S.fr.forEach(add);
  return n;
}
function memCheck(name, need) {
  const cur = pixBytes();
  if (cur + need <= MEM_MAX) return;
  const e = Error(
    '「' +
      name +
      '」解碼後約需 ' +
      fmtSize(need) +
      '，加上目前素材（' +
      fmtSize(cur) +
      '）會超過安全上限（' +
      fmtSize(MEM_MAX) +
      '），已取消匯入。請縮小圖片、減少影格數，或先刪除不用的素材。'
  );
  e.memErr = 1;
  throw e;
}
function memNote() {
  const b = pixBytes();
  if (b > MEM_WARN)
    toast(
      '目前素材約佔用 ' +
        fmtSize(b) +
        ' 記憶體，接近安全上限（' +
        fmtSize(MEM_MAX) +
        '）。建議刪除不用的素材，或縮小圖片後再匯入。',
      1,
      10000
    );
}
/* 這個檔案是不是動態圖（只看檔頭，用來判斷「只讀到第一格」要不要警告，靜態 PNG／GIF 不必嚇人） */
function isAnim(buf, type) {
  const u = new Uint8Array(buf);
  if (/gif/.test(type)) {
    let n = 0;
    for (let i = 0; i + 3 < u.length && n < 2; i++)
      if (u[i] === 0 && u[i + 1] === 0x21 && u[i + 2] === 0xf9 && u[i + 3] === 4) n++;
    return n > 1;
  }
  if (/webp/.test(type))
    return u.length > 20 && String.fromCharCode(u[12], u[13], u[14], u[15]) === 'VP8X' && !!(u[20] & 2);
  if (/png/.test(type)) {
    const d = new DataView(buf);
    let p = 8;
    while (p + 8 <= u.length) {
      const k = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]);
      if (k === 'acTL') return true;
      if (k === 'IDAT') return false;
      p += 12 + d.getUint32(p);
    }
  }
  return false;
}
async function gfDecode(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase(),
    type = file.type || MT[ext] || 'image/png',
    buf = await file.arrayBuffer(),
    fr = [],
    animT = /gif|png|webp/.test(type);
  let degraded = false;
  if (animT && window.ImageDecoder) {
    try {
      const dc = new ImageDecoder({ data: buf, type });
      await dc.tracks.ready;
      await dc.completed;
      const n = dc.tracks.selectedTrack.frameCount;
      for (let i = 0; i < n; i++) {
        const { image } = await dc.decode({ frameIndex: i }),
          c = new OffscreenCanvas(image.displayWidth, image.displayHeight),
          x = c.getContext('2d');
        if (!i) memCheck(file.name, n * c.width * c.height * 4);
        x.drawImage(image, 0, 0);
        fr.push({ d: x.getImageData(0, 0, c.width, c.height), ms: Math.max(20, (image.duration || 100000) / 1000) });
        image.close();
      }
      dc.close();
    } catch (e) {
      if (e && e.memErr) throw e;
      fr.length = 0;
      degraded = true;
    }
  } else if (animT) degraded = true;
  if (!fr.length) {
    const b = await createImageBitmap(new Blob([buf], { type }));
    memCheck(file.name, b.width * b.height * 4);
    const c = new OffscreenCanvas(b.width, b.height),
      x = c.getContext('2d');
    x.drawImage(b, 0, 0);
    fr.push({ d: x.getImageData(0, 0, b.width, b.height), ms: 100 });
  }
  /* 退回「只讀第一格」：以前完全沒有提示，動圖會悄悄變成靜態圖 */
  if (degraded && isAnim(buf, type))
    toast(
      '「' +
        file.name +
        '」是動態圖，但這個瀏覽器無法解析動畫，只讀入第一格。請改用新版 Chrome／Edge 開啟，才能編輯每一格。',
      1,
      12000
    );
  return fr;
}
function gfFit(d, W, H, mode) {
  if (d.width === W && d.height === H) return d;
  const a = document.createElement('canvas');
  a.width = d.width;
  a.height = d.height;
  a.getContext('2d').putImageData(d, 0, 0);
  const b = document.createElement('canvas');
  b.width = W;
  b.height = H;
  const g = b.getContext('2d');
  g.imageSmoothingEnabled = !$('#nn').checked;
  g.imageSmoothingQuality = 'high';
  let sw = d.width,
    sh = d.height,
    sx = 0,
    sy = 0,
    dx = 0,
    dy = 0,
    dw = W,
    dh = H;
  if (mode === 'contain') {
    const k = Math.min(W / sw, H / sh);
    dw = Math.max(1, Math.round(sw * k));
    dh = Math.max(1, Math.round(sh * k));
    dx = (W - dw) >> 1;
    dy = (H - dh) >> 1;
  } else if (mode === 'cover') {
    const k = Math.max(W / sw, H / sh),
      cw = W / k,
      ch = H / k;
    sx = (sw - cw) / 2;
    sy = (sh - ch) / 2;
    sw = cw;
    sh = ch;
  }
  g.drawImage(a, sx, sy, sw, sh, dx, dy, dw, dh);
  return g.getImageData(0, 0, W, H);
}
/* 第一次匯入（還沒有任何影格）：等同「開新檔」，畫布大小＝第一張圖；之後匯入的圖依「尺寸不同時」設定放進畫布 */
function gfAdopt(fr, name) {
  const KEEP = [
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
    ],
    sv = KEEP.map((i) => {
      const e = $('#' + i);
      return [e, e.value, e.checked];
    });
  clearTimeout(S.tm);
  clearTimeout(tmr);
  bgStop();
  S.lt = (S.lt || 0) + 1;
  S.pend = 0;
  S.line = null;
  clearView();
  resetAll();
  sv.forEach(([e, v, c]) => {
    e.value = v;
    e.checked = c;
  });
  $('#cuton').checked = false; /* 剛匯入／剛烘焙的影格：預設不去背（要去背請到「✂ 去背／裁切」分頁開啟） */
  window.syncFeatureTabIcons?.();
  Object.assign(S, {
    fr,
    w: fr[0].d.width,
    h: fr[0].d.height,
    cur: 0,
    name: name || S.name,
    ov: [],
    A: [],
    A2: [],
    P0: [],
    F: [],
    FB: [],
    OB: [],
    PR: [],
    SMc: [],
    cache: [],
    z: 1,
    play: 1,
  });
  S.seeds = [];
  S.keys = [cutGuessBg(fr[0].d.data, S.w, S.h)];
  detectLine();
  bgStop();
  swapMatte();
  S.crop = { x: 0, y: 0, w: S.w, h: S.h };
  S.k = 1;
  $('#drop').classList.add('hide');
  if (fr.length > 1 && /^(png|jpg|webp)$/.test($('#fmt').value)) $('#fmt').value = 'gif';
  S.loading = null;
  labels();
  syncCrop(1);
  center();
  draw();
  fmtUI();
  gfAfter([0], 0);
  msg(S.w + '×' + S.h + ' px，' + fr.length + ' 格。');
}
async function gfAdd(files) {
  if (GE.busy) return;
  files = [...files].filter(
    (f) => f && (/^image\//.test(f.type) || /\.(png|apng|jpe?g|gif|webp|bmp|avif)$/i.test(f.name))
  );
  if (!files.length) return msg('沒有可用的圖片檔。', 1);
  if (files.length > 1 && $('#gsort').checked)
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  GE.busy = 1;
  S.loading = '匯入中…';
  busyUI();
  await paintYield();
  try {
    const have = S.fr.length > 0,
      mode = $('#gfit').value,
      dms = Math.max(1, +$('#gnms').value || 100),
      out = [];
    let W = S.w,
      H = S.h;
    for (let k = 0; k < files.length; k++) {
      S.loading = '匯入中… ' + (k + 1) + ' / ' + files.length;
      busyUI();
      await paintYield();
      const fr = await gfDecode(files[k]);
      for (const f of fr) {
        let d = f.d;
        if (!have && !out.length) {
          W = d.width;
          H = d.height;
        } else d = gfFit(d, W, H, mode);
        out.push({ d, ms: fr.length > 1 ? f.ms : dms });
      }
    }
    if (!have) gfAdopt(out, files[0].name.replace(/\.[^.]+$/, ''));
    else {
      const pos = $('#gpos').value,
        s = gS(),
        at = pos === 'end' ? S.fr.length : pos === 'before' ? s[0] : s[s.length - 1] + 1,
        idx = gAll();
      idx.splice(at, 0, ...out);
      gfRemap(
        idx,
        out.map((_, k) => at + k)
      );
      msg('已加入 ' + out.length + ' 格。');
    }
    memNote();
  } catch (e) {
    msg('匯入失敗：' + (e.message || e), 1);
    toast(e.message || String(e), 1, 12000);
  } finally {
    S.loading = null;
    GE.busy = 0;
    busyUI();
  }
}
$('#gadd').onclick = () => $('#gfile').click();
$('#gfile').onchange = (e) => {
  const f = [...e.target.files];
  e.target.value = '';
  if (f.length) gfAdd(f);
};
/* ---- 烘焙：把「去背／裁切／色彩調整／動畫加工」的結果變成真正的影格，之後就能逐格刪、換序 ---- */
async function gfBake() {
  if (!S.fr.length || EX.run || GE.busy) return;
  EX.run = 1;
  GE.busy = 1;
  const btns = $$('.gbake');
  btns.forEach((b) => (b.disabled = true));
  xpShow(true);
  xpSet(0, '烘焙中…');
  try {
    const s1 = await exStage1('gif', true, rng(0, 0.8), 1),
      bs = s1.bs,
      tb = s1.tb,
      out = [];
    if (bs.length * bs[0].width * bs[0].height > 1.5e8)
      throw Error('影格太多或太大，請先降低影格率、縮短長度或縮小尺寸。');
    for (let j = 0; j < bs.length; j++) {
      const b = bs[j];
      let d;
      if (tb) {
        const o = document.createElement('canvas');
        o.width = tb.w;
        o.height = tb.h;
        const g = o.getContext('2d');
        g.drawImage(b, tb.x, tb.y, tb.w, tb.h, 0, 0, tb.w, tb.h);
        d = g.getImageData(0, 0, tb.w, tb.h);
      } else d = b.getContext('2d').getImageData(0, 0, b.width, b.height);
      out.push({ d, ms: s1.ms[j] });
      xpSet(0.8 + (0.2 * (j + 1)) / bs.length, '整理影格 ' + (j + 1) + ' / ' + bs.length);
      if (j % 6 === 5) await yld();
    }
    EX.s1 = null;
    gfAdopt(out, S.name);
    /* 關鍵影格已經烘進影格裡，一併清掉，免得重新啟用時再套用一次 */
    kfReset(KF0);
    gfUI();
    msg('烘焙完成：' + out.length + ' 格。去背／裁切／色彩／特效設定已重設；不滿意可按「上一步」。');
  } catch (e) {
    msg(e.message || String(e), 1);
  } finally {
    EX.run = 0;
    GE.busy = 0;
    btns.forEach((b) => (b.disabled = false));
    setTimeout(() => {
      if (!EX.run) xpShow(false);
    }, 1500);
  }
}
$$('.gbake').forEach((b) => (b.onclick = gfBake));
/* ---- 進入／離開分頁 ---- */
function gfEnter() {
  strip.classList.remove('hide');
  $('#drop').textContent = '把多張圖片（或 GIF／APNG／WebP）拖到這裡，或按右側「＋ 加入圖片」';
  if (S.fr.length) {
    $('#drop').classList.add('hide');
    gfAfter(gS().length ? gS() : [S.cur], S.cur, true);
  } else {
    $('#drop').classList.remove('hide');
    gfBuild();
    gfUI();
  }
}
function gfLeave() {
  strip.classList.add('hide');
  $('#drop').textContent = DROP0;
  if (!S.fr.length) $('#drop').classList.remove('hide');
}
addEventListener(
  'keydown',
  (e) => {
    if (MODE !== 'gif' || !S.fr.length || e.target.matches('input,select,textarea')) return;
    const k = e.key,
      K = k.toLowerCase(),
      m = e.ctrlKey || e.metaKey;
    if (m && (K === 'z' || K === 'y')) return;
    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      gDel();
    } else if (m && K === 'a') {
      e.preventDefault();
      $('#gsa').click();
    } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault();
      gSel(cl(S.cur + (k === 'ArrowRight' ? 1 : -1), 0, S.fr.length - 1), e);
    }
  },
  true
);
/* 預覽照「播放次數」播放：播完指定次數就停在最後一格 */
function gfStop() {
  const L = loopsN();
  if (!L) return false;
  GE.plays++;
  return GE.plays >= L;
}
fxOut();
labels();

/* ===== 剪輯室外殼：素材庫＋時間軸＋每個檔案各自的編輯狀態 ===== */
let clips = [],
  TL = [],
  curId = 0,
  uid = 0,
  TAB = 'crop',
  PB = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  gc = (id) => clips.find((c) => c.id === id),
  mob = () => matchMedia('(max-width:820px)').matches;
const TABS = [
    ['pool', '🗂', '素材', 1],
    ['crop', '✂', '裁切'],
    ['bg', '🪄', '去背'],
    ['color', '🎨', '色彩'],
    ['fx', '✨', '動畫'],
    ['frames', '🎞', '影格'],
    ['out', '<svg viewBox="0 0 24 24" width="1.15em" height="1.15em" aria-hidden="true" style="vertical-align:-0.2em"><path d="M3 13.5h4.2l1.6 2.6h6.4l1.6-2.6H21V19a2.5 2.5 0 0 1-2.5 2.5h-13A2.500 2.500 0 0 1 3 19z" fill="#4f8ff7"/><path d="M12 2 17.500 8H14.200v5.500h-4.400V8H6.500z" fill="#25d0c0" stroke="#25d0c0" stroke-width="1" stroke-linejoin="round"/></svg>', '匯出'],
  ],
  TM = { crop: ['cut', 0], bg: ['cut', 1], color: ['cut', 2], fx: ['fx', 3], frames: ['gif', 4], out: [null, 5] };
const tabsHtml = (h) =>
  TABS.filter((t) => !(h && t[3]))
    .map(
      (t) =>
        '<button type="button" data-tab="' +
        t[0] +
        '"' +
        (t[3] ? ' class="mo"' : '') +
        '><i>' +
        t[1] +
        '</i> ' +
        t[2] +
        '</button>'
    )
    .join('');
$('#tabsT').innerHTML = tabsHtml(1);
$('#bnav').innerHTML = tabsHtml(0).replace(/<\/i> /g, '</i>');
/* 依功能啟用狀態切換分頁圖示顏色；停用時只灰化圖示，不停用分頁本身 */
window.syncFeatureTabIcons = () => {
  const states = {
    bg: $('#cuton').checked,
    fx: $('#fxon').checked,
  };
  Object.entries(states).forEach(([tab, enabled]) => {
    $$('[data-tab="' + tab + '"]').forEach((button) =>
      button.classList.toggle('feature-off', !enabled)
    );
  });
};
['cuton', 'fxon'].forEach((id) => {
  const control = $('#' + id);
  control.addEventListener('input', window.syncFeatureTabIcons);
  control.addEventListener('change', window.syncFeatureTabIcons);
});
function syncTabs() {
  window.syncFeatureTabIcons();
  const b = document.body;
  $$('[data-tab]').forEach((e) =>
    e.classList.toggle(
      'on',
      e.dataset.tab === 'pool'
        ? b.classList.contains('sh-pool')
        : e.dataset.tab === TAB && (!mob() || b.classList.contains('sh-insp'))
    )
  );
}
/* 裁切／框內圖片工具 → 切回移動（複製／剪下浮動中除外，以免被取消） */
function toPan() {
  const fp = $('#fpNo');
  if ((S.tool === 'crop' || S.tool === 'img') && !(fp && fp.offsetParent)) $('#tools [data-t="pan"]').click();
}
function setTab(t) {
  const b = document.body;
  if (t === 'pool') {
    /* 要在面板切換之前判斷，切換後浮動列被隱藏就判斷不到了 */
    toPan();
    b.classList.remove('sh-insp');
    b.classList.toggle('sh-pool');
    syncTabs();
    return;
  }
  const m = TM[t];
  /* 點下方「裁切」時，上方工具也切到裁切（複製／剪下浮動中除外，以免被取消） */
  const fp = $('#fpNo');
  if (t === 'crop' && S.tool !== 'crop' && !(fp && fp.offsetParent)) $('#tools [data-t="crop"]').click();
  /* 切到其他分頁時，裁切工具回到移動 */
  if (t !== 'crop') toPan();
  if (m[0] && m[0] !== MODE) setMode(m[0]);
  const same = TAB === t && b.classList.contains('sh-insp');
  TAB = t;
  $$('#cinsp .panel>details').forEach((d, i) => {
    d.classList.toggle('show', i === m[1]);
    if (i === m[1]) d.open = true;
  });
  b.classList.remove('sh-pool');
  b.classList.toggle('sh-insp', mob() ? !same : true);
  syncTabs();
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]');
  if (t) setTab(t.dataset.tab);
});
const frs = (c) => (c.id === curId ? S.fr : c.snap ? c.snap.snap.fr : c.frames);
function thumb(d) {
  const c = document.createElement('canvas'),
    k = Math.min(1, 120 / Math.max(d.width, d.height));
  c.width = Math.max(1, (d.width * k) | 0);
  c.height = Math.max(1, (d.height * k) | 0);
  const a = document.createElement('canvas');
  a.width = d.width;
  a.height = d.height;
  a.getContext('2d').putImageData(d, 0, 0);
  c.getContext('2d').drawImage(a, 0, 0, c.width, c.height);
  return c.toDataURL();
}
const KF0 = { on: 0, dur: 2, items: [], sel: -1, t: 0, edit: 1, z: 1, px: 0, py: 0 },
  kfSave = () => ({
    on: KF.on,
    dur: KF.dur,
    items: KF.items.map((k) => ({ ...k })),
    sel: KF.sel,
    t: KF.t,
    edit: KF.edit,
    z: KF.z,
    px: KF.px,
    py: KF.py,
  });
function kfLoadState(o) {
  Object.assign(KF, {
    on: o.on,
    dur: o.dur,
    items: o.items.map((k) => ({ ...k })),
    sel: o.sel,
    t: o.t,
    play: 0,
    edit: o.edit,
    z: o.z,
    px: o.px,
    py: o.py,
    dirty: 1,
    src: null,
    ssig: '',
    G: null,
  });
  $('#kfon').checked = !!o.on;
  kfSync();
  kfUI();
  fxInfo();
}
/* 直接套用一份關鍵影格狀態（烘焙用） */
function kfReset(o) {
  Object.assign(KF, {
    on: o.on,
    dur: o.dur,
    items: o.items.map((k) => ({ ...k })),
    sel: o.sel,
    t: o.t,
    play: 0,
    edit: o.edit,
    z: o.z,
    px: o.px,
    py: o.py,
    dirty: 1,
    src: null,
    ssig: '',
    G: null,
  });
  $('#kfon').checked = !!o.on;
  $('#kfdur').value = o.dur;
  kfSync();
  kfUI();
  fxInfo();
  window.syncFeatureTabIcons?.();
}
async function waitReady() {
  for (let i = 0; i < 400; i++) {
    if (!S.pend && !S.loading && S.fr.length && S.fr.every((_, j) => ready(j))) return;
    await sleep(100);
  }
}
/* 把目前素材的縮圖／合成預覽同步成最新影格（翻轉、刪格、換序之後） */
function syncThumb() {
  const c = gc(curId);
  if (!c || !S.fr.length || c.bk) return;
  const d = S.fr[0].d;
  if (c.thd === d) return;
  c.thd = d;
  c.th = thumb(d);
  $$('#pg .pt[data-id="' + c.id + '"] img, #tl .tbar[data-id="' + c.id + '"] img').forEach((i) => (i.src = c.th));
  pvDraw();
}
function openClip(id, force) {
  if (id !== curId) showPV(0);
  const c = gc(id);
  if (!c || id === curId || (!force && (EX.run || GE.busy || PB))) return;
  saveCur();
  curId = id;
  if (c.snap) pRestore(c.snap);
  else
    gfAdopt(
      c.frames.map((f) => ({ d: f.d, ms: f.ms })),
      c.name
    );
  kfLoadState(c.snap ? c.snap.kf : KF0);
  c.thd = S.fr.length ? S.fr[0].d : 0;
  renderAll();
  pvDraw();
  // 切換素材後，控制項是程式直接還原的，不會觸發 checkbox 的 input/change 事件。
  // 因此在素材狀態還原完成後，主動同步功能圖示，並立即啟動該素材已啟用的去背。
  window.syncFeatureTabIcons?.();
  if (S.fr.length) {
    if ($('#cuton').checked) bgPump();
    draw();
  }
}
async function importFiles(files) {
  files = [...files].filter((f) => /^image\//.test(f.type) || /\.(png|apng|jpe?g|gif|webp|bmp|avif)$/i.test(f.name));
  if (!files.length) return msg('沒有可用的圖片檔。', 1);
  if (PB || EX.run || GE.busy) return;
  PB = 1;
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  let first = 0;
  try {
    for (let i = 0; i < files.length; i++) {
      msg('匯入中 ' + (i + 1) + ' / ' + files.length + '…');
      await paintYield();
      const fr = await gfDecode(files[i]);
      const c = { id: ++uid, name: files[i].name.replace(/\.[^.]+$/, ''), frames: fr, th: thumb(fr[0].d) };
      clips.push(c);
      TL.push(c.id);
      if (!first) first = c.id;
    }
    PB = 0;
    if (!curId || !S.fr.length) {
      curId = 0;
      openClip(first, 1);
    } else if (first) msg('已匯入 ' + files.length + ' 個檔案，點時間軸或素材庫的項目就能編輯。');
    renderAll();
    memNote();
  } catch (e) {
    msg('匯入失敗：' + (e.message || e), 1);
    toast(e.message || String(e), 1, 12000);
  } finally {
    PB = 0;
  }
}
$('#imp').onclick = $('#imp2').onclick = () => $('#pf').click();
$('#pf').onchange = (e) => {
  const f = [...e.target.files];
  e.target.value = '';
  if (f.length) importFiles(f);
};
addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener(
  'drop',
  (e) => {
    const f = e.dataTransfer && e.dataTransfer.files;
    if (f && f.length) {
      e.preventDefault();
      e.stopImmediatePropagation();
      importFiles(f);
    }
  },
  true
);
function delClip(id) {
  const was = curId === id;
  clips = clips.filter((c) => c.id !== id);
  TL = TL.filter((x) => x !== id);
  if (was) {
    curId = 0;
    const n = TL[0] || (clips[0] && clips[0].id);
    if (n) openClip(n, 1);
    else {
      bgStop();
      S.fr = [];
      const cv = $('#cv');
      cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
      $('#drop').classList.remove('hide');
      $('#fbar').classList.add('hide');
      gfBuild();
    }
  }
  renderAll();
}
const dur = (c) => (frs(c).reduce((a, f) => a + f.ms, 0) / 1000).toFixed(1) + 's';
const esc = (t) => String(t).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m]);
/* 重新繪製素材庫、時間軸與軌道（原本分成兩段定義，這裡合併成一個） */
function renderAll() {
  $('#pcnt').textContent = clips.length ? '(' + clips.length + ')' : '';
  $('#tcnt').textContent = TL.length ? '(' + TL.length + ' 段)' : '';
  if (!clips.length)
    $('#pg').innerHTML =
      '<div class="emp" style="grid-column:1/-1">還沒有素材<br>按「＋ 匯入」或把檔案拖進來<br>可一次多選，GIF／WebP 會保留動畫</div>';
  renderPool();
  renderTracks();
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('.pt,.cb');
  if (!el) return;
  const id = +el.dataset.id,
    a = e.target.closest('[data-a]'),
    act = a && a.dataset.a;
  if (act === 'add') {
    TL.push(id);
    renderAll();
  } else if (act === 'del') {
    if (confirm('從素材庫刪除這個檔案？（它的編輯也會一起消失）')) delClip(id);
  } else if (act === 'rm') {
    TL = TL.filter((x) => x !== id);
    renderAll();
  } else if (act === 'ex') {
    openClip(id);
    setTab('out');
    if (!mob()) msg('已切到「' + S.name + '」，調整格式後按「輸出」。');
  } else {
    openClip(id);
    /* 手機：素材面板保持開著，方便連續切換預覽 */
    $('#tools [data-t="pan"]').click(); /* 點檔案後工具回到移動 */
    /* 點到目前這個檔案也要立刻切回它的畫面（關掉合成預覽） */
    showPV(0);
    if (S.fr.length) draw();
  }
});
/* 時間軸拖曳排序：只有底部把手可拖，所以手指在時間軸上左右滑動只會捲動 */
$('#tk').addEventListener('pointerdown', (e) => {
  const h = e.target.closest('.hd');
  if (!h) return;
  e.preventDefault();
  const el = h.closest('.cb'),
    id = +el.dataset.id;
  let to = null;
  el.classList.add('drag');
  h.setPointerCapture(e.pointerId);
  const mv = (ev) => {
      $$('.cb.ov').forEach((x) => x.classList.remove('ov'));
      const t = document.elementFromPoint(ev.clientX, ev.clientY),
        b = t && t.closest('.cb');
      if (b && b !== el) {
        b.classList.add('ov');
        to = +b.dataset.id;
      } else to = null;
      const r = $('#tk').getBoundingClientRect();
      if (ev.clientX > r.right - 40) $('#tk').scrollLeft += 12;
      else if (ev.clientX < r.left + 40) $('#tk').scrollLeft -= 12;
    },
    up = () => {
      h.removeEventListener('pointermove', mv);
      h.removeEventListener('pointerup', up);
      h.removeEventListener('pointercancel', up);
      if (to != null) {
        const a = TL.indexOf(id);
        TL.splice(a, 1);
        TL.splice(TL.indexOf(to) + (a < TL.indexOf(to) + 1 ? 1 : 0), 0, id);
      }
      renderAll();
    };
  h.addEventListener('pointermove', mv);
  h.addEventListener('pointerup', up);
  h.addEventListener('pointercancel', up);
});
/* 逐一導出：照時間軸順序，每個檔案用它自己的設定各輸出一個檔（瀏覽器可能會問你是否允許多檔下載） */
$('#exa').onclick = async () => {
  if (!TL.length || EX.run || GE.busy || PB) return;
  saveCur();
  const ids = TL.slice();
  for (let i = 0; i < ids.length; i++) {
    openClip(ids[i], 1);
    msg('逐一導出 ' + (i + 1) + ' / ' + ids.length + '…');
    await waitReady();
    await sleep(200);
    const prev = EX.url;
    $('#go').click();
    await sleep(80);
    while (EX.run) await sleep(200);
    const a = $('#res a');
    if (a && EX.url !== prev) a.click();
    await sleep(600);
  }
  msg('逐一導出完成。');
};
/* ===== 圖層／眼睛／軌道 ===== */
let PH = 0,
  PLAY = 0;
const PPS = 70,
  DR = { t: 0 };
const EYE = (on) =>
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>' +
  (on ? '' : '<path d="M4 4l16 16"/>') +
  '</svg>';
const vis = (c, t) => {
  let v = c.v0 !== false;
  for (const k of c.vt || []) if (k.t <= t + 1e-6) v = k.on;
  return v;
};
const fsec = (f) => f.reduce((a, x) => a + (x.ms || 0), 0) / 1000,
  tlen = (c) => {
    if (c.len) return c.len;
    const f = c.bk || frs(c);
    return f.length > 1 && fsec(f) > 0 ? fsec(f) : 3;
  };
const LY = () => clips.filter((c) => TL.includes(c.id)),
  tend = () => Math.max(0, ...LY().map((c) => (c.st || 0) + tlen(c)));
const fcM = new WeakMap(),
  fc = (d) => {
    let c = fcM.get(d);
    if (!c) {
      c = document.createElement('canvas');
      c.width = d.width;
      c.height = d.height;
      c.getContext('2d').putImageData(d, 0, 0);
      fcM.set(d, c);
    }
    return c;
  };
const pick = (fr, lt) => {
  if (fr.length < 2) return fr[0];
  const T = fr.reduce((a, f) => a + f.ms, 0) || 1;
  let m = (lt * 1000) % T;
  for (const f of fr) {
    if (m < f.ms) return f;
    m -= f.ms;
  }
  return fr[fr.length - 1];
};
function comp(x, t, W, H, src) {
  x.clearRect(0, 0, W, H);
  const L = LY();
  for (let i = L.length - 1; i >= 0; i--) {
    const c = L[i],
      s = c.st || 0;
    if (t < s || t >= s + tlen(c) || !vis(c, t)) continue;
    const f = src(c);
    if (!f || !f.length) continue;
    const d = pick(f, t - s).d,
      k = Math.min(W / d.width, H / d.height),
      w = d.width * k,
      h = d.height * k;
    x.drawImage(fc(d), (W - w) / 2, (H - h) / 2, w, h);
  }
}
const cpv = document.createElement('canvas');
cpv.id = 'cpv';
cpv.className = 'hide';
$('#stage').appendChild(cpv);
const showPV = (on) => {
  cpv.classList.toggle('hide', !on);
  $('#cpv_v').classList.toggle('on', !!on);
};
const bk = (c) => c.bk || frs(c);
function pvDraw() {
  const L = LY(),
    b = L[L.length - 1],
    f = b && frs(b)[0],
    d = f && f.d;
  if (!d) return;
  const k = Math.min(1, 720 / Math.max(d.width, d.height)),
    W = Math.round(d.width * k),
    H = Math.round(d.height * k);
  if (cpv.width !== W || cpv.height !== H) {
    cpv.width = W;
    cpv.height = H;
  }
  comp(cpv.getContext('2d'), PH, W, H, bk);
}
function toggleEye(c) {
  const v = vis(c, PH);
  c.vt = (c.vt || []).filter((k) => Math.abs(k.t - PH) >= 0.05);
  if (PH < 0.05) c.v0 = !v;
  else c.vt.push({ t: PH, on: !v });
  c.vt.sort((a, b) => a.t - b.t);
  renderAll();
  if (!cpv.classList.contains('hide')) pvDraw();
}
function renderPool() {
  if (!clips.length) return;
  $('#pg').innerHTML =
    '<div class="hint">上面的圖層會蓋住下面的。長按列可拖曳排序（拖到下方時間軸可加入軌道）。👁＝在播放頭位置切換顯示。</div>' +
    clips
      .map(
        (c) =>
          '<div class="pt' +
          (c.id === curId ? ' cur' : '') +
          '" data-id="' +
          c.id +
          '"><img src="' +
          c.th +
          '" alt=""><input class="nmi" readonly value="' +
          esc(c.name) +
          '"><span class="bkt">' +
          (c.bk ? '<b title="已保存修改">存</b>' : '') +
          '</span><button class="ib' +
          (vis(c, PH) ? '' : ' off') +
          '" data-a="eye" aria-label="顯示／隱藏">' +
          EYE(vis(c, PH)) +
          '</button><button class="ib" data-a="menu" aria-label="更多">⋮</button></div>'
      )
      .join('');
}
let TD = 0;
function normTr() {
  const L = LY();
  L.forEach((c) => {
    if (c.tr == null) c.tr = 1e3 + L.indexOf(c);
  });
  const u = [...new Set(L.map((c) => c.tr))].sort((a, b) => a - b);
  L.forEach((c) => (c.tr = u.indexOf(c.tr)));
}
function fitC(c) {
  let s = c.st || 0,
    l = tlen(c),
    mv = 1,
    g = 0;
  while (mv && g++ < 60) {
    mv = 0;
    for (const o of LY()) {
      if (o === c || o.tr !== c.tr) continue;
      const a = o.st || 0,
        b = a + tlen(o);
      if (s < b - 1e-6 && s + l > a + 1e-6) {
        s = b;
        mv = 1;
      }
    }
  }
  c.st = +s.toFixed(2);
}
const rowAt = (tk, y) => {
  const rl = tk.querySelector('.rul'),
    tr = tk.querySelector('.trk');
  if (!tr) return 0;
  return Math.max(
    0,
    Math.floor((y - tk.getBoundingClientRect().top + tk.scrollTop - rl.offsetHeight) / tr.offsetHeight)
  );
};
const maxTr = (ex) =>
  Math.max(
    -1,
    ...LY()
      .filter((o) => o !== ex && o.tr != null)
      .map((o) => o.tr)
  );
function renderTracks() {
  const tk = $('#tk'),
    L = LY(),
    T = Math.max(6, tend() + 1),
    W = Math.max(T * PPS, tk.clientWidth),
    sl = tk.scrollLeft,
    sv = tk.scrollTop;
  $('#mg').textContent = '🔗 合成輸出';
  $('#mg').disabled = !L.length;
  $('#exa').disabled = !L.length;
  if (!L.length) {
    tk.innerHTML = '<div class="emp" style="margin:auto;padding:14px">軌道是空的：匯入檔案後會自動排進來</div>';
    return;
  }
  if (TD)
    L.forEach((c) => {
      if (c.tr == null) c.tr = 0;
    });
  else normTr();
  const nr = Math.max(...L.map((c) => c.tr)) + 1;
  let h = '<div class="tkw" style="width:' + W + 'px"><div class="rul">';
  for (let s = 0; s < T; s++) h += '<span style="left:' + s * PPS + 'px">' + s + 's</span>';
  h += '</div>';
  for (let r = 0; r <= nr; r++) {
    h +=
      '<div class="trk' +
      (r === nr ? ' ne' : '') +
      '" data-r="' +
      r +
      '">' +
      (r === nr ? '<span class="nt">＋ 拖到這裡新增軌道</span>' : '');
    for (const c of L.filter((c) => c.tr === r)) {
      const s = c.st || 0,
        n = tlen(c),
        ks = c.vt || [],
        pts = [0, ...ks.map((k) => k.t), T];
      h +=
        '<div class="tbar' +
        (c.id === curId ? ' cur' : '') +
        '" data-id="' +
        c.id +
        '" style="left:' +
        s * PPS +
        'px;width:' +
        n * PPS +
        'px"><img src="' +
        c.th +
        '" alt="">' +
        esc(c.name) +
        '<i class="rh"></i></div>';
      for (let i = 0; i < pts.length - 1; i++) {
        const x = Math.max(pts[i], s),
          y = Math.min(pts[i + 1], s + n);
        if (y > x && !vis(c, pts[i] + 1e-4))
          h += '<i class="hid" style="left:' + x * PPS + 'px;width:' + (y - x) * PPS + 'px"></i>';
      }
      ks.forEach((k, i) => {
        if (k.t >= s && k.t <= s + n)
          h +=
            '<i class="kd' +
            (k.on ? '' : ' off') +
            '" data-c="' +
            c.id +
            '" data-k="' +
            i +
            '" title="' +
            (k.on ? '顯示' : '隱藏') +
            ' @' +
            k.t.toFixed(2) +
            's（點一下刪除）" style="left:' +
            k.t * PPS +
            'px"></i>';
      });
    }
    h += '</div>';
  }
  tk.innerHTML = h + '<i class="phl" style="left:' + PH * PPS + 'px"></i></div>';
  tk.scrollLeft = sl;
  tk.scrollTop = sv;
  $('#ctx').textContent = PH.toFixed(1) + 's';
}
const updPH = () => {
  const l = $('#tk .phl');
  if (l) l.style.left = PH * PPS + 'px';
  $('#ctx').textContent = PH.toFixed(1) + 's';
  const tk = $('#tk');
  if (PLAY && PH * PPS > tk.scrollLeft + tk.clientWidth - 30) tk.scrollLeft = PH * PPS - 40;
};
$('#tl .ph2').insertAdjacentHTML(
  'afterbegin',
  '<button id="cpl" type="button" title="播放合成預覽">▶</button><button id="cpv_v" type="button" title="顯示／隱藏合成預覽">預覽</button><span id="ctx" class="hint">0.0s</span>'
);
$('#cpv_v').onclick = () => {
  showPV(cpv.classList.contains('hide'));
  pvDraw();
};
$('#cpl').onclick = () => {
  if (PLAY) {
    PLAY = 0;
    return;
  }
  const T = tend();
  if (!T) return;
  showPV(1);
  PLAY = 1;
  $('#cpl').textContent = '⏸';
  const t0 = PH >= T - 0.05 ? 0 : PH,
    w0 = performance.now(),
    f = (now) => {
      if (!PLAY) {
        $('#cpl').textContent = '▶';
        renderPool();
        return;
      }
      PH = t0 + (now - w0) / 1000;
      if (PH >= T) {
        PH = T;
        PLAY = 0;
      }
      updPH();
      pvDraw();
      requestAnimationFrame(f);
    };
  requestAnimationFrame(f);
};
/* 素材列：⋮選單、眼睛、重新命名 */
const closeMenu = () => {
  const m = $('#pmenu');
  if (m) m.remove();
};
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!e.target.closest('#pmenu,[data-a=menu]')) closeMenu();
  },
  true
);
function startRename(id) {
  const i = $('#pg .pt[data-id="' + id + '"] .nmi');
  if (!i) return;
  i.readOnly = false;
  i.focus();
  i.select();
  let done = 0;
  const ok = () => {
    if (done) return;
    done = 1;
    const c = gc(id),
      v = i.value.trim();
    if (v) {
      c.name = v;
      if (id === curId) S.name = v;
    }
    renderAll();
  };
  i.onblur = ok;
  i.onkeydown = (e) => {
    if (e.key === 'Enter') i.blur();
    if (e.key === 'Escape') {
      i.value = gc(id).name;
      i.blur();
    }
  };
}
function showMenu(b, c) {
  closeMenu();
  const m = document.createElement('div');
  m.id = 'pmenu';
  m.innerHTML = [
    ['ren', '✎ 重新命名'],
    ['tl', TL.includes(c.id) ? '移出時間軸' : '加入時間軸'],
    ['cp', '⧉ 複製'],
    ['sv', '💾 保存目前修改'],
  ]
    .concat(c.bk ? [['bc', '清除保存']] : [], [
      ['ex', '⤓ 導出這個'],
      ['del', '🗑 刪除'],
    ])
    .map((a) => '<button data-m="' + a[0] + '">' + a[1] + '</button>')
    .join('');
  document.body.appendChild(m);
  const r = b.getBoundingClientRect();
  m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + 'px';
  m.style.right = Math.max(8, innerWidth - r.right) + 'px';
  m.onclick = (e) => {
    const k = e.target.dataset.m;
    if (!k) return;
    closeMenu();
    if (k === 'ren') startRename(c.id);
    else if (k === 'tl') {
      TL = TL.includes(c.id) ? TL.filter((x) => x !== c.id) : [...TL, c.id];
      renderAll();
    } else if (k === 'cp') copyClip(c.id);
    else if (k === 'sv') bakeClip(c.id);
    else if (k === 'bc') {
      delete c.bk;
      c.th = thumb(c.frames[0].d);
      renderAll();
      pvDraw();
    } else if (k === 'ex') {
      openClip(c.id);
      setTab('out');
    } else if (k === 'del' && confirm('從素材庫刪除這個檔案？（它的編輯也會一起消失）')) delClip(c.id);
  };
}
$('#pg').addEventListener(
  'click',
  (e) => {
    const row = e.target.closest('.pt');
    if (!row) return;
    if (Date.now() - DR.t < 400 || (e.target.matches('.nmi') && !e.target.readOnly)) {
      e.stopPropagation();
      return;
    }
    const b = e.target.closest('[data-a]');
    if (!b) {
      showPV(0);
      return;
    }
    e.stopPropagation();
    const c = gc(+row.dataset.id);
    if (b.dataset.a === 'eye') toggleEye(c);
    else if (b.dataset.a === 'menu') showMenu(b, c);
  },
  true
);
/* 長按拖曳排序（縫隙高亮）；放到時間軸上＝加入軌道 */
let PD = null;
$('#pg').addEventListener(
  'touchmove',
  (e) => {
    if (PD && PD.on) e.preventDefault();
  },
  { passive: false }
);
$('#pg').addEventListener('pointerdown', (e) => {
  const row = e.target.closest('.pt');
  if (!row || e.target.closest('button') || (e.target.matches('.nmi') && !e.target.readOnly)) return;
  const id = +row.dataset.id,
    x0 = e.clientX,
    y0 = e.clientY,
    P = (PD = { on: 0 });
  const rows = () => [...$$('#pg .pt')],
    clr = () => rows().forEach((r) => r.classList.remove('gb', 'ga', 'drag')),
    idx = (y) => {
      const R = rows();
      for (let i = 0; i < R.length; i++) {
        const q = R[i].getBoundingClientRect();
        if (y < q.top + q.height / 2) return i;
      }
      return R.length;
    },
    end = () => {
      clearTimeout(P.tm);
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      PD = null;
    },
    mv = (ev) => {
      if (!P.on) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) end();
        return;
      }
      ev.preventDefault();
      const R = rows(),
        i = idx(ev.clientY);
      R.forEach((r) => r.classList.remove('gb', 'ga'));
      if (i < R.length) R[i].classList.add('gb');
      else R[R.length - 1].classList.add('ga');
      P.i = i;
      const g = $('#pg');
      if (ev.clientY > g.getBoundingClientRect().bottom - 30) g.scrollTop += 10;
      else if (ev.clientY < g.getBoundingClientRect().top + 30) g.scrollTop -= 10;
    },
    up = (ev) => {
      const on = P.on,
        i = P.i;
      end();
      if (!on) return;
      DR.t = Date.now();
      clr();
      const tk = $('#tk').getBoundingClientRect(),
        c = gc(id);
      if (ev.clientX >= tk.left && ev.clientX <= tk.right && ev.clientY >= tk.top && ev.clientY <= tk.bottom) {
        if (!TL.includes(id)) TL.push(id);
        c.st = Math.max(0, Math.round(((ev.clientX - tk.left + $('#tk').scrollLeft) / PPS) * 20) / 20);
        c.tr = Math.min(rowAt($('#tk'), ev.clientY), maxTr(c) + 1);
        fitC(c);
      } else if (i != null) {
        const a = clips.findIndex((x) => x.id === id);
        clips.splice(a, 1);
        clips.splice(i > a ? i - 1 : i, 0, c);
      }
      renderAll();
    };
  P.tm = setTimeout(() => {
    P.on = 1;
    row.classList.add('drag');
    navigator.vibrate && navigator.vibrate(15);
  }, 350);
  addEventListener('pointermove', mv, { passive: false });
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
});
/* 軌道：拖移／接在後面（自動吸附）、拉右緣改長度、尺規拖曳播放頭、點菱形刪除開關點 */
$('#tk').addEventListener('pointerdown', (e) => {
  const tk = $('#tk'),
    lx = (ev) => ev.clientX - tk.getBoundingClientRect().left + tk.scrollLeft;
  const kd = e.target.closest('.kd');
  if (kd) {
    const c = gc(+kd.dataset.c);
    c.vt.splice(+kd.dataset.k, 1);
    renderAll();
    return;
  }
  if (e.target.closest('.rul')) {
    const m = (ev) => {
        PH = Math.max(0, Math.round((lx(ev) / PPS) * 20) / 20);
        updPH();
        showPV(1);
        pvDraw();
      },
      u = () => {
        removeEventListener('pointermove', m);
        removeEventListener('pointerup', u);
        removeEventListener('pointercancel', u);
        renderPool();
      };
    m(e);
    addEventListener('pointermove', m);
    addEventListener('pointerup', u);
    addEventListener('pointercancel', u);
    return;
  }
  const bar = e.target.closest('.tbar');
  if (!bar) return;
  e.preventDefault();
  const rs = !!e.target.closest('.rh'),
    c = gc(+bar.dataset.id),
    x0 = e.clientX,
    y0 = e.clientY,
    s0 = c.st || 0,
    l0 = tlen(c),
    ed = [0];
  TL.forEach((i) => {
    if (i !== c.id) {
      const o = gc(i);
      ed.push(o.st || 0, (o.st || 0) + tlen(o));
    }
  });
  let mvd = 0;
  TD = 1;
  const sn = (v) => {
      for (const p of ed) if (Math.abs(v - p) * PPS < 8) return p;
      return v;
    },
    m = (ev) => {
      const d = (ev.clientX - x0) / PPS;
      if (Math.abs(ev.clientX - x0) > 3 || Math.abs(ev.clientY - y0) > 3) mvd = 1;
      if (rs) c.len = Math.max(0.2, +(sn(s0 + l0 + d) - s0).toFixed(2));
      else {
        const t = s0 + d,
          a = sn(t),
          b = sn(t + l0) - l0;
        c.st = Math.max(0, +(Math.abs(a - t) <= Math.abs(b - t) ? a : b).toFixed(2));
        c.tr = Math.min(rowAt(tk, ev.clientY), maxTr(c) + 1);
      }
      renderTracks();
    },
    u = () => {
      removeEventListener('pointermove', m);
      removeEventListener('pointerup', u);
      removeEventListener('pointercancel', u);
      TD = 0;
      if (!mvd) {
        showPV(0);
        openClip(c.id);
      }
      if (rs) {
        const nx = Math.min(
          ...LY()
            .filter((o) => o !== c && o.tr === c.tr && (o.st || 0) >= (c.st || 0))
            .map((o) => o.st || 0)
        );
        if (isFinite(nx)) c.len = Math.max(0.2, Math.min(c.len, +(nx - (c.st || 0)).toFixed(2)));
      } else fitC(c);
      renderAll();
    };
  addEventListener('pointermove', m);
  addEventListener('pointerup', u);
  addEventListener('pointercancel', u);
});
/* 複製：有保存過就複製保存結果，否則複製原始素材；不帶編輯設定與復原紀錄 */
function copyClip(id) {
  const c = gc(id);
  if (!c || EX.run || GE.busy || PB) return;
  const fr = (c.bk || c.frames).map((f) => ({
    d: new ImageData(new Uint8ClampedArray(f.d.data), f.d.width, f.d.height),
    ms: f.ms,
  }));
  let name = c.name + ' 副本',
    n = 2;
  while (clips.some((x) => x.name === name)) name = c.name + ' 副本 ' + n++;
  clips.splice(clips.indexOf(c) + 1, 0, { id: ++uid, name, frames: fr, th: thumb(fr[0].d) });
  renderAll();
  msg('已複製成「' + name + '」。');
}
$('#tl').insertAdjacentHTML('afterbegin', '<div class="tlh" title="拖曳調整時間軸高度"><i></i></div>');
$('#tl .tlh').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const el = e.currentTarget,
    y0 = e.clientY,
    h0 = $('#tl').getBoundingClientRect().height;
  el.setPointerCapture(e.pointerId);
  const m = (ev) =>
      document.documentElement.style.setProperty(
        '--th',
        Math.max(130, Math.min(innerHeight * 0.7, h0 + y0 - ev.clientY)) + 'px'
      ),
    u = () => {
      el.removeEventListener('pointermove', m);
      el.removeEventListener('pointerup', u);
      el.removeEventListener('pointercancel', u);
      renderTracks();
      if (S.fr.length) {
        center();
        draw();
      }
    };
  el.addEventListener('pointermove', m);
  el.addEventListener('pointerup', u);
  el.addEventListener('pointercancel', u);
});
/* 合成輸出：每段先套用自己的去背／裁切／色彩／動畫，再依圖層、起點、眼睛開關疊成新檔案 */
$('#mg').onclick = async () => {
  if (!TL.length || EX.run || GE.busy || PB) return;
  saveCur();
  EX.run = 1;
  GE.busy = 1;
  xpShow(true);
  const ids = TL.slice(),
    P = {};
  try {
    for (let i = 0; i < ids.length; i++) {
      const c = gc(ids[i]);
      openClip(c.id, 1);
      await waitReady();
      const lim = +$('#mgs').value,
        [bw, bh] = baseSize(),
        ps = lim ? Math.min(1, lim / Math.max(bw, bh)) : 1,
        s1 = await exStage1(
          'gif',
          true,
          (p, t) => xpSet(((i + p * 0.8) / ids.length) * 0.8, '處理 ' + (i + 1) + '/' + ids.length + '｜' + (t || '')),
          ps
        ),
        bs = s1.bs,
        tb = s1.tb,
        fr = [];
      for (let j = 0; j < bs.length; j++) {
        const b = bs[j];
        let d;
        if (tb) {
          const o = document.createElement('canvas');
          o.width = tb.w;
          o.height = tb.h;
          o.getContext('2d').drawImage(b, tb.x, tb.y, tb.w, tb.h, 0, 0, tb.w, tb.h);
          d = o.getContext('2d').getImageData(0, 0, tb.w, tb.h);
        } else d = b.getContext('2d').getImageData(0, 0, b.width, b.height);
        fr.push({ d, ms: bs.length === 1 ? 1000 : s1.ms[j] });
      }
      P[c.id] = fr;
      EX.s1 = null;
      await yld();
    }
    const L = LY(),
      bd = P[L[L.length - 1].id][0].d,
      W = bd.width,
      H = bd.height,
      tmp = [];
    /* 長度以處理後的動畫為準（速度／特效會改變長度） */
    for (const c of L)
      if (!c.len) {
        const f = P[c.id];
        c.len = f.length > 1 ? fsec(f) : 3;
        tmp.push(c);
      }
    const out = [];
    let step;
    try {
      const end = tend(),
        ids2 = new Map(),
        fid = (d) => ids2.get(d) || (ids2.set(d, ids2.size + 1), ids2.size);
      /* 照每個素材原本的換格時間切段（不用固定間隔取樣，才不會忽快忽慢） */
      const T = [0, end];
      for (const c of L) {
        const s0 = c.st || 0,
          e = s0 + tlen(c),
          f = P[c.id];
        T.push(s0, e);
        for (const k of c.vt || []) T.push(k.t);
        if (f.length > 1 && fsec(f) > 0)
          for (let t = s0, i = 0; t < e && T.length < 2e5; i++) {
            T.push(t);
            t += (f[i % f.length].ms || 100) / 1000;
          }
      }
      T.sort((a, b) => a - b);
      /* gap＝最短一格；小於它的切點併掉（20ms＝GIF 上限 50fps） */
      const plan = (gap) => {
        const u = [0];
        for (const t of T) if (t - u[u.length - 1] >= gap - 5e-4 && end - t >= gap - 5e-4) u.push(t);
        u.push(end);
        return u.slice(0, -1).map((t, i) => ({ t: (t + u[i + 1]) / 2, ms: (u[i + 1] - t) * 1000 }));
      };
      let pl;
      for (step = 0.02; ; step += 0.01) {
        pl = plan(step);
        if (step >= 0.1 || (pl.length <= 1200 && pl.length * W * H <= 3e8)) break;
      }
      if (pl.length * W * H > 6e8) throw Error('合成影格太大，請選較小的合併尺寸或縮短時間軸。');
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const x = cv.getContext('2d', { willReadFrequently: true });
      for (let k = 0; k < pl.length; k++) {
        comp(x, pl[k].t, W, H, (c) => P[c.id]);
        out.push({ d: x.getImageData(0, 0, W, H), ms: +pl[k].ms.toFixed(3) });
        if (k % 15 === 14) {
          xpSet(0.8 + (0.2 * k) / pl.length, '合成 ' + k + '/' + pl.length);
          await yld();
        }
      }
    } finally {
      for (const c of tmp) delete c.len;
    }
    const m = { id: ++uid, name: '合成_' + L.length + '層', frames: out, th: thumb(out[0].d) };
    clips.push(m);
    EX.run = 0;
    GE.busy = 0;
    showPV(0);
    openClip(m.id, 1);
    setTab('out');
    msg(
      '已合成新檔案（' +
        out.length +
        ' 格' +
        (step > 0.025 ? '，畫面較大，已降到約 ' + Math.round(1 / step) + ' fps' : '') +
        '），在素材庫最下方。'
    );
  } catch (e) {
    msg(e.message || String(e), 1);
  } finally {
    EX.run = 0;
    GE.busy = 0;
    renderAll();
    setTimeout(() => {
      if (!EX.run) xpShow(false);
    }, 1500);
  }
};
setTab('crop');
document.body.classList.remove('sh-insp');
syncTabs();
renderAll();

/* 手機：面板與預覽上下分開；拖曳頂端把手調整面板高度，右上角 ⌄ 收起 */
(() => {
  let y0,
    h0,
    mv = 0;
  const root = document.documentElement;
  document.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.shx');
    if (!h || !mob()) return;
    y0 = e.clientY;
    h0 = h.parentElement.getBoundingClientRect().height;
    mv = 0;
    h.setPointerCapture(e.pointerId);
    const m = (ev) => {
        const d = y0 - ev.clientY;
        if (Math.abs(d) > 6) mv = 1;
        if (mv) root.style.setProperty('--sh', Math.max(110, Math.min(innerHeight * 0.7, h0 + d)) + 'px');
      },
      u = () => {
        h.removeEventListener('pointermove', m);
        h.removeEventListener('pointerup', u);
        h.removeEventListener('pointercancel', u);
        setTimeout(() => (mv = 0), 0);
      };
    h.addEventListener('pointermove', m);
    h.addEventListener('pointerup', u);
    h.addEventListener('pointercancel', u);
  });
  document.addEventListener(
    'click',
    (e) => {
      if (mv && e.target.closest('.shx')) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  );
  if (window.ResizeObserver)
    new ResizeObserver(() => {
      KF.dirty = 1;
      if (S.fr.length) {
        center();
        draw();
      }
    }).observe($('#stage'));
})();

if (mob() && !clips.length) {
  document.body.classList.add('sh-pool');
  syncTabs();
}
/* ===== 播放同步：影格列、關鍵影格、合成預覽共用同一個播放／暫停狀態 ===== */
(() => {
  let mode = '',
    a = !!S.play,
    b = !!KF.play,
    c = !!PLAY;
  const where = () => (!cpv.classList.contains('hide') ? 'pv' : kfEditOn() ? 'kf' : 'fr');
  function sync() {
    const m = where();
    let on = !!S.play;
    if (m !== mode) {
      on = m === 'pv' ? !!PLAY : m === 'kf' ? !!KF.play : !!S.play;
      mode = m;
    } else if (!!S.play !== a) on = !!S.play;
    else if (!!KF.play !== b) on = !!KF.play;
    else if (!!PLAY !== c) on = !!PLAY;
    S.play = on ? 1 : 0;
    $('#play').textContent = on ? '⏸' : '▶';
    KF.play = m === 'kf' && on ? 1 : 0;
    $('#kfpl').textContent = KF.play ? '⏸' : '▶';
    if (m === 'pv' && on && !PLAY) {
      $('#cpl').click();
      if (!PLAY) S.play = 0;
    } else if (!(m === 'pv' && on) && PLAY) {
      PLAY = 0;
      $('#cpl').textContent = '▶';
    }
    /* 播放中讓影格滑桿跟著畫面走 */
    if (S.play && m !== 'fr' && S.fr.length > 1) {
      let i = S.cur;
      if (m === 'kf') i = kfFrameIdx(KF.t);
      else {
        const k = gc(curId);
        if (k) {
          const f = pick(S.fr, Math.max(0, PH - (k.st || 0)));
          i = S.fr.indexOf(f);
        }
      }
      if (i >= 0 && i !== S.cur) {
        S.cur = i;
        $('#fs').value = i;
        fl();
      }
    }
    a = !!S.play;
    b = !!KF.play;
    c = !!PLAY;
  }
  for (const id of ['#play', '#kfpl', '#cpl']) $(id).addEventListener('click', () => sync());
  const loop = () => {
    sync();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();
/* ===== 拖影格滑桿／點影格格子時，預覽畫面跟到同一格 ===== */
(() => {
  function seek() {
    const i = S.cur;
    if (!cpv.classList.contains('hide')) showPV(0);
    if (kfEditOn()) {
      for (let j = 0; j <= 1000; j++)
        if (kfFrameIdx(j / 1000) === i) {
          KF.t = Math.min(1, (j + 2) / 1000);
          if (kfFrameIdx(KF.t) !== i) KF.t = j / 1000;
          kfPH();
          break;
        }
      KF.dirty = 1;
      return;
    }
    const m = fxLv.m;
    if (fxLv.on && m) {
      const p = m.p,
        c = fxCfg();
      let pos = 0;
      if (p.retime) {
        const k = Math.max(0, p.idx.indexOf(i));
        for (let j = 0; j < k; j++) pos += m.om[j];
      } else {
        let t = 0;
        for (let j = 0; j < i; j++) t += S.fr[j].ms || 100;
        t += (S.fr[i].ms || 100) / 2;
        if (c.dir === 'rev') t = p.T - t;
        pos = t / c.sp;
      }
      const now = performance.now();
      fxLv.t0 = now - pos - 0.01;
      fxLv.last = now;
      fxLv.k = -1;
    }
  }
  $('#fs').addEventListener('input', seek);
  $('#strip').addEventListener('click', () => {
    S.play = 0;
    seek();
  });
})();

/* ===== 選區複製／剪下：先浮在畫面上可拖動，按「確定」才寫進影格（或另存成新素材） ===== */
(() => {
  let FP = null;
  const bar = $('#fpBar'),
    mk = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    },
    g2 = (c) => c.getContext('2d', { willReadFrequently: true });

  /* 目前圈起來的範圍（圖片原尺寸的黑白遮罩）；沒有圈任何東西時回傳 null */
  function selMask() {
    const kind = $('#cs').value,
      free = isFreeKind(kind),
      inv = cropInverted();
    if (!inv && isFull() && (free ? !hasRealPoly() : kind === 'rect')) return null;
    const m = mk(S.w, S.h),
      g = g2(m);
    if (free) paintCropSelectionMask(g, 1);
    else {
      const c = S.crop;
      g.fillStyle = '#fff';
      shape(g, c.x, c.y, c.w, c.h, kind);
      g.fill();
      if (inv) {
        g.globalCompositeOperation = 'xor';
        g.fillRect(0, 0, S.w, S.h);
      }
    }
    const id = g.getImageData(0, 0, S.w, S.h),
      d = id.data,
      bits = new Uint8Array(S.w * S.h);
    for (let p = 0; p < bits.length; p++) {
      bits[p] = d[p * 4 + 3] >= 128 ? 1 : 0;
      d[p * 4 + 3] = bits[p] * 255;
    }
    g.putImageData(id, 0, 0);
    return { canvas: m, bits };
  }
  /* 選區內「看得到的內容」的外框（所有影格合起來） */
  function contentBox(bits) {
    let x0 = S.w,
      y0 = S.h,
      x1 = -1,
      y1 = -1;
    for (let i = 0; i < S.fr.length; i++) {
      const d = g2(getRes(i)).getImageData(0, 0, S.w, S.h).data;
      for (let y = 0, p = 0; y < S.h; y++)
        for (let x = 0; x < S.w; x++, p++)
          if (bits[p] && d[p * 4 + 3] > 8) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  /* 畫面上看到的區塊（含去背、色彩調整） */
  function piece(i) {
    const b = FP.bb,
      c = mk(b.w, b.h),
      g = g2(c);
    g.drawImage(getRes(i), -b.x, -b.y);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(FP.mask.canvas, -b.x, -b.y);
    return c;
  }
  const modeUI2 = () => {
    $('#fpCopy').classList.toggle('on', !!FP && FP.mode === 'copy');
    $('#fpCut').classList.toggle('on', !!FP && FP.mode === 'cut');
    bar.classList.toggle('hide', !FP);
  };
  function end(note, restoreTool) {
    if (!FP) return;
    const tool = FP.tool;
    FP = null;
    $('#fpNew').checked = false;
    modeUI2();
    if (restoreTool) $('#tools [data-t="' + tool + '"]').click();
    if (note) msg(note);
    if (S.fr.length) draw();
  }
  async function start(mode) {
    if (!S.fr.length) return msg('請先載入圖片。', 1);
    if (EX.run || GE.busy || PB) return;
    if (FP) {
      /* 已經浮起來了：在複製／剪下之間切換 */
      FP.mode = mode;
      modeUI2();
      return draw();
    }
    GE.busy = 1;
    try {
      msg('處理中…');
      await waitReady();
    } finally {
      GE.busy = 0;
    }
    const mask = selMask(),
      bb = mask && contentBox(mask.bits);
    if (!bb) {
      const t = mask ? '選取的範圍裡沒有內容（都是透明的）。' : '請先框選或圈選一塊區域，再按複製／剪下。';
      msg(t, 1);
      return toast(t, 1, 4000);
    }
    const tool = S.tool;
    showPV(0);
    $('#tools [data-t="pan"]').click();
    S.play = 0;
    $('#play').textContent = '▶';
    /* 複製時稍微錯開，才看得出多了一份 */
    const off = mode === 'copy' ? Math.max(1, Math.round(16 / sc())) : 0;
    FP = { mode, tool, mask, bb, dx: 0, dy: 0, fr: S.fr, clip: curId, drag: null, cache: [] };
    move(off, off);
    modeUI2();
    msg((mode === 'copy' ? '已複製' : '已剪下') + '：拖曳區塊移動位置，按「確定」才會保存。');
    draw();
  }
  function move(dx, dy) {
    const b = FP.bb;
    FP.dx = Math.round(cl(dx, 1 - b.x - b.w, S.w - b.x - 1));
    FP.dy = Math.round(cl(dy, 1 - b.y - b.h, S.h - b.y - 1));
  }

  const drawBase = draw;
  draw = function () {
    if (FP && (FP.fr !== S.fr || FP.clip !== curId)) {
      const tool = FP.tool;
      FP = null;
      modeUI2();
      $('#tools [data-t="' + tool + '"]').click();
    }
    if (!FP) return drawBase();
    const r = stage.getBoundingClientRect(),
      d = devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) {
      cv.width = Math.round(r.width * d);
      cv.height = Math.round(r.height * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    const s = sc(),
      i = S.cur,
      b = FP.bb;
    ctx.imageSmoothingEnabled = s < 3;
    let base = shown(i);
    if (FP.mode === 'cut') {
      const c = mk(S.w, S.h),
        g = g2(c);
      g.drawImage(base, 0, 0, S.w, S.h);
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(FP.mask.canvas, 0, 0);
      base = c;
    }
    ctx.drawImage(base, S.ox, S.oy, S.w * s, S.h * s);
    const p = FP.cache[i] || (FP.cache[i] = piece(i)),
      X = S.ox + (b.x + FP.dx) * s,
      Y = S.oy + (b.y + FP.dy) * s;
    ctx.save();
    ctx.beginPath();
    ctx.rect(S.ox, S.oy, S.w * s, S.h * s);
    ctx.clip();
    ctx.drawImage(p, X, Y, b.w * s, b.h * s);
    ctx.restore();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(X, Y, b.w * s, b.h * s);
    ctx.strokeStyle = '#2f6bff';
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(X, Y, b.w * s, b.h * s);
    ctx.setLineDash([]);
  };

  /* 拖曳：抓到區塊＝移動區塊；其他地方照舊（平移／雙指縮放） */
  const down = cv.onpointerdown,
    mv = cv.onpointermove;
  cv.onpointerdown = (e) => {
    if (FP) {
      if (S.pp.size) FP.drag = null;
      else {
        const p = pt(e),
          b = FP.bb,
          t = 18 / sc(),
          x = b.x + FP.dx,
          y = b.y + FP.dy;
        if (p.x >= x - t && p.x <= x + b.w + t && p.y >= y - t && p.y <= y + b.h + t) {
          cv.setPointerCapture(e.pointerId);
          S.pp.set(e.pointerId, { x: e.clientX, y: e.clientY });
          FP.drag = { x: p.x - FP.dx, y: p.y - FP.dy };
          return;
        }
      }
    }
    down(e);
  };
  cv.onpointermove = (e) => {
    if (FP && FP.drag && S.pp.size < 2) {
      const p = pt(e);
      move(p.x - FP.drag.x, p.y - FP.drag.y);
      return sched();
    }
    mv(e);
  };
  for (const n of ['onpointerup', 'onpointerleave', 'onpointercancel']) {
    const f = cv[n];
    cv[n] = (e) => {
      if (FP) FP.drag = null;
      f(e);
    };
  }

  /* ---- 確定 ---- */
  const snapNow = () => ({
    fr: S.fr.map((f) => ({ d: f.d, ms: f.ms })),
    ov: (S.ov || []).map((o) => o && o.slice()),
    col: (S.col || []).map((m) => m && new Map(m)),
    crop: { ...S.crop },
    polys: (S.cropPolys || []).slice(),
    ref: S.freeRef && { ...S.freeRef },
    inv: !!S.cropInv,
    k: S.k,
    cs: $('#cs').value,
  });
  function load(s) {
    bgStop();
    S.lt = (S.lt || 0) + 1;
    S.fr = s.fr.map((f) => ({ d: f.d, ms: f.ms }));
    S.ov = s.ov.map((o) => o && o.slice());
    S.col = s.col.map((m) => m && new Map(m));
    for (const k of GSHARE) S[k] = [];
    S.P0 = [];
    S.F = [];
    S.cache = [];
    S.crop = { ...s.crop };
    S.cropPolys = s.polys.slice();
    S.freeRef = s.ref && { ...s.ref };
    S.cropInv = s.inv;
    S.k = s.k;
    $('#cs').value = s.cs;
    LRU.clear();
    S.sgFull = S.sgOB = S.sgFB = S.sgPR = null;
    S.last = S.raw = null;
    EX.s1 = null;
    EX.enc.clear();
    GE.sig = '';
    GE.ok = [];
    freeCropUI();
    cropFields();
    const [bw, bh] = baseSize();
    $('#ow').value = bw;
    $('#oh').value = bh;
    refresh(true);
    if ($('#cuton').checked) bgPump();
    gfBuild();
    syncThumb();
  }
  /* 另存成新素材：內容＝畫面上看到的區塊，裁到剛好的大小 */
  function addClip() {
    const src = gc(curId),
      fr = S.fr.map((f, i) => ({ d: g2(piece(i)).getImageData(0, 0, FP.bb.w, FP.bb.h), ms: f.ms })),
      base = src.name + (FP.mode === 'cut' ? ' 剪下' : ' 複製');
    let name = base,
      n = 2;
    while (clips.some((c) => c.name === name)) name = base + ' ' + n++;
    clips.splice(clips.indexOf(src) + 1, 0, { id: ++uid, name, frames: fr, th: thumb(fr[0].d) });
    renderAll();
    return name;
  }
  async function ok() {
    if (!FP || EX.run || GE.busy || PB) return;
    const asNew = $('#fpNew').checked,
      { mode, mask, bb, dx, dy } = FP,
      bits = mask.bits,
      W = S.w,
      H = S.h;
    if (!asNew && mode === 'copy' && !dx && !dy) return end('位置沒有移動，內容沒有變化。', 1);
    GE.busy = 1;
    try {
      await waitReady();
      const name = asNew ? addClip() : '';
      if (asNew && mode === 'copy') {
        GE.busy = 0;
        return end('已建立新素材「' + name + '」（在素材庫）。', 1);
      }
      const next = snapNow();
      for (let i = 0; i < S.fr.length; i++) {
        /* 先用目前（未修改）的資料算出去背結果，最後一次換上 */
        const src = asNew ? null : proc0(i).data,
          out = new ImageData(new Uint8ClampedArray(S.fr[i].d.data), W, H),
          o = out.data,
          ov = (next.ov[i] = next.ov[i] || new Uint8Array(W * H));
        if (mode === 'cut')
          for (let p = 0; p < bits.length; p++)
            if (bits[p]) {
              o[p * 4 + 3] = 0;
              ov[p] = 1; /* 1＝擦掉 */
              if (next.col[i]) next.col[i].delete(p);
            }
        if (!asNew)
          for (let y = bb.y; y < bb.y + bb.h; y++)
            for (let x = bb.x; x < bb.x + bb.w; x++) {
              const p = y * W + x,
                X = x + dx,
                Y = y + dy;
              if (!bits[p] || X < 0 || Y < 0 || X >= W || Y >= H || !src[p * 4 + 3]) continue;
              const q = Y * W + X,
                a = src[p * 4 + 3] / 255,
                gone = mode === 'cut' && bits[q],
                da = gone ? 0 : proc0At(i, q)[3] / 255,
                dc = da ? proc0At(i, q) : [0, 0, 0],
                ra = a + da * (1 - a);
              for (let c = 0; c < 3; c++) o[q * 4 + c] = (src[p * 4 + c] * a + dc[c] * da * (1 - a)) / ra;
              o[q * 4 + 3] = ra * 255;
              ov[q] = 2; /* 2＝保留原樣，不再被去背吃掉 */
              if (next.col[i]) next.col[i].delete(q);
            }
        next.fr[i] = { d: out, ms: S.fr[i].ms };
        cacheDst = null;
        if (i % 4 === 3) await paintYield();
      }
      /* 做完後清掉選區，整張圖完整顯示 */
      next.crop = { x: 0, y: 0, w: W, h: H };
      next.polys = [];
      next.ref = null;
      next.inv = false;
      next.k = 1;
      if (!isFreeKind(next.cs)) next.cs = 'rect';
      end('', 0);
      load(next);
      $('#tools [data-t="crop"]').click();
      msg(
        asNew
          ? '已剪下並建立新素材「' + name + '」（在素材庫）。'
          : (mode === 'cut' ? '已剪下並移動' : '已複製') + '，已保存。可按「上一步」復原。'
      );
    } catch (e) {
      msg('操作失敗：' + (e.message || e), 1);
    } finally {
      GE.busy = 0;
      cacheDst = null;
    }
  }
  /* 目的地目前看到的顏色（去背後、色彩調整前） */
  let cacheDst = null;
  function proc0At(i, q) {
    if (!cacheDst || cacheDst.i !== i) cacheDst = { i, d: proc0(i).data };
    return cacheDst.d.subarray(q * 4, q * 4 + 4);
  }

  $('#fpCopy').onclick = () => start('copy');
  $('#fpCut').onclick = () => start('cut');
  $('#fpNo').onclick = () => end('已取消，沒有任何變更。', 1);
  $('#fpOk').onclick = ok;

  /* 浮動中去做別的事（換分頁、翻轉、改設定…）＝取消 */
  const SAFE = '#cv,#fpBar,#fpCopy,#fpCut,[data-pv],[data-tab="crop"],.shx,#tlsplit,#toast';
  const bail = (e) => {
    if (!FP || (e.target.closest && e.target.closest(SAFE))) return;
    /* 浮動中按上一步／下一步＝只取消這次浮動（和 Ctrl+Z 一樣），不會再多退一步 */
    if (e.type === 'click' && e.target.closest('#undo,#redo,#kfun,#kfrd')) e.stopImmediatePropagation();
    end('已取消複製／剪下（尚未按確定）。', 1);
  };
  document.addEventListener('click', bail, true);
  document.addEventListener('input', bail, true);
  document.addEventListener('change', bail, true);
  document.addEventListener('drop', () => end('', 1), true);
  addEventListener(
    'keydown',
    (e) => {
      const z = (e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key);
      if (FP && (e.key === 'Escape' || z)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        end('已取消，沒有任何變更。', 1);
      }
    },
    true
  );
})();
