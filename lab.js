/* Pensioenplan — verdieping.
   Pure berekeningen bovenop core.js: risico, gedrag, kunde of geluk, en "wat als".
   Correlaties en beta gebruiken weekrendementen: Amsterdam/Xetra sluit uren eerder dan New York,
   waardoor dagrendementen de samenhang te laag inschatten. */
(function (root) {
  "use strict";
  const LAB = {};
  const sum = a => a.reduce((s, x) => s + x, 0);
  const mean = a => (a.length ? sum(a) / a.length : 0);
  const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1)); };
  const cov = (a, b) => { const n = Math.min(a.length, b.length); if (n < 2) return 0; const ma = mean(a), mb = mean(b); let s = 0; for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[i] - mb); return s / (n - 1); };
  const corr = (a, b) => { const d = sd(a) * sd(b); return d ? cov(a, b) / d : 0; };
  const quant = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), p = (s.length - 1) * q, l = Math.floor(p); return s[l] + (s[Math.min(s.length - 1, l + 1)] - s[l]) * (p - l); };
  // normale verdeling (Abramowitz-Stegun) voor de kans dat iets toeval is
  const cdf = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
  LAB.stats = { sum, mean, sd, cov, corr, quant, cdf };

  // eigenwaarden van een symmetrische matrix (Jacobi), voor het aantal onafhankelijke weddenschappen
  function eigen(M) {
    const n = M.length, A = M.map(r => r.slice());
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] ** 2;
      if (off < 1e-14) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-15) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - s * b; A[k][q] = s * a + c * b; }
        for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - s * b; A[q][k] = s * a + c * b; }
      }
    }
    return A.map((r, i) => r[i]);
  }

  LAB.run = function (PF, prices) {
    const X = PF.raw, n = X.n, L = n - 1, out = {};
    const V = PF.series.map(r => r[0]), DEP = PF.series.map(r => r[1]), BM = PF.series.map(r => r[2]), IDX = PF.series.map(r => r[4]), BMI = PF.series.map(r => r[5]);
    const wd = i => new Date(X.iso(i) + "T00:00:00Z").getUTCDay();
    const byKey = {}; PF.positions.forEach(p => { byKey[p.key] = p; });
    const open = PF.positions.filter(p => p.open);
    const total = V[L], inv = sum(open.map(p => p.value)), gain = total - DEP[L];

    /* ---- dagen ---- */
    const days = [];
    for (let i = 1; i < n; i++) {
      const w = wd(i); if (w === 0 || w === 6) continue;
      const base = V[i - 1]; if (base < 50) continue;
      days.push({ i, r: IDX[i] / IDX[i - 1] - 1, e: (V[i] - V[i - 1]) - (DEP[i] - DEP[i - 1]), b: BMI[i] / BMI[i - 1] - 1 });
    }
    out.days = days;
    const rk = days.filter(d => V[d.i - 1] >= 500);
    const srt = [...rk].sort((a, b) => b.r - a.r);
    const chain = f => rk.filter(f).reduce((p, d) => p * (1 + d.r), 1) - 1;
    const top5 = new Set(srt.slice(0, 5).map(d => d.i)), bot5 = new Set(srt.slice(-5).map(d => d.i));
    out.dayStats = { n: rk.length, green: rk.filter(d => d.r > 0).length, best: srt[0], worst: srt[srt.length - 1], all: chain(() => true), noBest: chain(d => !top5.has(d.i)), noWorst: chain(d => !bot5.has(d.i)),
      topEur: sum(rk.filter(d => top5.has(d.i)).map(d => d.e)) };
    let under = 0, counted = 0, low = { v: 0, i: 0 };
    for (let i = 1; i < n; i++) { if (DEP[i] < 100) continue; counted++; const g = V[i] - DEP[i]; if (g < 0) under++; if (g < low.v) low = { v: g, i }; }
    out.water = { above: 1 - under / Math.max(1, counted), low };

    /* ---- weekreeksen ---- */
    const weeks = []; for (let i = 0; i < n; i++) if (wd(i) === 5) weeks.push(i);
    const weekly = arr => { const o = []; for (let k = 1; k < weeks.length; k++) o.push(arr[weeks[k]] / arr[weeks[k - 1]] - 1); return o; };
    const from = weeks.findIndex(i => V[i] >= 500), ri = weekly(IDX).slice(Math.max(0, from)), rb = weekly(BMI).slice(Math.max(0, from));
    const beta = cov(ri, rb) / (sd(rb) ** 2 || 1), ex = ri.map((r, i) => r - rb[i]), tstat = sd(ex) ? mean(ex) / (sd(ex) / Math.sqrt(ex.length)) : 0;
    const upW = rb.map((b, i) => [b, ri[i]]).filter(x => x[0] > 0), dnW = rb.map((b, i) => [b, ri[i]]).filter(x => x[0] < 0);
    out.skill = { weeks: ex.length, beta, corr: corr(ri, rb), t: tstat, pLuck: 1 - cdf(tstat), perWeek: mean(ex), te: sd(ex) * Math.sqrt(52), years: mean(ex) ? (2 * sd(ex) / Math.abs(mean(ex))) ** 2 / 52 : null,
      up: mean(upW.map(x => x[1])) / mean(upW.map(x => x[0])), down: mean(dnW.map(x => x[1])) / mean(dnW.map(x => x[0])), vol: sd(ri) * Math.sqrt(52), bvol: sd(rb) * Math.sqrt(52), beatWeeks: ex.filter(x => x > 0).length };

    /* ---- risico per positie, met de portefeuille van vandaag over het hele koersverleden ---- */
    const hist = {}, W = open.map(p => p.value / inv);
    open.forEach(p => { hist[p.key] = weekly(X.pxEur(p.key)); });
    const C = open.map(a => open.map(b => cov(hist[a.key], hist[b.key]))), R = open.map(a => open.map(b => corr(hist[a.key], hist[b.key])));
    const pv = sum(W.map((w, i) => w * sum(W.map((v, j) => v * C[i][j])))), psd = Math.sqrt(pv);
    const mrc = W.map((w, i) => w * sum(W.map((v, j) => v * C[i][j])) / pv);
    const bw = weekly(BMI);
    out.risk = open.map((p, i) => ({ key: p.key, sym: p.sym, name: p.name, w: W[i], share: mrc[i], vol: sd(hist[p.key]) * Math.sqrt(52), beta: cov(hist[p.key], bw) / (sd(bw) ** 2 || 1), corr: corr(hist[p.key], bw), value: p.value }));
    out.corr = { keys: open.map(p => p.sym), m: R };
    // aantal onafhankelijke weddenschappen: entropie van de risicodelen langs de hoofdassen
    const S = open.map((a, i) => open.map((b, j) => W[i] * W[j] * C[i][j])), ev = eigen(S).map(x => Math.max(0, x)), se = sum(ev), pr = ev.map(x => x / se).filter(x => x > 1e-9);
    out.bets = { n: open.length, eff: Math.exp(-sum(pr.map(x => x * Math.log(x)))), weight: 1 / sum(W.map(w => w * w)), div: sum(W.map((w, i) => w * Math.sqrt(C[i][i]))) / psd };
    const pairs = []; for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) pairs.push({ a: open[i], b: open[j], r: R[i][j] });
    pairs.sort((a, b) => b.r - a.r); out.pairs = { twin: pairs[0] || null, opp: pairs[pairs.length - 1] || null, all: pairs };

    // slechte dagen met de posities van nu
    const now = []; for (let i = 1; i < n; i++) { const w = wd(i); if (w === 0 || w === 6) continue; now.push({ i, e: sum(open.map(p => { const a = X.pxEur(p.key); return p.value * (a[i] / a[i - 1] - 1); })) }); }
    const es = now.map(d => d.e);
    let pk = 1, cum = 1, dd = 0, ddi = 0, pki = 0, pks = 0;
    now.forEach(d => { cum *= 1 + d.e / inv; if (cum > pk) { pk = cum; pki = d.i; } if (cum / pk - 1 < dd) { dd = cum / pk - 1; ddi = d.i; pks = pki; } });
    out.tail = { var95: quant(es, 0.05), cvar: mean(es.filter(e => e <= quant(es, 0.05))), worst: now.reduce((a, b) => (b.e < a.e ? b : a), { e: 0, i: 0 }), dd, ddFrom: pks, ddTo: ddi, vol: psd * Math.sqrt(52) };
    const pbeta = sum(W.map((w, i) => w * out.risk[i].beta));
    out.stress = [-10, -20, -35, -50].map(d => ({ d, e: inv * pbeta * d / 100 })); out.pbeta = pbeta;

    /* ---- gedrag ---- */
    const buys = X.trades.filter(t => t.qty > 0), sells = X.trades.filter(t => t.qty < 0);
    out.timing = buys.map(t => {
      const a = X.pxEur(t.key), lo = Math.max(0, t.i - 20), hi = Math.min(L, t.i + 20), w = a.slice(lo, hi + 1), mn = Math.min(...w), mx = Math.max(...w);
      return { key: t.key, i: t.i, eur: -t.eur, pos: mx > mn ? (a[t.i] - mn) / (mx - mn) : 0.5, full: t.i + 20 <= L, since: a[L] / a[t.i] - 1 };
    });
    const tf = out.timing.filter(t => t.full && t.i >= 5); out.timingAvg = tf.length ? sum(tf.map(t => t.pos * t.eur)) / sum(tf.map(t => t.eur)) : 0.5;
    out.sells = sells.map(t => { const a = X.pxEur(t.key), q = -t.qty; return { key: t.key, i: t.i, qty: q, got: t.eur, now: q * a[L], diff: t.eur - q * a[L] }; });
    out.sellNet = sum(out.sells.map(s => s.diff));
    // bijkopen: onder of boven de eigen gemiddelde aankoopprijs?
    const st = {}; let dip = 0, chase = 0; const held = [];
    X.trades.forEach(t => {
      const p = st[t.key] = st[t.key] || { q: 0, c: 0, lots: [] };
      if (t.qty > 0) { if (p.q > 1e-9) { (-t.eur / t.qty < p.c / p.q ? dip++ : chase++); } p.q += t.qty; p.c += -t.eur; p.lots.push({ q: t.qty, i: t.i, u: -t.eur / t.qty }); }
      else { let q = -t.qty; const u = t.eur / q; while (q > 1e-9 && p.lots.length) { const l = p.lots[0], m = Math.min(q, l.q); held.push({ key: t.key, d: t.i - l.i, win: u > l.u, e: (u - l.u) * m }); l.q -= m; q -= m; if (l.q < 1e-9) p.lots.shift(); } const avg = p.q ? p.c / p.q : 0; p.c -= avg * -t.qty; p.q += t.qty; }
    });
    out.adds = { dip, chase }; out.held = held;
    const hw = held.filter(h => h.win), hl = held.filter(h => !h.win); out.holdWin = mean(hw.map(h => h.d)); out.holdLoss = mean(hl.map(h => h.d)); out.nWin = hw.length; out.nLoss = hl.length;

    // elke keuze tegenover hetzelfde geld in de index
    const picks = PF.positions.map(p => {
      const tt = X.trades.filter(t => t.key === p.key), buy = -sum(tt.filter(t => t.qty > 0).map(t => t.eur)), sell = sum(tt.filter(t => t.qty < 0).map(t => t.eur));
      const u = X.bm ? sum(tt.map(t => -t.eur / X.bm[t.i])) : 0, pl = p.value + sell + p.div - buy, spl = X.bm ? u * X.bm[L] + sell - buy : 0;
      return { key: p.key, sym: p.sym, name: p.name, type: p.type, open: p.open, buy, pl, spl, diff: pl - spl, ret: buy ? pl / buy : 0, n: tt.length, first: tt.length ? tt[0].i : 0, last: p.open ? L : tt[tt.length - 1].i };
    }).sort((a, b) => b.diff - a.diff);
    out.picks = picks; out.pickSum = { n: picks.length, better: picks.filter(p => p.diff > 0).length, stocks: sum(picks.filter(p => p.type !== "ETF").map(p => p.diff)), etf: sum(picks.filter(p => p.type === "ETF").map(p => p.diff)) };
    const bySize = [...picks].sort((a, b) => b.buy - a.buy), h = Math.floor(bySize.length / 2), wr = a => sum(a.map(p => p.pl)) / Math.max(1, sum(a.map(p => p.buy)));
    out.size = { big: wr(bySize.slice(0, h)), small: wr(bySize.slice(h)), n: h };
    const best = [...picks].sort((a, b) => b.pl - a.pl); out.star = { p: best[0], share: gain ? best[0].pl / gain : 0, top3: gain ? sum(best.slice(0, 3).map(p => p.pl)) / gain : 0 };

    /* ---- wat als: zelfde stortingen, andere bestemming ---- */
    const uni = [["Jij", V]]; if (X.bm) uni.push(["S&P 500", BM]);
    (root.PP.universes || []).forEach(([sym, name]) => {
      const d = X.daily(sym); if (!d) return; const cur = (prices[sym] && prices[sym].currency) || "EUR"; let u = 0, k = 0; const a = new Array(n);
      for (let i = 0; i < n; i++) { const px = X.toEur(d[i], cur, i); while (k < X.flows.length && X.flows[k].i <= i) { u += X.flows[k].eur / px; k++; } a[i] = u * px; } uni.push([name, a]);
    });
    { let v = 0, k = 0; const a = new Array(n), g = Math.pow(1.02, 1 / 365); for (let i = 0; i < n; i++) { v *= g; while (k < X.flows.length && X.flows[k].i <= i) { v += X.flows[k].eur; k++; } a[i] = v; } uni.push(["Spaarrekening 2%", a]); }
    out.uni = uni.map(([name, a]) => ({ name, a, end: a[L] })).sort((x, y) => y.end - x.end);

    /* ---- winst uit elkaar getrokken ---- */
    let fx = 0; const eu = X.daily("EURUSD=X");
    if (eu) for (let i = 1; i < n; i++) PF.positions.forEach(p => { const q = X.qtyDay[p.key][i - 1]; if (!q || p.cur !== "USD") return; const usd = X.pxEur(p.key)[i - 1] * eu[i - 1]; fx += q * usd * (1 / eu[i] - 1 / eu[i - 1]); });
    out.fx = fx;
    // sneeuwbal: vanaf welk vermogen verdient je geld meer dan je zelf inlegt?
    const lastYear = X.flows.filter(f => f.i > L - 365), perMonth = sum(lastYear.map(f => f.eur)) / 12, r = PF.forecast.rate / 100;
    let v = total, m = 0; while (v * (Math.pow(1 + r, 1 / 12) - 1) < perMonth && m < 900) { v = v * Math.pow(1 + r, 1 / 12) + perMonth; m++; }
    out.snow = { perMonth, now: total * (Math.pow(1 + r, 1 / 12) - 1), need: r ? perMonth / (Math.pow(1 + r, 1 / 12) - 1) : null, months: m };
    out.gain = gain; out.total = total; out.inv = inv;
    const fees = PF.fees.trans + PF.fees.fx + PF.fees.other + PF.fees.revolut; out.fees = { total: fees, ofGain: gain > 0 ? fees / (gain + fees) : null };
    const small = buys.filter(t => -t.eur < 100), bigb = buys.filter(t => -t.eur >= 250), fr = a => sum(a.map(t => t.fee)) / Math.max(1, sum(a.map(t => -t.eur)));
    out.feeSize = { small: fr(small), big: fr(bigb), ns: small.length, nb: bigb.length };
    return out;
  };

  /* Toekomst met onzekerheid: 400 gesimuleerde levenslopen (vaste startwaarde, dus steeds hetzelfde beeld) */
  LAB.cone = function (v0, perMonth, rate, vol, months) {
    let s = 20260312; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const K = 400, sm = vol / Math.sqrt(12), mu = Math.log(1 + rate / 100) / 12; const P = []; // het ingestelde rendement is de middelste uitkomst
    for (let k = 0; k < K; k++) { let v = v0; const a = new Float64Array(months + 1); a[0] = v; for (let m = 1; m <= months; m++) { v = v * Math.exp(mu + sm * gauss()) + perMonth; a[m] = v; } P.push(a); }
    const q = [0.1, 0.25, 0.5, 0.75, 0.9].map(p => { const o = new Array(months + 1); for (let m = 0; m <= months; m++) o[m] = 0; return o; });
    for (let m = 0; m <= months; m++) { const c = P.map(a => a[m]).sort((x, y) => x - y); [0.1, 0.25, 0.5, 0.75, 0.9].forEach((p, j) => { q[j][m] = c[Math.floor(p * (K - 1))]; }); }
    return { p10: q[0], p25: q[1], p50: q[2], p75: q[3], p90: q[4], paths: P };
  };
  root.LAB = LAB;
})(typeof window !== "undefined" ? window : globalThis);
