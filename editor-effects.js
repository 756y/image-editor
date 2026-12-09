/* ---- colour ---- */
const T = new Float64Array(3);
function r2h(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const M = Math.max(r, g, b),
    m = Math.min(r, g, b),
    l = (M + m) / 2,
    d = M - m;
  let h = 0,
    s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  T[0] = h;
  T[1] = s;
  T[2] = l;
}
function h2r(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = l - c / 2,
    i = (h / 60) | 0;
  let r = 0,
    g = 0,
    b = 0;
  if (i === 0) {
    r = c;
    g = x;
  } else if (i === 1) {
    r = x;
    g = c;
  } else if (i === 2) {
    g = c;
    b = x;
  } else if (i === 3) {
    g = x;
    b = c;
  } else if (i === 4) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  T[0] = (r + m) * 255;
  T[1] = (g + m) * 255;
  T[2] = (b + m) * 255;
}
function lut(p, N = 255, hi = 255) {
  p = p.slice().sort((a, b) => a[0] - b[0]);
  const n = p.length,
    x = p.map((v) => v[0]),
    y = p.map((v) => v[1]),
    d = [],
    m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1] - y[i]) / Math.max(1e-6, x[i + 1] - x[i]);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++)
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
    } else {
      const a = m[i] / d[i],
        b = m[i + 1] / d[i],
        s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
  const L = new Float32Array(N + 1);
  let j = 0;
  for (let v = 0; v <= N; v++) {
    while (j < n - 2 && v > x[j + 1]) j++;
    const h = x[j + 1] - x[j],
      t = h ? (v - x[j]) / h : 0,
      t2 = t * t,
      t3 = t2 * t;
    L[v] = cl(
      (2 * t3 - 3 * t2 + 1) * y[j] +
        (t3 - 2 * t2 + t) * h * m[j] +
        (-2 * t3 + 3 * t2) * y[j + 1] +
        (t3 - t2) * h * m[j + 1],
      0,
      hi
    );
  }
  return L;
}
function editor(c, N, getP, col, onch, bg) {
  const g = c.getContext('2d'),
    W = c.width,
    k = (v) => (v * W) / N;
  let dr = -1,
    lt = 0,
    li = -1;
  const pos = (e) => {
    const r = c.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * N, (1 - (e.clientY - r.top) / r.height) * N, r.width / N];
  };
  function draw() {
    g.clearRect(0, 0, W, W);
    bg && bg(g, W);
    g.strokeStyle = 'rgba(128,128,128,.4)';
    g.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      g.beginPath();
      g.moveTo((i * W) / 4, 0);
      g.lineTo((i * W) / 4, W);
      g.moveTo(0, (i * W) / 4);
      g.lineTo(W, (i * W) / 4);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(0, W);
    g.lineTo(W, 0);
    g.setLineDash([4, 4]);
    g.stroke();
    g.setLineDash([]);
    const P = getP(),
      L = lut(P, N, N);
    g.strokeStyle = g.fillStyle = col();
    g.lineWidth = 2;
    g.beginPath();
    for (let v = 0; v <= N; v++) g[v ? 'lineTo' : 'moveTo'](k(v), W - k(L[v]));
    g.stroke();
    P.forEach(([x, y]) => {
      g.beginPath();
      g.arc(k(x), W - k(y), 6, 0, 7);
      g.fill();
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.stroke();
    });
  }
  c.onpointerdown = (e) => {
    c.setPointerCapture(e.pointerId);
    const P = getP(),
      [x, y, s] = pos(e);
    let i = P.findIndex((q) => Math.hypot(q[0] - x, q[1] - y) * s < 14);
    const now = Date.now();
    if (i > 0 && i < P.length - 1 && i === li && now - lt < 400) {
      P.splice(i, 1);
      li = -1;
      dr = -1;
      return onch();
    }
    if (i < 0 && !P.some((q) => Math.abs(q[0] - x) * s < 6)) {
      const q = [cl(Math.round(x), 1, N - 1), cl(Math.round(y), 0, N)];
      P.push(q);
      P.sort((a, b) => a[0] - b[0]);
      i = P.indexOf(q);
    }
    dr = i;
    li = i;
    lt = now;
    onch();
  };
  c.onpointermove = (e) => {
    if (dr < 0) return;
    const P = getP(),
      [x, y] = pos(e),
      q = P[dr];
    if (dr > 0 && dr < P.length - 1) q[0] = cl(Math.round(x), P[dr - 1][0] + 1, P[dr + 1][0] - 1);
    q[1] = cl(Math.round(y), 0, N);
    onch();
  };
  c.onpointerup = c.onpointercancel = () => (dr = -1);
  return draw;
}
const DEF = (N) => [
    [0, 0],
    [N, N],
  ],
  CP = [DEF(255), DEF(255), DEF(255), DEF(255)],
  HP = { p: DEF(360) },
  CCOL = ['#888', '#e44', '#3b3', '#46f'];
let CH = 0;
const rgbDraw = editor(
    $('#cvc'),
    255,
    () => CP[CH],
    () => CCOL[CH],
    () => cdone()
  ),
  hueDraw = editor(
    $('#hcc'),
    360,
    () => HP.p,
    () => '#222',
    () => cdone(),
    (g, W) => {
      for (let i = 0; i < W; i++) {
        g.fillStyle = 'hsl(' + (i * 360) / W + ',90%,55%)';
        g.fillRect(i, W - 10, 1, 10);
        g.fillRect(0, W - i - 1, 10, 1);
      }
    }
  );
function hhc() {
  const h = +$('#hh').value,
    t = +$('#hs').value,
    l = +$('#hl').value,
    e = (i, k, v) => $(i).style.setProperty(k, v);
  e('#hh', '--tc', `hsl(${h} 90% 50%)`);
  e('#hs', '--hc', `hsl(${h} 90% 50%)`);
  e('#hs', '--tc', `hsl(${h} ${50 + t / 2}% 50%)`);
  e('#hl', '--hc', `hsl(${h} 60% 50%)`);
  e('#hl', '--tc', `hsl(${h} 60% ${50 + l / 2}%)`);
}
let fT, fR;
function cdone() {
  hhc();
  rgbDraw();
  hueDraw();
  S.cache = [];
  S.fast = 1;
  if (!fR)
    fR = requestAnimationFrame(() => {
      fR = 0;
      draw();
    });
  clearTimeout(fT);
  fT = setTimeout(() => {
    S.fast = 0;
    draw();
  }, 180);
}
function curveLut() {
  if (!$('#cvon').checked) return null;
  const I = (p) => Uint8Array.from(lut(p, 255, 255), (x) => Math.round(x)),
    M = I(CP[0]),
    o = [1, 2, 3].map((c) => {
      const R = I(CP[c]),
        a = new Uint8Array(256);
      for (let v = 0; v < 256; v++) a[v] = R[M[v]];
      return a;
    });
  return o.every((a) => a.every((x, i) => x === i)) ? null : o;
}
function hcLut() {
  if (!$('#hcon').checked) return null;
  const L = lut(HP.p, 360, 360);
  return L.every((x, i) => Math.abs(x - i) < 0.5) ? null : L;
}
const h2c = (s) => [1, 3, 5].map((i) => parseInt(s.substr(i, 2), 16)),
  GM = {
    st: [
      [0, '#0b1d51'],
      [50, '#c0678b'],
      [100, '#ffd98e'],
    ],
  };
function gmLut() {
  if (!$('#gmon').checked) return null;
  const st = GM.st
      .slice()
      .sort((a, b) => a[0] - b[0])
      .map((s) => [s[0] * 2.55, ...h2c(s[1])]),
    l = new Uint8Array(768);
  for (let y = 0; y < 256; y++) {
    let j = 0;
    while (j < st.length - 1 && y > st[j + 1][0]) j++;
    const a = st[j],
      b = st[Math.min(j + 1, st.length - 1)],
      u = b[0] > a[0] ? cl((y - a[0]) / (b[0] - a[0]), 0, 1) : 0;
    for (let c = 0; c < 3; c++) l[y * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * u;
  }
  return { l, m: +$('#gmx').value / 100 };
}
function adj(d) {
  const L = curveLut(),
    hv = { h: +$('#hh').value, s: +$('#hs').value / 100, l: +$('#hl').value / 100 },
    H = $('#hson').checked && (hv.h || hv.s || hv.l),
    C = hcLut(),
    G = gmLut();
  if (!(L || H || C || G)) return;
  for (let k = 0; k < d.length; k += 4) {
    let r = d[k],
      g = d[k + 1],
      b = d[k + 2];
    if (L) {
      r = L[0][r];
      g = L[1][g];
      b = L[2][b];
    }
    if (H || C) {
      r2h(r, g, b);
      let h = T[0],
        s = T[1],
        l = T[2];
      if (H) {
        h += hv.h;
        s = cl(s * (1 + hv.s), 0, 1);
        l = hv.l >= 0 ? l + (1 - l) * hv.l : l * (1 + hv.l);
      }
      h = ((h % 360) + 360) % 360;
      if (C && s > 0) h = ((C[Math.round(h)] % 360) + 360) % 360;
      h2r(h, s, l);
      r = T[0];
      g = T[1];
      b = T[2];
    }
    if (G) {
      const j = ((r * 0.299 + g * 0.587 + b * 0.114) | 0) * 3;
      r += (G.l[j] - r) * G.m;
      g += (G.l[j + 1] - g) * G.m;
      b += (G.l[j + 2] - b) * G.m;
    }
    d[k] = r;
    d[k + 1] = g;
    d[k + 2] = b;
  }
}
function gmBar() {
  $('#gmb').style.background =
    'linear-gradient(90deg,' +
    GM.st
      .slice()
      .sort((a, b) => a[0] - b[0])
      .map((s) => s[1] + ' ' + s[0] + '%')
      .join(',') +
    ')';
}
function gmUI() {
  $('#gml').innerHTML = GM.st
    .map(
      (s, i) =>
        '<div class="bar"><input type="color" value="' +
        s[1] +
        '" data-i="' +
        i +
        '" data-k="c"><input type="number" min="0" max="100" value="' +
        s[0] +
        '" data-i="' +
        i +
        '" data-k="p" style="width:80px">%<button data-x="' +
        i +
        '">✕</button></div>'
    )
    .join('');
  gmBar();
}
$('#gml').oninput = (e) => {
  const t = e.target,
    i = +t.dataset.i;
  if (t.dataset.k === 'c') GM.st[i][1] = t.value;
  else GM.st[i][0] = cl(+t.value || 0, 0, 100);
  gmBar();
  cdone();
};
$('#gml').onclick = (e) => {
  const x = e.target.dataset.x;
  if (x !== undefined && GM.st.length > 2) {
    GM.st.splice(+x, 1);
    gmUI();
    cdone();
  }
};
$('#gma').onclick = () => {
  GM.st.push([100, '#ffffff']);
  gmUI();
  cdone();
};
const GP = {
  w: [
    [0, '#0b1d51'],
    [50, '#c0678b'],
    [100, '#ffd98e'],
  ],
  s: [
    [0, '#2b1b12'],
    [60, '#a37b52'],
    [100, '#f5e6c8'],
  ],
  f: [
    [0, '#000000'],
    [35, '#b3120d'],
    [70, '#ff9a1f'],
    [100, '#fff6c2'],
  ],
  t: [
    [0, '#06303a'],
    [50, '#4b7a80'],
    [100, '#ffb347'],
  ],
  k: [
    [0, '#000000'],
    [100, '#ffffff'],
  ],
};
$('#gmp').onchange = (e) => {
  const v = e.target.value;
  if (!v) return;
  GM.st = GP[v].map((s) => s.slice());
  $('#gmon').checked = true;
  e.target.value = '';
  gmUI();
  cdone();
};
const hb = (a, b, t) => [
  [0, 0],
  [Math.max(1, a - 30), Math.max(1, a - 30)],
  [a, t],
  [b, t],
  [Math.min(359, b + 30), Math.min(359, b + 30)],
  [360, 360],
];
const HPR = { a: hb(215, 265, 360), b: hb(100, 140, 60), c: hb(40, 80, 120), d: hb(215, 265, 120) };
$('#hcp').onchange = (e) => {
  const v = e.target.value;
  if (!v) return;
  HP.p = HPR[v].map((s) => s.slice());
  $('#hcon').checked = true;
  e.target.value = '';
  cdone();
};
$('#hcr').onclick = () => {
  HP.p = DEF(360);
  cdone();
};
$$('#cch [data-c]').forEach(
  (b) =>
    (b.onclick = () => {
      CH = +b.dataset.c;
      $$('#cch [data-c]').forEach((x) => x.classList.toggle('on', x === b));
      rgbDraw();
    })
);
const PRE = {
  c: [
    [0, 0],
    [64, 44],
    [192, 212],
    [255, 255],
  ],
  b: [
    [0, 0],
    [128, 164],
    [255, 255],
  ],
  d: [
    [0, 0],
    [128, 92],
    [255, 255],
  ],
  n: [
    [0, 255],
    [255, 0],
  ],
};
$('#cvp').onchange = (e) => {
  const v = e.target.value;
  if (!v) return;
  CP[0] = PRE[v].map((a) => a.slice());
  CP[1] = DEF(255);
  CP[2] = DEF(255);
  CP[3] = DEF(255);
  e.target.value = '';
  cdone();
};
$('#cvr').onclick = () => {
  for (let i = 0; i < 4; i++) CP[i] = DEF(255);
  cdone();
};
['cvon', 'hson', 'hcon', 'gmon'].forEach((i) => ($('#' + i).onchange = cdone));
['hh', 'hs', 'hl', 'gmx'].forEach(
  (i) =>
    ($('#' + i).oninput = () => {
      labels();
      cdone();
    })
);
$('#hsr').onclick = () => {
  ['hh', 'hs', 'hl'].forEach((i) => ($('#' + i).value = 0));
  labels();
  cdone();
};
$$('#ctab [data-m]').forEach(
  (b) =>
    (b.onclick = () => {
      $$('#ctab [data-m]').forEach((x) => x.classList.toggle('on', x === b));
      $$('.cp').forEach((p) => p.classList.toggle('hide', p.dataset.m !== b.dataset.m));
    })
);
labels();
fmtUI();
modeUI();
gmUI();
cdone();
DF = $$('.panel input,.panel select').map((e) => [e, e.value, e.checked]);
histUI();

$$('.ib').forEach((b) =>
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const sm = b.closest('summary'),
      t = sm.querySelector('span').textContent,
      bx = sm.nextElementSibling;
    const m = document.createElement('div');
    m.id = 'hm';
    m.innerHTML =
      '<div class="card"><header><h3></h3><button type="button" class="pri">關閉</button></header><div class="body"></div></div>';
    m.querySelector('h3').textContent = t + '　說明';
    m.querySelector('.body').innerHTML = bx.innerHTML;
    const close = () => {
        m.remove();
        document.removeEventListener('keydown', kd);
      },
      kd = (ev) => {
        if (ev.key === 'Escape') close();
      };
    m.addEventListener('click', (ev) => {
      if (ev.target === m) close();
    });
    m.querySelector('button').onclick = close;
    document.addEventListener('keydown', kd);
    document.body.appendChild(m);
  })
);
const pgUI = () => $('.pgr').classList.toggle('hide', !$('#prot').checked);
$('#prot').addEventListener('change', pgUI);
pgUI();

/* ===== 關鍵影格：狀態與補間計算（t 以 0～1 表示整段長度） ===== */
const KF = {
  on: 0,
  dur: 2,
  items: [],
  sel: -1,
  t: 0,
  play: 0,
  edit: 1,
  u: [],
  r: [],
  z: 1,
  px: 0,
  py: 0,
  dirty: 1,
  src: null,
  ssig: '',
  G: null,
  sp: 1,
};
const KP = ['x', 'y', 's', 'r', 'o'],
  KDEF = { x: 0, y: 0, s: 100, r: 0, o: 100 };
const kfVals = (k) => ({ x: k.x, y: k.y, s: k.s, r: k.r, o: k.o });
function kfEase(e, u) {
  return e === 'lin'
    ? u
    : e === 'in'
      ? u * u
      : e === 'out'
        ? 1 - (1 - u) * (1 - u)
        : e === 'hold'
          ? u >= 1
            ? 1
            : 0
          : u * u * (3 - 2 * u);
}
function kfEval(K, t) {
  const n = K.length;
  if (!n) return null;
  if (n === 1 || t <= K[0].t) return kfVals(K[0]);
  if (t >= K[n - 1].t) return kfVals(K[n - 1]);
  let i = 0;
  while (i < n - 2 && t >= K[i + 1].t) i++;
  const a = K[i],
    b = K[i + 1],
    h = b.t - a.t,
    u = h > 0 ? (t - a.t) / h : 1,
    o = {};
  for (const p of KP) {
    let v;
    if (a.e === 'curve') {
      const sl = (q, w, x0, x1) => (w - q) / Math.max(1e-6, x1 - x0),
        d1 = sl(a[p], b[p], a.t, b.t),
        m0 = i > 0 ? sl(K[i - 1][p], b[p], K[i - 1].t, b.t) : d1,
        m1 = i + 2 < n ? sl(a[p], K[i + 2][p], a.t, K[i + 2].t) : d1,
        u2 = u * u,
        u3 = u2 * u;
      v = (2 * u3 - 3 * u2 + 1) * a[p] + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * b[p] + (u3 - u2) * h * m1;
    } else v = a[p] + (b[p] - a[p]) * kfEase(a.e, u);
    o[p] = v;
  }
  o.o = cl(o.o, 0, 100);
  o.s = Math.max(0.1, o.s);
  return o;
}

/* ===== 輸出前特效（旋轉／局部放大縮小／速度／影格率／其他）＋主畫面即時預覽 ===== */
const fxCfg = (force) => {
  const v = (id) => +$('#' + id).value,
    k = (id) => $('#' + id).checked;
  return {
    on: !!force || k('fxon'),
    cp: $('#fxcp').value,
    sp: Math.max(0.1, v('fxsp') / 100),
    fix: k('fxfix'),
    fps: v('fxfps'),
    dur: +$('#fxdur').value || 0,
    dir: $('#fxdir').value,
    hz: v('fxhz') || 1,
    rot: k('fxrot'),
    rm: $('#fxrm').value,
    ra: v('fxra'),
    rf: k('fxrf'),
    zs: k('fxzs'),
    za: v('fxza'),
    lens: k('fxlen'),
    lm: $('#fxlm').value,
    lr: v('fxlr'),
    ls: v('fxls'),
    lx: v('fxlx'),
    ly: v('fxly'),
    lo: k('fxlo'),
    sh: k('fxsh'),
    sa: v('fxsa'),
    bn: k('fxbn'),
    ba: v('fxba'),
    fd: k('fxfd'),
    da: v('fxda'),
    fl: k('fxfl'),
    wv: k('fxwv'),
    wa: v('fxwa'),
    hu: k('fxhu'),
    fs: k('fxfs'),
    fa: v('fxfa'),
    kfOn: !!(KF.on && KF.items.length),
    kf: KF.on ? KF.items.map((k) => ({ t: k.t, x: k.x, y: k.y, s: k.s, r: k.r, o: k.o, e: k.e })) : null,
    kfd: KF.dur,
  };
};
const fxMotion = (c) => c.rot || c.zs || c.lens || c.sh || c.bn || c.fd || c.fl || c.wv || c.hu || c.fs || c.kfOn;
const fxActive = (c) => c.on && (fxMotion(c) || c.fix || c.sp !== 1 || c.dir !== 'fw' || c.dur > 0);
function fxPlan(n, ms, c, px) {
  const T = ms.reduce((a, b) => a + (b || 100), 0) || n * 100,
    mo = fxMotion(c);
  let D0 = c.kfOn ? c.kfd * 1000 : c.dur > 0 ? c.dur * 1000 : n === 1 ? 2000 / c.sp : T / c.sp;
  if (c.dir === 'pp' && n > 1 && !(c.dur > 0) && !c.kfOn) D0 *= 2;
  if (!mo && !c.fix) {
    let idx = [...Array(n).keys()];
    if (c.dir === 'rev') idx.reverse();
    else if (c.dir === 'pp' && n > 2) idx = idx.concat(idx.slice(1, -1).reverse());
    let om = idx.map((i) => Math.max(10, (ms[i] || 100) / c.sp));
    if (c.dur > 0) {
      const t = om.reduce((a, b) => a + b, 0);
      om = om.map((m) => (m * c.dur * 1000) / t);
    }
    const tot = om.reduce((a, b) => a + b, 0);
    return { retime: 1, idx, om, N: idx.length, D: tot, fps: (idx.length / tot) * 1000, cycles: 0, T };
  }
  /* 動作頻率＝頻率拉桿 × 播放速度。循環數必須是整數才接得起來，所以沒指定長度時，會把整段重複 1～6 次，找出最貼近你設定頻率的組合（頻率拉桿才拉得動） */
  const h = c.hz * c.sp;
  let k = 1,
    cyc = Math.max(1, Math.round((h * D0) / 1000));
  if (!(c.dur > 0) && mo && !c.kfOn) {
    let be = 1e9;
    for (let j = 1; j <= 6; j++) {
      if (j > 1 && j * D0 > 12000) break;
      const q = Math.max(1, Math.round((h * j * D0) / 1000)),
        e = Math.abs(q / ((j * D0) / 1000) - h) / h;
      if (e < be - 1e-9) {
        be = e;
        k = j;
        cyc = q;
      }
      if (e < 0.04) break;
    }
  }
  const D = D0 * k,
    avg = T / n,
    src = n === 1 ? 30 : cl(Math.round(1000 / Math.max(10, avg)), 1, 60),
    /* 有動作特效／關鍵影格時用 50fps（GIF 上限），和預覽一樣順；影格太多或太大時才自動降低 */
    top = Math.min(50, Math.floor((1200 * 1000) / D), px ? Math.floor((1.4e8 * 1000) / (px * D)) : 50),
    fps = c.fix ? c.fps : mo ? Math.max(src, top, 1) : src,
    N = Math.max(1, Math.round((D / 1000) * fps));
  return { N, D, fps, cycles: mo ? cyc : 0, T };
}
function fxHue(deg) {
  const r = (deg * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r);
  return [
    0.213 + c * 0.787 - s * 0.213,
    0.715 - c * 0.715 - s * 0.715,
    0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143,
    0.715 + c * 0.285 + s * 0.14,
    0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787,
    0.715 - c * 0.715 + s * 0.715,
    0.072 + c * 0.928 + s * 0.072,
  ];
}
function fxPix(sd, W, H, c, ph, cy, nn) {
  const out = new ImageData(W, H),
    o = out.data,
    m = Math.min(W, H),
    R = (c.lr / 100) * m * 0.5,
    th = 2 * Math.PI * cy * ph,
    s = Math.sin(th),
    warp = c.lens || c.wv;
  let a = 0,
    cx = (c.lx / 100) * W,
    cyy = (c.ly / 100) * H;
  if (c.lens) {
    const pu = 0.5 - 0.5 * Math.cos(th);
    a = (c.ls / 100) * 0.9 * (c.lm === 'in' ? pu : c.lm === 'out' ? -pu : s);
    if (c.lo) {
      cx += m * 0.22 * Math.cos(th);
      cyy += m * 0.22 * Math.sin(th);
    }
  }
  const wa = c.wv ? (c.wa / 100) * W : 0,
    hm = c.hu ? fxHue(360 * cy * ph) : null,
    R2 = R * R;
  let ar, rr, gg, bb;
  const tap = (xx, yy, w) => {
    if (w <= 0 || xx < 0 || yy < 0 || xx >= W || yy >= H) return;
    const i = (yy * W + xx) * 4,
      al = sd[i + 3] * w;
    ar += al;
    rr += sd[i] * al;
    gg += sd[i + 1] * al;
    bb += sd[i + 2] * al;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (!warp) {
        o[i] = sd[i];
        o[i + 1] = sd[i + 1];
        o[i + 2] = sd[i + 2];
        o[i + 3] = sd[i + 3];
      } else {
        let X = x,
          Y = y;
        if (c.lens) {
          const dx = x - cx,
            dy = y - cyy,
            d2 = dx * dx + dy * dy;
          if (d2 < R2) {
            const f = 1 - a * (1 - d2 / R2);
            X = cx + dx * f;
            Y = cyy + dy * f;
          }
        }
        if (c.wv) X += wa * Math.sin(2 * Math.PI * ((Y / H) * 3 + cy * ph));
        ar = rr = gg = bb = 0;
        if (nn) tap(Math.round(X), Math.round(Y), 1);
        else {
          const x0 = Math.floor(X),
            y0 = Math.floor(Y),
            fx = X - x0,
            fy = Y - y0;
          tap(x0, y0, (1 - fx) * (1 - fy));
          tap(x0 + 1, y0, fx * (1 - fy));
          tap(x0, y0 + 1, (1 - fx) * fy);
          tap(x0 + 1, y0 + 1, fx * fy);
        }
        if (ar > 0) {
          o[i] = rr / ar;
          o[i + 1] = gg / ar;
          o[i + 2] = bb / ar;
          o[i + 3] = ar;
        }
      }
      if (hm && o[i + 3]) {
        const r = o[i],
          g = o[i + 1],
          b = o[i + 2];
        o[i] = hm[0] * r + hm[1] * g + hm[2] * b;
        o[i + 1] = hm[3] * r + hm[4] * g + hm[5] * b;
        o[i + 2] = hm[6] * r + hm[7] * g + hm[8] * b;
      }
    }
  return out;
}
/* 特效引擎：get(i) 取得第 i 張來源影格；回傳 {N 影格數, om 每格毫秒, get(k) 第 k 張特效影格} */
function fxMake(n, get, ms, c, nn) {
  const s0 = get(0),
    W = s0.width,
    H = s0.height,
    p = fxPlan(n, ms, c, W * H);
  if (p.retime) return { p, N: p.N, om: p.om, get: (k) => get(p.idx[k]) };
  const cum = [];
  let t0 = 0;
  for (const m of ms) {
    t0 += m || 100;
    cum.push(t0);
  }
  const T = p.T,
    sdc = new Map(),
    keep = p.N * W * H <= 6e7,
    fc = new Map();
  const pick = (t) => {
    t = Math.min(Math.max(t, 0), T - 0.001);
    const i = cum.findIndex((v) => t < v);
    return i < 0 ? n - 1 : i;
  };
  const srcAt = (k) => {
    const ph = k / p.N;
    let pos = (ph * p.D * c.sp) / T;
    if (c.dir === 'pp' && n > 1) {
      const q = pos % 2;
      pos = q < 1 ? q : 2 - q;
    } else {
      pos = pos % 1;
      if (c.dir === 'rev') pos = 1 - pos;
    }
    return get(n > 1 ? pick(pos * T) : 0);
  };
  const render = (k, pre) => {
    if (keep && fc.has(k)) return fc.get(k);
    const ph = k / p.N;
    const src = srcAt(k),
      th = 2 * Math.PI * p.cycles * ph,
      s = Math.sin(th),
      co = Math.cos(th);
    let ang = 0,
      sx = 1,
      sy = 1,
      dx = 0,
      dy = 0,
      al = 1,
      fl = 0,
      img = src;
    if (c.rot) ang = c.rm === 'sw' ? ((c.ra * Math.PI) / 180) * s : (c.rm === 'ccw' ? -1 : 1) * th;
    if (c.zs) {
      const z = 1 + (c.za / 100) * s;
      sx = sy = z;
    }
    if (c.sh) dx = ((W * c.sa) / 100) * s;
    if (c.bn) dy = ((-H * c.ba) / 100) * Math.abs(Math.sin(th / 2));
    if (c.fd) {
      const mn = c.da / 100;
      al = mn + (1 - mn) * (0.5 + 0.5 * co);
    }
    if (c.fl) {
      let f = co;
      if (Math.abs(f) < 0.03) f = f < 0 ? -0.03 : 0.03;
      sx *= f;
    }
    if (c.fs) fl = (c.fa / 100) * (0.5 + 0.5 * s);
    if (c.rot && c.rf) {
      const cc = Math.abs(Math.cos(ang)),
        ss = Math.abs(Math.sin(ang)),
        f = Math.min(W / (W * cc + H * ss), H / (W * ss + H * cc));
      sx *= f;
      sy *= f;
    }
    if (c.kfOn) {
      const kv = kfEval(c.kf, p.N > 1 ? k / (p.N - 1) : 0);
      if (kv) {
        dx += (W * kv.x) / 100;
        dy += (H * kv.y) / 100;
        sx *= kv.s / 100;
        sy *= kv.s / 100;
        ang += (kv.r * Math.PI) / 180;
        al *= kv.o / 100;
      }
    }
    if (c.lens || c.wv || c.hu) {
      if (pre) img = pre;
      else {
        let sd = sdc.get(src);
        if (!sd) {
          sd = src.getContext('2d').getImageData(0, 0, W, H).data;
          sdc.set(src, sd);
        }
        img = document.createElement('canvas');
        img.width = W;
        img.height = H;
        img.getContext('2d').putImageData(fxPix(sd, W, H, c, ph, p.cycles, nn), 0, 0);
      }
    }
    const o = document.createElement('canvas');
    o.width = W;
    o.height = H;
    const g = o.getContext('2d');
    g.imageSmoothingEnabled = !nn;
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = al;
    g.translate(W / 2 + dx, H / 2 + dy);
    g.rotate(ang);
    g.scale(sx, sy);
    g.drawImage(img, -W / 2, -H / 2);
    if (fl > 0) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = fl;
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
    }
    if (keep) fc.set(k, o);
    return o;
  };
  /* 輸出用（非同步）：波浪／鏡頭／色相這類逐像素特效丟給多個 Worker 同時算，結果和 get(k) 完全相同 */
  const getA = async (k) => {
    const ph = k / p.N,
      src = srcAt(k);
    let sd = sdc.get(src);
    if (!sd) {
      sd = src.getContext('2d').getImageData(0, 0, W, H).data;
      sdc.set(src, sd);
    }
    const r = await xwCall(
        (need) => {
          const px = need ? new Uint8ClampedArray(sd) : null;
          return [{ t: 'fx', px, W, H, c, ph, cy: p.cycles, nn }, px ? [px.buffer] : []];
        },
        fxId(src),
        () => ({ px: fxPix(sd, W, H, c, ph, p.cycles, nn).data })
      ),
      im = document.createElement('canvas');
    im.width = W;
    im.height = H;
    im.getContext('2d').putImageData(new ImageData(r.px, W, H), 0, 0);
    return render(k, im);
  };
  return { p, N: p.N, om: Array(p.N).fill(1000 / p.fps), get: render, getA };
}
/* 輸出用：一次產生全部影格 */
/* 特效提示文字 */
function fxInfo() {
  labels();
  const h = $('#fxh'),
    c = fxCfg();
  if (!c.on) {
    h.textContent = '勾選下面任一特效或拖動拉桿，主畫面就會開始播放。';
    return;
  }
  if (!fxActive(c)) {
    h.textContent = '⚠ 還沒選任何特效：請勾選下面的特效，或調整播放速度／影格率。';
    return;
  }
  const f = $('#fmt').value,
    an = /gif|apng|wa/.test(f);
  let t = '';
  if (S.fr.length) {
    const ms = S.fr.map((f) => f.ms),
      p = fxPlan(ms.length, ms, c);
    t =
      '輸出 ' +
      p.N +
      ' 影格，約 ' +
      (p.D / 1000).toFixed(2) +
      ' 秒，' +
      p.fps.toFixed(1) +
      ' fps' +
      (p.cycles ? '；動作循環 ' + p.cycles + ' 次（約 ' + (p.cycles / (p.D / 1000)).toFixed(2) + ' Hz）' : '') +
      (p.N > 300 ? '　⚠ 影格很多，輸出會比較慢' : '') +
      '。';
    if (f === 'gif' && p.fps > 50)
      t += '　⚠ GIF 最高約 50 fps，輸出時會自動降到 50；要 60 fps 請改選 APNG／WebP（可動）。';
  }
  if (!fxMotion(c)) t += '　（頻率、動作幅度要搭配旋轉、縮放等動態特效才有作用）';
  t += '　上方主畫面正在即時預覽；要調整裁切／去背，請切到上方「✂ 去背／裁切」分頁。';
  if (!an) t += '　⚠ 目前輸出格式是靜態圖，特效不會套用，請改選 GIF／APNG／WebP（可動）。';
  h.textContent = t;
}
function fxOut() {
  const c = fxCfg(),
    an = /gif|apng|wa/.test($('#fmt').value),
    e = $('#fxo');
  e.textContent = fxActive(c)
    ? an
      ? '✓ 輸出會一併套用「動畫加工」設定。'
      : '⚠ 已設定動畫加工，但目前是靜態格式，不會套用。'
    : '';
}
/* ---- 主畫面即時預覽：在主畫面上疊一層，直接播放特效結果（與輸出同畫質） ---- */
let MODE = 'cut';
const fxLv = { raf: 0, m: null, t0: 0, k: -1, sig: '', ssig: '', src: null, cv: null, bump: 0, on: 0 };
const fxIds = new WeakMap();
let fxIdN = 0;
const fxId = (o) => {
  if (!o) return 0;
  let v = fxIds.get(o);
  if (!v) fxIds.set(o, (v = ++fxIdN));
  return v;
};
function fxLiveStop() {
  cancelAnimationFrame(fxLv.raf);
  fxLv.raf = 0;
  fxLv.m = null;
  fxLv.on = 0;
  fxLv.sig = '';
  fxLv.ssig = '';
  fxLv.src = null;
  if (fxLv.cv) fxLv.cv.classList.add('hide');
  $('#cv').style.visibility = '';
}
function fxLiveSrc() {
  const r = stage.getBoundingClientRect(),
    d = devicePixelRatio || 1,
    tw = r.width * d,
    th = r.height * d,
    nn = $('#nn').checked,
    cache = [];
  if ($('#fxcp').value === 'post') {
    const [bw, bh] = baseSize(),
      k = nn ? 1 : Math.min(1, tw / bw, th / bh);
    return (i) => cache[i] || (cache[i] = fullC(i, k));
  }
  return (i) =>
    cache[i] ||
    (cache[i] = (() => {
      const b = cropC(i),
        k = nn ? 1 : Math.min(1, tw / b.width, th / b.height);
      if (k >= 1) return b;
      const o = document.createElement('canvas');
      o.width = Math.max(1, Math.round(b.width * k));
      o.height = Math.max(1, Math.round(b.height * k));
      const g = o.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(b, 0, 0, o.width, o.height);
      return o;
    })());
}
function fxLoop(now) {
  fxLv.raf = requestAnimationFrame(fxLoop);
  const m = fxLv.m;
  if (!m) return;
  const dt = now - (fxLv.last || now);
  fxLv.last = now;
  if (!S.play && S.fr.length > 1) fxLv.t0 += dt;
  let t = (now - fxLv.t0) % m.tot,
    k = 0;
  while (k < m.N - 1 && t >= m.om[k]) {
    t -= m.om[k];
    k++;
  }
  if (k === fxLv.k) return;
  fxLv.k = k;
  const f = m.get(k),
    r = stage.getBoundingClientRect(),
    d = devicePixelRatio || 1,
    c2 = fxLv.cv,
    w = Math.round(r.width * d),
    h = Math.round(r.height * d);
  if (c2.width !== w || c2.height !== h) {
    c2.width = w;
    c2.height = h;
  }
  const g = c2.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  const s = Math.min(w / f.width, h / f.height),
    dw = f.width * s,
    dh = f.height * s;
  g.imageSmoothingEnabled = !$('#nn').checked;
  g.imageSmoothingQuality = 'high';
  g.drawImage(f, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
function fxPoll() {
  const c = fxCfg();
  if (kfEditOn()) {
    if (fxLv.on) fxLiveStop();
    return;
  }
  if (MODE !== 'fx' || !S.fr.length || !fxActive(c)) {
    if (fxLv.on) fxLiveStop();
    return;
  }
  const r = stage.getBoundingClientRect(),
    ss = [
      S.lt,
      S.fr.length,
      S.w,
      S.h,
      fxId(S.cache),
      fxId(S.F),
      fxId(S.P0),
      fxId(S.ov),
      JSON.stringify(S.crop),
      $('#cm').value,
      $('#cs').value,
      S.k,
      $('#nn').checked,
      $('#fxcp').value,
      Math.round(r.width),
      Math.round(r.height),
      fxLv.bump,
    ].join('|'),
    sig = JSON.stringify(c) + '#' + ss;
  if (sig === fxLv.sig) return;
  if (S.pend || S.loading || S.fast || !S.fr.every((_, i) => ready(i))) return; /* 去背還在計算：等算完再更新預覽 */
  fxLv.sig = sig;
  fxInfo();
  try {
    if (!fxLv.cv) {
      const e = document.createElement('canvas');
      e.id = 'fxlive';
      e.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2';
      stage.appendChild(e);
      fxLv.cv = e;
    }
    /* 來源影格只在畫面／裁切／去背改變時重建；拖拉特效拉桿時沿用，才不會卡 */
    if (!fxLv.src || fxLv.ssig !== ss) {
      fxLv.src = fxLiveSrc();
      fxLv.ssig = ss;
    }
    const ms = S.fr.map((f) => f.ms),
      m = fxMake(S.fr.length, fxLv.src, ms, c, $('#nn').checked);
    if (fxPost(c)) {
      const g0 = m.get;
      m.get = (k) => cropC(0, g0(k));
    }
    m.tot = m.om.reduce((a, b) => a + b, 0) || 1;
    /* 調整參數時保留目前播放的相位，動畫不會每次都跳回第一格（這就是以前拖拉桿會「定住」的原因） */
    const now = performance.now(),
      ph = fxLv.m && fxLv.m.tot ? ((now - fxLv.t0) % fxLv.m.tot) / fxLv.m.tot : 0;
    fxLv.m = m;
    fxLv.t0 = now - ph * m.tot;
    fxLv.k = -1;
    fxLv.on = 1;
    fxLv.cv.classList.remove('hide');
    $('#cv').style.visibility = 'hidden';
    if (!fxLv.raf) fxLv.raf = requestAnimationFrame(fxLoop);
  } catch (e) {
    fxLiveStop();
    msg(e.message, 1);
  }
}
setInterval(fxPoll, 120);
setInterval(fxPoll, 250);
stage.addEventListener('pointerup', () => {
  fxLv.bump++;
});
/* 勾選／調整任何特效就自動啟用；拉某個參數時，連它所屬的特效一起打開（以前拉了沒反應，是因為特效沒勾） */
{
  const fp = $('#fxp'),
    sy = () => {
      labels();
      fxInfo();
      fxOut();
    },
    own = {
      fxra: 'fxrot',
      fxza: 'fxzs',
      fxlr: 'fxlen',
      fxls: 'fxlen',
      fxlx: 'fxlen',
      fxly: 'fxlen',
      fxsa: 'fxsh',
      fxba: 'fxbn',
      fxda: 'fxfd',
      fxwa: 'fxwv',
      fxfa: 'fxfs',
      fxfps: 'fxfix',
    },
    auto = (e) => {
      const id = e.target.id;
      if (id !== 'fxon' && !$('#fxon').checked) {
        $('#fxon').checked = true;
        window.syncFeatureTabIcons?.();
      }
      if (e.type === 'input' && own[id]) {
        $('#' + own[id]).checked = true;
        if (id === 'fxra' && $('#fxrm').value !== 'sw') $('#fxrm').value = 'sw';
      }
      sy();
    };
  fp.addEventListener('input', auto);
  fp.addEventListener('change', auto);
  $('#fmt').addEventListener('change', sy);
}
/* ===== 關鍵影格：編輯操作、時間軸、面板 ===== */
function kfEditOn() {
  return MODE === 'fx' && KF.on && KF.edit && S.fr.length > 0;
}
const kfEps = () => 0.02 / KF.dur,
  kfAt = (t) => KF.items.findIndex((k) => Math.abs(k.t - t) <= kfEps());
const kfSnapS = () => JSON.stringify({ i: KF.items, s: KF.sel, d: KF.dur });
function kfPush() {
  KF.u.push(kfSnapS());
  if (KF.u.length > 60) KF.u.shift();
  KF.r = [];
}
function kfLoad(j) {
  const o = JSON.parse(j);
  KF.items = o.i;
  KF.sel = o.s;
  KF.dur = o.d;
  $('#kfdur').value = KF.dur;
  $('#fxon').checked = true;
  window.syncFeatureTabIcons?.();
  kfUI();
}
const kfUndo = () => {
    if (KF.u.length) {
      KF.r.push(kfSnapS());
      kfLoad(KF.u.pop());
    }
  },
  kfRedo = () => {
    if (KF.r.length) {
      KF.u.push(kfSnapS());
      kfLoad(KF.r.pop());
    }
  };
/* 在播放頭的時間修改（沒有關鍵影格就自動建立，起始值＝目前補間出來的狀態） */
function kfSet(patch) {
  let i = kfAt(KF.t);
  if (i < 0) {
    const v = kfEval(KF.items, KF.t) || { ...KDEF },
      pe = KF.items.filter((k) => k.t < KF.t).pop(),
      nk = { t: KF.t, ...v, e: pe ? pe.e : 'lin' };
    KF.items.push(nk);
    KF.items.sort((a, b) => a.t - b.t);
    i = KF.items.indexOf(nk);
  }
  Object.assign(KF.items[i], patch);
  KF.sel = i;
  $('#fxon').checked = true;
  window.syncFeatureTabIcons?.();
  kfUI();
}
function kfSync() {
  const bar = MODE === 'fx' && KF.on,
    e = kfEditOn();
  $('#kfbar').classList.toggle('hide', !bar);
  stage.classList.toggle('kfe', e);
  if (KF.cv) KF.cv.classList.toggle('hide', !e);
  if (MODE === 'fx' && KF.on && !KF.edit) {
    fxLv.sig = '';
  }
  if (e) $('#cv').style.visibility = 'hidden';
  else if (!fxLv.on) $('#cv').style.visibility = '';
  $('#kfvw').textContent = KF.edit ? '成品預覽' : '編輯視圖';
  KF.dirty = 1;
  if (bar) kfUI();
}
function kfUI() {
  const d = KF.dur,
    tl = $('#kftl'),
    W = tl.clientWidth || 300;
  KF.dirty = 1;
  const st = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60].find((s) => d / s <= 8) || 60;
  let h = '';
  for (let q = 0; q <= d + 1e-6; q += st) {
    const x = (q / d) * 100;
    h +=
      '<i class="tk" style="left:' +
      x +
      '%"></i><span class="tl" style="left:' +
      x +
      '%">' +
      +q.toFixed(2) +
      's</span>';
  }
  KF.items.forEach(
    (k, i) =>
      (h += '<i class="kk' + (i === KF.sel ? ' sel' : '') + '" data-i="' + i + '" style="left:' + k.t * 100 + '%"></i>')
  );
  tl.innerHTML = h + '<i class="ph" id="kfph" style="left:' + KF.t * 100 + '%"></i>';
  kfVals2();
}
function kfVals2() {
  const v = kfEval(KF.items, KF.t) || KDEF,
    i = kfAt(KF.t);
  $('#kfx').value = Math.round(v.x);
  $('#kfy').value = Math.round(v.y);
  $('#kfs').value = Math.round(v.s);
  $('#kfr').value = Math.round(v.r);
  $('#kfo').value = Math.round(v.o);
  const ez = i >= 0 ? KF.items[i] : KF.items[KF.sel] || KF.items.filter((k) => k.t < KF.t).pop();
  if (ez) $('#kfez').value = ez.e;
  $('#kftx').textContent =
    (KF.t * KF.dur).toFixed(2) +
    ' / ' +
    KF.dur +
    ' 秒　' +
    (KF.items.length ? (i >= 0 ? '◆ 關鍵影格' : '◇ 補間中') : '還沒有關鍵影格');
  $('#kfst').textContent = KF.items.length
    ? '在時間軸選時間，拖動上方畫面的圖片就會自動打關鍵影格。◆ 黃色＝目前選取。'
    : '還沒有關鍵影格：選一個「快速範本」，或在上方畫面拖動圖片就會自動建立。';
  $('#kfpl').textContent = KF.play ? '⏸' : '▶';
  $('#kfun').disabled = !KF.u.length;
  $('#kfrd').disabled = !KF.r.length;
  histUI();
  labels();
}
function kfPH() {
  const p = $('#kfph');
  if (p) p.style.left = KF.t * 100 + '%';
  kfVals2();
  KF.dirty = 1;
}
/* 時間軸：點空白＝移動播放頭；點／拖 ◆＝選取並移動時間 */
{
  const tl = $('#kftl');
  let td = null;
  const tPos = (e) => {
      const r = tl.getBoundingClientRect();
      return cl((e.clientX - r.left) / r.width, 0, 1);
    },
    tSn = (t) => cl((Math.round((t * KF.dur) / 0.05) * 0.05) / KF.dur, 0, 1);
  tl.onpointerdown = (e) => {
    tl.setPointerCapture(e.pointerId);
    KF.play = 0;
    if (!KF.edit) {
      KF.edit = 1;
      kfSync();
    }
    const kk = e.target.closest('.kk');
    if (kk) {
      const k = KF.items[+kk.dataset.i];
      KF.sel = +kk.dataset.i;
      KF.t = k.t;
      td = { k, x: e.clientX, m: 0 };
    } else td = { s: 1, sx: e.clientX };
    if (td.s) KF.t = tSn(tPos(e));
    kfUI();
  };
  tl.onpointermove = (e) => {
    if (!td) return;
    if (td.s) {
      KF.t = tSn(tPos(e));
      kfPH();
      return;
    }
    if (!td.m && Math.abs(e.clientX - td.x) < 4) return;
    if (!td.m) {
      kfPush();
      td.m = 1;
    }
    td.k.t = tSn(tPos(e));
    KF.items.sort((a, b) => a.t - b.t);
    KF.sel = KF.items.indexOf(td.k);
    KF.t = td.k.t;
    kfUI();
  };
  tl.onpointerup = tl.onpointercancel = () => {
    if (td && td.m) {
      const k = td.k;
      KF.items = KF.items.filter((o) => o === k || Math.abs(o.t - k.t) > kfEps());
      KF.sel = KF.items.indexOf(k);
      kfUI();
    }
    td = null;
  };
}
const kfJump = (dir) => {
  KF.play = 0;
  const e = kfEps(),
    c = dir > 0 ? KF.items.find((k) => k.t > KF.t + e) : KF.items.filter((k) => k.t < KF.t - e).pop();
  if (c) {
    KF.t = c.t;
    KF.sel = KF.items.indexOf(c);
    kfUI();
  }
};
$('#kfpv').onclick = () => kfJump(-1);
$('#kfnx').onclick = () => kfJump(1);
$('#kfpl').onclick = () => {
  KF.play = !KF.play;
  if (KF.play && !KF.edit) {
    KF.edit = 1;
    kfSync();
  }
  kfVals2();
};
$('#kfad').onclick = () => {
  KF.play = 0;
  if (!KF.edit) {
    KF.edit = 1;
    kfSync();
  }
  if (kfAt(KF.t) < 0) {
    kfPush();
    kfSet({});
  } else {
    KF.sel = kfAt(KF.t);
    kfUI();
  }
};
$('#kfdl').onclick = () => {
  let i = kfAt(KF.t);
  if (i < 0) i = KF.sel;
  if (i < 0 || !KF.items[i]) return;
  kfPush();
  KF.items.splice(i, 1);
  KF.sel = Math.min(i, KF.items.length - 1);
  kfUI();
};
$('#kfun').onclick = kfUndo;
$('#kfrd').onclick = kfRedo;
$('#kfvw').onclick = () => {
  KF.edit = !KF.edit;
  KF.play = 0;
  kfSync();
};
$('#kfzi').onclick = () => {
  KF.z = cl(KF.z * 1.25, 0.2, 8);
  KF.dirty = 1;
};
$('#kfzo').onclick = () => {
  KF.z = cl(KF.z / 1.25, 0.2, 8);
  KF.dirty = 1;
};
$('#kfzc').onclick = () => {
  KF.z = 1;
  KF.px = KF.py = 0;
  KF.dirty = 1;
};
$('#kfon').onchange = () => {
  KF.on = $('#kfon').checked ? 1 : 0;
  if (KF.on) {
    $('#fxon').checked = true;
    window.syncFeatureTabIcons?.();
    KF.edit = 1;
    if (!KF.items.length) {
      KF.items = [
        { t: 0, ...KDEF, e: 'lin' },
        { t: 1, ...KDEF, e: 'lin' },
      ];
      KF.sel = 0;
      KF.t = 0;
    }
  }
  KF.play = 0;
  kfSync();
  fxInfo();
  fxOut();
};
$('#kfdur').onchange = () => {
  const v = Math.max(0.2, +$('#kfdur').value || 2);
  kfPush();
  KF.dur = v;
  $('#kfdur').value = v;
  kfUI();
};
$('#kfez').onchange = () => {
  let i = kfAt(KF.t);
  if (i < 0) i = KF.sel;
  if (i < 0 || !KF.items[i]) return;
  kfPush();
  KF.items[i].e = $('#kfez').value;
  kfUI();
};
for (const [id, p] of [
  ['kfx', 'x'],
  ['kfy', 'y'],
  ['kfs', 's'],
  ['kfr', 'r'],
  ['kfo', 'o'],
]) {
  const e = $('#' + id);
  e.addEventListener('pointerdown', () => (KF.sp = 1));
  e.addEventListener('keydown', () => (KF.sp = 1));
  e.oninput = () => {
    KF.play = 0;
    if (KF.sp) {
      kfPush();
      KF.sp = 0;
    }
    kfSet({ [p]: +e.value });
  };
  e.addEventListener('change', () => (KF.sp = 1));
}
/* ===== 關鍵影格：快速範本 ===== */
const kfSS = () =>
  [
    S.lt,
    S.fr.length,
    S.w,
    S.h,
    fxId(S.cache),
    fxId(S.F),
    fxId(S.P0),
    fxId(S.ov),
    JSON.stringify(S.crop),
    $('#cm').value,
    $('#cs').value,
    S.k,
    $('#nn').checked,
    $('#fxcp').value,
  ].join('|');
function kfSrc() {
  const ss = kfSS();
  if (!KF.src || KF.ssig !== ss) {
    KF.src = fxLiveSrc();
    KF.ssig = ss;
  }
  return KF.src;
}
function kfBox() {
  const f = kfSrc()(Math.min(S.cur, S.fr.length - 1)),
    W = f.width,
    H = f.height,
    d = f.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W,
    x1 = -1,
    y0 = H,
    y1 = -1;
  for (let y = 0; y < H; y += 2)
    for (let x = 0; x < W; x += 2)
      if (d[(y * W + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? { x: 0, y: 0, w: W, h: H, W, H } : { x: x0, y: y0, w: x1 - x0 + 2, h: y1 - y0 + 2, W, H };
}
function kfPreset(v) {
  if (!S.fr.length || !v) return;
  kfPush();
  const b = kfBox(),
    m = 2,
    L = (-(b.x + b.w) / b.W) * 100 - m,
    R = ((b.W - b.x) / b.W) * 100 + m,
    T = (-(b.y + b.h) / b.H) * 100 - m,
    B = ((b.H - b.y) / b.H) * 100 + m,
    A = {
      lr: [{ x: L }, { x: R }],
      rl: [{ x: R }, { x: L }],
      tb: [{ y: T }, { y: B }],
      bt: [{ y: B }, { y: T }],
      zin: [{ s: 10, o: 0 }, {}],
      zout: [{}, { s: 10, o: 0 }],
    }[v];
  KF.items = A.map((p, i) => ({ t: i, ...KDEF, ...p, e: 'lin' }));
  KF.on = 1;
  $('#kfon').checked = true;
  $('#fxon').checked = true;
  window.syncFeatureTabIcons?.();
  KF.edit = 1;
  KF.sel = 0;
  KF.t = 0;
  KF.play = 1;
  kfSync();
  kfUI();
  fxInfo();
}
$('#kfpr').onchange = (e) => {
  kfPreset(e.target.value);
  e.target.value = '';
};
/* ===== 編輯視圖：畫面外也看得到，直接拖圖片＝打關鍵影格 ===== */
function kfCv() {
  if (KF.cv) return KF.cv;
  const c = document.createElement('canvas');
  c.id = 'kfcv';
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3;touch-action:none;cursor:move';
  stage.appendChild(c);
  KF.cv = c;
  kfBind(c);
  return c;
}
function kfFrameIdx(t) {
  const n = S.fr.length;
  if (n < 2) return 0;
  const c = fxCfg(true),
    ms = S.fr.map((f) => f.ms),
    T = ms.reduce((a, b) => a + b, 0);
  let pos = (t * KF.dur * 1000 * c.sp) / T;
  if (c.dir === 'pp') {
    const q = pos % 2;
    pos = q < 1 ? q : 2 - q;
  } else {
    pos %= 1;
    if (c.dir === 'rev') pos = 1 - pos;
  }
  pos *= T;
  let a = 0;
  for (let i = 0; i < n; i++) {
    a += ms[i];
    if (pos < a) return i;
  }
  return n - 1;
}
function kfDraw() {
  if (!kfEditOn() || (!KF.dirty && !KF.play)) return;
  if (S.pend || S.loading || S.fast || !S.fr.every((_, i) => ready(i))) return;
  const cv2 = kfCv(),
    r = stage.getBoundingClientRect(),
    d = devicePixelRatio || 1,
    w = Math.round(r.width * d),
    h = Math.round(r.height * d);
  if (cv2.width !== w || cv2.height !== h) {
    cv2.width = w;
    cv2.height = h;
  }
  KF.dirty = 0;
  $('#cv').style.visibility = 'hidden';
  cv2.classList.remove('hide');
  const f = kfSrc()(kfFrameIdx(KF.t)),
    W = f.width,
    H = f.height,
    s = Math.min(w / (2 * W), h / (2 * H)) * KF.z,
    ox = (w - W * s) / 2 + KF.px,
    oy = (h - H * s) / 2 + KF.py,
    v = kfEval(KF.items, KF.t) || KDEF,
    sc = v.s / 100,
    an = (v.r * Math.PI) / 180,
    cx = ox + (W * s) / 2 + ((W * v.x) / 100) * s,
    cy = oy + (H * s) / 2 + ((H * v.y) / 100) * s,
    g = cv2.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.imageSmoothingEnabled = !$('#nn').checked;
  const put = (a) => {
    g.save();
    g.globalAlpha = a;
    g.translate(cx, cy);
    g.rotate(an);
    g.scale(sc * s, sc * s);
    g.drawImage(f, -W / 2, -H / 2);
    g.restore();
  };
  put((v.o / 100) * 0.3);
  g.save();
  g.beginPath();
  g.rect(ox, oy, W * s, H * s);
  g.clip();
  put(v.o / 100);
  g.restore();
  g.lineWidth = 2 * d;
  g.strokeStyle = '#2f6bff';
  g.strokeRect(ox, oy, W * s, H * s);
  g.fillStyle = '#2f6bff';
  g.font = 11 * d + 'px system-ui';
  g.fillText('輸出畫面', ox + 4 * d, oy - 5 * d);
  /* 移動路徑與關鍵影格位置 */
  if (KF.items.length > 1) {
    g.save();
    g.setLineDash([6 * d, 5 * d]);
    g.strokeStyle = 'rgba(245,163,0,.9)';
    g.lineWidth = 1.5 * d;
    g.beginPath();
    for (let i = 0; i <= 60; i++) {
      const q = kfEval(KF.items, i / 60),
        px = ox + (W * s) / 2 + ((W * q.x) / 100) * s,
        py = oy + (H * s) / 2 + ((H * q.y) / 100) * s;
      i ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.stroke();
    g.restore();
    KF.items.forEach((k, i) => {
      g.beginPath();
      g.arc(ox + (W * s) / 2 + ((W * k.x) / 100) * s, oy + (H * s) / 2 + ((H * k.y) / 100) * s, 5 * d, 0, 7);
      g.fillStyle = i === KF.sel ? '#f5a300' : '#fff';
      g.fill();
      g.strokeStyle = '#222';
      g.lineWidth = 1.5 * d;
      g.stroke();
    });
  }
  /* 控制框：四角＝縮放、上方圓點＝旋轉、框內＝移動 */
  const hw = (W / 2) * sc * s,
    hh = (H / 2) * sc * s,
    co = Math.cos(an),
    si = Math.sin(an),
    P = (x, y) => [cx + x * co - y * si, cy + x * si + y * co],
    cs = [P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh)],
    ro = P(0, -hh - 30 * d);
  g.strokeStyle = '#fff';
  g.lineWidth = 2 * d;
  g.beginPath();
  cs.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.closePath();
  g.stroke();
  g.strokeStyle = '#2f6bff';
  g.lineWidth = 1 * d;
  g.stroke();
  const tp = P(0, -hh);
  g.beginPath();
  g.moveTo(tp[0], tp[1]);
  g.lineTo(ro[0], ro[1]);
  g.stroke();
  g.fillStyle = '#fff';
  g.strokeStyle = '#2f6bff';
  g.lineWidth = 2 * d;
  for (const p of cs) {
    g.beginPath();
    g.rect(p[0] - 6 * d, p[1] - 6 * d, 12 * d, 12 * d);
    g.fill();
    g.stroke();
  }
  g.beginPath();
  g.arc(ro[0], ro[1], 7 * d, 0, 7);
  g.fill();
  g.stroke();
  KF.G = { cx, cy, an, hw, hh, s, ox, oy, W, H, cs, ro, d, w, h };
}
function kfBind(c) {
  const P = new Map();
  let kd = null,
    pz = null;
  const xy = (e) => {
    const r = stage.getBoundingClientRect(),
      d = devicePixelRatio || 1;
    return [(e.clientX - r.left) * d, (e.clientY - r.top) * d];
  };
  const zoomAt = (x, y, z2) => {
    const G = KF.G;
    if (!G) return;
    z2 = cl(z2, 0.2, 8);
    const k = z2 / KF.z,
      u = x - G.ox,
      v = y - G.oy,
      s2 = G.s * k;
    KF.z = z2;
    KF.px = x - u * k - (G.w - G.W * s2) / 2;
    KF.py = y - v * k - (G.h - G.H * s2) / 2;
    KF.dirty = 1;
  };
  c.onpointerdown = (e) => {
    c.setPointerCapture(e.pointerId);
    KF.play = 0;
    kfVals2();
    const [x, y] = xy(e);
    P.set(e.pointerId, [x, y]);
    if (P.size === 2) {
      const a = [...P.values()];
      kd = null;
      pz = {
        z: KF.z,
        d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1,
        mx: (a[0][0] + a[1][0]) / 2,
        my: (a[0][1] + a[1][1]) / 2,
      };
      return;
    }
    const G = KF.G;
    if (!G || P.size > 2) return;
    const v = kfEval(KF.items, KF.t) || KDEF,
      d = G.d,
      R = (e.pointerType === 'mouse' ? 14 : 22) * d,
      near = (p, rad) => Math.hypot(x - p[0], y - p[1]) <= rad;
    if (near(G.ro, R)) kd = { m: 'rot', a0: Math.atan2(y - G.cy, x - G.cx), r0: v.r };
    else if (G.cs.some((p) => near(p, R))) kd = { m: 'sc', d0: Math.hypot(x - G.cx, y - G.cy) || 1, s0: v.s };
    else {
      const dx = x - G.cx,
        dy = y - G.cy,
        co = Math.cos(-G.an),
        si = Math.sin(-G.an),
        lx = dx * co - dy * si,
        ly = dx * si + dy * co;
      kd =
        Math.abs(lx) <= G.hw && Math.abs(ly) <= G.hh
          ? { m: 'mv', x0: v.x, y0: v.y }
          : { m: 'pan', px: KF.px, py: KF.py };
    }
    kd.x = x;
    kd.y = y;
    kd.cx = G.cx;
    kd.cy = G.cy;
    kd.first = 1;
    kd.mv = 0;
  };
  c.onpointermove = (e) => {
    const [x, y] = xy(e);
    if (P.has(e.pointerId)) P.set(e.pointerId, [x, y]);
    if (P.size === 2 && pz) {
      const a = [...P.values()],
        dd = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1,
        mx = (a[0][0] + a[1][0]) / 2,
        my = (a[0][1] + a[1][1]) / 2;
      KF.px += mx - pz.mx;
      KF.py += my - pz.my;
      pz.mx = mx;
      pz.my = my;
      zoomAt(mx, my, (pz.z * dd) / pz.d);
      return;
    }
    if (!kd || !KF.G) return;
    const G = KF.G,
      d = G.d;
    if (!kd.mv && Math.hypot(x - kd.x, y - kd.y) < 4 * d) return;
    kd.mv = 1;
    if (kd.m === 'pan') {
      KF.px = kd.px + x - kd.x;
      KF.py = kd.py + y - kd.y;
      KF.dirty = 1;
      return;
    }
    if (kd.first) {
      kfPush();
      kd.first = 0;
    }
    if (kd.m === 'mv') {
      let nx = kd.x0 + ((x - kd.x) / G.s / G.W) * 100,
        ny = kd.y0 + ((y - kd.y) / G.s / G.H) * 100;
      if (Math.abs(nx) < 1.5) nx = 0;
      if (Math.abs(ny) < 1.5) ny = 0;
      kfSet({ x: Math.round(nx * 10) / 10, y: Math.round(ny * 10) / 10 });
    } else if (kd.m === 'sc') kfSet({ s: Math.round(cl((kd.s0 * Math.hypot(x - kd.cx, y - kd.cy)) / kd.d0, 5, 800)) });
    else {
      let r = kd.r0 + ((Math.atan2(y - kd.cy, x - kd.cx) - kd.a0) * 180) / Math.PI;
      const q = Math.round(r / 15) * 15;
      if (Math.abs(r - q) < 3) r = q;
      kfSet({ r: Math.round(r) });
    }
  };
  c.onpointerup = c.onpointercancel = (e) => {
    P.delete(e.pointerId);
    if (P.size < 2) pz = null;
    kd = null;
  };
  c.onwheel = (e) => {
    e.preventDefault();
    const [x, y] = xy(e);
    zoomAt(x, y, KF.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  };
  c.ondblclick = () => {
    KF.z = 1;
    KF.px = KF.py = 0;
    KF.dirty = 1;
  };
}
/* 播放頭動畫＋重繪迴圈 */
{
  let last = 0;
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = last ? now - last : 0;
    last = now;
    if (KF.play && kfEditOn()) {
      KF.t += dt / 1000 / KF.dur;
      if (KF.t > 1) KF.t = 0;
      kfPH();
    }
    kfDraw();
  };
  requestAnimationFrame(loop);
}
addEventListener('resize', () => {
  KF.dirty = 1;
});
addEventListener(
  'keydown',
  (e) => {
    if (MODE !== 'fx' || !KF.on || e.target.matches('input[type=number],input[type=text],select')) return;
    const k = e.key.toLowerCase(),
      m = e.ctrlKey || e.metaKey;
    if (m && (k === 'z' || k === 'y')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      k === 'y' || e.shiftKey ? kfRedo() : kfUndo();
    } else if (k === 'delete') {
      e.preventDefault();
      $('#kfdl').click();
    } else if (k === ' ' && !e.target.matches('button')) {
      e.preventDefault();
      $('#kfpl').click();
    }
  },
  true
);
kfUI();

/* ---- 分頁：去背／裁切 ⇄ 動畫加工 ---- */
function setMode(m) {
  MODE = m;
  document.body.classList.toggle('mgf', m === 'gif');
  document.body.classList.toggle('mfx', m === 'fx');
  document.body.classList.toggle('mcut', m !== 'fx');
  fxLiveStop();
  $('#tools [data-t="pan"]').click();
  S.z = 1;
  kfSync();
  if (S.fr.length) {
    center();
    draw();
  }
  if (m === 'fx') {
    fxInfo();
    fxPoll();
  }
  if (m === 'gif') gfEnter();
  else gfLeave();
  fxOut();
  histUI();
}
