/* Pensioenplan — beeld. Sterrenhemel, horizon, planetenstelsel en constellatie op canvas.
   Alles wat beweegt draait alleen als het in beeld is, en staat stil bij "verminder beweging". */
(function (root) {
  "use strict";
  const S = {}, TAU = Math.PI * 2;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  S.ff = () => getComputedStyle(document.body).fontFamily;
  S.fit = function (cv, W, H) { const d = Math.min(2, root.devicePixelRatio || 1); cv.width = Math.round(W * d); cv.height = Math.round(H * d); cv.style.width = W + "px"; cv.style.height = H + "px"; const g = cv.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); return g; };

  /* ---------- sterrenhemel (één keer getekend) ---------- */
  S.sky = function (cv) {
    const W = innerWidth, H = innerHeight, g = S.fit(cv, W, H), r = rng(312);
    // zachte nevel: ruis op lage resolutie, uitvergroot
    const nw = 240, nh = 150, n = document.createElement("canvas"); n.width = nw; n.height = nh; const ng = n.getContext("2d"), im = ng.createImageData(nw, nh);
    const oct = [3, 7, 15, 31, 63].map(c => { const a = []; for (let i = 0; i < (c + 2) * (c + 2); i++) a.push(r()); return [c, a]; });
    const sm = t => t * t * (3 - 2 * t);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let v = 0, amp = 0.5; oct.forEach(([c, a]) => { const fx = x / nw * c, fy = y / nh * c, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy), w = c + 2, q = a[iy * w + ix] * (1 - tx) + a[iy * w + ix + 1] * tx, z = a[(iy + 1) * w + ix] * (1 - tx) + a[(iy + 1) * w + ix + 1] * tx; v += (q * (1 - ty) + z * ty) * amp; amp /= 2; });
      const k = (y * nw + x) * 4, e = Math.max(0, v - 0.5) * 2.4; im.data[k] = 186; im.data[k + 1] = 192; im.data[k + 2] = 205; im.data[k + 3] = Math.min(34, e * 80);
    }
    ng.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(n, 0, 0, W, H);
    const count = Math.round(W * H / 1500);
    for (let i = 0; i < count; i++) { const a = r() ** 3, x = r() * W, y = r() * H; g.fillStyle = `rgba(235,240,250,${0.12 + a * 0.6})`; g.beginPath(); g.arc(x, y, 0.35 + a * 0.75, 0, TAU); g.fill(); }
    for (let i = 0; i < Math.round(W / 110); i++) S.star(g, r() * W, r() * H, 0.8 + r() * 0.8, 0.45 + r() * 0.4, "235,240,250");
  };
  S.star = function (g, x, y, s, a, c) {
    const l = s * 6, gr = g.createRadialGradient(x, y, 0, x, y, l); gr.addColorStop(0, `rgba(${c},${a * 0.5})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.beginPath(); g.arc(x, y, l, 0, TAU); g.fill();
    g.strokeStyle = `rgba(${c},${a * 0.45})`; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x - l * 0.9, y); g.lineTo(x + l * 0.9, y); g.moveTo(x, y - l * 0.9); g.lineTo(x, y + l * 0.9); g.stroke();
    g.fillStyle = `rgba(255,255,255,${a})`; g.beginPath(); g.arc(x, y, s * 0.75, 0, TAU); g.fill();
  };

  /* ---------- alleen tekenen als het zichtbaar is ---------- */
  S.loop = function (cv, frame) {
    if (cv._stop) cv._stop();
    let on = false, id = 0, last = 0, dead = false;
    const tick = t => { id = 0; if (!on || dead || !cv.isConnected) return; if (t - last > 28) { frame(t); last = t; } id = requestAnimationFrame(tick); };
    const io = new IntersectionObserver(e => { on = e[0].isIntersecting && !still.matches; if (on && !id) id = requestAnimationFrame(tick); });
    io.observe(cv); frame(0); cv._stop = () => { dead = true; io.disconnect(); cancelAnimationFrame(id); };
  };

  /* ---------- horizon: de vermogenslijn als rand van licht ---------- */
  S.horizon = function (g, W, H, o) {
    const { pts, dep, bm, top, base, up } = o, n = pts.length, ex = pts[n - 1][0], ey = pts[n - 1][1], warm = up ? "255,138,61" : "255,79,99", hot = up ? "255,214,170" : "255,196,196";
    const path = a => { g.beginPath(); a.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); };
    g.globalCompositeOperation = "lighter";
    let gr = g.createRadialGradient(ex, ey, 0, ex, ey, H * 0.62); gr.addColorStop(0, `rgba(${warm},.30)`); gr.addColorStop(0.25, `rgba(${warm},.10)`); gr.addColorStop(0.6, "rgba(255,79,163,.035)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
    // de donkere planeet onder de lijn dekt de sterren af
    path(pts); g.lineTo(ex, H); g.lineTo(pts[0][0], H); g.closePath(); g.save(); g.clip();
    gr = g.createLinearGradient(0, top, 0, base); gr.addColorStop(0, "rgba(5,6,8,.9)"); gr.addColorStop(1, "rgba(0,0,0,.98)"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // gordijn van licht: één draad per paar pixels, vervagend naar beneden
    for (let i = 0; i < n; i += Math.max(1, Math.round(n / (W / 3.2)))) { const [x, y] = pts[i], f = (x - pts[0][0]) / Math.max(1, ex - pts[0][0]), len = (base - y) * (0.35 + 0.6 * f); const lg = g.createLinearGradient(0, y, 0, y + len); lg.addColorStop(0, `rgba(${f > 0.7 ? hot : "225,232,245"},${0.05 + 0.2 * f * f})`); lg.addColorStop(1, "rgba(200,210,230,0)"); g.strokeStyle = lg; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + len); g.stroke(); }
    g.restore();
    // ingelegd en index
    if (dep) { path(dep); g.strokeStyle = "rgba(200,206,214,.42)"; g.lineWidth = 1; g.stroke(); }
    if (bm) { path(bm); g.setLineDash([2, 5]); g.strokeStyle = "rgba(143,176,255,.8)"; g.lineWidth = 1.3; g.stroke(); g.setLineDash([]); }
    // de lijn zelf, in lagen
    const lg = g.createLinearGradient(pts[0][0], 0, ex, 0); lg.addColorStop(0, "rgba(190,196,206,.35)"); lg.addColorStop(0.55, "rgba(235,239,246,.85)"); lg.addColorStop(0.9, `rgba(${hot},1)`); lg.addColorStop(1, "#fff");
    g.lineJoin = "round"; g.lineCap = "round"; g.globalCompositeOperation = "lighter";
    [[16, 0.035], [8, 0.07], [3.5, 0.2]].forEach(([w, a]) => { path(pts); g.globalAlpha = a; g.strokeStyle = lg; g.lineWidth = w; g.stroke(); });
    g.globalAlpha = 1; path(pts); g.strokeStyle = lg; g.lineWidth = 1.6; g.stroke();
    // lichtbron: vandaag
    gr = g.createLinearGradient(ex - W * 0.24, 0, ex + W * 0.16, 0); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.6, `rgba(${hot},.65)`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(ex - W * 0.24, ey - 0.6, W * 0.4, 1.2);
    gr = g.createLinearGradient(0, ey - H * 0.32, 0, ey + H * 0.32); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.5, `rgba(${hot},.4)`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(ex - 0.5, ey - H * 0.32, 1, H * 0.64);
    gr = g.createRadialGradient(ex, ey, 0, ex, ey, 46); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.1, `rgba(${hot},.95)`); gr.addColorStop(0.35, `rgba(${warm},.35)`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.beginPath(); g.arc(ex, ey, 46, 0, TAU); g.fill();
    g.globalCompositeOperation = "source-over";
  };

  /* ---------- planetenstelsel: posities rond je portfolio ---------- */
  S.orbits = function (cv, items, onPick) {
    const W = cv.parentElement.clientWidth, H = cv.parentElement.clientHeight; if (!W) return;
    let g = S.fit(cv, W, H); const cx = W / 2, cy = H * 0.52, tilt = W < 640 ? 0.85 : 0.4, R0 = 54, R1 = Math.min(W * 0.46, H * 0.5 / tilt * 0.94), mx = Math.max(...items.map(i => i.value)), r = rng(7), sc = W < 640 ? 0.7 : 1;
    const ord = [...items].sort((a, b) => b.corr - a.corr), pl = ord.map((it, k) => ({ it, R: R0 + (R1 - R0) * (k + 0.75) / ord.length, s: (5 + 19 * Math.sqrt(it.value / mx)) * sc, a: k * 2.399 + r() * 0.4, v: 0.000055 / (0.6 + k * 0.14), x: 0, y: 0 }));
    let hov = null; const dust = Array.from({ length: 420 }, () => ({ R: R0 + (R1 - R0) * r(), a: r() * TAU, s: r() }));
    const frame = t => {
      g.clearRect(0, 0, W, H);
      dust.forEach(d => { const a = d.a + t * 0.00002 / (0.3 + d.R / R1); g.fillStyle = `rgba(210,218,232,${0.05 + d.s * 0.16})`; g.fillRect(cx + Math.cos(a) * d.R, cy + Math.sin(a) * d.R * tilt, 1, 1); });
      pl.forEach(p => { g.strokeStyle = hov === p ? "rgba(255,190,140,.6)" : "rgba(210,218,232,.11)"; g.lineWidth = 1; g.beginPath(); g.ellipse(cx, cy, p.R, p.R * tilt, 0, 0, TAU); g.stroke(); const a = p.a + t * p.v; p.x = cx + Math.cos(a) * p.R; p.y = cy + Math.sin(a) * p.R * tilt; p.z = Math.sin(a); });
      const sun = () => { g.globalCompositeOperation = "lighter"; let q = g.createRadialGradient(cx, cy, 0, cx, cy, 130 * sc); q.addColorStop(0, "rgba(255,255,255,1)"); q.addColorStop(0.09, "rgba(255,226,190,.95)"); q.addColorStop(0.2, "rgba(255,138,61,.42)"); q.addColorStop(0.5, "rgba(255,79,163,.08)"); q.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = q; g.beginPath(); g.arc(cx, cy, 130 * sc, 0, TAU); g.fill(); g.globalCompositeOperation = "source-over"; };
      const planet = p => {
        const { x, y, s } = p, dx = cx - x, dy = cy - y, d = Math.hypot(dx, dy) || 1, lx = x + dx / d * s * 0.55, ly = y + dy / d * s * 0.55, up = p.it.ret >= 0, m = Math.min(1, Math.abs(p.it.ret) / 0.4), c = up ? [120 - 70 * m, 205 + 20 * m, 165 - 20 * m] : [225 + 20 * m, 130 - 45 * m, 130 - 40 * m], base = c.map(v => Math.round(200 + (v - 200) * (0.35 + 0.65 * m)));
        g.fillStyle = "#000"; g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill();
        const q = g.createRadialGradient(lx, ly, 0, lx, ly, s * 1.75); q.addColorStop(0, "#fff"); q.addColorStop(0.18, `rgb(${base})`); q.addColorStop(0.62, `rgba(${base.map(v => Math.round(v * 0.32))},1)`); q.addColorStop(1, "#050608"); g.fillStyle = q; g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill();
        g.strokeStyle = `rgba(${base},.5)`; g.lineWidth = 0.7; g.stroke();
        g.textAlign = "center"; g.font = `500 ${W < 640 ? 11 : 12.5}px ${S.ff()}`; g.fillStyle = hov === p ? "#fff" : "rgba(236,239,243,.92)"; g.fillText(p.it.sym, x, y + s + 15); if (W >= 640 || hov === p) { g.font = `400 11.5px ${S.ff()}`; g.fillStyle = up ? "#2bd57f" : "#ff5560"; g.fillText(p.it.label, x, y + s + 29); }
      };
      pl.filter(p => p.z < 0).sort((a, b) => a.z - b.z).forEach(planet); sun(); pl.filter(p => p.z >= 0).sort((a, b) => a.z - b.z).forEach(planet);
    };
    const near = e => { const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let m = null, md = 34; pl.forEach(p => { const d = Math.hypot(p.x - x, p.y - y) - p.s; if (d < md) { md = d; m = p; } }); return m; };
    cv.onpointermove = e => { const p = near(e); if (p !== hov) { hov = p; cv.style.cursor = p ? "pointer" : "default"; if (still.matches) frame(0); } }; cv.onpointerleave = () => { hov = null; }; cv.onclick = e => { const p = near(e); if (p) onPick(p.it.sym); };
    S.loop(cv, frame);
  };

  /* ---------- constellatie: wie beweegt met wie mee ---------- */
  S.globe = function (cv, names, M) {
    const W = cv.parentElement.clientWidth, H = cv.parentElement.clientHeight; if (!W) return;
    const g = S.fit(cv, W, H), cx = W / 2, cy = H / 2, R = Math.min(W * (W < 500 ? 0.33 : 0.4), H * 0.375), n = names.length;
    let P = names.map((_, i) => { const y = 1 - (i + 0.5) / n * 2, q = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * q, y, Math.sin(a) * q]; });
    // sterke samenhang trekt naar elkaar toe, de rest duwt weg
    for (let it = 0; it < 240; it++) P = P.map((p, i) => { const f = [0, 0, 0]; P.forEach((q, j) => { if (i === j) return; const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(...d) || 1e-3, want = 0.42 + 1.35 * (1 - Math.max(0, M[i][j])), k = (l - want) * 0.03; for (let c = 0; c < 3; c++) f[c] += d[c] / l * k; }); const v = p.map((x, c) => x + f[c]), l = Math.hypot(...v) || 1; return v.map(x => x / l); });
    const links = []; let best = null; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (M[i][j] < 0.32) continue; const l = { i, j, r: M[i][j] }; links.push(l); if (!best || l.r > best.r) best = l; }
    const slerp = (a, b, t, lift) => { const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), th = Math.acos(dot) || 1e-4, s1 = Math.sin((1 - t) * th) / Math.sin(th), s2 = Math.sin(t * th) / Math.sin(th), k = 1 + lift * Math.sin(Math.PI * t); return [0, 1, 2].map(c => (a[c] * s1 + b[c] * s2) * k); };
    let drag = null, off = 0.6; const rot = (p, a) => { const c = Math.cos(a), s = Math.sin(a), x = p[0] * c + p[2] * s, z = -p[0] * s + p[2] * c, y = p[1] * 0.955 - z * 0.296; return [x, y, p[1] * 0.296 + z * 0.955]; };
    const dots = Array.from({ length: 520 }, (_, i) => { const y = 1 - (i + 0.5) / 520 * 2, q = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * q, y, Math.sin(a) * q]; });
    const frame = t => {
      const a = off + t * 0.00011; g.clearRect(0, 0, W, H); g.globalCompositeOperation = "lighter";
      const q = g.createRadialGradient(cx, cy, R * 0.86, cx, cy, R * 1.32); q.addColorStop(0, "rgba(143,176,255,0)"); q.addColorStop(0.32, "rgba(143,176,255,.13)"); q.addColorStop(1, "rgba(143,176,255,0)"); g.fillStyle = q; g.fillRect(0, 0, W, H);
      dots.forEach(p => { const z = rot(p, a); g.fillStyle = `rgba(200,212,240,${z[2] > 0 ? 0.26 : 0.07})`; g.fillRect(cx + z[0] * R, cy + z[1] * R, 1, 1); });
      links.forEach(l => { const hot = l === best; [0, 0.012].forEach((e, k) => { if (k && l.r < 0.5) return; g.beginPath(); let zs = 0; for (let s = 0; s <= 26; s++) { const p = rot(slerp(P[l.i], P[l.j], s / 26, 0.09 + e), a); zs += p[2]; s ? g.lineTo(cx + p[0] * R, cy + p[1] * R) : g.moveTo(cx + p[0] * R, cy + p[1] * R); } const f = zs / 27 > 0 ? 1 : 0.28; g.strokeStyle = hot ? `rgba(255,150,80,${0.95 * f})` : `rgba(205,218,250,${(l.r - 0.25) * 0.95 * f})`; g.lineWidth = hot ? 1.8 : 0.6 + l.r * 0.9; g.stroke(); }); });
      g.globalCompositeOperation = "source-over";
      P.map((p, i) => ({ i, p: rot(p, a) })).sort((x, y) => x.p[2] - y.p[2]).forEach(({ i, p }) => { const x = cx + p[0] * R, y = cy + p[1] * R, f = 0.35 + 0.65 * (p[2] + 1) / 2, hot = best && (best.i === i || best.j === i); S.star(g, x, y, hot ? 2.6 : 2, f, hot ? "255,170,110" : "190,208,255"); g.font = `500 12.5px ${S.ff()}`; g.textAlign = p[0] > 0 ? "left" : "right"; g.fillStyle = `rgba(240,243,248,${f})`; g.fillText(names[i], x + (p[0] > 0 ? 12 : -12), y + 4); });
    };
    cv.onpointerdown = e => { drag = { x: e.clientX, o: off }; cv.setPointerCapture(e.pointerId); }; cv.onpointermove = e => { if (drag) { off = drag.o + (e.clientX - drag.x) * 0.006; if (still.matches) frame(0); } }; cv.onpointerup = cv.onpointercancel = () => { drag = null; };
    S.loop(cv, frame);
  };

  /* ---------- toekomst: waaier van gesimuleerde levenslopen ---------- */
  S.cone = function (g, o) {
    const { X, Y, c, m } = o; g.globalCompositeOperation = "lighter"; g.lineWidth = 0.7;
    for (let k = 0; k < Math.min(o.W < 700 ? 60 : 150, c.paths.length); k++) { const a = c.paths[k]; g.strokeStyle = "rgba(170,190,235,.13)"; g.beginPath(); for (let i = 0; i <= m; i += Math.max(1, Math.floor(m / 160))) i ? g.lineTo(X(i), Y(a[i])) : g.moveTo(X(i), Y(a[i])); g.stroke(); }
    const line = (a, w, col, dash) => { g.setLineDash(dash || []); g.beginPath(); a.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.strokeStyle = col; g.lineWidth = w; g.stroke(); g.setLineDash([]); };
    line(c.p90, 1, "rgba(200,212,240,.5)", [2, 4]); line(c.p10, 1, "rgba(200,212,240,.5)", [2, 4]); [[14, 0.05], [6, 0.1]].forEach(([w, a]) => line(c.p50, w, `rgba(255,150,80,${a})`)); line(c.p50, 1.8, "#ffd9b5"); g.globalCompositeOperation = "source-over";
  };
  root.SCENE = S;
})(window);
