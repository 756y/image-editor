/*
 * 輸出與編碼：PNG／JPG／WebP／GIF／APNG 編碼器、輸出尺寸與檔案大小控制。
 * 依賴 editor-core.js、editor-tools.js，以及 editor-effects.js 的特效處理函式。
 */
const CT = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc = (u) => {
  let c = -1;
  for (let i = 0; i < u.length; i++) c = CT[(c ^ u[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const cat = (a) => {
  const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of a) {
    o.set(x, p);
    p += x.length;
  }
  return o;
};
const u32 = (...v) => {
  const o = new Uint8Array(v.length * 4),
    d = new DataView(o.buffer);
  v.forEach((x, i) => d.setUint32(i * 4, x));
  return o;
};
const u16 = (...v) => {
  const o = new Uint8Array(v.length * 2),
    d = new DataView(o.buffer);
  v.forEach((x, i) => d.setUint16(i * 2, x));
  return o;
};
const str = (s) => new TextEncoder().encode(s);
const pc = (t, d) => {
  const b = cat([str(t), d]);
  return cat([u32(d.length), b, u32(crc(b))]);
};
function pngChunks(u) {
  const o = [];
  let p = 8;
  const d = new DataView(u.buffer, u.byteOffset);
  while (p < u.length) {
    const n = d.getUint32(p),
      t = String.fromCharCode(...u.slice(p + 4, p + 8));
    o.push([t, u.slice(p + 8, p + 8 + n)]);
    p += 12 + n;
  }
  return o;
}
const blob = (c, t, q) => new Promise((r) => c.toBlob(r, t, q));
/* ===== 輸出加速：多執行緒（Worker）＋並行編碼。畫質、輸出內容與原本完全相同，只是同時做很多格 ===== */
/* 並行執行：同時最多 lim 個，結果依序回傳 */
async function par(n, lim, fn, pr) {
  const out = new Array(n);
  let next = 0,
    done = 0,
    fail = 0;
  await new Promise((res, rej) => {
    const go = () => {
      if (fail) return;
      if (done === n) return res();
      while (next < n && next - done < lim) {
        const i = next++;
        Promise.resolve()
          .then(() => fn(i))
          .then(
            (v) => {
              out[i] = v;
              done++;
              if (pr) pr(done);
              go();
            },
            (e) => {
              fail = 1;
              rej(e);
            }
          );
      }
    };
    if (!n) res();
    else go();
  });
  return out;
}
const XW = { ws: [], url: null, off: !window.Worker },
  XQ = [];
let XID = 0;
function xwMain() {
  let LAST = null;
  onmessage = (e) => {
    const m = e.data;
    try {
      if (m.t === 'fx') {
        if (m.px) LAST = m.px;
        const o = fxPix(LAST, m.W, m.H, m.c, m.ph, m.cy, m.nn);
        postMessage({ id: m.id, px: o.data }, [o.data.buffer]);
      } else if (m.t === 'gif') {
        const r = gifJob(m);
        postMessage({ id: m.id, r: r }, [r.buffer]);
      }
    } catch (err) {
      postMessage({ id: m.id, err: String((err && err.message) || err) });
    }
  };
}
function xwFail() {
  XW.off = true;
  const ps = [];
  for (const w of XW.ws) {
    for (const j of w.pend.values()) ps.push(j);
    w.terminate();
  }
  XW.ws = [];
  ps.push(...XQ.splice(0));
  for (const j of ps) j.rej(Error('worker'));
}
function xwGet() {
  if (XW.off) return false;
  try {
    if (!XW.url)
      XW.url = URL.createObjectURL(
        new Blob([[fxHue, fxPix, lzw2, gifJob].map(String).join('\n') + '\n(' + String(xwMain) + ')()'], {
          type: 'text/javascript',
        })
      );
    const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    while (XW.ws.length < n) {
      const w = new Worker(XW.url);
      w.busy = 0;
      w.src = null;
      w.pend = new Map();
      w.onmessage = (e) => {
        const m = e.data,
          j = w.pend.get(m.id);
        if (!j) return;
        w.pend.delete(m.id);
        w.busy--;
        m.err ? j.rej(Error(m.err)) : j.res(m);
        xwPump();
      };
      w.onerror = () => xwFail();
      XW.ws.push(w);
    }
    return true;
  } catch (e) {
    XW.off = true;
    return false;
  }
}
function xwPump() {
  while (XQ.length) {
    const w = XW.ws.filter((x) => x.busy < 2).sort((a, b) => a.busy - b.busy)[0];
    if (!w) return;
    const j = XQ.shift(),
      id = ++XID,
      need = j.key === undefined || w.src !== j.key;
    if (j.key !== undefined) w.src = j.key;
    const [m, tr] = j.mk(need);
    m.id = id;
    w.pend.set(id, j);
    w.busy++;
    w.postMessage(m, tr);
  }
}
/* mk(need)→[訊息,transfer 清單]；key＝來源影像代號（同一個 worker 已有就不再傳）；local()＝不能用 Worker 時在主執行緒做 */
async function xwCall(mk, key, local) {
  if (xwGet()) {
    try {
      return await new Promise((res, rej) => {
        XQ.push({ mk, key, res, rej });
        xwPump();
      });
    } catch (e) {
      if (!XW.off) throw e;
    }
  }
  return local();
}
/* ---- 以下三個函式會被複製進 Worker，必須是獨立的（不能用外面的變數） ---- */
function lzw2(px) {
  const n = px.length,
    o = new Uint8Array(Math.ceil(n * 1.6) + 64);
  let op = 0,
    nx = 258,
    bits = 9,
    cur = 0,
    nb = 0;
  const clr = 256,
    eoi = 257,
    hk = new Int32Array(16384),
    hv = new Int16Array(16384);
  const find = (k) => {
    let h = Math.imul(k + 1, -1640531535) >>> 18;
    while (hk[h]) {
      if (hk[h] === k + 1) return hv[h];
      h = (h + 1) & 16383;
    }
    return -1;
  };
  const put = (k, v) => {
    let h = Math.imul(k + 1, -1640531535) >>> 18;
    while (hk[h]) h = (h + 1) & 16383;
    hk[h] = k + 1;
    hv[h] = v;
  };
  const em = (c) => {
    cur |= c << nb;
    nb += bits;
    while (nb >= 8) {
      o[op++] = cur & 255;
      cur >>>= 8;
      nb -= 8;
    }
    if (c !== clr && nx >= 1 << bits && bits < 12) bits++;
  };
  em(clr);
  let p = px[0];
  for (let i = 1; i < n; i++) {
    const c = px[i],
      k = p * 256 + c,
      v = find(k);
    if (v >= 0) p = v;
    else {
      em(p);
      if (nx < 4096) put(k, nx++);
      else {
        em(clr);
        hk.fill(0);
        nx = 258;
        bits = 9;
      }
      p = c;
    }
  }
  em(p);
  em(eoi);
  if (nb) o[op++] = cur & 255;
  const nbk = Math.ceil(op / 255),
    z = new Uint8Array(op + nbk + 1);
  let q = 0;
  for (let i = 0; i < op; i += 255) {
    const l = Math.min(255, op - i);
    z[q++] = l;
    z.set(o.subarray(i, i + l), q);
    q += l;
  }
  z[q++] = 0;
  return z.subarray(0, q);
}
/* 一格 GIF：m.idx＝這一格的調色盤索引；delta 時只編碼「和上一格不同」的矩形範圍，沒變的像素用透明索引 255（視覺結果完全相同，檔案小很多） */
function gifJob(m) {
  const W = m.W,
    H = m.H,
    ix = m.idx,
    pv = m.prev;
  let x0 = 0,
    y0 = 0,
    w = W,
    h = H,
    sub = ix,
    dis = 2,
    tr = m.tr;
  if (m.delta) {
    dis = 1;
    tr = 1;
    if (pv) {
      let X0 = W,
        Y0 = H,
        X1 = -1,
        Y1 = -1;
      for (let y = 0; y < H; y++) {
        const b = y * W;
        for (let x = 0; x < W; x++)
          if (ix[b + x] !== pv[b + x]) {
            if (x < X0) X0 = x;
            if (x > X1) X1 = x;
            if (y < Y0) Y0 = y;
            if (y > Y1) Y1 = y;
          }
      }
      if (X1 < 0) {
        w = h = 1;
        sub = new Uint8Array([255]);
      } else {
        x0 = X0;
        y0 = Y0;
        w = X1 - X0 + 1;
        h = Y1 - Y0 + 1;
        sub = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) {
          const b = (y + y0) * W + x0,
            o = y * w;
          for (let x = 0; x < w; x++) sub[o + x] = ix[b + x] === pv[b + x] ? 255 : ix[b + x];
        }
      }
    }
  }
  const z = lzw2(sub),
    hd = new Uint8Array([
      0x21,
      0xf9,
      4,
      (dis << 2) | (tr ? 1 : 0),
      m.cs & 255,
      m.cs >> 8,
      255,
      0,
      0x2c,
      x0 & 255,
      x0 >> 8,
      y0 & 255,
      y0 >> 8,
      w & 255,
      w >> 8,
      h & 255,
      h >> 8,
      0,
      8,
    ]),
    o = new Uint8Array(hd.length + z.length);
  o.set(hd);
  o.set(z, hd.length);
  return o;
}
async function encAPNG(cs, ms, pr = () => {}, lp = 0) {
  const ch = await par(
    cs.length,
    8,
    async (i) => {
      const r = pngChunks(new Uint8Array(await (await blob(cs[i], 'image/png')).arrayBuffer()));
      await yld();
      return r;
    },
    (d) => pr((0.9 * d) / cs.length, '編碼 APNG ' + d + ' / ' + cs.length)
  );
  const W = cs[0].width,
    H = cs[0].height,
    o = [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      pc('IHDR', ch[0].find((x) => x[0] === 'IHDR')[1]),
      pc('acTL', u32(cs.length, lp)),
    ];
  let sq = 0;
  ch.forEach((cc, i) => {
    o.push(
      pc(
        'fcTL',
        cat([
          u32(sq++, W, H, 0, 0),
          u16(Math.min(65535, Math.max(1, Math.round(ms[i] * 10))), 10000),
          new Uint8Array([0, 0]),
        ])
      )
    );
    for (const [t, d] of cc) if (t === 'IDAT') o.push(i ? pc('fdAT', cat([u32(sq++), d])) : pc('IDAT', d));
  });
  o.push(pc('IEND', new Uint8Array(0)));
  return new Blob([cat(o)], { type: 'image/png' });
}
async function encWebpA(cs, ms, q, pr = () => {}, lp = 0) {
  const W = cs[0].width,
    H = cs[0].height,
    l3 = (v) => new Uint8Array([v & 255, (v >> 8) & 255, (v >> 16) & 255]);
  const fr = await par(
    cs.length,
    8,
    async (i) => {
      const b = await blob(cs[i], 'image/webp', q);
      if (b.type !== 'image/webp') throw Error('此瀏覽器不支援輸出 WebP，請改用 Chrome / Edge。');
      const u = new Uint8Array(await b.arrayBuffer()),
        d = new DataView(u.buffer),
        cc = [];
      let p = 12;
      while (p < u.length) {
        const t = String.fromCharCode(...u.slice(p, p + 4)),
          n = d.getUint32(p + 4, true);
        if (/^(ALPH|VP8 |VP8L)$/.test(t)) cc.push(u.slice(p, p + 8 + n + (n & 1)));
        p += 8 + n + (n & 1);
      }
      const pl = cat([l3(0), l3(0), l3(W - 1), l3(H - 1), l3(Math.round(ms[i])), new Uint8Array([3]), ...cc]);
      await yld();
      return cat([str('ANMF'), u32le(pl.length), pl]);
    },
    (d) => pr((0.95 * d) / cs.length, '編碼 WebP ' + d + ' / ' + cs.length)
  );
  const vx = cat([new Uint8Array([0x12, 0, 0, 0]), l3(W - 1), l3(H - 1)]),
    body = cat([
      str('WEBP'),
      str('VP8X'),
      u32le(10),
      vx,
      str('ANIM'),
      u32le(6),
      new Uint8Array([255, 255, 255, 0, lp & 255, lp >> 8]),
      ...fr,
    ]);
  return new Blob([cat([str('RIFF'), u32le(body.length), body])], { type: 'image/webp' });
}
const u32le = (v) => {
  const o = new Uint8Array(4);
  new DataView(o.buffer).setUint32(0, v, true);
  return o;
};
/* GIF 延遲單位是 1/100 秒，最短 2（=50fps）：影格間隔小於 20ms 時依時間軸重新取樣成 50fps，速度才不會變慢 */
function gifRs(cs, ms) {
  if (!ms.some((m) => m < 19)) return [cs, ms];
  const tot = ms.reduce((a, b) => a + b, 0),
    n = Math.max(1, Math.round(tot / 20)),
    o = [],
    om = [];
  let f = 0,
    acc = ms[0];
  for (let k = 0; k < n; k++) {
    const t = ((k + 0.5) * tot) / n;
    while (f < cs.length - 1 && acc <= t) {
      f++;
      acc += ms[f];
    }
    o.push(cs[f]);
    om.push(tot / n);
  }
  return [o, om];
}
/* GIF：全域調色盤（最多 255 色）→ 每格轉成索引 → 多個 Worker 同時壓縮（LZW）。
   不透明的動圖會只存「和上一格不同的矩形」，顏色結果和逐格全存完全一樣。 lp＝播放總次數（0＝無限） */
async function encGIF(cs, ms, pr = () => {}, lp = 0) {
  [cs, ms] = gifRs(cs, ms);
  const W = cs[0].width,
    H = cs[0].height,
    nf = cs.length,
    N = 32768,
    cn = new Uint32Array(N),
    sr = new Float64Array(N),
    sg = new Float64Array(N),
    sb = new Float64Array(N),
    f0 = new Uint8Array(N * 3);
  let tr = 0;
  const keep = nf * W * H * 2 <= 3.5e8,
    K15 = [],
    kf = (d) => {
      const k = new Uint16Array(W * H);
      for (let i = 0, j = 0; j < k.length; i += 4, j++)
        k[j] = d[i + 3] < 128 ? 32768 : ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
      return k;
    };
  for (let f = 0; f < nf; f++) {
    const d = cs[f].getContext('2d').getImageData(0, 0, W, H).data,
      k = kf(d);
    for (let j = 0; j < k.length; j++) {
      const q = k[j];
      if (q === 32768) {
        tr = 1;
        continue;
      }
      const i = j * 4;
      if (!cn[q]) {
        f0[q * 3] = d[i];
        f0[q * 3 + 1] = d[i + 1];
        f0[q * 3 + 2] = d[i + 2];
      }
      cn[q]++;
      sr[q] += d[i];
      sg[q] += d[i + 1];
      sb[q] += d[i + 2];
    }
    if (keep) K15[f] = k;
    pr((0.1 * (f + 1)) / nf, '分析 GIF 顏色 ' + (f + 1) + ' / ' + nf);
    await yld();
  }
  const ks = [...Array(N).keys()]
      .filter((k) => cn[k])
      .sort((a, b) => cn[b] - cn[a])
      .slice(0, 255),
    pal = new Uint8Array(768),
    pk = new Int16Array(N).fill(-1),
    LUT = new Uint8Array(N);
  ks.forEach((k, i) => {
    pal[i * 3] = sr[k] / cn[k];
    pal[i * 3 + 1] = sg[k] / cn[k];
    pal[i * 3 + 2] = sb[k] / cn[k];
    pk[k] = i;
  });
  /* 每個色格對應到「第一次出現的像素」最接近的調色盤顏色（和舊版輸出完全一致） */
  for (let k = 0; k < N; k++) {
    if (!cn[k]) continue;
    const r = f0[k * 3],
      g = f0[k * 3 + 1],
      b = f0[k * 3 + 2];
    let bd = 1e18,
      bi = 0;
    for (let i = 0; i < ks.length; i++) {
      const d = (pal[i * 3] - r) ** 2 + (pal[i * 3 + 1] - g) ** 2 + (pal[i * 3 + 2] - b) ** 2;
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    LUT[k] = bi;
  }
  const delta = !tr,
    IX = [];
  xwGet();
  let acc = 0;
  const CS = ms.map((m) => {
    const a = Math.round(acc / 10);
    acc += m;
    return Math.max(2, Math.round(acc / 10) - a);
  });
  const parts = await par(
    nf,
    Math.max(2, XW.ws.length * 2 + 1),
    async (f) => {
      const k = K15[f] || kf(cs[f].getContext('2d').getImageData(0, 0, W, H).data),
        ix = new Uint8Array(W * H);
      K15[f] = null;
      for (let i = 0; i < ix.length; i++) {
        const q = k[i];
        ix[i] = q === 32768 ? 255 : LUT[q];
      }
      const prev = f && delta ? IX[f - 1] : null;
      IX[f] = ix;
      if (f > 0) IX[f - 1] = null;
      const mk = () => {
        const m = {
          t: 'gif',
          W,
          H,
          idx: ix.slice(),
          prev: prev ? prev.slice() : null,
          delta,
          tr: tr ? 1 : 0,
          cs: CS[f],
        };
        return [m, prev ? [m.idx.buffer, m.prev.buffer] : [m.idx.buffer]];
      };
      const r = await xwCall(mk, undefined, () => ({ r: gifJob(mk()[0]) }));
      await yld();
      return r.r;
    },
    (d) => pr(0.1 + (0.9 * d) / nf, '編碼 GIF ' + d + ' / ' + nf)
  );
  const lc = lp ? lp - 1 : 0,
    o = [str('GIF89a'), new Uint8Array([W & 255, W >> 8, H & 255, H >> 8, 0xf7, 0, 0]), pal];
  if (lp !== 1) o.push(new Uint8Array([0x21, 0xff, 11, ...str('NETSCAPE2.0'), 3, 1, lc & 255, lc >> 8, 0]));
  o.push(...parts, new Uint8Array([0x3b]));
  return new Blob(o, { type: 'image/gif' });
}
/* ---- pipeline ---- */
function cropC(i, src0) {
  const c = S.crop,
    m = $('#cm').value,
    kind = $('#cs').value,
    inv = cropInverted(),
    src = src0 || getRes(i),
    b = document.createElement('canvas'),
    x = b.getContext('2d'),
    sx = src.width / S.w,
    sy = src.height / S.h;
  if (isFreeKind(kind)) {
    // 將每次新增／刪除／反選的套索依序合成為獨立裁切遮罩，完全不碰去背遮罩。
    const mask = document.createElement('canvas'),
      mg = mask.getContext('2d');
    if (m === 'in' && !inv) {
      /* 和矩形一樣：輸出尺寸＝框大小，支援框內圖片的縮放／位移（超出圖片的部分透明） */
      const W = Math.max(1, Math.round(fw() * sx)),
        H = Math.max(1, Math.round(fh() * sy)),
        kx = S.k * sx,
        ky = S.k * sy;
      b.width = mask.width = W;
      b.height = mask.height = H;
      x.imageSmoothingEnabled = !$('#nn').checked;
      x.imageSmoothingQuality = 'high';
      x.save();
      x.scale(kx, ky);
      x.drawImage(src, -c.x, -c.y, S.w, S.h);
      x.restore();
      paintCropSelectionMask(mg, kx, ky, -c.x * kx, -c.y * ky);
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(mask, 0, 0);
    } else {
      b.width = mask.width = src.width;
      b.height = mask.height = src.height;
      x.drawImage(src, 0, 0);
      paintCropSelectionMask(mg, sx, sy);
      x.globalCompositeOperation = m === 'hole' ? 'destination-out' : 'destination-in';
      x.drawImage(mask, 0, 0);
    }
    return b;
  }
  if (inv) {
    /* 反選：範圍＝形狀以外的部分，輸出尺寸＝整張圖（「裁掉外面」視同「外面透明」） */
    const mask = document.createElement('canvas'),
      mg = mask.getContext('2d');
    b.width = mask.width = src.width;
    b.height = mask.height = src.height;
    x.drawImage(src, 0, 0);
    mg.fillStyle = '#fff';
    mg.fillRect(0, 0, mask.width, mask.height);
    mg.globalCompositeOperation = 'destination-out';
    shape(mg, c.x * sx, c.y * sy, c.w * sx, c.h * sy, kind);
    mg.fill();
    x.globalCompositeOperation = m === 'hole' ? 'destination-out' : 'destination-in';
    x.drawImage(mask, 0, 0);
    return b;
  }
  if (m === 'in') {
    const W = Math.max(1, Math.round(fw() * sx)),
      H = Math.max(1, Math.round(fh() * sy));
    b.width = W;
    b.height = H;
    if (kind !== 'rect') {
      shape(x, 0, 0, W, H, kind);
      x.clip();
    }
    x.imageSmoothingEnabled = !$('#nn').checked;
    x.imageSmoothingQuality = 'high';
    x.scale(S.k * sx, S.k * sy);
    x.drawImage(src, -c.x, -c.y, S.w, S.h);
  } else {
    b.width = src.width;
    b.height = src.height;
    if (m === 'keep') {
      shape(x, c.x * sx, c.y * sy, c.w * sx, c.h * sy, kind);
      x.clip();
      x.drawImage(src, 0, 0);
    } else {
      x.drawImage(src, 0, 0);
      x.globalCompositeOperation = 'destination-out';
      shape(x, c.x * sx, c.y * sy, c.w * sx, c.h * sy, kind);
      x.fill();
    }
  }
  return b;
}
/* 「先動畫再裁切」：來源改用整張圖（可依 ps 縮小），特效跑完才逐格套裁切 */
const fxPost = (c) => !!(c && c.on && c.cp === 'post');
function fullC(i, ps) {
  const src = getRes(i);
  if (ps >= 1) return src;
  const o = document.createElement('canvas');
  o.width = Math.max(1, Math.round(S.w * ps));
  o.height = Math.max(1, Math.round(S.h * ps));
  const g = o.getContext('2d');
  g.imageSmoothingEnabled = !$('#nn').checked;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, o.width, o.height);
  return o;
}
/* ===== 輸出：進度條、影格暫存、檔案上限（優先縮小尺寸，不壓畫質） ===== */
const fmtSize = (n) => {
  const U = ['B', 'KB', 'MB', 'GB'];
  let i = 0,
    v = n;
  while (v >= 1000 && i < 3) {
    v /= 1024;
    i++;
  }
  return (i ? v.toFixed(i === 1 ? 1 : 2) : Math.round(v)) + ' ' + U[i];
};
const limitBytes = () => (+$('#mk').value || 0) * ($('#mku').value === 'MB' ? 1048576 : 1024);
const xpShow = (on) => $('#xp').classList.toggle('hide', !on);
const xpSet = (p, t) => {
  p = Math.max(0, Math.min(1, p || 0));
  $('#xpb').style.width = (p * 100).toFixed(1) + '%';
  $('#xpp').textContent = Math.floor(p * 100) + '%';
  if (t != null) $('#xpt').textContent = t;
};
const rng = (a, b) => (p, t) => xpSet(a + (b - a) * p, t);
let yT = 0;
const yld = async () => {
  const n = performance.now();
  if (n - yT > (document.hidden ? 1000 : 90)) {
    await paintYield();
    yT = performance.now();
  }
};
/* 檔案上限：KB 填到 1000 以上自動換成 MB */
$('#mk').addEventListener('change', () => {
  const e = $('#mk'),
    u = $('#mku'),
    v = +e.value;
  if (v >= 1000 && u.value === 'KB') {
    u.value = 'MB';
    e.value = +(v / 1024).toFixed(2);
  }
});
async function bboxA(bs, pr) {
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1,
    y1 = -1;
  for (let j = 0; j < bs.length; j++) {
    const b = bs[j],
      w = b.width,
      h = b.height,
      d = b.getContext('2d').getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    pr((j + 1) / bs.length, '偵測透明邊 ' + (j + 1) + ' / ' + bs.length);
    await yld();
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
async function fxApplyA(bs, ms, an, pr) {
  const c = fxCfg();
  if (!an || !c.on || !bs.length) return [bs, ms];
  const n = bs.length,
    W = bs[0].width,
    H = bs[0].height,
    p = fxPlan(n, ms, c, W * H);
  if (!p.retime && (p.N > 1200 || p.N * W * H > 1.5e8))
    throw Error('特效影格太多（' + p.N + ' 張），請降低影格率、縮短長度或縮小輸出尺寸。');
  const m = fxMake(n, (i) => bs[i], ms, c, $('#nn').checked);
  let out = [];
  if (m.getA && (c.lens || c.wv || c.hu)) {
    xwGet();
    out = await par(
      m.N,
      Math.max(2, XW.ws.length * 2 + 1),
      async (k) => {
        const f = await m.getA(k);
        await yld();
        return f;
      },
      (d) => pr(d / m.N, '套用動畫加工 ' + d + ' / ' + m.N)
    );
  } else
    for (let k = 0; k < m.N; k++) {
      out.push(m.get(k));
      pr((k + 1) / m.N, '套用動畫加工 ' + (k + 1) + ' / ' + m.N);
      await yld();
    }
  return [out, m.om];
}
/* 階段一：裁切＋動畫加工＋透明邊偵測。結果和「輸出尺寸／檔案上限／格式品質」無關，所以暫存起來重複使用。
   ps＜1 時先把裁切後的影格縮小再做特效（特效都是依比例計算，結果相同，但快很多）；暫存的解析度夠用就直接沿用 */
async function exStage1(f, an, pr, ps = 1) {
  const ix = an ? S.fr.map((_, i) => i) : [S.cur],
    n = ix.length,
    ids = [];
  for (let j = 0; j < n; j++) {
    ids.push(fxId(getRes(ix[j])));
    pr((0.15 * (j + 1)) / n, '準備影格 ' + (j + 1) + ' / ' + n);
    await yld();
  }
  const c = an ? fxCfg() : null,
    ok = !S.fast,
    sig = [
      S.lt,
      an ? 'A' : S.cur,
      JSON.stringify(S.crop),
      JSON.stringify(S.cropPolys || []),
      JSON.stringify(S.freeRef || null),
      S.cropInv ? 1 : 0,
      $('#cm').value,
      $('#cs').value,
      S.k,
      fw(),
      fh(),
      $('#nn').checked,
      $('#trim').checked,
      c ? JSON.stringify(c) : '',
      ids.join(','),
      ix.map((i) => S.fr[i].ms).join(','),
    ].join('|');
  if (ok && EX.s1 && EX.s1.sig === sig && EX.s1.ps >= ps - 1e-6) {
    pr(1, '沿用已處理好的影格…');
    return EX.s1;
  }
  const hasFx = !!(an && c.on),
    post = hasFx && fxPost(c),
    a1 = hasFx ? 0.5 : 0.8;
  let bs = [],
    ms = ix.map((i) => S.fr[i].ms),
    px = 1,
    py = 1;
  for (let j = 0; j < n; j++) {
    if (post) {
      bs.push(fullC(ix[j], ps));
      if (!j) {
        px = bs[0].width / S.w;
        py = bs[0].height / S.h;
      }
      pr(0.15 + ((a1 - 0.15) * (j + 1)) / n, '準備影格 ' + (j + 1) + ' / ' + n);
      await yld();
      continue;
    }
    let b = cropC(ix[j]);
    if (ps < 1) {
      const Wp = Math.max(1, Math.round(b.width * ps)),
        Hp = Math.max(1, Math.round(b.height * ps)),
        o = document.createElement('canvas');
      o.width = Wp;
      o.height = Hp;
      const g = o.getContext('2d');
      g.imageSmoothingEnabled = !$('#nn').checked;
      g.imageSmoothingQuality = 'high';
      g.drawImage(b, 0, 0, Wp, Hp);
      if (!j) {
        px = Wp / b.width;
        py = Hp / b.height;
      }
      b = o;
    }
    bs.push(b);
    pr(0.15 + ((a1 - 0.15) * (j + 1)) / n, '裁切影格 ' + (j + 1) + ' / ' + n);
    await yld();
  }
  if (hasFx) {
    const r = await fxApplyA(bs, ms, an, (p, t) => pr(0.5 + 0.35 * p, t));
    bs = r[0];
    ms = r[1];
    if (post) {
      const o = [];
      for (let j = 0; j < bs.length; j++) {
        o.push(cropC(0, bs[j]));
        if (!(j % 8)) {
          pr(0.85 + (0.1 * (j + 1)) / bs.length, '套用裁切 ' + (j + 1) + ' / ' + bs.length);
          await yld();
        }
      }
      bs = o;
      const [bw0, bh0] = baseSize();
      px = bs[0].width / bw0;
      py = bs[0].height / bh0;
    }
  }
  const tb = $('#trim').checked ? await bboxA(bs, (p, t) => pr(0.85 + 0.15 * p, t)) : null,
    s1 = { sig, bs, ms, tb, px, py, ps: px, bytes: bs.length * bs[0].width * bs[0].height * 4 };
  if (ok) EX.s1 = s1;
  return s1;
}
/* 階段二：縮放到輸出尺寸＋編碼。k＝額外縮小比例（檔案上限用）。同樣的設定直接取暫存 */
async function exEnc(s1, f, k, q, pr, tag = '') {
  const { bs, ms, tb } = s1,
    lossy = /^(jpg|webp|wa)$/.test(f),
    [bw, bh] = baseSize(),
    fx = (($('#ow').value / bw) * k) / s1.px,
    fy = (($('#oh').value / bh) * k) / s1.py,
    sw = tb ? tb.w : bs[0].width,
    sh = tb ? tb.h : bs[0].height,
    W = Math.max(1, Math.round(sw * fx)),
    H = Math.max(1, Math.round(sh * fy)),
    key = [
      s1.sig,
      s1.px.toFixed(3),
      f,
      W,
      H,
      lossy ? q.toFixed(4) : '',
      loopsN(),
      f === 'jpg' ? $('#jc').value : '',
      $('#nn').checked,
    ].join('|'),
    hit = EX.enc.get(key);
  if (hit) {
    EX.enc.delete(key);
    EX.enc.set(key, hit);
    pr(1, tag + '沿用先前的結果');
    return hit;
  }
  const cs = [];
  for (let i = 0; i < bs.length; i++) {
    if (!tb && f !== 'jpg' && W === bs[i].width && H === bs[i].height) {
      cs.push(bs[i]);
      continue;
    }
    const o = document.createElement('canvas');
    o.width = W;
    o.height = H;
    const y = o.getContext('2d');
    if (f === 'jpg') {
      y.fillStyle = $('#jc').value;
      y.fillRect(0, 0, W, H);
    }
    y.imageSmoothingEnabled = !$('#nn').checked;
    y.imageSmoothingQuality = 'high';
    const b = bs[i];
    tb ? y.drawImage(b, tb.x, tb.y, tb.w, tb.h, 0, 0, W, H) : y.drawImage(b, 0, 0, W, H);
    cs.push(o);
    if (bs.length > 1) {
      pr((0.25 * (i + 1)) / bs.length, tag + '縮放影格 ' + (i + 1) + ' / ' + bs.length);
      await yld();
    }
  }
  const pe = (p, t) => pr(0.25 + 0.75 * p, tag + t);
  let r;
  pe(0, '編碼中…');
  await yld();
  const lp = loopsN();
  if (f === 'gif') r = await encGIF(cs, ms, pe, lp);
  else if (f === 'apng') r = await encAPNG(cs, ms, pe, lp);
  else if (f === 'wa') r = await encWebpA(cs, ms, q, pe, lp);
  else {
    const t = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[f];
    r = await blob(cs[0], t, q);
    if (r.type !== t) throw Error('此瀏覽器不支援輸出 ' + f.toUpperCase() + '。');
  }
  r.dim = [W, H];
  EX.enc.set(key, r);
  let tot = 0;
  for (const v of EX.enc.values()) tot += v.size;
  while (EX.enc.size > 1 && (EX.enc.size > 10 || tot > 3e8)) {
    const k0 = EX.enc.keys().next().value;
    tot -= EX.enc.get(k0).size;
    EX.enc.delete(k0);
  }
  return r;
}
/* 完整跑一次輸出（按「輸出」和後台預先計算共用） */
async function exBuild(report, quiet) {
  const f = $('#fmt').value,
    an = /gif|apng|wa/.test(f),
    mx = limitBytes(),
    q = +$('#q').value / 100,
    P = mx ? 6 : 1,
    [bw, bh] = baseSize(),
    rx = (+$('#ow').value || bw) / bw,
    ry = (+$('#oh').value || bh) / bh,
    uni = an && rx > 0 && Math.abs(rx / ry - 1) < 0.01,
    psOf = (k) => (uni ? Math.min(1, rx * k) : 1),
    rng = (a, b) => (p, t) => report(a + (b - a) * p, t);
  let b,
    k = 1;
    let kStart = 1,
      ps = psOf(1),
      w0 = 0,
      w1 = 0.3;
    /* 有檔案上限、而且是很重的動圖：先用 1/4 尺寸快速試算，估出大概要縮到多少，就不必先用原尺寸做完整個特效 */
    if (mx && uni && psOf(1) > 0.4) {
      const c = fxCfg(),
        nF = c.on
          ? fxPlan(
              S.fr.length,
              S.fr.map((x) => x.ms),
              c
            ).N
          : S.fr.length;
      if (nF * bw * bh > 6e6) {
        const kp = 0.25 / rx,
          sp = await exStage1(f, an, rng(0, 0.05), 0.25),
          bp = await exEnc(sp, f, kp, q, rng(0.05, 0.1), '快速試算｜'),
          kE = Math.min(1, kp * Math.sqrt(mx / bp.size));
        w0 = 0.1;
        w1 = 0.4;
        if (kE < 0.9) {
          ps = psOf(Math.min(1, kE * 1.5));
          kStart = Math.min(1, kE * 1.1);
        }
      }
    }
    const pass = (j) => rng(w1 + ((1 - w1) * j) / P, w1 + ((1 - w1) * (j + 1)) / P);
    let s1 = await exStage1(f, an, rng(w0, w1), ps),
      kcap = uni ? Math.min(1, s1.ps / rx) : 1;
    b = await exEnc(s1, f, kStart, q, pass(0));
    k = kStart;
    /* 檔案上限：只縮小尺寸，畫質維持你設定的值。用「檔案大小≈像素數」估出下一個比例，通常 2～3 次就會收斂 */
    if (mx) {
      let lo = 0,
        hi = 1,
        hiK = false,
        best = null,
        bk = k,
        lk = k,
        ls = b.size,
        t = 0;
      if (b.size <= mx) {
        best = b;
        lo = k;
      } else {
        hi = k;
        hiK = true;
      }
      if (!best || (best.size < mx * 0.93 && bk < 1)) quiet || msg('調整到檔案上限中（優先縮小尺寸）…');
      while (t < P - 1 && !(best && (best.size >= mx * 0.93 || bk >= 1 - 1e-9))) {
        let g = lk * Math.sqrt(mx / ls) * 0.97;
        if (hiK)
          g = lo > 0 ? Math.min(Math.max(g, lo + (hi - lo) * 0.08), hi - (hi - lo) * 0.08) : Math.min(g, hi * 0.95);
        else {
          g = Math.min(g, 1);
          if (lo > 0) g = Math.max(g, lo * 1.02);
        }
        g = Math.max(0.05, g);
        if (g > kcap + 1e-9) {
          if (kcap < 1 - 1e-9) {
            s1 = await exStage1(f, an, pass(t), psOf(1));
            kcap = uni ? Math.min(1, s1.ps / rx) : 1;
          }
          g = Math.min(g, kcap);
        }
        t++;
        const r = await exEnc(s1, f, g, q, pass(t), '調整檔案上限 ' + t + '/' + (P - 1) + '｜');
        if (r.size <= mx) {
          best = r;
          bk = g;
          lo = g;
        } else {
          hi = g;
          hiK = true;
        }
        lk = g;
        ls = r.size;
        if (hiK && hi - lo < 0.01) break;
        if (g <= 0.05 && !best) break;
        if (g <= lo + 1e-9 && best && g >= kcap - 1e-9 && kcap >= 1 - 1e-9) break;
      }
      if (best) {
        b = best;
        k = bk;
      } else {
        b = await exEnc(s1, f, 0.05, q, pass(P - 1), '調整檔案上限｜');
        k = 0.05;
      }
    }
  return { b, k };
}
let exReady = null,
  exJob = null,
  exSigNow = () => '';
$('#go').onclick = async () => {
  if (EX.run) return;
  if (!S.fr.length) return msg('請先載入圖片。', 1);
  const f = $('#fmt').value,
    an = /gif|apng|wa/.test(f),
    mx = limitBytes(),
    btn = $('#go');
  let b,
    k = 1;
  EX.run = 1;
  btn.disabled = true;
  btn.textContent = '輸出中…';
  xpShow(true);
  xpSet(0, '準備中…');
  msg('輸出中…');
  try {
    if (exJob) {
      exJob.report = xpSet; /* 後台正在算：接上進度條，等它算完 */
      await exJob.done;
    }
    const hit = exReady && exReady.sig === exSigNow() ? exReady : await exBuild(xpSet);
    b = hit.b;
    k = hit.k;
    xpSet(1, '完成');
  } catch (e) {
    xpShow(false);
    msg(e.message, 1);
    return;
  } finally {
    EX.run = 0;
    btn.disabled = false;
    btn.textContent = '輸出';
    if (EX.s1 && EX.s1.bytes > 4e8) EX.s1 = null;
  }
  const ext = { png: 'png', jpg: 'jpg', webp: 'webp', gif: 'gif', apng: 'png', wa: 'webp' }[f],
    u = URL.createObjectURL(b),
    [W, H] = b.dim;
  if (EX.url) URL.revokeObjectURL(EX.url);
  EX.url = u;
  const note = mx
    ? b.size > mx
      ? '（無法縮到上限 ' + fmtSize(mx) + ' 以下）'
      : k < 1
        ? '（為符合上限 ' + fmtSize(mx) + '，尺寸縮到設定值的約 ' + Math.round(k * 100) + '%，畫質沒有壓低）'
        : ''
    : '';
  $('#res').innerHTML =
    '<p>完成：' +
    W +
    '×' +
    H +
    ' px，' +
    fmtSize(b.size) +
    note +
    '</p><img src="' +
    u +
    '"><p><a download="' +
    S.name +
    '_edited.' +
    ext +
    '" href="' +
    u +
    '"><button class="pri" type="button">下載檔案</button></a></p>';
  msg('輸出完成。');
  setTimeout(() => {
    if (!EX.run) xpShow(false);
  }, 2500);
};

/* ===== 看到輸出區時，在後台先把檔案做好：顯示實際大小，按「輸出」直接取用 ===== */
(() => {
  const fh0 = $('#fh');
  if (!fh0) return;
  fh0.insertAdjacentHTML('afterend', '<p class="hint" id="est"></p>');
  const el = $('#est');
  let seen = '', done = '', brush = 0;
  const ids = new WeakMap();
  let uidN = 0;
  const idOf = (d) => ids.get(d) || (ids.set(d, ++uidN), uidN);
  /* 只收會影響輸出的內容；平移、縮放畫面、播放都不在內 */
  const sigNow = () => {
    const f = $('#fmt').value;
    return JSON.stringify([
      S.lt, S.sgFull, brush, /gif|apng|wa/.test(f) ? 'A' : S.cur,
      S.fr.map((x) => [idOf(x.d), x.ms]), stateStr(),
      S.crop, S.cropPolys, S.cropInv, S.k,
      ['fmt', 'q', 'ow', 'oh', 'jc', 'nn', 'trim', 'mk', 'mku', 'cm', 'cs', 'lpm', 'lpn'].map((i) => {
        const e = $('#' + i);
        return e && (e.type === 'checkbox' ? e.checked : e.value);
      }),
      fxCfg(),
    ]);
  };
  exSigNow = sigNow;
  const visible = () => {
    const r = el.parentElement.getBoundingClientRect();
    const d = el.closest('details');
    return (!d || d.open) && el.parentElement.offsetParent && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  };
  const show = (r) => (el.textContent = '輸出大小：' + fmtSize(r.b.size) + '（' + r.b.dim.join('×') + '，已準備好）');
  async function run(sig) {
    const job = (exJob = {
      report: (p) => (el.textContent = '後台計算中… ' + Math.round(p * 100) + '%'),
    });
    let finish;
    job.done = new Promise((ok) => (finish = ok));
    const stale = () => sigNow() !== sig;
    try {
      const r = await exBuild((p, t) => {
        /* 設定改了就中止（只在逐格準備的階段中止，編碼中的讓它跑完） */
        if (/準備影格|裁切影格|套用裁切|縮放影格/.test(t || '') && stale()) throw Error('stale');
        job.report(p, t);
      }, true);
      if (stale()) throw Error('stale');
      exReady = { ...r, sig };
      done = sig;
      show(r);
    } catch (e) {
      if (e.message === 'stale') {
        EX.s1 = null;
        EX.enc.clear();
        el.textContent = '';
      } else {
        console.warn(e);
        done = sig;
        el.textContent = '無法預先計算：' + e.message;
      }
    } finally {
      exJob = null;
      finish();
    }
  }
  /* 筆刷是直接改像素，另外記一次 */
  $('#cv').addEventListener('pointerup', () => {
    if (S.tool === 'erase' || S.tool === 'restore') brush++;
  });
  setInterval(() => {
    if (exJob || EX.run || GE.busy || PB || document.hidden || S.drag || S.loading || S.pend || S.fast) return;
    if (!S.fr.length) return (el.textContent = ''), (done = ''), (exReady = null);
    if (!visible()) return;
    const now = sigNow();
    if (exReady && exReady.sig !== now) (exReady = null), (done = ''), (el.textContent = '');
    if (now !== seen) seen = now; /* 設定停下來（下一輪仍相同）才開始算 */
    else if (now !== done && S.fr.every((_, i) => ready(i))) run(now);
  }, 700);
})();
