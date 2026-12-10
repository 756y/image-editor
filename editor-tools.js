/*
 * 圖片編輯工具：重置／載入狀態、筆刷與擦除、吸色、裁切、復原／重做。
 * 依賴 editor-core.js 的共用狀態與畫面函式。
 */
/* ---- reset ---- */
let DF = null;
function resetAll() {
  bgStop();
  LRU.clear();
  S.sgFull = S.sgOB = S.sgFB = S.sgPR = null;
  S.pend = 0;
  S.loading = null;
  S.last = null;
  S.col = [];
  S.walls = null;
  S.wl = [];
  $('#busy').classList.add('hide');
  clearTimeout(tmr);
  clearTimeout(fT);
  DF.forEach(([e, v, c]) => {
    e.value = v;
    e.checked = c;
  });
  for (let i = 0; i < 4; i++) CP[i] = DEF(255);
  HP.p = DEF(360);
  GM.st = GP.w.map((s) => s.slice());
  $('#ctab [data-m]').click();
  $('#cch [data-c]').click();
  $('#tools [data-t]').click();
  S.lassoMode = 'add';
  lassoModeUI();
  S.cropPolys = [];
  S.freeRef = null;
  S.cropInv = false;
  freeCropUI(false);
  $('[data-pv]').click();
  HS.u = [];
  HS.r = [];
  HS.last = null;
  clearTimeout(HS.t);
  S.st = null;
  S.drag = null;
  S.lasso = null;
  S.cropPolys = [];
  S.pp.clear();
  S.pz = null;
  S.fast = 0;
  S.mx = -1e4;
  $('#res').innerHTML = '';
  $('#play').textContent = '⏸';
  histUI();
  modeUI();
  pgUI();
  gmUI();
  hhc();
  rgbDraw();
  hueDraw();
}
/* ---- load ---- */
const MT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  apng: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
};
/* 換檔時先清空舊圖與所有暫存（釋放記憶體，也不會讓舊畫面殘留在計算提示底下） */
function clearView() {
  EX.s1 = null;
  EX.enc.clear();
  S.fr = [];
  S.lasso = null;
  S.cropPolys = [];
  S.freeRef = null;
  S.cropInv = false;
  S.A = [];
  S.OB = [];
  S.PR = [];
  S.FB = [];
  S.P0 = [];
  S.F = [];
  S.cache = [];
  S.SMc = [];
  S.A2 = [];
  S.ov = [];
  S.last = null;
  S.raw = null;
  S.cur = 0;
  LRU.clear();
  S.sgFull = S.sgOB = S.sgFB = S.sgPR = null;
  HS.u = [];
  HS.r = [];
  HS.last = null;
  histUI();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  $('#drop').classList.add('hide');
  $('#fbar').classList.add('hide');
  stage.classList.remove('stale');
}
function tick() {
  clearTimeout(S.tm);
  if (S.fr.length < 2) return;
  if (S.play && !kfEditOn() && !document.querySelector('#cpv_v.on') && S.fr.every((_, i) => ready(i))) {
    const nx = (S.cur + 1) % S.fr.length;
    if (nx === 0 && MODE === 'gif' && gfStop()) {
      S.play = 0;
      $('#play').textContent = '▶';
    } else {
      S.cur = nx;
      $('#fs').value = S.cur;
      draw();
    }
  }
  fl();
  S.tm = setTimeout(tick, S.fr[S.cur].ms);
}
const fl = () => {
  $('#fl').textContent = S.cur + 1 + ' / ' + S.fr.length;
  if (MODE === 'gif') gfMark();
};
$('#play').onclick = () => {
  S.play = !S.play;
  $('#play').textContent = S.play ? '⏸' : '▶';
  GE.plays = 0;
  if (S.play && MODE === 'gif' && S.fr.length > 1 && S.cur === S.fr.length - 1) {
    S.cur = 0;
    $('#fs').value = 0;
    draw();
  }
};
$('#fs').oninput = (e) => {
  S.play = 0;
  $('#play').textContent = '▶';
  S.cur = +e.target.value;
  fl();
  draw();
  if (MODE === 'gif') {
    GE.sel = new Set([S.cur]);
    GE.anchor = S.cur;
    gfMark();
    gfUI();
  }
};
/* ---- tools ---- */
S.lassoMode = S.lassoMode || 'add';
function lassoModeUI() {
  $('#lassoAdd').classList.toggle('on', S.lassoMode === 'add');
  $('#lassoDel').classList.toggle('on', S.lassoMode === 'del');
}
function invUI() {
  $('#cropInvert').classList.toggle('on', cropInverted());
}
/* 形狀選單只決定裁切框的形狀；工具列、移動／縮放、框內圖片、比例、x/y/寬/高全部共用，不再另外多一顆按鈕 */
function freeCropUI() {
  const on = isFreeKind($('#cs').value);
  S.prevCs = $('#cs').value;
  $('#lassoModes').classList.toggle('hide', !on);
  if (!on) S.lasso = null;
  invUI();
  if (S.fr.length) syncCrop();
  draw();
}
$('#lassoAdd').onclick = () => { S.lassoMode = 'add'; lassoModeUI(); later(); };
$('#lassoDel').onclick = () => { S.lassoMode = 'del'; lassoModeUI(); later(); };
$('#cropInvert').onclick = () => {
  if (!S.fr.length) return;
  if (isFreeKind($('#cs').value)) {
    bakeFree();
    if (!hasRealPoly()) {
      /* 還沒圈過任何形狀：先把目前的框變成實際選區，再反選 */
      const c = S.crop;
      S.cropPolys.unshift({ add: true, points: [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]] });
    }
    S.cropPolys.push({ invert: true });
  } else S.cropInv = !S.cropInv;
  invUI();
  syncCrop();
  draw();
  later();
};
lassoModeUI();
$$('#tools [data-t]').forEach((b) => (b.onclick = () => {
  S.tool = b.dataset.t;
  S.lasso = null;
  if (S.tool === 'img') needIn();
  $$('#tools [data-t]').forEach((x) => x.classList.toggle('on', x === b));
  cv.style.cursor = S.tool === 'pan' ? 'grab' : S.tool === 'crop' || S.tool === 'wall' ? 'crosshair' : S.tool === 'img' ? 'move' : S.tool === 'pick' ? 'copy' : 'none';
  draw();
}));
freeCropUI();
$$('[data-pv]').forEach((b) => (b.onclick = () => (stage.className = b.dataset.pv)));
const pt = (e) => {
  const r = cv.getBoundingClientRect(),
    s = sc();
  return {
    x: (e.clientX - r.left - S.ox) / s,
    y: (e.clientY - r.top - S.oy) / s,
    sx: e.clientX - r.left,
    sy: e.clientY - r.top,
  };
};
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
let dR = 0;
const sched = () => {
  if (!dR)
    dR = requestAnimationFrame(() => {
      dR = 0;
      draw();
    });
};
/* 只重算筆刷經過的區塊 */
function patch(i, rc) {
  delete S.F[i];
  const o = S.P0[i];
  if (!o) {
    delete S.cache[i];
    return;
  }
  proc0(i, rc, o);
  const c = S.cache[i];
  if (!c) return;
  const [x0, y0, x1, y1] = rc,
    W = x1 - x0 + 1,
    H = y1 - y0 + 1,
    n = new ImageData(W, H);
  for (let y = 0; y < H; y++) {
    const k = ((y0 + y) * S.w + x0) * 4;
    n.data.set(o.data.subarray(k, k + W * 4), y * W * 4);
  }
  adj(n.data);
  c.getContext('2d').putImageData(n, x0, y0);
}
/* 優先找「細線」：和左右(或上下)兩側都明顯不同的像素中，最多的那個顏色 */
function thinLine() {
  const { w, h } = S,
    d = S.fr[S.cur].d.data,
    r = Math.max(6, Math.round(Math.min(w, h) / 150)),
    B = new Map();
  let tot = 0;
  const df = (a, b) => Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]);
  for (let y = r; y < h - r; y += 2)
    for (let x = r; x < w - r; x += 2) {
      const k = (y * w + x) * 4;
      if (d[k + 3] < 128) continue;
      const thin = (o) =>
        d[k - o + 3] > 127 && d[k + o + 3] > 127 && df(k, k - o) > 110 && df(k, k + o) > 110 && df(k - o, k + o) < 90;
      if (!thin(r * 4) && !thin(r * w * 4)) continue;
      const q = ((d[k] >> 6) << 4) | ((d[k + 1] >> 6) << 2) | (d[k + 2] >> 6),
        b = B.get(q) || [0, 0, 0, 0];
      b[0]++;
      for (let c = 0; c < 3; c++) b[c + 1] += d[k + c];
      B.set(q, b);
      tot++;
    }
  if (tot < 50) return false;
  const b = [...B.values()].sort((a, c) => c[0] - a[0])[0];
  S.line = [1, 2, 3].map((c) => Math.round(b[c] / b[0]));
  $('#lc').value = hex(S.line);
  return true;
}
/* 線稿顏色（找不到細線時）：取畫面中最暗的那批像素的中位數 */
function detectLine() {
  if (thinLine()) return;
  const d = S.fr[S.cur].d.data,
    H = new Uint32Array(256),
    L = (k) => ((d[k] * 3 + d[k + 1] * 6 + d[k + 2]) / 10) | 0;
  let n = 0;
  for (let k = 0; k < d.length; k += 4)
    if (d[k + 3] > 127) {
      H[L(k)]++;
      n++;
    }
  let t = 0,
    c = 0;
  while (t < 255 && (c += H[t]) < n * 0.03) t++;
  const ch = [[], [], []];
  for (let k = 0; k < d.length; k += 4)
    if (d[k + 3] > 127 && L(k) <= t) for (let j = 0; j < 3; j++) ch[j].push(d[k + j]);
  S.line = ch.map((a) => a.sort((x, y) => x - y)[a.length >> 1] || 0);
  $('#lc').value = hex(S.line);
}
const dist = (d, k, c) => Math.hypot(d[k] - c[0], d[k + 1] - c[1], d[k + 2] - c[2]);
/* 下筆處取樣要擦的顏色；點到線上時不取樣，拖到線外才開始 */
function sampleAt(p) {
  const X = Math.floor(p.x),
    Y = Math.floor(p.y);
  if (X < 0 || Y < 0 || X >= S.w || Y >= S.h) return null;
  const d = S.fr[S.cur].d.data,
    k = (Y * S.w + X) * 4;
  if (d[k + 3] < 8 || dist(d, k, S.line) < 20) return null;
  const c = avgAt(d, X, Y),
    g = Math.hypot(c[0] - S.line[0], c[1] - S.line[1], c[2] - S.line[2]);
  return g < 20 ? null : c;
}
/* 智慧擦除：像取樣色→擦掉；像線稿→保留；兩者之間的抗鋸齒→按比例半透明。ov 值 10~255＝剩餘不透明度 */
function smartErase(i, hit, o, x0, y0, x1, y1, C) {
  const d = S.fr[i].d.data,
    w = S.w,
    L = S.line,
    v = [C[0] - L[0], C[1] - L[1], C[2] - L[2]],
    g2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2,
    tol = Math.min(+$('#btol').value, Math.sqrt(g2) * 0.7);
  const core = (q) => {
    const k = q * 4,
      s = dist(d, k, C);
    return s <= tol && s < dist(d, k, L);
  };
  const near = (q) => {
    const x = q % w,
      y = (q - x) / w;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx,
          yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < S.h && core(yy * w + xx)) return true;
      }
    return false;
  };
  for (const q of hit) {
    const k = q * 4;
    let f = 1;
    if (core(q)) f = 0;
    else {
      const a = d[k] - L[0],
        b = d[k + 1] - L[1],
        c = d[k + 2] - L[2],
        t = (a * v[0] + b * v[1] + c * v[2]) / g2;
      if (t > 0.2 && t < 1.15 && Math.hypot(a - t * v[0], b - t * v[1], c - t * v[2]) <= tol && near(q))
        f = t > 0.8 ? 0 : 1 - t;
    }
    if (f >= 1) continue;
    const val = 10 + Math.round(f * 245),
      old = o[q];
    if (S.col && S.col[i]) S.col[i].delete(q);
    if (old !== 1) o[q] = old >= 10 ? Math.min(old, val) : val;
  }
}
/* 點一下清整塊：從點擊處找相連的同色區域，邊緣依旁邊的線色做半透明，不管線是什麼顏色 */
/* 在筆刷範圍內取樣：略過透明、已擦掉、線稿色，取最多的顏色當目標；起點選在範圍內最接近點擊處的同色像素 */
function wandSeed(p) {
  const w = S.w,
    h = S.h,
    d = S.fr[S.cur].d.data,
    ov = S.ov[S.cur],
    pr = S.P0 && S.P0[S.cur],
    L = S.line,
    tol = +$('#btol').value,
    R = Math.max(4, +$('#br').value / 2 / sc()),
    r = Math.ceil(R),
    stp = Math.max(1, Math.floor(r / 14)),
    cx = Math.floor(p.x),
    cy = Math.floor(p.y),
    B = new Map(),
    AQ = [];
  for (let dy = -r; dy <= r; dy += stp)
    for (let dx = -r; dx <= r; dx += stp) {
      if (dx * dx + dy * dy > R * R) continue;
      const x = cx + dx,
        y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const q = y * w + x,
        k = q * 4;
      if (d[k + 3] < 8 || (ov && (ov[q] === 1 || ov[q] === 10)) || (pr && pr.data[k + 3] < 8)) continue;
      if (L && dist(d, k, L) < 24) continue;
      const key = ((d[k] >> 4) << 8) | ((d[k + 1] >> 4) << 4) | (d[k + 2] >> 4),
        b = B.get(key) || { n: 0, r: 0, g: 0, b: 0, m: [] };
      b.n++;
      b.r += d[k];
      b.g += d[k + 1];
      b.b += d[k + 2];
      b.m.push(q);
      B.set(key, b);
      AQ.push(q);
    }
  let best = null;
  for (const b of B.values()) if (!best || b.n > best.n) best = b;
  if (!best) return null;
  let C = [best.r / best.n, best.g / best.n, best.b / best.n];
  for (let it = 0; it < 3; it++) {
    let a = 0,
      g = 0,
      bb = 0,
      n = 0;
    for (const q of AQ) {
      const k = q * 4;
      if (dist(d, k, C) <= tol * 1.2) {
        a += d[k];
        g += d[k + 1];
        bb += d[k + 2];
        n++;
      }
    }
    if (!n) break;
    C = [a / n, g / n, bb / n];
  }
  let sq = -1,
    sd = 1e18,
    fq = -1,
    fd = 1e18;
  for (const q of AQ) {
    const k = q * 4,
      e = dist(d, k, C),
      x = q % w,
      y = (q - x) / w,
      c = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (e < fd) {
      fd = e;
      fq = q;
    }
    if (e <= Math.max(4, tol * 0.7) && c < sd) {
      sd = c;
      sq = q;
    }
  }
  if (sq < 0) sq = fq;
  return [sq % w, Math.floor(sq / w), C];
}
function wand(p) {
  const { w, h } = S,
    st = S.st,
    sd0 = wandSeed(p);
  if (!sd0) return;
  const [X, Y, C0] = sd0;
  const tol = +$('#btol').value;
  let all = null;
  for (const [i] of st.old) {
    const d = S.fr[i].d.data,
      s = Y * w + X;
    if (d[s * 4 + 3] < 8) continue;
    const C = C0;
    if (dist(d, s * 4, C) > tol) continue;
    const o = S.ov[i] || (S.ov[i] = new Uint8Array(w * h)),
      col = (S.col || (S.col = []))[i] || (S.col[i] = new Map()),
      seen = new Uint8Array(w * h),
      Q = new Int32Array(w * h);
    let qh = 0,
      qt = 0,
      x0 = X,
      x1 = X,
      y0 = Y,
      y1 = Y;
    const pr = S.P0 && S.P0[i],
      bar = (q) => o[q] === 1 || o[q] === 10 || (pr && pr.data[q * 4 + 3] < 8);
    if (bar(s)) continue;
    seen[s] = 1;
    Q[qt++] = s;
    const nb = (q, fn) => {
      const x = q % w;
      if (x > 0) fn(q - 1);
      if (x < w - 1) fn(q + 1);
      if (q >= w) fn(q - w);
      if (q < w * h - w) fn(q + w);
    };
    const box = (q) => {
      const x = q % w,
        y = (q - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    let edge = [];
    while (qh < qt) {
      const q = Q[qh++];
      o[q] = 10;
      box(q);
      nb(q, (j) => {
        if (seen[j]) return;
        if (bar(j)) {
          seen[j] = 3;
          return;
        }
        if (d[j * 4 + 3] >= 8 && dist(d, j * 4, C) <= tol) {
          seen[j] = 1;
          Q[qt++] = j;
        } else {
          seen[j] = 2;
          edge.push(j);
        }
      });
    }
    for (let pass = 0; pass < 3; pass++) {
      let ch = 0;
      const add = [];
      for (const q of edge) {
        if (seen[q] !== 2) continue;
        const k = q * 4;
        if (d[k + 3] < 8 || dist(d, k, C) > tol * 1.8) continue;
        let c = 0;
        nb(q, (j) => {
          if (seen[j] === 1) c++;
        });
        if (c >= 3) {
          seen[q] = 1;
          o[q] = 10;
          box(q);
          ch++;
          nb(q, (j) => {
            if (!seen[j]) {
              if (bar(j)) seen[j] = 3;
              else {
                seen[j] = 2;
                add.push(j);
              }
            }
          });
        }
      }
      for (const j of add) edge.push(j);
      if (!ch) break;
    }
    edge = edge.filter((q) => seen[q] === 2);
    for (let ring = 0; ring < 4 && edge.length; ring++) {
      const next = [];
      for (const q of edge) {
        const x = q % w,
          y = (q - x) / w,
          k = q * 4;
        let F = -1,
          far = 60;
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            const xx = x + dx,
              yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const j = (yy * w + xx) * 4,
              g = dist(d, j, C);
            if (g > far) {
              far = g;
              F = j;
            }
          }
        if (F < 0) continue;
        let t = 0,
          f2 = 0;
        for (let c = 0; c < 3; c++) {
          const v = d[F + c] - C[c];
          t += (d[k + c] - C[c]) * v;
          f2 += v * v;
        }
        t /= f2;
        if (t >= 0.85) continue;
        const f = t < 0.12 ? 0 : t;
        o[q] = 10 + Math.round(f * 245);
        if (f) col.set(q, [d[F], d[F + 1], d[F + 2]]);
        box(q);
        nb(q, (j) => {
          if (!seen[j]) {
            if (bar(j)) {
              seen[j] = 3;
              return;
            }
            seen[j] = 2;
            next.push(j);
          }
        });
      }
      edge = next;
    }
    const rc = [x0, y0, x1, y1];
    all = all ? [Math.min(all[0], x0), Math.min(all[1], y0), Math.max(all[2], x1), Math.max(all[3], y1)] : rc;
    patch(i, rc);
  }
  if (all) {
    const r = st.rc;
    st.rc = r ? [Math.min(r[0], all[0]), Math.min(r[1], all[1]), Math.max(r[2], all[2]), Math.max(r[3], all[3])] : all;
  }
  draw();
}
function paint(p, from) {
  const R = +$('#br').value / 2 / sc(),
    smart = S.tool === 'erase' && $('#soft').checked,
    v = S.tool === 'erase' ? 1 : 2,
    st = S.st;
  if (!st) return;
  let q = from || p;
  if (smart && !st.c) {
    st.c = sampleAt(p);
    if (!st.c) {
      msg('下筆處和鎖定的線稿顏色太像，沒有擦。要清這個顏色請改用「整塊清除」，或更換鎖定顏色。', 1);
      return sched();
    }
    q = p;
  }
  const dx = p.x - q.x,
    dy = p.y - q.y,
    len2 = dx * dx + dy * dy;
  const x0 = Math.max(0, Math.floor(Math.min(p.x, q.x) - R)),
    x1 = Math.min(S.w - 1, Math.ceil(Math.max(p.x, q.x) + R)),
    y0 = Math.max(0, Math.floor(Math.min(p.y, q.y) - R)),
    y1 = Math.min(S.h - 1, Math.ceil(Math.max(p.y, q.y) + R));
  if (x0 > x1 || y0 > y1) return sched();
  const hit = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const t = len2 ? cl(((x - q.x) * dx + (y - q.y) * dy) / len2, 0, 1) : 0;
      if ((x - q.x - t * dx) ** 2 + (y - q.y - t * dy) ** 2 <= R * R) hit.push(y * S.w + x);
    }
  if (!hit.length) return sched();
  for (const [i] of st.old) {
    const o = S.ov[i] || (S.ov[i] = new Uint8Array(S.w * S.h));
    if (smart) smartErase(i, hit, o, x0, y0, x1, y1, st.c);
    else for (const k of hit) o[k] = v;
    patch(i, [x0, y0, x1, y1]);
  }
  const r = st.rc;
  st.rc = r ? [Math.min(r[0], x0), Math.min(r[1], y0), Math.max(r[2], x1), Math.max(r[3], y1)] : [x0, y0, x1, y1];
  sched();
}
const HS = { u: [], r: [], last: null, t: 0 };
/* ===== 全部動作可撤銷：每次操作結束後比對「畫面狀態」，有變就記一步（筆刷另外記像素） ===== */
const COLOR = ['cvon', 'hson', 'hcon', 'gmon', 'hh', 'hs', 'hl', 'gmx'];
const HIDS = [...CUT_IDS, 'cm', 'cs', 'cr', ...COLOR];
function stateStr() {
  const v = {};
  for (const i of HIDS) {
    const e = $('#' + i);
    v[i] = e.type === 'checkbox' ? e.checked : e.value;
  }
  const c = S.crop;
  return JSON.stringify({
    v,
    keys: S.keys,
    seeds: S.seeds || [],
    wl: S.wl || [],
    line: S.line,
    crop: [c.x, c.y, c.w, c.h],
    cropPolys: S.cropPolys || [],
    freeRef: S.freeRef || null,
    inv: !!S.cropInv,
    k: S.k,
    cp: CP,
    hp: HP.p,
    gm: GM.st,
  });
}
function commit() {
  clearTimeout(HS.t);
  if (!S.fr.length || HS.last === null) return;
  if (S.st || S.drag) return later();
  const now = stateStr();
  if (now === HS.last) return;
  HS.u.push({ a: HS.last, b: now });
  HS.last = now;
  if (HS.u.length > 80) HS.u.shift();
  HS.r = [];
  histUI();
}
function later() {
  clearTimeout(HS.t);
  HS.t = setTimeout(commit, 350);
}
for (const ev of ['change', 'click', 'pointerup', 'pointercancel', 'wheel', 'keyup'])
  document.addEventListener(ev, later, { capture: true, passive: true });
function restoreState(json) {
  const o = JSON.parse(json),
    old = JSON.parse(HS.last),
    diff = (k) => JSON.stringify(o[k]) !== JSON.stringify(old[k]),
    dv = (i) => o.v[i] !== old.v[i];
  clearTimeout(tmr);
  for (const i of HIDS) {
    const e = $('#' + i);
    if (e.type === 'checkbox') e.checked = o.v[i];
    else e.value = o.v[i];
  }
  S.keys = o.keys;
  S.seeds = o.seeds;
  S.line = o.line;
  if (S.line) $('#lc').value = hex(S.line);
  if (diff('wl')) {
    S.walls = null;
    S.wl = [];
    for (const [a, b] of o.wl) wallAt(a, b);
  }
  const [x, y, w, h] = o.crop;
  S.crop = { x, y, w, h };
  S.cropPolys = o.cropPolys || [];
  S.freeRef = o.freeRef || null;
  S.cropInv = !!o.inv;
  S.k = o.k;
  o.cp.forEach((a, i) => (CP[i] = a));
  HP.p = o.hp;
  GM.st = o.gm;
  const matte =
      ['keys', 'seeds', 'wl', 'line'].some(diff) ||
      HIDS.some((i) => dv(i) && !COLOR.includes(i) && !['cm', 'cs', 'cr'].includes(i)),
    color = ['cp', 'hp', 'gm'].some(diff) || COLOR.some(dv);
  HS.last = json;
  labels();
  modeUI();
  pgUI();
  cropFields();
  freeCropUI();
  const [bw, bh] = baseSize();
  $('#ow').value = bw;
  $('#oh').value = bh;
  if (color) {
    gmUI();
    cdone();
  }
  if (matte) refresh(true);
  else draw();
}
/* 上一步／下一步：依目前分頁決定要操作哪一份紀錄（裁切／去背／色彩＝HS，影格＝GE，動畫＝關鍵影格 KF） */
function histUI() {
  const b = document.body.classList;
  let u, r;
  if (b.contains('mgf')) {
    u = GE.u.length;
    r = GE.r.length;
  } else if (b.contains('mfx')) {
    u = KF.on ? KF.u.length : 0;
    r = KF.on ? KF.r.length : 0;
  } else {
    u = HS.u.length;
    r = HS.r.length;
  }
  $('#undo').disabled = !u;
  $('#redo').disabled = !r;
}
function strokeStart(ix) {
  if (!S.line) detectLine();
  S.st = {
    t: Date.now(),
    rc: null,
    old: new Map(ix.map((i) => [i, S.ov[i] ? S.ov[i].slice() : new Uint8Array(S.w * S.h)])),
  };
}
function cut(a, [x0, y0, x1, y1]) {
  const W = x1 - x0 + 1,
    o = new Uint8Array(W * (y1 - y0 + 1));
  if (a) for (let y = y0; y <= y1; y++) o.set(a.subarray(y * S.w + x0, y * S.w + x1 + 1), (y - y0) * W);
  return o;
}
function strokeEnd() {
  const st = S.st;
  S.st = null;
  if (!st || !st.rc) return;
  const fr = [...st.old]
    .map(([i, old]) => ({ i, a: cut(old, st.rc), b: cut(S.ov[i], st.rc) }))
    .filter((f) => f.a.some((v, k) => v !== f.b[k]));
  if (!fr.length) return;
  commit();
  HS.u.push({ rc: st.rc, fr });
  if (HS.u.length > 50) HS.u.shift();
  HS.r = [];
  histUI();
}
function apply(h, key) {
  const [x0, y0, x1, y1] = h.rc,
    W = x1 - x0 + 1;
  for (const f of h.fr) {
    const o = S.ov[f.i] || (S.ov[f.i] = new Uint8Array(S.w * S.h));
    for (let y = y0; y <= y1; y++) o.set(f[key].subarray((y - y0) * W, (y - y0 + 1) * W), y * S.w + x0);
    patch(f.i, h.rc);
  }
  draw();
}
function undo() {
  if (S.st || S.drag) return;
  commit();
  const h = HS.u.pop();
  if (!h) return;
  if (h.flip) {
    if (!flipDo(h.flip, 1)) return HS.u.push(h);
    HS.r.push(h);
    return histUI();
  }
  HS.r.push(h);
  h.rc ? apply(h, 'a') : restoreState(h.a);
  histUI();
}
function redo() {
  if (S.st || S.drag) return;
  commit();
  const h = HS.r.pop();
  if (!h) return;
  if (h.flip) {
    if (!flipDo(h.flip, 1)) return HS.r.push(h);
    HS.u.push(h);
    return histUI();
  }
  HS.u.push(h);
  h.rc ? apply(h, 'b') : restoreState(h.b);
  histUI();
}
/* 工具列的「上一步／下一步」：影格分頁＝影格編輯紀錄，動畫分頁＝關鍵影格紀錄，其餘＝裁切／去背／色彩紀錄 */
const uiUndo = () => {
    const b = document.body.classList;
    if (b.contains('mgf')) gUndo();
    else if (b.contains('mfx')) KF.on && kfUndo();
    else undo();
    histUI();
  },
  uiRedo = () => {
    const b = document.body.classList;
    if (b.contains('mgf')) gRedo();
    else if (b.contains('mfx')) KF.on && kfRedo();
    else redo();
    histUI();
  };
$('#undo').onclick = uiUndo;
$('#redo').onclick = uiRedo;
/* ---- 翻轉：左右／上下。直接翻轉全部影格的像素，並同步翻轉筆刷痕跡、裁切框、封口線等座標；翻轉本身可撤銷（再翻一次就回原狀） ---- */
function flipPix(d, fx, fy) {
  const w = d.width,
    h = d.height,
    out = new ImageData(w, h),
    s = new Uint32Array(d.data.buffer, d.data.byteOffset, w * h),
    o = new Uint32Array(out.data.buffer, out.data.byteOffset, w * h);
  for (let y = 0; y < h; y++) {
    const sy = fy ? h - 1 - y : y;
    for (let x = 0; x < w; x++) o[y * w + x] = s[sy * w + (fx ? w - 1 - x : x)];
  }
  return out;
}
function flipIdx(a, w, h, fx, fy) {
  const o = new a.constructor(a.length);
  for (let y = 0; y < h; y++) {
    const sy = fy ? h - 1 - y : y;
    for (let x = 0; x < w; x++) o[y * w + x] = a[sy * w + (fx ? w - 1 - x : x)];
  }
  return o;
}
function flipDo(ax, silent) {
  if (!S.fr.length || EX.run || GE.busy || PB || S.st || S.drag) return false;
  if (!silent) commit();
  const fx = ax === 'x',
    fy = ax === 'y',
    w = S.w,
    h = S.h,
    mp = new Map(),
    X = (v) => (fx ? w - v : v),
    Y = (v) => (fy ? h - v : v);
  /* 去背遮罩只是「每個像素的透明度」，翻轉是純幾何運算，直接翻轉重用即可，不必重算。
     只有在「有尚未套用的參數變更」時才退回舊做法（丟掉重算）。 */
  const keep = !S.pend && S.sgFull != null && S.sgFull === sigs().full,
    lastC = S.last && S.last.c;
  bgStop();
  clearTimeout(tmr);
  S.fr.forEach((f) => {
    let n = mp.get(f.d);
    if (!n) mp.set(f.d, (n = flipPix(f.d, fx, fy)));
    f.d = n;
  });
  S.ov = (S.ov || []).map((o) => o && flipIdx(o, w, h, fx, fy));
  S.col = (S.col || []).map(
    (m) =>
      m &&
      new Map(
        [...m].map(([p, c]) => {
          const x = p % w,
            y = (p - x) / w;
          return [(fy ? h - 1 - y : y) * w + (fx ? w - 1 - x : x), c];
        })
      )
  );
  S.seeds = (S.seeds || []).map(([x, y]) => [fx ? w - 1 - x : x, fy ? h - 1 - y : y]);
  if (S.walls) S.walls = flipIdx(S.walls, w, h, fx, fy);
  S.wl = (S.wl || []).map(([a, b]) => [
    { x: X(a.x), y: Y(a.y) },
    { x: X(b.x), y: Y(b.y) },
  ]);
  S.wv = (S.wv || 0) + 1;
  const c = S.crop;
  S.crop = { x: fx ? w - (c.x + c.w) : c.x, y: fy ? h - (c.y + c.h) : c.y, w: c.w, h: c.h };
  S.cropPolys = (S.cropPolys || []).map((o) =>
    o.points ? { add: o.add, points: o.points.map((q) => [X(q[0]), Y(q[1])]) } : o.wand ? flipWandOp(o, w, h, fx, fy) : o
  );
  if (S.freeRef) {
    const r = S.freeRef;
    S.freeRef = { x: fx ? w - (r.x + r.w) : r.x, y: fy ? h - (r.y + r.h) : r.y, w: r.w, h: r.h };
  }
  /* 去背遮罩（A 含 .rgb／.band、OB、PR、FB）直接翻轉重用；只是顯示用的衍生快取丟掉，會由遮罩即時重建 */
  if (keep) {
    const m3 = new Map(),
      f3 = (a) => {
        const o = new Uint8Array(a.length);
        for (let y = 0; y < h; y++) {
          const sy = fy ? h - 1 - y : y;
          for (let x = 0; x < w; x++) {
            const s = (sy * w + (fx ? w - 1 - x : x)) * 3,
              t = (y * w + x) * 3;
            o[t] = a[s];
            o[t + 1] = a[s + 1];
            o[t + 2] = a[s + 2];
          }
        }
        return o;
      },
      fM = (a) => {
        if (!a) return a;
        let o = m3.get(a);
        if (!o) {
          o = flipIdx(a, w, h, fx, fy);
          if (a.rgb) o.rgb = f3(a.rgb);
          if (a.band) o.band = flipIdx(a.band, w, h, fx, fy);
          m3.set(a, o);
        }
        return o;
      };
    S.A = (S.A || []).map(fM);
    S.OB = (S.OB || []).map(fM);
    S.PR = (S.PR || []).map(fM);
    S.FB = (S.FB || []).map(fM);
  } else {
    S.A = [];
    S.OB = [];
    S.PR = [];
    S.FB = [];
  }
  S.A2 = [];
  S.SMc = [];
  S.P0 = [];
  S.F = [];
  S.cache = [];
  /* 「上一張算好的畫面」也跟著翻轉：就算還在重算，畫面停著的也是去背後的樣子，不會閃回原圖 */
  if (lastC) {
    const c = document.createElement('canvas'),
      g = c.getContext('2d');
    c.width = lastC.width;
    c.height = lastC.height;
    g.translate(fx ? c.width : 0, fy ? c.height : 0);
    g.scale(fx ? -1 : 1, fy ? -1 : 1);
    g.drawImage(lastC, 0, 0);
    S.last = { c };
  } else S.last = null;
  S.raw = null;
  LRU.clear();
  S.sgFull = S.sgOB = S.sgFB = S.sgPR = null;
  if (keep) {
    /* 翻轉後的遮罩對應翻轉後的座標（種子點、封口線已翻），簽章重算後直接登記，swapMatte 才不會把它清掉 */
    const g2 = sigs();
    S.sgFull = g2.full;
    S.sgOB = g2.ob;
    S.sgFB = g2.fb;
    S.sgPR = g2.pr;
  }
  EX.s1 = null;
  EX.enc.clear();
  GE.u = [];
  GE.r = [];
  GE.sig = '';
  GE.ok = [];
  syncCrop();
  refresh(true);
  HS.last = stateStr();
  if (!silent) {
    HS.u.push({ flip: ax });
    if (HS.u.length > 80) HS.u.shift();
    HS.r = [];
    msg(fx ? '已左右翻轉（全部影格）。' : '已上下翻轉（全部影格）。');
  }
  histUI();
  if (typeof syncThumb === 'function') syncThumb();
  return true;
}
$('#flipx').onclick = () => flipDo('x');
$('#flipy').onclick = () => flipDo('y');
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.target.matches('input[type=number],input[type=text]')) return;
  const k = e.key.toLowerCase();
  if (k === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
  } else if (k === 'y') {
    e.preventDefault();
    redo();
  }
});
function rat() {
  const v = $('#cr').value;
  if (v === 'img') return S.w / S.h;
  if (!+v && !v.includes(':')) return 0;
  const [a, b] = v.split(':');
  return b ? a / b : 0;
}
S.pp = new Map();
/* 自由形狀裁切：新增／刪除／反選只修改選區，不會直接擦除圖片或去背遮罩。 */
function finishLasso(commitIt) {
  const l = S.lasso;
  if (l && commitIt && l.points.length >= 3) {
    const pts = [];
    for (const q of l.points) {
      const x = cl(q.x, 0, S.w), y = cl(q.y, 0, S.h);
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(x - last[0], y - last[1]) >= 0.7) pts.push([x, y]);
    }
    if (pts.length >= 3) {
      const had = hasRealPoly(),
        c = S.crop;
      bakeFree();
      const ops = S.cropPolys;
      /* 還沒圈過任何形狀時，框本身就是選區：要刪除或已反選就先把它實體化，否則第一圈直接取代它 */
      if (!had && (l.mode === 'del' || ops.some((o) => o.invert)))
        ops.unshift({ add: true, points: [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]] });
      ops.push({ add: l.mode === 'add', points: pts });
      const bb = freeBBox(ops);
      if (bb) {
        S.crop = bb;
        S.freeRef = { ...bb };
      }
      syncCrop();
      later();
    }
  }
  S.lasso = null;
  draw();
}
/* 魔棒：點到的那一塊（與它相連的最大範圍）加入或扣掉選區；結果快照點擊當下的去背畫面 */
function applyCropWand(p) {
  if (!S.fr.length) return;
  if (!ready(S.cur)) return msg('去背還在計算，等一下再點', 1);
  const m = buildWandMask(proc(S.cur), p.x, p.y, Math.ceil(8 / sc()));
  if (!m) return msg('這裡是透明的，請點在有圖的區塊上', 1);
  const mode = S.lassoMode || 'add',
    had = hasRealPoly(),
    c = S.crop;
  bakeFree();
  const ops = S.cropPolys;
  /* 還沒選過任何東西時，框本身就是選區：要刪除或已反選就先把它實體化，否則第一下直接取代它 */
  if (!had && (mode === 'del' || ops.some((o) => o.invert)))
    ops.unshift({ add: true, points: [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]] });
  ops.push({ add: mode === 'add', wand: addWandMask(m), T: [1, 1, 0, 0] });
  const bb = freeBBox(ops);
  if (bb) {
    S.crop = bb;
    S.freeRef = { ...bb };
  }
  syncCrop();
  later();
  draw();
}
/* 從圓形／愛心／矩形切到自由或魔棒時，把目前的形狀變成可編輯的選區，才能再挖空或補一塊 */
function shapeToFreeOnSwitch() {
  const to = $('#cs').value,
    from = S.prevCs || 'rect';
  if (!S.fr.length || !isFreeKind(to) || isFreeKind(from)) return;
  if (from === 'rect' && isFull() && !S.cropInv) return;
  S.cropPolys = [{ add: true, points: shapePoints(S.crop, from) }];
  if (S.cropInv) S.cropPolys.push({ invert: true });
  S.cropInv = false;
  S.freeRef = { ...S.crop };
}
function flipWandOp(o, w, h, fx, fy) {
  const m = WANDM.get(o.wand);
  if (!m) return o;
  const T = o.T || [1, 1, 0, 0];
  return { add: o.add, wand: addWandMask(flipWandMask(m, fx, fy)), T: [T[0], T[1], fx ? w - w * T[0] - T[2] : T[2], fy ? h - h * T[1] - T[3] : T[3]] };
}
const mid = () => {
  const a = [...S.pp.values()],
    r = cv.getBoundingClientRect();
  return {
    x: (a[0].x + a[1].x) / 2 - r.left,
    y: (a[0].y + a[1].y) / 2 - r.top,
    d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1,
  };
};
cv.onpointerdown = (e) => {
  cv.setPointerCapture(e.pointerId);
  if (!S.fr.length) return;
  S.pp.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (S.pp.size === 2) {
    if (S.st) {
      if (Date.now() - S.st.t < 300 && S.st.rc) {
        const rc = S.st.rc;
        for (const [i, old] of S.st.old) {
          S.ov[i] = old;
          patch(i, rc);
        }
        S.st = null;
      } else strokeEnd();
    }
    const m = mid(),
      s = sc();
    if (S.lasso) S.lasso = null; /* 第二指改為縮放時取消尚未完成的自由選取 */
    S.drag = null;
    S.pz = { z: S.z, d: m.d, ix: (m.x - S.ox) / s, iy: (m.y - S.oy) / s, k: S.k, x: m.x, y: m.y };
    return;
  }
  if (S.pp.size > 2) return;
  const p = pt(e),
    t = S.tool,
    c = S.crop;
  if (t === 'pan') S.drag = { t: 'pan', x: e.clientX, y: e.clientY };
  else if (t === 'pick') {
    const X = cl(Math.floor(p.x), 0, S.w - 1),
      Y = cl(Math.floor(p.y), 0, S.h - 1),
      k = (Y * S.w + X) * 4,
      d = S.fr[S.cur].d.data;
    const c = avgAt(d, X, Y);
    if ($('#cmode').value === 'flat') {
      (S.seeds || (S.seeds = [])).push([X, Y]);
    } else S.keys = $('#multi').checked ? [...S.keys, c] : [c];
    S.drag = { t: 'pk', px: p.x, py: p.y };
    soon();
  } else if (t === 'img') S.drag = { t: 'img', x: e.clientX, y: e.clientY };
  else if (t === 'crop') {
    const s = sc(),
      R = c.x + c.w,
      B = c.y + c.h,
      tl = 14 / s,
      nl = Math.abs(p.x - c.x) < tl,
      nr = Math.abs(p.x - R) < tl,
      nt = Math.abs(p.y - c.y) < tl,
      nb = Math.abs(p.y - B) < tl,
      inX = p.x > c.x - tl && p.x < R + tl,
      inY = p.y > c.y - tl && p.y < B + tl;
    const hx = inY && (nl || nr) ? (Math.abs(p.x - c.x) < Math.abs(p.x - R) ? -1 : 1) : 0,
      hy = inX && (nt || nb) ? (Math.abs(p.y - c.y) < Math.abs(p.y - B) ? -1 : 1) : 0;
    /* 魔棒：不用框的把手（免得點到物件邊緣被當成縮放）；點一下（沒拖動）才算選取 */
    if ($('#cs').value === 'wand') S.drag = { t: 'wandc', x: e.clientX, y: e.clientY, p };
    else if (hx && hy) S.drag = { t: 'rs', a: [hx < 0 ? R : c.x, hy < 0 ? B : c.y] };
    else if (hx || hy) S.drag = { t: 'ed', hx, hy, o: { ...c } };
    else if ($('#cs').value === 'free') {
      /* 自由形狀：邊角把手＝縮放；新增模式下抓住選區＝移動；其餘地方拖曳＝圈選 */
      if (S.lassoMode !== 'del' && hasRealPoly() && inFreeSelection(p.sx, p.sy)) S.drag = { t: 'mv', dx: p.x - c.x, dy: p.y - c.y };
      else {
        S.lasso = { points: [p], mode: S.lassoMode || 'add' };
        S.drag = { t: 'lasso' };
        draw();
      }
    } else if (p.x > c.x && p.x < R && p.y > c.y && p.y < B) S.drag = { t: 'mv', dx: p.x - c.x, dy: p.y - c.y };
    else S.drag = { t: 'rs', a: [snap(p.x, S.w), snap(p.y, S.h)] };
  } else if (t === 'wall') {
    if ($('#cmode').value !== 'line') {
      $('#cmode').value = 'line';
      modeUI();
      soon();
    }
    S.drag = { t: 'wall', last: p };
    wallAt(p, p);
  } else {
    strokeStart($('#allf').checked ? S.fr.map((_, i) => i) : [S.cur]);
    if (t === 'erase' && $('#wand').checked) {
      wand(p);
      S.drag = { t: 'wand', last: p };
      return;
    }
    S.drag = { t: 'paint', last: p };
    paint(p);
  }
};
cv.onpointermove = (e) => {
  if (S.pp.has(e.pointerId)) S.pp.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (S.pp.size === 2 && S.pz) {
    const m = mid();
    if (S.tool === 'img') {
      moveImg(m.x - S.pz.x, m.y - S.pz.y);
      S.pz.x = m.x;
      S.pz.y = m.y;
      scaleImg((S.pz.k * m.d) / S.pz.d, m.x, m.y);
      return;
    }
    S.z = cl((S.pz.z * m.d) / S.pz.d, ZMIN, 40);
    const s = sc();
    S.ox = m.x - S.pz.ix * s;
    S.oy = m.y - S.pz.iy * s;
    if (S.z === 1) center();
    draw();
    return;
  }
  const p = pt(e);
  S.mx = p.sx;
  S.my = p.sy;
  const d = S.drag;
  if (!d) {
    if (S.tool === 'erase' || S.tool === 'restore') sched();
    return;
  }
  if (d.t === 'pan') {
    S.ox += e.clientX - d.x;
    S.oy += e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    draw();
  } else if (d.t === 'pk') {
    const dx = p.x - d.px,
      dy = p.y - d.py,
      n = Math.max(1, Math.min(600, Math.ceil(Math.hypot(dx, dy)))),
      e = S.fr[S.cur].d.data;
    let add = 0;
    for (let j = 1; j <= n; j++) {
      const X = cl(Math.floor(d.px + (dx * j) / n), 0, S.w - 1),
        Y = cl(Math.floor(d.py + (dy * j) / n), 0, S.h - 1),
        k = (Y * S.w + X) * 4;
      if (e[k + 3] < 8) continue;
      const c = avgAt(e, X, Y);
      if ($('#cmode').value === 'flat') {
        if ((S.seeds || (S.seeds = [])).length < 400 && j % 12 === 0) {
          S.seeds.push([X, Y]);
          add = 1;
        }
        continue;
      }
      if (S.keys.length < 80 && S.keys.every((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) > 10)) {
        S.keys.push(c);
        add = 1;
      }
    }
    d.px = p.x;
    d.py = p.y;
    if (add) soon();
  } else if (d.t === 'wall') {
    wallAt(d.last, p);
    d.last = p;
  } else if (d.t === 'wand') {
    if (Math.hypot(p.x - d.last.x, p.y - d.last.y) * sc() >= Math.max(6, +$('#br').value / 3)) {
      wand(p);
      d.last = p;
    }
  } else if (d.t === 'paint') {
    paint(p, d.last);
    d.last = p;
  } else if (d.t === 'lasso') {
    const a = S.lasso && S.lasso.points;
    if (a) {
      const last = a[a.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) * sc() >= 2) {
        a.push(p);
        draw();
      }
    }
  } else if (d.t === 'img') {
    moveImg(e.clientX - d.x, e.clientY - d.y);
    d.x = e.clientX;
    d.y = e.clientY;
  } else if (d.t === 'mv') {
    const c = S.crop;
    c.x = rd(snapBox(p.x - d.dx, c.w, S.w));
    c.y = rd(snapBox(p.y - d.dy, c.h, S.h));
    syncCrop();
    draw();
  } else if (d.t === 'ed') {
    const o = d.o,
      r = rat(),
      min = 1 / S.k;
    let x0 = o.x,
      y0 = o.y,
      x1 = o.x + o.w,
      y1 = o.y + o.h;
    if (d.hx < 0) x0 = Math.min(snap(p.x, S.w), x1 - min);
    if (d.hx > 0) x1 = Math.max(snap(p.x, S.w), x0 + min);
    if (d.hy < 0) y0 = Math.min(snap(p.y, S.h), y1 - min);
    if (d.hy > 0) y1 = Math.max(snap(p.y, S.h), y0 + min);
    let w = x1 - x0,
      h = y1 - y0;
    if (r) {
      if (d.hx) {
        h = w / r;
        y0 = o.y + (o.h - h) / 2;
      } else {
        w = h * r;
        x0 = o.x + (o.w - w) / 2;
      }
    }
    setBox(x0, y0, w, h);
  } else if (d.t === 'rs') {
    const [ax, ay] = d.a,
      r = rat();
    let x = snap(p.x, S.w),
      y = snap(p.y, S.h);
    if (r) {
      const w = Math.abs(x - ax),
        h = w / r;
      y = ay + (y < ay ? -h : h);
    }
    setBox(Math.min(ax, x), Math.min(ay, y), Math.abs(x - ax), Math.abs(y - ay));
  }
};
function pointerFinish(e, canceled) {
  if (e.type === 'pointerleave' && cv.hasPointerCapture && cv.hasPointerCapture(e.pointerId)) return;
  if (S.drag && S.drag.t === 'lasso') finishLasso(!canceled);
  if (S.drag && S.drag.t === 'wandc' && !canceled && Math.hypot(e.clientX - S.drag.x, e.clientY - S.drag.y) < 6) applyCropWand(S.drag.p);
  if (S.drag && (S.drag.t === 'paint' || S.drag.t === 'wand')) strokeEnd();
  if (S.drag && S.drag.t === 'wall' && !canceled) refresh(1);
  S.pp.delete(e.pointerId);
  if (S.pp.size < 2) S.pz = null;
  S.drag = null;
  S.mx = -1e4;
  if (S.tool === 'erase' || S.tool === 'restore') draw();
}
cv.onpointerup = (e) => pointerFinish(e, false);
cv.onpointerleave = (e) => pointerFinish(e, false);
cv.onpointercancel = (e) => pointerFinish(e, true);
cv.onwheel = (e) => {
  e.preventDefault();
  if (!S.fr.length) return;
  const p = pt(e),
    f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  if (S.tool === 'img') return scaleImg(S.k * (e.deltaY < 0 ? 1.05 : 1 / 1.05), p.sx, p.sy);
  const z = cl(S.z * f, ZMIN, 40);
  if (z === S.z) return;
  S.z = z;
  const s = sc();
  S.ox = p.sx - p.x * s;
  S.oy = p.sy - p.y * s;
  if (z === 1) center();
  draw();
};
addEventListener('resize', () => {
  center();
  draw();
});
$('#wclr').onclick = () => {
  S.walls = null;
  S.wl = [];
  S.wv = (S.wv || 0) + 1;
  refresh(1);
};
/* 封口線：所有影格共用 */
function wallAt(a, b) {
  if (!S.walls) S.walls = new Uint8Array(S.w * S.h);
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
  for (let s = 0; s <= n; s++) {
    const X = Math.round(a.x + ((b.x - a.x) * s) / n),
      Y = Math.round(a.y + ((b.y - a.y) * s) / n);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = X + dx,
          y = Y + dy;
        if (x >= 0 && y >= 0 && x < S.w && y < S.h) S.walls[y * S.w + x] = 1;
      }
  }
  (S.wl || (S.wl = [])).push([a, b]);
  S.wv = (S.wv || 0) + 1;
  S.pend = 1;
  draw();
}
$('#lc').oninput = (e) => {
  S.line = [1, 3, 5].map((i) => parseInt(e.target.value.substr(i, 2), 16));
  refresh(true);
};
$('#lca').onclick = () => {
  if (S.fr.length) {
    detectLine();
    refresh(true);
  }
};
$('#kc').oninput = (e) => {
  const v = e.target.value,
    c = [1, 3, 5].map((i) => parseInt(v.substr(i, 2), 16));
  if ($('#multi').checked) S.keys[S.keys.length - 1] = c;
  else S.keys = [c];
  soon();
};
$('#smart').onclick = async () => {
  if (!S.fr.length) return;
  S.loading = '智慧取樣中…';
  busyUI();
  await paintYield();
  const sp = smallPx(S.fr[S.cur].d, 640),
    r = smartKeys(sp.d, sp.w, sp.h);
  S.loading = null;
  S.keys = r.keys;
  $('#tol').value = r.tol;
  $('#prot').checked = true;
  pgUI();
  $('#multi').checked = true;
  $('#contig').checked = true;
  $('#cmode').value = 'rgb';
  modeUI();
  soon();
  msg(
    '智慧取樣：由外往內找到 ' +
      S.keys.length +
      ' 層背景色，並啟用「只去外圍相連背景」。若多去了，點上方色塊即可移除；漏的顏色用💧補吸。'
  );
};
$('#clrseed').onclick = () => {
  S.seeds = [];
  soon();
};
$('#auto').onclick = () => {
  S.keys = [cutGuessBg(S.fr[S.cur].d.data, S.w, S.h)];
  soon();
};
$('#rbr').onclick = () => {
  const ix = S.ov.map((o, i) => (o ? i : -1)).filter((i) => i >= 0);
  if (!ix.length) return;
  strokeStart(ix);
  S.st.rc = [0, 0, S.w - 1, S.h - 1];
  S.ov = [];
  strokeEnd();
  refresh(1);
};
['tol', 'er', 'fe', 'soft', 'contig', 'hw', 'sm', 'sp', 'prot', 'at', 'eg', 'pgap', 'gt', 'ns', 'lg', 'lt'].forEach(
  (i) => ($('#' + i).oninput = soon)
);
['hard', 'cuton'].forEach((i) => ($('#' + i).oninput = lite));
$('#cmode').onchange = () => {
  modeUI();
  labels();
  refresh(1);
};
$('#br').oninput = labels;
$('#btol').oninput = labels;
/* ---- crop fields ---- */
const ZMIN = 0.15;
const rd = (v) => Math.round(v * S.k) / S.k;
const fw = () => Math.max(1, Math.round(S.crop.w * S.k)),
  fh = () => Math.max(1, Math.round(S.crop.h * S.k));
const isFull = () => {
  const c = S.crop;
  return S.k === 1 && !c.x && !c.y && c.w === S.w && c.h === S.h;
};
/* 靠近圖片邊緣／中心時吸附 */
function snap(v, max) {
  const t = 7 / sc();
  for (const q of [0, max / 2, max]) if (Math.abs(v - q) < t) return q;
  return v;
}
function snapBox(v, len, max) {
  const t = 7 / sc();
  for (const q of [0, (max - len) / 2, max - len]) if (Math.abs(v - q) < t) return q;
  return v;
}
function setBox(x, y, w, h) {
  S.crop = { x: rd(x), y: rd(y), w: Math.max(1 / S.k, rd(w)), h: Math.max(1 / S.k, rd(h)) };
  syncCrop();
  draw();
}
function baseSize() {
  return $('#cm').value === 'in' && !cropInverted() ? [fw(), fh()] : [S.w, S.h];
}
function cropFields() {
  const c = S.crop;
  $('#cx').value = Math.round(c.x * S.k);
  $('#cy').value = Math.round(c.y * S.k);
  $('#cw').value = fw();
  $('#ch').value = fh();
  $('#ik').value = Math.round(S.k * 100);
  $('#ik').parentNode.querySelector('b').textContent = Math.round(S.k * 100) + '%';
}
function syncCrop() {
  cropFields();
  const [a, b] = baseSize();
  $('#ow').value = a;
  $('#oh').value = b;
}
/* 框超出畫面時，自動把畫面縮小到看得到整個框 */
function showBox() {
  const c = S.crop,
    r = stage.getBoundingClientRect(),
    s = sc(),
    X = S.ox + c.x * s,
    Y = S.oy + c.y * s;
  if (X >= 0 && Y >= 0 && X + c.w * s <= r.width && Y + c.h * s <= r.height) return;
  const n = Math.min(s, (r.width * 0.92) / c.w, (r.height * 0.92) / c.h);
  S.z *= n / s;
  S.ox = r.width / 2 - (c.x + c.w / 2) * n;
  S.oy = r.height / 2 - (c.y + c.h / 2) * n;
  draw();
}
function needIn() {
  if ($('#cm').value !== 'in') {
    $('#cm').value = 'in';
    syncCrop();
  }
}
/* 框在畫面上不動，移動圖片 */
function moveImg(dx, dy) {
  const s = sc(),
    c = S.crop;
  S.ox += dx;
  S.oy += dy;
  c.x -= dx / s;
  c.y -= dy / s;
  cropFields();
  draw();
}
/* 框在畫面上不動，以 (px,py) 為中心縮放圖片；框的輸出像素尺寸不變 */
function scaleImg(k, px, py) {
  k = cl(k, 0.05, 20);
  const c = S.crop,
    s = sc(),
    f = k / S.k,
    X = S.ox + c.x * s,
    Y = S.oy + c.y * s,
    u = (px - S.ox) / s,
    v = (py - S.oy) / s;
  S.z *= f;
  const n = sc();
  S.ox = px - u * n;
  S.oy = py - v * n;
  S.k = k;
  c.w /= f;
  c.h /= f;
  c.x = (X - S.ox) / n;
  c.y = (Y - S.oy) / n;
  cropFields();
  draw();
}
const boxMid = () => {
  const c = S.crop,
    s = sc();
  return [S.ox + (c.x + c.w / 2) * s, S.oy + (c.y + c.h / 2) * s];
};
function centerImg() {
  const c = S.crop,
    s = sc();
  moveImg((c.x + c.w / 2 - S.w / 2) * s, (c.y + c.h / 2 - S.h / 2) * s);
}
$('#ik').oninput = (e) => {
  if (!S.fr.length) return;
  needIn();
  scaleImg(+e.target.value / 100, ...boxMid());
};
function fitImg(fill) {
  if (!S.fr.length) return;
  needIn();
  scaleImg((fill ? Math.max : Math.min)(fw() / S.w, fh() / S.h), ...boxMid());
  centerImg();
}
$('#fit').onclick = () => fitImg(0);
$('#fill').onclick = () => fitImg(1);
$('#mid').onclick = () => {
  if (S.fr.length) {
    needIn();
    centerImg();
  }
};
['cx', 'cy', 'cw', 'ch'].forEach(
  (i) =>
    ($('#' + i).onchange = () => {
      if (!S.fr.length) return;
      const k = S.k,
        v = (id, d) => {
          const n = parseFloat($(id).value);
          return Number.isFinite(n) ? n : d;
        };
      let w = cl(v('#cw', fw()), 1, 16384),
        h = cl(v('#ch', fh()), 1, 16384);
      const r = rat();
      if (r) {
        if (i === 'cw') h = w / r;
        if (i === 'ch') w = h * r;
      }
      setBox(v('#cx', 0) / k, v('#cy', 0) / k, w / k, h / k);
      showBox();
    })
);
$('#cfull').onclick = () => {
  S.crop = { x: 0, y: 0, w: S.w, h: S.h };
  S.cropPolys = [];
  S.freeRef = null;
  S.cropInv = false;
  invUI();
  S.k = 1;
  S.z = 1;
  center();
  syncCrop();
  draw();
};
['cm', 'cs', 'cr'].forEach(
  (i) =>
    ($('#' + i).onchange = () => {
      if (i === 'cm' && $('#cm').value !== 'in') S.k = 1;
      if (i === 'cr' && rat()) {
        const c = S.crop;
        c.h = rd(c.w / rat());
      }
      if (i === 'cs') {
        shapeToFreeOnSwitch();
        freeCropUI();
      }
      syncCrop();
      draw();
      later();
    })
);
$('#ow').oninput = () => {
  if ($('#lk').checked) {
    const [a, b] = baseSize();
    $('#oh').value = Math.max(1, Math.round(($('#ow').value * b) / a));
  }
};
$('#oh').oninput = () => {
  if ($('#lk').checked) {
    const [a, b] = baseSize();
    $('#ow').value = Math.max(1, Math.round(($('#oh').value * a) / b));
  }
};
const loopsN = () => {
  const m = $('#lpm').value;
  return m === 'n' ? cl(Math.round(+$('#lpn').value || 2), 1, 65535) : +m;
};
$('#lpm').onchange = () => {
  $('#lpr').classList.toggle('hide', $('#lpm').value !== 'n');
  fmtUI();
};
function fmtUI() {
  const f = $('#fmt').value;
  $('#lpl').classList.toggle('hide', !/gif|apng|wa/.test(f));
  if ($('#lpm').value !== 'n') $('#lpr').classList.add('hide');
  else $('#lpr').classList.toggle('hide', !/gif|apng|wa/.test(f));
  $('#qr').classList.toggle('hide', !/jpg|webp|wa/.test(f));
  $('#jr').classList.toggle('hide', f !== 'jpg');
  $('#fh').textContent = /gif|apng|wa/.test(f) && S.fr.length > 1 ? '會輸出全部 ' + S.fr.length + ' 影格' : '';
}
$('#fmt').onchange = fmtUI;
/* ---- encoders ---- */

/* ---- 版面：時間軸分隔條 ----
   拖曳調整時間軸高度（有上下限，永遠不會蓋到畫面）；點一下收合／展開；連點兩下恢復預設；
   也可用鍵盤 ↑／↓ 微調、Enter 收合。高度記在瀏覽器，電腦與手機各自記一份。 */
(function () {
  const sp = document.getElementById('tlsplit'),
    tl = document.getElementById('tl'),
    main = document.querySelector('main');
  if (!sp || !tl || !main) return;
  const root = document.documentElement,
    mq = matchMedia('(max-width: 820px)'),
    key = () => (mq.matches ? 'editor.tlh.m' : 'editor.tlh.d'),
    keyMin = () => (mq.matches ? 'editor.tlmin.m' : 'editor.tlmin.d'),
    store = {
      get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
      set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} },
    },
    MIN = 44,
    /* 畫面區（含工具列、影格列、關鍵影格列）至少要留這麼高 */
    reserve = () => (mq.matches ? 390 : 420),
    maxH = () => Math.max(MIN, main.clientHeight - sp.offsetHeight - reserve()),
    clampH = (h) => Math.round(Math.max(MIN, Math.min(h, maxH())));
  function apply() {
    const h = parseFloat(store.get(key()));
    if (Number.isFinite(h)) root.style.setProperty('--tlh', clampH(h) + 'px');
    else root.style.removeProperty('--tlh');
    document.body.classList.toggle('tl-min', store.get(keyMin()) === '1');
  }
  function setH(h) {
    const v = clampH(h);
    root.style.setProperty('--tlh', v + 'px');
    store.set(key(), String(v));
  }
  function setMin(on) {
    document.body.classList.toggle('tl-min', on);
    store.set(keyMin(), on ? '1' : null);
  }
  let g = null;
  sp.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    sp.setPointerCapture(e.pointerId);
    sp.classList.add('drag');
    g = { y: e.clientY, moved: 0, h: tl.getBoundingClientRect().height, min: document.body.classList.contains('tl-min') };
  });
  sp.addEventListener('pointermove', (e) => {
    if (!g) return;
    const dy = g.y - e.clientY;
    g.moved = Math.max(g.moved, Math.abs(dy));
    if (g.moved < 4) return;
    const raw = g.h + dy;
    if (raw < MIN + 24) setMin(true);
    else {
      setMin(false);
      setH(raw);
    }
  });
  const end = () => {
    if (!g) return;
    if (g.moved < 4) setMin(!g.min);
    g = null;
    sp.classList.remove('drag');
  };
  sp.addEventListener('pointerup', end);
  sp.addEventListener('pointercancel', end);
  sp.addEventListener('dblclick', () => {
    store.set(key(), null);
    setMin(false);
    root.style.removeProperty('--tlh');
  });
  sp.addEventListener('keydown', (e) => {
    const cur = tl.getBoundingClientRect().height;
    if (e.key === 'ArrowUp') { setMin(false); setH(cur + 24); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { setH(cur - 24); e.preventDefault(); }
    else if (e.key === 'Enter' || e.key === ' ') { setMin(!document.body.classList.contains('tl-min')); e.preventDefault(); }
  });
  mq.addEventListener('change', apply);
  addEventListener('resize', () => {
    const h = parseFloat(store.get(key()));
    if (Number.isFinite(h)) root.style.setProperty('--tlh', clampH(h) + 'px');
  });
  apply();
})();
