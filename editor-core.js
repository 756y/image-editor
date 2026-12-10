/*
 * 編輯器核心：去背演算法、背景運算 Worker、畫布顯示與結果快取。
 * 依賴 index.html 中的 DOM 與共用狀態；請依 HTML 指定順序載入。
 */
/* ============================================================================
   圖片剪輯室：主程式（單一 HTML、純前端；影像資料不會離開瀏覽器）
   ----------------------------------------------------------------------------
   區段索引（用編輯器搜尋「=====」或下列標題可直接跳過去）：
     § 全域狀態與共用小工具        EX（輸出暫存）、GE（動圖編輯）、$ / $$
     § 去背演算法                  cutGuessBg … cutAlpha、lineCut（純函式，會複製進 Worker）
     § 背景運算（Worker 池）       BG、bgPump、workerMain；去背設定單一來源 CUT_IDS／cutParams
     § 去背主流程與畫面            proc0 / getRes / draw、結果快取 LRU、sigs／swapMatte
     § reset／load／tools          重置、播放、畫筆／吸色／裁切框等指標操作
     § 全部動作可撤銷              editor-history.js；stateStr／restoreState 在 editor-tools.js
     § crop fields／encoders       裁切欄位、PNG／GIF／APNG／WebP 編碼器、輸出管線
     § colour                      曲線、色相、漸層映射
     § 關鍵影格／輸出前特效        KF、fxPlan／fxMake／fxPix
     § 動圖編輯                    影格縮圖列、匯入（gfDecode）、記憶體預算、烘焙
     § 剪輯室外殼                  素材庫、時間軸、軌道、合成輸出
     § 自動暫存（IndexedDB）       新增的狀態要放進 flush() 的 meta，才會被暫存
     § 播放同步
   ============================================================================ */

/* ===== 全域狀態與共用小工具 ===== */
const EX = { s1: null, enc: new Map(), run: 0, url: null },
  GE = { sel: new Set(), anchor: 0, plays: 0, ok: [], sig: '', multi: 0, drag: null, busy: 0 };
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
/* ===== 去背演算法（純函式：只吃像素與參數物件，不讀 DOM；Worker 會用到的函式請維持這個性質） ===== */
function cutGuessBg(data, w, h) {
  const pts = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ]
    .map(([x, y]) => {
      let r = 0,
        g = 0,
        b = 0,
        c = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx)),
            yy = Math.min(h - 1, Math.max(0, y + dy)),
            k = (yy * w + xx) * 4;
          if (data[k + 3] < 8) continue;
          r += data[k];
          g += data[k + 1];
          b += data[k + 2];
          c++;
        }
      return c ? [r / c, g / c, b / c] : null;
    })
    .filter(Boolean);
  if (!pts.length) return [255, 255, 255];
  let best = pts[0],
    bn = -1;
  for (const p of pts) {
    let n = 0;
    for (const q of pts) if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 30) n++;
    if (n > bn) {
      bn = n;
      best = p;
    }
  }
  return best.map(Math.round);
}

function smoothRGB(data, w, h, r) {
  const n = w * h,
    o = new Uint8ClampedArray(data),
    t = new Float32Array(n * 3),
    k2 = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const b = y * w;
    for (let x = 0; x < w; x++) {
      let a0 = 0,
        a1 = 0,
        a2 = 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k,
          i = (b + xx) * 4;
        a0 += data[i];
        a1 += data[i + 1];
        a2 += data[i + 2];
      }
      const j = (b + x) * 3;
      t[j] = a0 / k2;
      t[j + 1] = a1 / k2;
      t[j + 2] = a2 / k2;
    }
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a0 = 0,
        a1 = 0,
        a2 = 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k,
          j = (yy * w + x) * 3;
        a0 += t[j];
        a1 += t[j + 1];
        a2 += t[j + 2];
      }
      const i = (y * w + x) * 4;
      o[i] = a0 / k2;
      o[i + 1] = a1 / k2;
      o[i + 2] = a2 / k2;
    }
  return o;
}

/* ===== v2 外圍背景：只認「從畫面邊緣連進來、而且夠大塊」的背景 =====
   ①用「開運算」把細線（輪廓線、髮絲）從背景候選裡剔除，線條就不會變成背景連到人物內部
   ②只有碰到畫面邊緣、且接觸長度夠長的背景塊才算外圍（人物貼著畫面邊的衣服不會被當成背景種子）
   ③補回背景邊緣 1～數格（淺色多一點、深色只 1 格，避免吃掉黑色輪廓）
   ④兩種背景色之間的交界色（黑框和灰底中間的灰階雜色）當作過渡像素一起去掉 */
function dilM(M, w, h, r) {
  const T = Uint8Array.from(M);
  if (r > 0) sep(T, w, h, r, 0);
  return T;
}
function erodeM(M, w, h, r) {
  const T = new Uint8Array(M.length);
  for (let i = 0; i < T.length; i++) T[i] = M[i] ? 0 : 255;
  sep(T, w, h, r, 0);
  for (let i = 0; i < T.length; i++) T[i] = T[i] ? 0 : 255;
  return T;
}
function outerBG(sd, w, h, K, tol) {
  const n = w * h,
    t2 = (tol * 4.41) ** 2,
    C = new Uint8Array(n),
    kc = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    if (sd[k + 3] < 8) {
      C[i] = 255;
      kc[i] = -1;
      continue;
    }
    let bd = 1e9,
      bj = 0;
    for (let j = 0; j < K.length; j++) {
      const d = (sd[k] - K[j][0]) ** 2 + (sd[k + 1] - K[j][1]) ** 2 + (sd[k + 2] - K[j][2]) ** 2;
      if (d < bd) {
        bd = d;
        bj = j;
      }
    }
    if (bd <= t2) {
      C[i] = 255;
      kc[i] = bj;
    } else kc[i] = -2;
  }
  const ro = Math.max(1, Math.round(Math.min(w, h) / 300)),
    rg = Math.max(2, Math.round(Math.min(w, h) / 240)),
    O = new Uint8Array(n),
    near = [];
  /* 每種背景色各自做開運算：夾在「膚色≈灰底」之間的黑色細線會被剔除，不會變成通道 */
  for (let j = 0; j <= K.length; j++) {
    const cj = j === K.length ? -1 : j,
      M = new Uint8Array(n);
    let any = 0;
    for (let i = 0; i < n; i++)
      if (C[i] && kc[i] === cj) {
        M[i] = 255;
        any = 1;
      }
    if (!any) {
      near.push(null);
      continue;
    }
    const Oj = dilM(erodeM(M, w, h, ro), w, h, ro);
    for (let i = 0; i < n; i++) if (Oj[i]) O[i] = 255;
    near.push(dilM(Oj, w, h, rg));
  }
  /* 只有「不同背景色」的兩塊大區域之間（黑框↔灰底）才允許跨過幾格的交界色連通 */
  const Wc = Uint8Array.from(O);
  for (let i = 0; i < n; i++) {
    if (O[i]) continue;
    let c = 0;
    for (let j = 0; j < near.length; j++) if (near[j] && near[j][i]) c++;
    if (c >= 2) Wc[i] = 255;
  }
  const L = new Int32Array(n),
    st = new Int32Array(n),
    ct = [0];
  let nc = 0;
  for (let s0 = 0; s0 < n; s0++) {
    if (!Wc[s0] || L[s0]) continue;
    nc++;
    let sp = 0,
      c = 0;
    st[sp++] = s0;
    L[s0] = nc;
    while (sp) {
      const i = st[--sp],
        x = i % w,
        y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) c++;
      if (x > 0 && Wc[i - 1] && !L[i - 1]) {
        L[i - 1] = nc;
        st[sp++] = i - 1;
      }
      if (x < w - 1 && Wc[i + 1] && !L[i + 1]) {
        L[i + 1] = nc;
        st[sp++] = i + 1;
      }
      if (y > 0 && Wc[i - w] && !L[i - w]) {
        L[i - w] = nc;
        st[sp++] = i - w;
      }
      if (y < h - 1 && Wc[i + w] && !L[i + w]) {
        L[i + w] = nc;
        st[sp++] = i + w;
      }
    }
    ct.push(c);
  }
  const best = Math.max(0, ...ct);
  let B = new Uint8Array(n);
  if (best > 0) for (let i = 0; i < n; i++) if (O[i] && L[i] && ct[L[i]] >= Math.max(1, best * 0.15)) B[i] = 255;
  /* 髮絲縫隙：緊貼外圍背景（距離內）、被細線隔開的小塊背景色一起去掉；大面積（如外套黑色）不動 */
  {
    const D = Math.max(8, Math.round(Math.min(w, h) * 0.03)),
      Bd = dilM(B, w, h, D),
      L2 = new Uint8Array(n);
    for (let s0 = 0; s0 < n; s0++) {
      if (!O[s0] || B[s0] || L2[s0]) continue;
      let sp = 0,
        hit = 0,
        dsum = 0;
      const ls = [];
      st[sp++] = s0;
      L2[s0] = 1;
      while (sp) {
        const i = st[--sp],
          x = i % w;
        ls.push(i);
        if (Bd[i]) hit = 1;
        if (kc[i] >= 0) {
          const q = K[kc[i]],
            k = i * 4;
          dsum += (sd[k] - q[0]) ** 2 + (sd[k + 1] - q[1]) ** 2 + (sd[k + 2] - q[2]) ** 2;
        }
        if (x > 0 && O[i - 1] && !B[i - 1] && !L2[i - 1]) {
          L2[i - 1] = 1;
          st[sp++] = i - 1;
        }
        if (x < w - 1 && O[i + 1] && !B[i + 1] && !L2[i + 1]) {
          L2[i + 1] = 1;
          st[sp++] = i + 1;
        }
        if (i >= w && O[i - w] && !B[i - w] && !L2[i - w]) {
          L2[i - w] = 1;
          st[sp++] = i - w;
        }
        if (i < n - w && O[i + w] && !B[i + w] && !L2[i + w]) {
          L2[i + w] = 1;
          st[sp++] = i + w;
        }
      }
      if (hit && ls.length < n * 0.01 && dsum / ls.length <= (tol * 4.41 * 0.4) ** 2) for (const i of ls) B[i] = 255;
    }
  }
  const dark = K.map((k) => k[0] * 0.3 + k[1] * 0.59 + k[2] * 0.11 < 70);
  for (let g = 0; g < ro + 3; g++) {
    const N = Uint8Array.from(B);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (B[i] || !C[i]) continue;
        if (g >= 1 && kc[i] >= 0 && dark[kc[i]]) continue;
        if ((x > 0 && B[i - 1]) || (x < w - 1 && B[i + 1]) || (y > 0 && B[i - w]) || (y < h - 1 && B[i + w]))
          N[i] = 255;
      }
    B = N;
  }
  if (K.length > 1) {
    const near = K.map((_, j) => {
        const M = new Uint8Array(n);
        let any = 0;
        for (let i = 0; i < n; i++)
          if (B[i] && kc[i] === j) {
            M[i] = 255;
            any = 1;
          }
        if (!any) return null;
        sep(M, w, h, 3, 0);
        return M;
      }),
      ts2 = Math.max(30, tol * 4.41 * 0.8) ** 2,
      add = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (B[i] || sd[i * 4 + 3] < 8) continue;
      const js = [];
      for (let j = 0; j < K.length; j++) if (near[j] && near[j][i]) js.push(j);
      if (js.length < 2) continue;
      const k = i * 4;
      let hit = 0;
      for (let a = 0; a < js.length && !hit; a++)
        for (let b = a + 1; b < js.length && !hit; b++) {
          const A = K[js[a]],
            Bk = K[js[b]],
            vx = Bk[0] - A[0],
            vy = Bk[1] - A[1],
            vz = Bk[2] - A[2],
            l2 = vx * vx + vy * vy + vz * vz;
          if (l2 < 2500) continue;
          const px = sd[k] - A[0],
            py = sd[k + 1] - A[1],
            pz = sd[k + 2] - A[2];
          let t = (px * vx + py * vy + pz * vz) / l2;
          if (t < 0.03 || t > 0.97) continue;
          const ex = px - t * vx,
            ey = py - t * vy,
            ez = pz - t * vz;
          if (ex * ex + ey * ey + ez * ez <= ts2) hit = 1;
        }
      if (hit) add[i] = 255;
    }
    for (let i = 0; i < n; i++) if (add[i]) B[i] = 255;
  }
  return B;
}
/* 智慧取樣：由外往內「剝洋蔥」。先取邊緣最多的色，去掉後再取新的邊緣色（例如黑框裡面的灰底） */
function smartKeys(d0, w, h) {
  const d = smoothRGB(d0, w, h, 1),
    n = w * h,
    K = [],
    T = 6;
  let OB = new Uint8Array(n),
    cnt = 0;
  for (let rd = 0; rd < 4; rd++) {
    let M;
    if (!K.length) {
      M = new Uint8Array(n);
      const b = Math.max(3, Math.round(Math.min(w, h) * 0.01));
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) if (x < b || y < b || x >= w - b || y >= h - b) M[y * w + x] = 255;
    } else {
      M = dilM(OB, w, h, 9);
      const I = dilM(OB, w, h, 4);
      for (let i = 0; i < n; i++) if (I[i]) M[i] = 0;
    }
    const bins = new Map();
    let tot = 0;
    for (let i = 0; i < n; i++) {
      if (!M[i] || OB[i]) continue;
      const k = i * 4;
      if (d[k + 3] < 8) continue;
      const q = ((d[k] >> 5) << 6) | ((d[k + 1] >> 5) << 3) | (d[k + 2] >> 5),
        b = bins.get(q) || [0, 0, 0, 0];
      b[0]++;
      b[1] += d[k];
      b[2] += d[k + 1];
      b[3] += d[k + 2];
      bins.set(q, b);
      tot++;
    }
    let ok = 0,
      bg = 0,
      bk = null,
      bO = null;
    for (const b of [...bins.values()].sort((a, c) => c[0] - a[0]).slice(0, 5)) {
      if (b[0] < tot * (K.length ? 0.2 : 0.08)) break;
      const key = [b[1], b[2], b[3]].map((v) => Math.round(v / b[0]));
      if (K.some((q) => Math.hypot(q[0] - key[0], q[1] - key[1], q[2] - key[2]) < 100)) continue;
      const O2 = outerBG(d, w, h, [...K, key], T),
        R = new Uint8Array(n);
      let c2 = 0,
        c3 = 0;
      for (let i = 0; i < n; i++) {
        if (O2[i]) c2++;
        if (O2[i] && !OB[i]) R[i] = 255;
      }
      const E = erodeM(R, w, h, 3);
      for (let i = 0; i < n; i++) if (E[i]) c3++;
      if (c3 >= (c2 - cnt) * 0.6 && c2 - cnt > bg) {
        bg = c2 - cnt;
        bk = key;
        bO = O2;
      }
    }
    if (bk && bg >= n * 0.08) {
      K.push(bk);
      OB = bO;
      cnt += bg;
      ok = 1;
    }
    if (!ok) break;
  }
  let rm = 0;
  if (K.length) {
    const s2 = K.map(() => [0, 0]);
    for (let i = 0; i < n; i++) {
      if (!OB[i]) continue;
      const k = i * 4;
      let bd = 1e9,
        bj = 0;
      K.forEach((q, j) => {
        const e = (d[k] - q[0]) ** 2 + (d[k + 1] - q[1]) ** 2 + (d[k + 2] - q[2]) ** 2;
        if (e < bd) {
          bd = e;
          bj = j;
        }
      });
      if (bd < (T * 4.41) ** 2) {
        s2[bj][0] += bd;
        s2[bj][1]++;
      }
    }
    s2.forEach((a) => {
      if (a[1]) rm = Math.max(rm, Math.sqrt(a[0] / a[1]));
    });
  }
  return {
    keys: K.length ? K : [cutGuessBg(d0, w, h)],
    tol: Math.max(4, Math.min(8, Math.ceil((rm * 2.5 + 8) / 4.41))),
  };
}
/* 吸色：取點擊處周圍相近顏色的平均（GIF 抖色／顆粒背景時比單一像素準） */
function avgAt(d, X, Y) {
  const k0 = (Y * S.w + X) * 4,
    a = d[k0],
    b = d[k0 + 1],
    c = d[k0 + 2];
  let r = 0,
    g = 0,
    bb = 0,
    m = 0;
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const x = X + dx,
        y = Y + dy;
      if (x < 0 || y < 0 || x >= S.w || y >= S.h) continue;
      const k = (y * S.w + x) * 4;
      if (d[k + 3] < 8 || (d[k] - a) ** 2 + (d[k + 1] - b) ** 2 + (d[k + 2] - c) ** 2 > 8100) continue;
      r += d[k];
      g += d[k + 1];
      bb += d[k + 2];
      m++;
    }
  return m ? [Math.round(r / m), Math.round(g / m), Math.round(bb / m)] : [a, b, c];
}
function dilDisk(P, w, h, r) {
  const n = w * h,
    INF = 60000,
    d = new Uint16Array(n),
    R3 = r * 3;
  for (let i = 0; i < n; i++) d[i] = P[i] ? 0 : INF;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (!v) continue;
      if (x > 0 && d[i - 1] + 3 < v) v = d[i - 1] + 3;
      if (y > 0) {
        const u = i - w;
        if (d[u] + 3 < v) v = d[u] + 3;
        if (x > 0 && d[u - 1] + 4 < v) v = d[u - 1] + 4;
        if (x < w - 1 && d[u + 1] + 4 < v) v = d[u + 1] + 4;
      }
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (!v) continue;
      if (x < w - 1 && d[i + 1] + 3 < v) v = d[i + 1] + 3;
      if (y < h - 1) {
        const u = i + w;
        if (d[u] + 3 < v) v = d[u] + 3;
        if (x < w - 1 && d[u + 1] + 4 < v) v = d[u + 1] + 4;
        if (x > 0 && d[u - 1] + 4 < v) v = d[u - 1] + 4;
      }
      d[i] = v;
    }
  const D = new Uint8Array(n);
  for (let i = 0; i < n; i++) D[i] = d[i] <= R3 ? 255 : 0;
  return D;
}
function flatMask(data, w, h, prm) {
  const n = w * h,
    seeds = prm.seeds;
  if (!seeds.length) return null;
  const gt = prm.gt / 10,
    g2t = gt * gt;
  const blur = (c) => {
    let a = new Float32Array(n),
      b = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = data[i * 4 + c];
    for (let p = 0; p < 2; p++) {
      for (let y = 0; y < h; y++) {
        const o = y * w;
        for (let x = 0; x < w; x++) {
          let t = 0;
          for (let k = -2; k <= 2; k++) {
            const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
            t += a[o + xx];
          }
          b[o + x] = t / 5;
        }
      }
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let t = 0;
          for (let k = -2; k <= 2; k++) {
            const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
            t += b[yy * w + x];
          }
          a[y * w + x] = t / 5;
        }
    }
    return a;
  };
  const ch = [blur(0), blur(1), blur(2)],
    E = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let g2 = 0;
      for (let c = 0; c < 3; c++) {
        const a = ch[c],
          gx = (a[i - w + 1] + 2 * a[i + 1] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - 1] - a[i + w - 1]) / 8,
          gy = (a[i + w - 1] + 2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - w] - a[i - w + 1]) / 8;
        g2 += gx * gx + gy * gy;
      }
      if (g2 >= g2t) E[i] = 255;
    }
  sep(E, w, h, 1, 0); /* 線條往外胖 1 格，補小缺口 */
  const FB = new Uint8Array(n),
    st = new Int32Array(n);
  for (const [sx, sy] of seeds) {
    let s0 = -1;
    for (let r = 0; r <= 4 && s0 < 0; r++)
      for (let dy = -r; dy <= r && s0 < 0; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const x = sx + dx,
            y = sy + dy;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const i = y * w + x;
          if (!E[i]) {
            s0 = i;
            break;
          }
        }
    if (s0 < 0 || FB[s0]) continue;
    let sp = 0;
    st[sp++] = s0;
    FB[s0] = 1;
    while (sp) {
      const i = st[--sp],
        x = i % w;
      if (x > 0 && !E[i - 1] && !FB[i - 1]) {
        FB[i - 1] = 1;
        st[sp++] = i - 1;
      }
      if (x < w - 1 && !E[i + 1] && !FB[i + 1]) {
        FB[i + 1] = 1;
        st[sp++] = i + 1;
      }
      if (i >= w && !E[i - w] && !FB[i - w]) {
        FB[i - w] = 1;
        st[sp++] = i - w;
      }
      if (i < n - w && !E[i + w] && !FB[i + w]) {
        FB[i + w] = 1;
        st[sp++] = i + w;
      }
    }
  }
  /* 背景邊緣的「暈圈」：線條旁被梯度擋掉、但顏色仍接近背景的像素，往外補長幾格 */
  {
    const T2 = (14 + gt * 6) ** 2,
      RF = new Uint8Array(n * 3);
    let fr = [];
    for (let i = 0; i < n; i++) {
      if (!FB[i]) continue;
      const x = i % w;
      if ((x > 0 && !FB[i - 1]) || (x < w - 1 && !FB[i + 1]) || (i >= w && !FB[i - w]) || (i < n - w && !FB[i + w])) {
        RF[i * 3] = ch[0][i];
        RF[i * 3 + 1] = ch[1][i];
        RF[i * 3 + 2] = ch[2][i];
        fr.push(i);
      }
    }
    for (let it = 0; it < 6 && fr.length; it++) {
      const nx = [];
      for (let a = 0; a < fr.length; a++) {
        const i = fr[a],
          x = i % w,
          y = (i - x) / w,
          r0 = RF[i * 3],
          g0 = RF[i * 3 + 1],
          b0 = RF[i * 3 + 2];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const xx = x + dx,
              yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const j = yy * w + xx;
            if (FB[j] || data[j * 4 + 3] < 8) continue;
            const k = j * 4;
            if ((data[k] - r0) ** 2 + (data[k + 1] - g0) ** 2 + (data[k + 2] - b0) ** 2 <= T2) {
              FB[j] = 1;
              RF[j * 3] = r0;
              RF[j * 3 + 1] = g0;
              RF[j * 3 + 2] = b0;
              nx.push(j);
            }
          }
      }
      fr = nx;
    }
  }
  return FB;
}
function subj(data, w, h, FB, prm) {
  const n = w * h,
    K = prm.keys,
    thr = (prm.tol * 4.41 * 1.3) ** 2,
    F = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    if (data[k + 3] < 8 || (FB && FB[i])) continue;
    let far = 1;
    for (const q of K)
      if ((data[k] - q[0]) ** 2 + (data[k + 1] - q[1]) ** 2 + (data[k + 2] - q[2]) ** 2 <= thr) {
        far = 0;
        break;
      }
    F[i] = far;
  }
  const L = new Int32Array(n),
    st = new Int32Array(n),
    sz = [0],
    ce = [0],
    bb = [null],
    x0 = w * 0.25,
    x1 = w * 0.75,
    y0 = h * 0.25,
    y1 = h * 0.75;
  let nc = 0;
  for (let s0 = 0; s0 < n; s0++) {
    if (!F[s0] || L[s0]) continue;
    nc++;
    let sp = 0,
      c = 0,
      cc = 0,
      bx0 = w,
      bx1 = 0,
      by0 = h,
      by1 = 0;
    st[sp++] = s0;
    L[s0] = nc;
    while (sp) {
      const i = st[--sp],
        x = i % w,
        y = (i - x) / w;
      c++;
      if (x >= x0 && x < x1 && y >= y0 && y < y1) cc++;
      if (x < bx0) bx0 = x;
      if (x > bx1) bx1 = x;
      if (y < by0) by0 = y;
      if (y > by1) by1 = y;
      if (x > 0 && F[i - 1] && !L[i - 1]) {
        L[i - 1] = nc;
        st[sp++] = i - 1;
      }
      if (x < w - 1 && F[i + 1] && !L[i + 1]) {
        L[i + 1] = nc;
        st[sp++] = i + 1;
      }
      if (y > 0 && F[i - w] && !L[i - w]) {
        L[i - w] = nc;
        st[sp++] = i - w;
      }
      if (y < h - 1 && F[i + w] && !L[i + w]) {
        L[i + w] = nc;
        st[sp++] = i + w;
      }
    }
    sz.push(c);
    ce.push(cc);
    bb.push([bx0, bx1, by0, by1]);
  }
  const best = Math.max(0, ...ce),
    keep = new Uint8Array(nc + 1);
  let X0 = w,
    X1 = 0,
    Y0 = h,
    Y1 = 0;
  for (let c = 1; c <= nc; c++)
    if (sz[c] >= n * 0.002 && ce[c] > 0 && ce[c] >= best * 0.2) {
      keep[c] = 1;
      const b = bb[c];
      X0 = Math.min(X0, b[0]);
      X1 = Math.max(X1, b[1]);
      Y0 = Math.min(Y0, b[2]);
      Y1 = Math.max(Y1, b[3]);
    }
  /* 主體範圍內的小零件（手、愛心、腮紅…）一起保留 */
  if (X1 > X0) {
    const ex = 0.05 * Math.max(X1 - X0, Y1 - Y0);
    for (let c = 1; c <= nc; c++) {
      if (keep[c] || sz[c] < n * 0.0003) continue;
      const b = bb[c],
        cx = (b[0] + b[1]) / 2,
        cy = (b[2] + b[3]) / 2;
      if (cx >= X0 - ex && cx <= X1 + ex && cy >= Y0 - ex && cy <= Y1 + ex) keep[c] = 1;
    }
  }
  const P = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (L[i] && keep[L[i]]) P[i] = 1;
  /* 填洞：線條圍起來的內部（含和背景同色的白色）也算主體。
    ①小補縫：線條膨脹 r1 後仍被圍住的區域＝內部（再把多算的外圈長回去，邊緣不會多出白框）
    ②大缺口：用膨脹 r 後仍被圍住的「大塊區域」當內部核心，再往外長回 r 格 */
  const r = Math.round((prm.pgap * Math.min(w, h)) / 1000),
    r1 = Math.max(1, Math.round(r * 0.35));
  const q = new Int32Array(n);
  const flood = (blk, E) => {
    let qh = 0,
      qt = 0;
    const push = (i) => {
      if (!E[i] && !blk[i]) {
        E[i] = 1;
        q[qt++] = i;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (qh < qt) {
      const i = q[qh++],
        x = i % w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < n - w) push(i + w);
    }
  };
  const grow = (M, fr, steps) => {
    for (let it = 0; it < steps * 1.25 && fr.length; it++) {
      const nx = [];
      for (let a = 0; a < fr.length; a++) {
        const i = fr[a],
          x = i % w,
          y = (i - x) / w;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            if (it & 1 && dx && dy) continue;
            const xx = x + dx,
              yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const j = yy * w + xx;
            if (!M[j] && !P[j]) {
              M[j] = 1;
              nx.push(j);
            }
          }
      }
      fr = nx;
    }
  };
  const R = new Uint8Array(n);
  if (r > 0) {
    {
      const D = dilDisk(P, w, h, r1);
      const E = new Uint8Array(n);
      flood(D, E);
      const fr = [];
      for (let i = 0; i < n; i++) if (E[i]) fr.push(i);
      grow(E, fr, r1);
      for (let i = 0; i < n; i++) R[i] = E[i] ? 0 : 1;
    }
    {
      const D = dilDisk(P, w, h, r);
      const E = new Uint8Array(n);
      flood(D, E);
      const fr = [];
      for (let i = 0; i < n; i++)
        if (!D[i] && !E[i]) {
          R[i] = 1;
          fr.push(i);
        }
      grow(R, fr, r);
    }
  }
  for (let i = 0; i < n; i++) if (P[i]) R[i] = 1;
  return R;
}
function sep(W, w, h, r, f) {
  const T2 = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0,
        s = 0,
        c = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) {
        const v = W[y * w + k];
        if (v > m) m = v;
        s += v;
        c++;
      }
      T2[y * w + x] = f ? s / c : m;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0,
        s = 0,
        c = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) {
        const v = T2[k * w + x];
        if (v > m) m = v;
        s += v;
        c++;
      }
      W[y * w + x] = f ? s / c : m;
    }
}
/* 線稿模式：線＝牆。牆先加粗 g 格堵住缺口，從畫面四邊往內灌，灌到的就是背景，最後再把加粗的部分長回來 */
function lineCut(data, w, h, o) {
  const n = w * h,
    L = o.line,
    W = o.walls,
    g = o.gap,
    T2 = o.lt * o.lt,
    wall = new Uint8Array(n),
    d2 = (i) => (data[i * 4] - L[0]) ** 2 + (data[i * 4 + 1] - L[1]) ** 2 + (data[i * 4 + 2] - L[2]) ** 2;
  for (let i = 0; i < n; i++) if ((data[i * 4 + 3] >= 128 && d2(i) <= T2) || (W && W[i])) wall[i] = 1;
  const fat = g ? dilDisk(wall, w, h, g) : wall,
    out = new Uint8Array(n),
    Q = new Int32Array(n);
  let qh = 0,
    qt = 0;
  const push = (i) => {
      if (!out[i] && !fat[i]) {
        out[i] = 1;
        Q[qt++] = i;
      }
    },
    nb = (i, f) => {
      const x = i % w;
      if (x > 0) f(i - 1);
      if (x < w - 1) f(i + 1);
      if (i >= w) f(i - w);
      if (i < n - w) f(i + w);
    };
  for (let x = 0; x < w; x++) {
    push(x);
    push(n - w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (qh < qt) nb(Q[qh++], push);
  let fr = Array.from(Q.subarray(0, qt));
  for (let s = 0; s < g + 1 && fr.length; s++) {
    const nx = [];
    for (const i of fr)
      nb(i, (j) => {
        if (!out[j] && (!wall[j] || (W && W[j] && d2(j) > T2))) {
          out[j] = 1;
          nx.push(j);
        }
      });
    fr = nx;
  }
  /* 封口線本身不是畫的一部分：露在背景裡的線段清乾淨 */
  if (W)
    for (let s = 0; s < 3; s++) {
      const add = [];
      for (let i = 0; i < n; i++)
        if (W[i] && !out[i] && d2(i) > T2)
          nb(i, (j) => {
            if (out[j]) add.push(i);
          });
      for (const i of add) out[i] = 1;
    }
  const A = new Uint8Array(n),
    R = new Uint8Array(n * 3),
    far = Math.max(1, Math.sqrt((255 - L[0]) ** 2 + (255 - L[1]) ** 2 + (255 - L[2]) ** 2));
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    R[i * 3] = data[k];
    R[i * 3 + 1] = data[k + 1];
    R[i * 3 + 2] = data[k + 2];
    if (!out[i]) {
      A[i] = data[k + 3];
      continue;
    }
    let edge = 0;
    nb(i, (j) => {
      if (!out[j] && wall[j]) edge = 1;
    });
    if (edge) {
      const a = 1 - Math.sqrt(d2(i)) / far;
      if (a > 0.08) {
        A[i] = Math.round(a * data[k + 3]);
        R[i * 3] = L[0];
        R[i * 3 + 1] = L[1];
        R[i * 3 + 2] = L[2];
      }
    }
  }
  A.rgb = R;
  return A;
}
function cutAlpha(data, w, h, o) {
  const n = w * h,
    K = o.keys,
    t2 = (o.tol * 4.41) ** 2,
    hue = o.mode === 'hue',
    ht = Math.max(1, o.hw),
    smin = o.sm / 100,
    ta2 = (o.at * 4.41) ** 2,
    KH = K.map((k) => {
      r2h(k[0], k[1], k[2]);
      return T[0];
    }),
    KM = K.map((k) => (k[0] >= k[1] && k[0] >= k[2] ? 0 : k[1] >= k[2] ? 1 : 2)),
    /* 色相模式：黑／白／灰（沒有色相）的背景色改用「顏色距離」比對 */
    KG = K.map((k) => {
      const M = Math.max(k[0], k[1], k[2]),
        m = Math.min(k[0], k[1], k[2]);
      return M < 26 || (M - m) / M < smin;
    }),
    C = new Uint8Array(n),
    SA = new Uint8Array(n),
    SR = new Uint8Array(n * 3);
  const unmix = (data, k, q, out, oi) => {
    let a = 0;
    for (let c = 0; c < 3; c++) {
      const p = data[k + c],
        u = q[c],
        v = p > u ? (p - u) / Math.max(1, 255 - u) : p < u ? (u - p) / Math.max(1, u) : 0;
      if (v > a) a = v;
    }
    for (let c = 0; c < 3; c++)
      out[oi + c] = a > 0 ? cl(Math.round(q[c] + (data[k + c] - q[c]) / a), 0, 255) : data[k + c];
    return a;
  };
  const sdat = o.SM || data;
  for (let i = 0; i < n; i++) {
    const k = i * 4,
      r = data[k],
      g = data[k + 1],
      b = data[k + 2],
      pa = data[k + 3];
    let cand = pa < 8,
      a = 1;
    SR[i * 3] = r;
    SR[i * 3 + 1] = g;
    SR[i * 3 + 2] = b;
    if (!hue) {
      const r = sdat[k],
        g = sdat[k + 1],
        b = sdat[k + 2];
      let bd = 1e9,
        bi = 0;
      for (let j = 0; j < K.length; j++) {
        const d = (r - K[j][0]) ** 2 + (g - K[j][1]) ** 2 + (b - K[j][2]) ** 2;
        if (d < bd) {
          bd = d;
          bi = j;
        }
      }
      if (bd <= t2) cand = true;
      a = unmix(sdat, k, K[bi], SR, i * 3);
    } else {
      const M = Math.max(r, g, b),
        m = Math.min(r, g, b);
      let dh = 999,
        bj = 0;
      if (M >= 26 && (M - m) / M >= smin) {
        r2h(r, g, b);
        for (let j = 0; j < K.length; j++) {
          if (KG[j]) continue;
          let x = Math.abs(T[0] - KH[j]);
          if (x > 180) x = 360 - x;
          if (x < dh) {
            dh = x;
            bj = j;
          }
        }
      }
      if (dh <= ht) cand = true;
      a = dh <= ht * 0.6 ? 0 : dh >= ht ? 1 : 1 - (ht - dh) / (ht * 0.4);
      if (dh <= ht * 1.5) {
        const mx = KM[bj],
          o2 = Math.max(data[k + ((mx + 1) % 3)], data[k + ((mx + 2) % 3)]);
        if (data[k + mx] > o2) SR[i * 3 + mx] = o2;
      }
      let gb = 1e9,
        gj = -1;
      for (let j = 0; j < K.length; j++) {
        if (!KG[j]) continue;
        const d = (r - K[j][0]) ** 2 + (g - K[j][1]) ** 2 + (b - K[j][2]) ** 2;
        if (d < gb) {
          gb = d;
          gj = j;
        }
      }
      if (gj >= 0 && gb <= ta2) {
        cand = true;
        const tmp = [0, 0, 0],
          ag = unmix(data, k, K[gj], tmp, 0);
        if (ag < a) {
          a = ag;
          SR[i * 3] = tmp[0];
          SR[i * 3 + 1] = tmp[1];
          SR[i * 3 + 2] = tmp[2];
        }
      }
    }
    if ((o.FB && o.FB[i]) || (o.OB && o.OB[i])) {
      cand = true;
      a = 0;
    }
    C[i] = cand ? 1 : 0;
    SA[i] = Math.round(a * pa);
  }
  let bgm = C;
  if (o.contig && o.OB) bgm = o.OB;
  else if (o.contig) {
    bgm = new Uint8Array(n);
    const st = new Int32Array(n);
    let sp = 0;
    const push = (i) => {
      if (!bgm[i] && C[i]) {
        bgm[i] = 1;
        st[sp++] = i;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (sp) {
      const i = st[--sp],
        x = i % w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < n - w) push(i + w);
    }
  }
  const W = new Uint8Array(n);
  for (let i = 0; i < n; i++) W[i] = bgm[i] ? 255 : 0;
  if (o.erode > 0) sep(W, w, h, o.erode | 0, 0);
  if (o.feather > 0) sep(W, w, h, o.feather | 0, 1);
  const A = new Uint8Array(n),
    R = o.soft ? new Uint8Array(n * 3) : null;
  for (let i = 0; i < n; i++) {
    const k = i * 4,
      pa = data[k + 3],
      w1 = W[i] / 255;
    A[i] = Math.round(pa + ((o.soft ? SA[i] : 0) - pa) * w1);
    if (R) for (let c = 0; c < 3; c++) R[i * 3 + c] = W[i] || hue ? SR[i * 3 + c] : data[k + c];
  }
  /* 雜訊平滑開啟時：背景內部（離邊緣夠遠）一律完全透明，避免顆粒背景留下半透明斑點 */
  if (o.SM && o.soft) {
    const inv = new Uint8Array(n);
    for (let i = 0; i < n; i++) inv[i] = W[i] > 127 ? 0 : 255;
    sep(inv, w, h, Math.max(1, o.edge | 0) + 1, 0);
    for (let i = 0; i < n; i++) if (!inv[i] && W[i] > 127) A[i] = 0;
  }
  /* ===== 邊緣強化：沿著去掉的背景邊緣做「去污染」，把殘留的白邊／背景色邊還原成半透明 ===== */
  const er = o.edge | 0;
  if (er > 0 && R) {
    const PR = o.PR,
      Wx = new Uint8Array(n);
    for (let i = 0; i < n; i++)
      Wx[i] = W[i] > 127 && !(PR && PR[i]) ? 255 : 0; /* 只看「外圍」背景，線條內被保護的區域不算 */
    const D = Uint8Array.from(Wx);
    sep(D, w, h, er, 0);
    const FC = new Uint8Array(n * 3),
      got = new Uint8Array(n),
      band = new Uint8Array(n),
      q = new Int32Array(n);
    let qh = 0,
      qt = 0;
    for (let i = 0; i < n; i++) if (!Wx[i] && D[i]) band[i] = 1;
    for (let i = 0; i < n; i++) {
      if (Wx[i] || band[i] || data[i * 4 + 3] < 8) continue;
      const x = i % w; /* 核心＝離背景夠遠的主體像素 */
      if (
        (x > 0 && band[i - 1]) ||
        (x < w - 1 && band[i + 1]) ||
        (i >= w && band[i - w]) ||
        (i < n - w && band[i + w])
      ) {
        got[i] = 1;
        FC[i * 3] = data[i * 4];
        FC[i * 3 + 1] = data[i * 4 + 1];
        FC[i * 3 + 2] = data[i * 4 + 2];
        q[qt++] = i;
      }
    }
    while (qh < qt) {
      const i = q[qh++],
        x = i % w,
        y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx,
            yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (band[j] && !got[j]) {
            got[j] = 1;
            FC[j * 3] = FC[i * 3];
            FC[j * 3 + 1] = FC[i * 3 + 1];
            FC[j * 3 + 2] = FC[i * 3 + 2];
            q[qt++] = j;
          }
        }
    }
    /* 每個邊緣像素用「最近的背景像素顏色」當背景色（漸層、顆粒背景也適用） */
    const BC = new Uint8Array(n * 3),
      gb = new Uint8Array(n);
    qh = 0;
    qt = 0;
    for (let i = 0; i < n; i++) {
      if (!Wx[i]) continue;
      const x = i % w;
      if (
        (x > 0 && band[i - 1]) ||
        (x < w - 1 && band[i + 1]) ||
        (i >= w && band[i - w]) ||
        (i < n - w && band[i + w])
      ) {
        gb[i] = 1;
        BC[i * 3] = data[i * 4];
        BC[i * 3 + 1] = data[i * 4 + 1];
        BC[i * 3 + 2] = data[i * 4 + 2];
        q[qt++] = i;
      }
    }
    while (qh < qt) {
      const i = q[qh++],
        x = i % w,
        y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx,
            yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (band[j] && !gb[j]) {
            gb[j] = 1;
            BC[j * 3] = BC[i * 3];
            BC[j * 3 + 1] = BC[i * 3 + 1];
            BC[j * 3 + 2] = BC[i * 3 + 2];
            q[qt++] = j;
          }
        }
    }
    const BM = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!band[i] || !got[i] || !gb[i]) continue;
      const k = i * 4,
        pa = data[k + 3];
      if (pa < 8) continue;
      const p = [data[k], data[k + 1], data[k + 2]],
        F = [FC[i * 3], FC[i * 3 + 1], FC[i * 3 + 2]],
        B = [BC[i * 3], BC[i * 3 + 1], BC[i * 3 + 2]],
        fx = F[0] - B[0],
        fy = F[1] - B[1],
        fz = F[2] - B[2],
        f2 = fx * fx + fy * fy + fz * fz;
      if (f2 < 900) continue;
      let t = ((p[0] - B[0]) * fx + (p[1] - B[1]) * fy + (p[2] - B[2]) * fz) / f2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const rx = p[0] - (B[0] + t * fx),
        ry = p[1] - (B[1] + t * fy),
        rz = p[2] - (B[2] + t * fz);
      if (Math.sqrt(rx * rx + ry * ry + rz * rz) > 60) continue;
      BM[i] = 1;
      if (t >= 0.97) {
        A[i] = pa;
        R[i * 3] = p[0];
        R[i * 3 + 1] = p[1];
        R[i * 3 + 2] = p[2];
      } else {
        A[i] = Math.round(pa * t);
        R[i * 3] = F[0];
        R[i * 3 + 1] = F[1];
        R[i * 3 + 2] = F[2];
      }
    }
    A.band = BM;
  }
  if (o.sp > 0) {
    const seen = new Uint8Array(n),
      st = new Int32Array(n),
      ls = new Int32Array(n);
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0] || A[s0] < 128) continue;
      let sp = 0,
        c = 0;
      st[sp++] = s0;
      seen[s0] = 1;
      while (sp) {
        const i = st[--sp],
          x = i % w;
        ls[c++] = i;
        if (x > 0 && !seen[i - 1] && A[i - 1] >= 128) {
          seen[i - 1] = 1;
          st[sp++] = i - 1;
        }
        if (x < w - 1 && !seen[i + 1] && A[i + 1] >= 128) {
          seen[i + 1] = 1;
          st[sp++] = i + 1;
        }
        if (i >= w && !seen[i - w] && A[i - w] >= 128) {
          seen[i - w] = 1;
          st[sp++] = i - w;
        }
        if (i < n - w && !seen[i + w] && A[i + w] >= 128) {
          seen[i + w] = 1;
          st[sp++] = i + w;
        }
      }
      if (c < o.sp) for (let j = 0; j < c; j++) A[ls[j]] = 0;
    }
  }
  A.rgb = R;
  return A;
}
const S = {
  SMc: [],
  fr: [],
  w: 0,
  h: 0,
  cur: 0,
  name: 'image',
  keys: [[255, 255, 255]],
  ov: [],
  A: [],
  cache: [],
  crop: { x: 0, y: 0, w: 1, h: 1 },
  cropPolys: [],
  freeRef: null,
  cropInv: false,
  lasso: null,
  lassoMode: 'add',
  k: 1,
  z: 1,
  ox: 0,
  oy: 0,
  tool: 'pan',
  drag: null,
  play: 1,
  tm: 0,
};
const stage = $('#stage'),
  cv = $('#cv'),
  ctx = cv.getContext('2d'),
  cropOverlay = document.createElement('canvas'),
  cropSelection = document.createElement('canvas');
const msg = (t, w) => {
  $('#msg').textContent = t;
  $('#msg').className = w ? 'warn' : '';
};
/* toast：會停留幾秒、點一下就關閉；重要的警告（記憶體、瀏覽器不支援）用它，不會被狀態列下一則訊息蓋掉 */
let toastT = 0;
function toast(t, warn, ms = 8000) {
  const e = $('#toast');
  e.textContent = t;
  e.className = warn ? 'warn' : '';
  clearTimeout(toastT);
  toastT = setTimeout(() => e.classList.add('hide'), ms);
}
$('#toast').onclick = () => {
  clearTimeout(toastT);
  $('#toast').classList.add('hide');
};
/* ===== 去背主流程：目前影格 → 去背遮罩 → 畫面（proc0 / getRes / draw）與結果快取 ===== */
const hex = (a) => '#' + a.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const opts = () => ({
  keys: S.keys,
  mode: $('#cmode').value,
  tol: +$('#tol').value,
  hw: +$('#hw').value,
  sm: +$('#sm').value,
  sp: +$('#sp').value,
  contig: $('#contig').checked,
  erode: +$('#er').value,
  feather: +$('#fe').value,
  soft: $('#soft').checked,
  at: +$('#at').value,
  edge: +$('#eg').value,
});
const lineOpts = () => ({ line: S.line, walls: S.walls, gap: +$('#lg').value, lt: +$('#lt').value });
function proc0(i, rc, out) {
  const { w, h } = S,
    sd = S.fr[i].d.data,
    o = out || new ImageData(w, h),
    d = o.data;
  const P = cutParams();
  if (!P.cuton) {
    if (!out) d.set(sd);
    return o;
  }
  const LM = P.cmode === 'line';
  if (LM) {
    if (!S.line) detectLine();
    S.PR[i] = null;
    if (!S.A[i]) S.A[i] = lineCut(sd, w, h, lineOpts());
  }
  const have = !!S.A[i];
  const FB = P.cmode === 'flat' ? (S.FB || (S.FB = []))[i] || (have ? null : (S.FB[i] = flatMask(sd, w, h, P))) : null;
  const ns = P.ns,
    SM = !have && ns > 0 ? S.SMc[i] || (S.SMc[i] = smoothRGB(sd, w, h, ns)) : null;
  const OB =
    P.contig && P.cmode === 'rgb'
      ? (S.OB || (S.OB = []))[i] || (have ? null : (S.OB[i] = outerBG(SM || sd, w, h, P.keys, P.tol)))
      : null;
  const PR = !LM && P.prot ? S.PR[i] || (have ? null : (S.PR[i] = subj(SM || sd, w, h, FB || OB, P))) : null;
  const A = S.A[i] || (S.A[i] = cutAlpha(sd, w, h, { ...opts(), PR, FB, SM, OB })),
    R = A.rgb,
    ov = S.ov[i],
    hd = P.hard,
    BD = A.band;
  let A2 = null;
  const [x0, y0, x1, y1] = rc || [0, 0, w - 1, h - 1];
  for (let y = y0; y <= y1; y++)
    for (let p = y * w + x0, pe = y * w + x1; p <= pe; p++) {
      const k = p * 4,
        m = ov ? ov[p] : 0;
      const kept = PR && PR[p] && !(BD && BD[p]) && !(OB && OB[p]);
      if (m === 2 || (kept && !m)) {
        d[k] = sd[k];
        d[k + 1] = sd[k + 1];
        d[k + 2] = sd[k + 2];
        d[k + 3] = sd[k + 3];
        continue;
      }
      let Ar = A,
        Rr = R;
      if (m === 3) {
        A2 = A2 || S.A2[i] || (S.A2[i] = cutAlpha(sd, w, h, { ...opts(), contig: false, PR, FB, SM }));
        Ar = A2;
        Rr = A2.rgb;
      }
      let a = m === 1 ? 0 : Ar[p];
      if (m >= 10) {
        const f = (m - 10) / 245,
          sa = sd[k + 3];
        a = kept ? sa : A[p];
        if (kept) Rr = null;
        const lim = Math.round(f * sa);
        if (lim < a) {
          a = lim;
          const F = (S.col && S.col[i] && S.col[i].get(p)) || S.line;
          d[k] = F[0];
          d[k + 1] = F[1];
          d[k + 2] = F[2];
          if (hd) a = a < 128 ? 0 : 255;
          d[k + 3] = a;
          continue;
        }
      }
      if (hd) a = a < 128 ? 0 : 255;
      if (Rr && a) {
        d[k] = Rr[p * 3];
        d[k + 1] = Rr[p * 3 + 1];
        d[k + 2] = Rr[p * 3 + 2];
      } else {
        d[k] = sd[k];
        d[k + 1] = sd[k + 1];
        d[k + 2] = sd[k + 2];
      }
      d[k + 3] = a;
    }
  return o;
}
/* ===== 背景運算：去背重計算丟到 Worker 池（多影格平行）、結果零拷貝回傳、依「相依階段」重用中間結果 ===== */
const BG = {
  ws: [],
  url: null,
  gen: 0,
  off: !window.Worker,
  fl: new Set(),
  n: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)),
};
/* ===== 去背設定：單一來源 =====
   CUT_IDS＝所有會影響去背結果的控制項。Worker 參數（cutParams）、還原／重做的狀態快照（HIDS）、快取簽章（sigs）都由這份清單產生；
   新增去背參數時，只要在這裡加一個 id、在 CUT_NUM／CUT_BOOL 分類，就會同步進 Worker 與自動暫存。
   ⚠ 順序不可隨意更動：HIDS 的順序會出現在已存進瀏覽器的自動暫存資料中。 */
const CUT_IDS = [
  'cuton',
  'cmode',
  'tol',
  'hw',
  'sm',
  'gt',
  'at',
  'er',
  'fe',
  'ns',
  'eg',
  'sp',
  'pgap',
  'soft',
  'contig',
  'prot',
  'hard',
  'lg',
  'lt',
];
const CUT_BOOL = new Set(['cuton', 'soft', 'contig', 'prot', 'hard']),
  CUT_STR = new Set(['cmode']);
/* 把控制項讀成一個普通物件（數字就是數字、勾選就是布林）；Worker 與主執行緒共用，演算法不再直接讀 DOM */
function cutParams() {
  const P = { keys: S.keys, seeds: S.seeds || [] };
  for (const k of CUT_IDS) {
    const e = $('#' + k);
    P[k] = CUT_BOOL.has(k) ? e.checked : CUT_STR.has(k) ? e.value : +e.value;
  }
  return P;
}
function paintYield() {
  return new Promise((r) => {
    let d = 0;
    const f = () => {
      if (!d) {
        d = 1;
        r();
      }
    };
    requestAnimationFrame(() => setTimeout(f, 0));
    setTimeout(f, 120);
  });
}
/* 縮圖給「智慧取樣」用：只需要顏色統計，不必在原尺寸上跑 */
function smallPx(id, M) {
  const w = id.width,
    h = id.height,
    k = Math.min(1, M / Math.max(w, h));
  if (k >= 1) return { d: id.data, w, h };
  const W = Math.max(1, Math.round(w * k)),
    H = Math.max(1, Math.round(h * k)),
    a = document.createElement('canvas');
  a.width = w;
  a.height = h;
  a.getContext('2d').putImageData(id, 0, 0);
  const b = document.createElement('canvas');
  b.width = W;
  b.height = H;
  const x = b.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(a, 0, 0, W, H);
  return { d: x.getImageData(0, 0, W, H).data, w: W, h: H };
}
function workerMain() {
  onmessage = (e) => {
    const m = e.data,
      P = m.P,
      { w, h } = m,
      sd = m.px,
      out = { i: m.i, gen: m.gen, sig: m.sig },
      tr = [],
      add = (k, v) => {
        out[k] = v || null;
        if (v && !tr.includes(v.buffer)) tr.push(v.buffer);
      };
    if (P.cmode === 'line') {
      const A = lineCut(sd, w, h, m.lo);
      add('A', A);
      add('rgb', A.rgb);
      postMessage(out, tr);
      return;
    }
    const FB = P.cmode === 'flat' ? m.FB || flatMask(sd, w, h, P) : null,
      ns = P.ns,
      SM = ns > 0 ? smoothRGB(sd, w, h, ns) : null,
      OB = P.contig && P.cmode === 'rgb' ? m.OB || outerBG(SM || sd, w, h, P.keys, P.tol) : null,
      PR = P.prot ? m.PR || subj(SM || sd, w, h, FB || OB, P) : null,
      A = cutAlpha(sd, w, h, { ...m.o, PR, FB, SM, OB });
    if (!m.FB) add('FB', FB);
    if (!m.OB) add('OB', OB);
    if (!m.PR) add('PR', PR);
    add('A', A);
    add('rgb', A.rgb);
    add('band', A.band || null);
    postMessage(out, tr);
  };
}
function bgStop() {
  BG.gen++;
  BG.ws = BG.ws.filter((w) => {
    if (w.job >= 0) {
      w.terminate();
      return false;
    }
    return true;
  });
  BG.fl.clear();
}
function bgDead(e) {
  console.warn((e && e.message) || e);
  BG.off = true;
  BG.ws.forEach((x) => x.terminate());
  BG.ws = [];
  BG.fl.clear();
  draw();
}
function bgMk() {
  if (!BG.url) {
    const fns = [r2h, sep, dilM, erodeM, dilDisk, smoothRGB, outerBG, flatMask, subj, cutAlpha, lineCut]
      .map(String)
      .join('\n');
    BG.url = URL.createObjectURL(
      new Blob(['const cl=' + String(cl) + ',T=[0,0,0];\n' + fns + '\n(' + String(workerMain) + ')()'], {
        type: 'text/javascript',
      })
    );
  }
  const w = new Worker(BG.url);
  w.job = -1;
  w.onmessage = (e) => {
    const m = e.data;
    w.job = -1;
    BG.fl.delete(m.i);
    if (m.gen === BG.gen && m.sig === S.sgFull) {
      const k = m.i;
      m.A.rgb = m.rgb;
      if (m.band) m.A.band = m.band;
      if (m.FB) (S.FB || (S.FB = []))[k] = m.FB;
      if (m.OB) (S.OB || (S.OB = []))[k] = m.OB;
      if (m.PR) S.PR[k] = m.PR;
      S.A[k] = m.A;
    }
    bgPump();
    draw();
  };
  w.onerror = bgDead;
  BG.ws.push(w);
  return w;
}
/* 把還沒算好的影格派給閒置的 worker（目前顯示的那格優先）；已算好的階段結果一併送去，不重算 */
function bgPump() {
  if (BG.off || S.pend || !S.fr.length || !$('#cuton').checked) return;
  try {
    let P = null;
    for (const i of [S.cur, ...S.fr.keys()]) {
      if (S.A[i] || BG.fl.has(i)) continue;
      let w = BG.ws.find((x) => x.job < 0);
      if (!w) {
        if (BG.ws.length >= BG.n) return;
        w = bgMk();
      }
      if (!P) P = cutParams();
      w.job = i;
      BG.fl.add(i);
      w.postMessage({
        i,
        gen: BG.gen,
        sig: S.sgFull,
        P,
        w: S.w,
        h: S.h,
        px: S.fr[i].d.data,
        o: opts(),
        lo: lineOpts(),
        FB: (S.FB && S.FB[i]) || null,
        OB: (S.OB && S.OB[i]) || null,
        PR: (S.PR && S.PR[i]) || null,
      });
    }
  } catch (e) {
    bgDead(e);
  }
}
const ready = (i) => BG.off || !$('#cuton').checked || !!S.A[i];
function busyUI() {
  const N = S.fr.length,
    b = $('#busy');
  if (S.loading) {
    b.classList.remove('hide');
    $('#bt').textContent = S.loading;
    $('#bbar').style.width = '0';
    stage.classList.remove('stale');
    return;
  }
  if (!N) {
    b.classList.add('hide');
    return;
  }
  const cu = $('#cuton').checked;
  let left = 0;
  if (cu && !BG.off) for (let i = 0; i < N; i++) if (!S.A[i]) left++;
  const on = left > 0 || !!S.pend;
  b.classList.toggle('hide', !on);
  stage.classList.toggle('stale', !!S.pend || (cu && !BG.off && !S.A[S.cur]));
  $('#bt').textContent = N > 1 && left ? '計算中… ' + (N - left) + ' / ' + N + ' 影格' : '計算中…';
  $('#bbar').style.width = on && N > 1 ? ((N - left) / N) * 100 + '%' : '0';
}
/* 畫面要顯示的圖：沒算好的影格先停在上一張算好的畫面（並變暗＋轉圈提示） */
function shown(i) {
  if (!ready(i)) {
    bgPump();
    busyUI();
    if (S.last) return S.last.c;
    const c = S.raw || (S.raw = document.createElement('canvas'));
    c.width = S.w;
    c.height = S.h;
    c.getContext('2d').putImageData(S.fr[i].d, 0, 0);
    return c;
  }
  const c = getRes(i);
  if (!S.fast) S.last = { c };
  bgPump();
  busyUI();
  return c;
}
function p0(i) {
  return S.P0[i] || (S.P0[i] = proc0(i));
}
function proc(i) {
  const o = p0(i),
    n = new ImageData(new Uint8ClampedArray(o.data), o.width, o.height);
  adj(n.data);
  return n;
}
function fastRes(i) {
  let F = S.F[i];
  if (!F) {
    const a = document.createElement('canvas');
    a.width = S.w;
    a.height = S.h;
    a.getContext('2d').putImageData(p0(i), 0, 0);
    const k = Math.min(1, 520 / Math.max(S.w, S.h)),
      W = Math.max(1, Math.round(S.w * k)),
      H = Math.max(1, Math.round(S.h * k)),
      b = document.createElement('canvas');
    b.width = W;
    b.height = H;
    const x = b.getContext('2d');
    x.drawImage(a, 0, 0, W, H);
    F = S.F[i] = x.getImageData(0, 0, W, H);
  }
  const n = new ImageData(new Uint8ClampedArray(F.data), F.width, F.height);
  adj(n.data);
  const c = S.fc || (S.fc = document.createElement('canvas'));
  c.width = F.width;
  c.height = F.height;
  c.getContext('2d').putImageData(n, 0, 0);
  return c;
}
function getRes(i) {
  if (S.fast) return fastRes(i);
  if (!S.cache[i]) {
    const c = document.createElement('canvas');
    c.width = S.w;
    c.height = S.h;
    c.getContext('2d').putImageData(proc(i), 0, 0);
    S.cache[i] = c;
  }
  return S.cache[i];
}
const sc = () => {
  const r = stage.getBoundingClientRect();
  return Math.min(r.width / S.w, r.height / S.h) * S.z;
};
function center() {
  const r = stage.getBoundingClientRect(),
    s = sc();
  S.ox = (r.width - S.w * s) / 2;
  S.oy = (r.height - S.h * s) / 2;
}
/* 形狀路徑：kind = 'rect' | 'ell' | 'heart'（舊程式傳 0／1 也相容）。只加路徑，不呼叫 beginPath。 */
function heartPath(c, x, y, w, h) {
  const P = (u, v) => [x + w * u, y + h * v];
  c.moveTo(...P(0.5, 1));
  c.bezierCurveTo(...P(0.15, 0.72), ...P(0, 0.5), ...P(0, 0.3));
  c.bezierCurveTo(...P(0, 0.12), ...P(0.13, 0), ...P(0.27, 0));
  c.bezierCurveTo(...P(0.38, 0), ...P(0.46, 0.06), ...P(0.5, 0.18));
  c.bezierCurveTo(...P(0.54, 0.06), ...P(0.62, 0), ...P(0.73, 0));
  c.bezierCurveTo(...P(0.87, 0), ...P(1, 0.12), ...P(1, 0.3));
  c.bezierCurveTo(...P(1, 0.5), ...P(0.85, 0.72), ...P(0.5, 1));
  c.closePath();
}
function shapePath(c, x, y, w, h, kind) {
  if (kind === 'heart') heartPath(c, x, y, w, h);
  else if (kind === 'ell' || kind === 1 || kind === true) {
    c.moveTo(x + w, y + h / 2);
    c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    c.closePath();
  } else c.rect(x, y, w, h);
}
function shape(c, x, y, w, h, kind) {
  c.beginPath();
  shapePath(c, x, y, w, h, kind);
}
/* 反選是否生效：自由形狀用「反選」操作（可和新增／刪除混用），其他形狀用單一開關 */
/* 自由與魔棒共用同一份選區（S.cropPolys）：可以混著新增／刪除／反選 */
function isFreeKind(k) {
  return k === 'free' || k === 'wand';
}
/* ---- 魔棒：點一下去背結果上的區塊，取得與它相連的最大範圍 ----
   選區遮罩存在 WANDM（以編號索引），S.cropPolys 裡只放 { add, wand: 編號, T }，
   所以撤銷／重做、翻轉、框的移動縮放都和手繪的自由選區一樣能用。
   T = [縮放x, 縮放y, 位移x, 位移y]：遮罩圖片座標 → 目前選區座標。 */
const WANDM = new Map();
let wandSeq = 0;
function addWandMask(m) {
  WANDM.set(++wandSeq, m);
  return wandSeq;
}
function buildWandMask(img, px, py, snapR) {
  const W = img.width, H = img.height, a = img.data, TH = 16;
  const op = (x, y) => a[(y * W + x) * 4 + 3] >= TH;
  let sx = Math.min(W - 1, Math.max(0, Math.floor(px))), sy = Math.min(H - 1, Math.max(0, Math.floor(py)));
  /* 點到有圖就只選有圖的相連區塊；點到透明就只選透明的相連區塊 */
  const solid = op(sx, sy);
  const vis = new Uint8Array(W * H), q = new Int32Array(W * H);
  let qh = 0, qt = 0, x0 = sx, x1 = sx, y0 = sy, y1 = sy;
  vis[sy * W + sx] = 1;
  q[qt++] = sy * W + sx;
  while (qh < qt) {
    const i = q[qh++], x = i % W, y = (i - x) / W;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= W || (!dx && !dy)) continue;
        const j = yy * W + xx;
        /* 透明區只走上下左右，避免從斜向的細線縫隙漏過去 */
        if (vis[j] || (a[j * 4 + 3] >= TH) !== solid || (!solid && dx && dy)) continue;
        vis[j] = 1;
        q[qt++] = j;
      }
    }
  }
  /* 往外擴 2 像素，保住邊緣的羽化／半透明；再遠的小雜點不會被包進來 */
  /* 透明區塊不外擴，才不會吃到物件 */
  const D = solid ? 2 : 0, tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = y0; y <= y1; y++)
    for (let x = Math.max(0, x0 - D); x <= Math.min(W - 1, x1 + D); x++) {
      let on = 0;
      for (let k = -D; k <= D && !on; k++) { const xx = x + k; if (xx >= 0 && xx < W && vis[y * W + xx]) on = 1; }
      tmp[y * W + x] = on;
    }
  for (let y = Math.max(0, y0 - D); y <= Math.min(H - 1, y1 + D); y++)
    for (let x = Math.max(0, x0 - D); x <= Math.min(W - 1, x1 + D); x++) {
      let on = 0;
      for (let k = -D; k <= D && !on; k++) { const yy = y + k; if (yy >= 0 && yy < H && tmp[yy * W + x]) on = 1; }
      out[y * W + x] = on;
    }
  const cv2 = document.createElement('canvas');
  cv2.width = W;
  cv2.height = H;
  const g = cv2.getContext('2d'), id = g.createImageData(W, H), d = id.data;
  for (let i = 0; i < W * H; i++) if (out[i]) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
  return { canvas: cv2, bbox: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}
function flipWandMask(m, fx, fy) {
  const c = document.createElement('canvas');
  c.width = m.canvas.width;
  c.height = m.canvas.height;
  const g = c.getContext('2d');
  g.translate(fx ? c.width : 0, fy ? c.height : 0);
  g.scale(fx ? -1 : 1, fy ? -1 : 1);
  g.drawImage(m.canvas, 0, 0);
  const b = m.bbox, W = c.width, H = c.height;
  return { canvas: c, bbox: { x: fx ? W - (b.x + b.w) : b.x, y: fy ? H - (b.y + b.h) : b.y, w: b.w, h: b.h } };
}
/* 把圓形／愛心（或不是整張的矩形）轉成可編輯的自由選區，之後就能用自由／魔棒繼續新增、刪除 */
function shapePoints(c, kind) {
  const pts = [];
  if (kind === 'ell') {
    const N = 120;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      pts.push([c.x + c.w / 2 + (Math.cos(t) * c.w) / 2, c.y + c.h / 2 + (Math.sin(t) * c.h) / 2]);
    }
  } else if (kind === 'heart') {
    const P = (u, v) => [c.x + c.w * u, c.y + c.h * v];
    const segs = [
      [[0.5, 1], [0.15, 0.72], [0, 0.5], [0, 0.3]],
      [[0, 0.3], [0, 0.12], [0.13, 0], [0.27, 0]],
      [[0.27, 0], [0.38, 0], [0.46, 0.06], [0.5, 0.18]],
      [[0.5, 0.18], [0.54, 0.06], [0.62, 0], [0.73, 0]],
      [[0.73, 0], [0.87, 0], [1, 0.12], [1, 0.3]],
      [[1, 0.3], [1, 0.5], [0.85, 0.72], [0.5, 1]],
    ];
    for (const [a, b, d, e] of segs)
      for (let i = 0; i < 16; i++) {
        const t = i / 16, m = 1 - t;
        pts.push(P(m * m * m * a[0] + 3 * m * m * t * b[0] + 3 * m * t * t * d[0] + t * t * t * e[0], m * m * m * a[1] + 3 * m * m * t * b[1] + 3 * m * t * t * d[1] + t * t * t * e[1]));
      }
  } else pts.push([c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]);
  return pts;
}
function cropInverted() {
  if (isFreeKind($('#cs').value)) return (S.cropPolys || []).reduce((n, o) => n + (o.invert ? 1 : 0), 0) % 2 === 1;
  return !!S.cropInv;
}
/* 自由形狀的點以「畫圈當下的框 (S.freeRef)」為基準儲存；框被移動／縮放／用框內圖片調整時，
   所有點依 S.freeRef → S.crop 的對應關係一起跟著走，所以功能和矩形框完全一致。 */
function hasRealPoly() {
  return (S.cropPolys || []).some((o) => o.wand || (o.points && o.points.length >= 3));
}
function freeOps() {
  const ops = S.cropPolys || [],
    c = S.crop,
    r = S.freeRef;
  let out = ops;
  if (r && r.w > 0 && r.h > 0 && (r.x !== c.x || r.y !== c.y || r.w !== c.w || r.h !== c.h)) {
    const fx = c.w / r.w,
      fy = c.h / r.h;
    out = ops.map((o) => {
      if (o.points) return { add: o.add, points: o.points.map((q) => [c.x + (q[0] - r.x) * fx, c.y + (q[1] - r.y) * fy]) };
      if (o.wand) {
        const T = o.T || [1, 1, 0, 0];
        return { add: o.add, wand: o.wand, T: [T[0] * fx, T[1] * fy, c.x + (T[2] - r.x) * fx, c.y + (T[3] - r.y) * fy] };
      }
      return o;
    });
  }
  /* 還沒圈過任何形狀時，選區就是目前的框本身 */
  if (!out.some((o) => o.wand || (o.points && o.points.length >= 3)))
    out = [{ add: true, points: [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]] }, ...out];
  return out;
}
/* 把目前的對應關係固定下來（之後再新增／刪除／反選前呼叫） */
function bakeFree() {
  const real = hasRealPoly();
  S.cropPolys = real ? freeOps().map((o) => (o.points ? { add: o.add, points: o.points } : o)) : (S.cropPolys || []).filter((o) => !o.points);
  S.freeRef = { x: S.crop.x, y: S.crop.y, w: S.crop.w, h: S.crop.h };
}
function freeBBox(ops) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of ops) {
    if (o.wand && o.add) {
      const m = WANDM.get(o.wand), T = o.T || [1, 1, 0, 0];
      if (!m) continue;
      const b = m.bbox;
      x0 = Math.min(x0, b.x * T[0] + T[2]); y0 = Math.min(y0, b.y * T[1] + T[3]);
      x1 = Math.max(x1, (b.x + b.w) * T[0] + T[2]); y1 = Math.max(y1, (b.y + b.h) * T[1] + T[3]);
      continue;
    }
    if (!o.points || !o.add) continue;
    for (const q of o.points) {
      x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]);
      x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
    }
  }
  if (!isFinite(x0)) return null;
  /* 有扣除過選區時，框要縮到實際剩下的範圍 */
  if (ops.some((o) => o.add === false) && !ops.some((o) => o.invert)) {
    const W = Math.max(1, Math.ceil(x1 - x0)), H = Math.max(1, Math.ceil(y1 - y0)),
      cvs = document.createElement('canvas');
    cvs.width = W;
    cvs.height = H;
    const g = cvs.getContext('2d', { willReadFrequently: true });
    paintCropSelectionMask(g, 1, 1, -x0, -y0, ops);
    const d = g.getImageData(0, 0, W, H).data;
    let a = W, b = H, e = -1, f = -1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (d[(y * W + x) * 4 + 3] > 8) {
          if (x < a) a = x; if (x > e) e = x; if (y < b) b = y; if (y > f) f = y;
        }
    if (e >= 0) { x1 = x0 + e + 1; y1 = y0 + f + 1; x0 += a; y0 += b; }
  }
  const k = S.k || 1;
  return { x: x0, y: y0, w: Math.max(1 / k, x1 - x0), h: Math.max(1 / k, y1 - y0) };
}
/* 將自由選取操作依序合成為單一遮罩；重疊區域自然合併，反選也能作為後續新增／刪除的基礎。 */
function paintCropSelectionMask(g, sx = 1, sy = sx, ox = 0, oy = 0, list = freeOps()) {
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  for (const op of list) {
    if (op.invert) {
      const inv = document.createElement('canvas');
      inv.width = g.canvas.width;
      inv.height = g.canvas.height;
      const ig = inv.getContext('2d');
      ig.fillStyle = '#fff';
      ig.fillRect(ox, oy, S.w * sx, S.h * sy);
      ig.globalCompositeOperation = 'destination-out';
      ig.drawImage(g.canvas, 0, 0);
      g.clearRect(0, 0, g.canvas.width, g.canvas.height);
      g.globalCompositeOperation = 'source-over';
      g.drawImage(inv, 0, 0);
      continue;
    }
    if (op.wand) {
      const m = WANDM.get(op.wand), T = op.T || [1, 1, 0, 0];
      if (!m) continue;
      g.globalCompositeOperation = op.add ? 'source-over' : 'destination-out';
      g.drawImage(m.canvas, ox + T[2] * sx, oy + T[3] * sy, S.w * T[0] * sx, S.h * T[1] * sy);
      continue;
    }
    if (!op.points || op.points.length < 3) continue;
    g.globalCompositeOperation = op.add ? 'source-over' : 'destination-out';
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(ox + op.points[0][0] * sx, oy + op.points[0][1] * sy);
    for (let i = 1; i < op.points.length; i++) g.lineTo(ox + op.points[i][0] * sx, oy + op.points[i][1] * sy);
    g.closePath();
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}
/* 螢幕座標 (sx,sy) 這一點是否落在目前的自由選區內（每次即時合成，不依賴上一張畫面） */
function inFreeSelection(sx, sy) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true }),
    s = sc();
  paintCropSelectionMask(g, s, s, S.ox - Math.floor(sx), S.oy - Math.floor(sy));
  return g.getImageData(0, 0, 1, 1).data[3] > 8;
}
function draw() {
  if (!S.fr.length) return;
  const r = stage.getBoundingClientRect(),
    d = devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) {
    cv.width = Math.round(r.width * d);
    cv.height = Math.round(r.height * d);
  }
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, r.width, r.height);
  const s = sc();
  ctx.imageSmoothingEnabled = s < 3;
  ctx.drawImage(shown(S.cur), S.ox, S.oy, S.w * s, S.h * s);
  const c = S.crop,
    kind = $('#cs').value,
    m = $('#cm').value,
    freeCrop = isFreeKind(kind),
    inv = !freeCrop && !!S.cropInv,
    /* 被壓暗（＝會被去掉）的是形狀外面，還是形狀裡面 */
    dimOutside = (m !== 'hole') !== inv;
  if (freeCrop) {
    // 先將所有新增／刪除／反選操作合成單一選區，再把會被去掉的那一邊壓暗；重疊區不會留下交叉虛線。
    const ov = cropOverlay;
    const ow = Math.max(1, Math.ceil(r.width)), oh = Math.max(1, Math.ceil(r.height));
    if (ov.width !== ow || ov.height !== oh) { ov.width = ow; ov.height = oh; }
    if (cropSelection.width !== ow || cropSelection.height !== oh) { cropSelection.width = ow; cropSelection.height = oh; }
    const og = ov.getContext('2d');
    const sg = cropSelection.getContext('2d');
    og.clearRect(0, 0, ow, oh);
    paintCropSelectionMask(sg, s, s, S.ox, S.oy);
    if (dimOutside) {
      og.fillStyle = 'rgba(0,0,0,.48)';
      og.fillRect(S.ox, S.oy, S.w * s, S.h * s);
      og.globalCompositeOperation = 'destination-out';
      og.drawImage(cropSelection, 0, 0);
    } else {
      og.drawImage(cropSelection, 0, 0);
      og.globalCompositeOperation = 'source-in';
      og.fillStyle = 'rgba(0,0,0,.48)';
      og.fillRect(0, 0, ow, oh);
    }
    og.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.beginPath();
    ctx.rect(S.ox, S.oy, S.w * s, S.h * s);
    ctx.clip();
    ctx.drawImage(ov, 0, 0, r.width, r.height);
    ctx.restore();
  }
  if (freeCrop && S.lasso && S.lasso.points && S.lasso.points.length) {
    const pts = S.lasso.points;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(S.ox + pts[0].x * s, S.oy + pts[0].y * s);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(S.ox + pts[i].x * s, S.oy + pts[i].y * s);
    if (pts.length > 2) {
      ctx.closePath();
      ctx.fillStyle = S.lasso.mode === 'del' ? 'rgba(239,68,68,.18)' : 'rgba(34,197,94,.18)';
      ctx.fill();
    }
    ctx.strokeStyle = S.lasso.mode === 'del' ? '#ef4444' : '#22c55e';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
  }
  if (S.tool === 'wall' && S.wl) {
    ctx.strokeStyle = '#0c8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of S.wl) {
      ctx.moveTo(S.ox + a.x * s, S.oy + a.y * s);
      ctx.lineTo(S.ox + b.x * s + 0.1, S.oy + b.y * s);
    }
    ctx.stroke();
  }
  if (S.tool === 'crop' || S.tool === 'img' || m !== 'in' || !isFull() || inv) {
    const X = S.ox + c.x * s,
      Y = S.oy + c.y * s,
      W = c.w * s,
      H = c.h * s;
    if (!freeCrop) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(S.ox, S.oy, S.w * s, S.h * s);
      ctx.clip();
      ctx.fillStyle = 'rgba(0,0,0,.5)';
      ctx.beginPath();
      if (dimOutside) ctx.rect(S.ox, S.oy, S.w * s, S.h * s);
      shapePath(ctx, X, Y, W, H, kind);
      ctx.fill('evenodd');
      ctx.restore();
    }
    ctx.strokeStyle = '#2f6bff';
    ctx.lineWidth = 2;
    if (kind === 'ell' || kind === 'heart') {
      shape(ctx, X, Y, W, H, kind);
      ctx.stroke();
      ctx.setLineDash([5, 4]);
    }
    if (freeCrop) ctx.setLineDash([5, 4]);
    shape(ctx, X, Y, W, H, 'rect');
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff';
    if (S.tool === 'crop')
      [0, 0.5, 1].forEach((u) =>
        [0, 0.5, 1].forEach((v) => {
          if (u === 0.5 && v === 0.5) return;
          ctx.fillRect(X + W * u - 5, Y + H * v - 5, 10, 10);
          ctx.strokeRect(X + W * u - 5, Y + H * v - 5, 10, 10);
        })
      );
  }
  if ((S.tool === 'erase' || S.tool === 'restore') && S.mx > -1e3) {
    ctx.beginPath();
    ctx.arc(S.mx, S.my, +$('#br').value / 2, 0, 7);
    ctx.strokeStyle = S.tool === 'erase' ? '#f55' : '#3c6';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
/* 結果快取：以「所有會影響去背的設定」為鍵，切回去直接取用；階段快取：只改邊緣參數時重用 OB／PR／FB */
const SIG_IDS = CUT_IDS.filter((i) => i !== 'cuton' && i !== 'hard');
const LRU = new Map(),
  LBUD = 320e6,
  sg = (...a) => JSON.stringify(a);
function sigs() {
  const v = (i) => {
      const e = $('#' + i);
      return e.type === 'checkbox' ? e.checked : e.value;
    },
    m = v('cmode'),
    ob = sg(v('ns'), S.keys, v('tol')),
    fb = sg(S.seeds, v('gt')),
    pr = sg(m, v('contig'), v('prot'), v('pgap'), v('ns'), S.keys, v('tol'), m === 'flat' ? fb : 0),
    full = sg(
      SIG_IDS.map(v),
      S.keys,
      m === 'flat' ? S.seeds : 0,
      m === 'line' ? [S.line, S.wv || 0, (S.wl || []).length] : 0
    );
  return { ob, fb, pr, full };
}
function lruPut(k, e) {
  LRU.delete(k);
  LRU.set(k, e);
  const bytes = () => {
    const seen = new Set();
    let t = 0;
    for (const x of LRU.values())
      for (const a of [x.A, x.OB, x.PR, x.FB])
        for (const r of a || []) {
          if (!r) continue;
          for (const q of [r, r.rgb, r.band])
            if (q && !seen.has(q.buffer)) {
              seen.add(q.buffer);
              t += q.byteLength;
            }
        }
    return t;
  };
  while (LRU.size > 1 && bytes() > LBUD) LRU.delete(LRU.keys().next().value);
}
function swapMatte() {
  const g = sigs();
  if (S.sgFull === g.full) return;
  if (S.sgFull != null && S.A.some(Boolean))
    lruPut(S.sgFull, { A: S.A, OB: S.OB, PR: S.PR, FB: S.FB, sg: { ob: S.sgOB, fb: S.sgFB, pr: S.sgPR } });
  const e = LRU.get(g.full);
  if (e) {
    LRU.delete(g.full);
    LRU.set(g.full, e);
    S.A = e.A;
    S.OB = e.OB;
    S.PR = e.PR;
    S.FB = e.FB;
    S.sgOB = e.sg.ob;
    S.sgFB = e.sg.fb;
    S.sgPR = e.sg.pr;
  } else {
    S.A = [];
    if (S.sgOB !== g.ob) {
      S.OB = [];
      S.sgOB = g.ob;
    }
    if (S.sgFB !== g.fb) {
      S.FB = [];
      S.sgFB = g.fb;
    }
    if (S.sgPR !== g.pr) {
      S.PR = [];
      S.sgPR = g.pr;
    }
  }
  S.sgFull = g.full;
}
function refresh(full) {
  if (full) {
    clearTimeout(tmr);
    bgStop();
    S.pend = 0;
    swapMatte();
    S.P0 = [];
    S.F = [];
    S.cache = [];
    S.SMc = [];
    S.A2 = [];
  }
  draw();
}
let tmr, tm2;
const soon = () => {
  labels();
  if (S.fr.length) {
    S.pend = 1;
    busyUI();
  }
  clearTimeout(tmr);
  tmr = setTimeout(() => refresh(1), 200);
};
/* 只影響「顯示」不影響去背遮罩的選項（硬邊、啟用去背）：不重算遮罩 */
const lite = () => {
  labels();
  clearTimeout(tm2);
  tm2 = setTimeout(() => {
    S.P0 = [];
    S.F = [];
    S.cache = [];
    draw();
  }, 50);
};
function labels() {
  $$('label.r').forEach((l) => {
    const i = l.querySelector('input');
    l.querySelector('b').textContent = i.value + (i.dataset.u ?? ' px');
  });
  $('#chips').innerHTML = S.keys
    .map((k, i) => '<span class="chip" data-i="' + i + '" title="點一下移除" style="background:' + hex(k) + '"></span>')
    .join('');
  $('#kc').value = hex(S.keys[S.keys.length - 1]);
}
const modeUI = () => {
  const m = $('#cmode').value,
    h = m === 'hue';
  $$('.hu').forEach((e) => e.classList.toggle('hide', !h));
  $$('.rg').forEach((e) => e.classList.toggle('hide', h || m === 'line'));
  $$('.fl').forEach((e) => e.classList.toggle('hide', m !== 'flat'));
  $$('.la').forEach((e) => e.classList.toggle('hide', m !== 'line'));
};
$('#chips').onclick = (e) => {
  const i = e.target.dataset.i;
  if (i !== undefined && S.keys.length > 1) {
    S.keys.splice(+i, 1);
    labels();
    refresh(1);
  }
};
