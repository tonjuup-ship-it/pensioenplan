/* Pensioenplan — app: inloggen, gegevens, koersen, import en het dashboard zelf. */
(function () {
const SUPABASE_URL = "https://libwmmhfnicwzodcnfra.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxpYndtbWhmbmljd3pvZGNuZnJhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUwNjYwMTksImV4cCI6MjEwMDY0MjAxOX0.rC42sKZhkUk5dVC6iECMOHm_3hTHT7FJoGAsWcAV7ro";
const FN_URL = SUPABASE_URL + "/functions/v1/pp-prices";
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
const PP = window.PP;
const MOCK = window.PP_MOCK || null;
const $ = id => document.getElementById(id);
let sb = null, USER = null, RAW = null, PRICES = {}, SETTINGS = {}, IMPORTS = [], PRICE_ERR = null;

function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function todayISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function loader(txt) { $("loader").hidden = false; $("loaderTxt").textContent = txt; }
let toastT = 0;
function toast(msg, ms) { const t = $("toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), ms || 3000); }

/* ------------------------------------------------------------------ opstarten & inloggen */
async function boot() {
  if (MOCK) {
    USER = { id: "mock", email: MOCK.email || "test@lokaal" };
    RAW = MOCK.raw; PRICES = MOCK.prices || {}; SETTINGS = MOCK.settings || {}; IMPORTS = MOCK.imports || [];
    return start();
  }
  if (!window.supabase || !PP) { loader("Kan de app niet laden. Controleer je internetverbinding en ververs de pagina."); return; }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  let recovering = /type=recovery/.test(location.hash);
  sb.auth.onAuthStateChange(ev => {
    if (ev === "PASSWORD_RECOVERY") { recovering = true; showRecover(); }
    if (ev === "SIGNED_OUT") location.replace(location.pathname);
  });
  const { data: { session } } = await sb.auth.getSession();
  if (recovering) return showRecover();
  if (!session) return showLogin();
  USER = session.user;
  await load();
}

function authMsg(id, txt, kind) { const m = $(id); m.hidden = !txt; m.textContent = txt || ""; m.className = "msg " + (kind || ""); }
function showLogin() {
  $("loader").hidden = true; $("auth").hidden = false; $("loginForm").hidden = false; $("recoverForm").hidden = true;
  $("lEmail").focus();
  $("loginForm").onsubmit = async e => {
    e.preventDefault(); authMsg("lMsg", "");
    const btn = $("lBtn"); btn.disabled = true; btn.textContent = "Bezig…";
    const { data, error } = await sb.auth.signInWithPassword({ email: $("lEmail").value.trim(), password: $("lPass").value });
    btn.disabled = false; btn.textContent = "Inloggen";
    if (error) { authMsg("lMsg", /invalid login/i.test(error.message) ? "E-mailadres of wachtwoord klopt niet." : error.message, "err"); return; }
    $("lPass").value = ""; $("auth").hidden = true; USER = data.user; await load();
  };
  $("forgot").onclick = async () => {
    const em = $("lEmail").value.trim();
    if (!em) { authMsg("lMsg", "Vul eerst je e-mailadres in.", "err"); return; }
    const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname });
    authMsg("lMsg", error ? error.message : "Check je mail: je krijgt een link om een nieuw wachtwoord te kiezen.", error ? "err" : "ok");
  };
}
function showRecover() {
  $("loader").hidden = true; $("app").hidden = true; $("auth").hidden = false; $("loginForm").hidden = true; $("recoverForm").hidden = false;
  $("recoverForm").onsubmit = async e => {
    e.preventDefault();
    const p1 = $("rPass1").value, p2 = $("rPass2").value;
    if (p1.length < 8) return authMsg("rMsg", "Kies een wachtwoord van minstens 8 tekens.", "err");
    if (p1 !== p2) return authMsg("rMsg", "De twee wachtwoorden zijn niet gelijk.", "err");
    const { error } = await sb.auth.updateUser({ password: p1 });
    if (error) return authMsg("rMsg", error.message, "err");
    authMsg("rMsg", "Je nieuwe wachtwoord is opgeslagen.", "ok");
    setTimeout(() => location.replace(location.pathname), 1200);
  };
}

/* ------------------------------------------------------------------ gegevens ophalen */
async function selectAll(table) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select("*").range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
async function load() {
  loader("Je gegevens ophalen…");
  try {
    const timeout = new Promise((_, no) => setTimeout(() => no(new Error("de database reageert niet. Mogelijk staat je Supabase-project op pauze; zet het weer aan via supabase.com en ververs deze pagina")), 20000));
    const [ins, tr, ca, pr, se, im] = await Promise.race([timeout, Promise.all([
      selectAll("pp_instruments"), selectAll("pp_trades"), selectAll("pp_cash"), selectAll("pp_prices"),
      sb.from("pp_settings").select("data").maybeSingle(),
      sb.from("pp_imports").select("kind,filename,rows,added,created_at").order("created_at", { ascending: false }).limit(12)
    ])]);
    RAW = { instruments: ins, trades: tr, cash: ca };
    PRICES = {}; pr.forEach(r => { PRICES[r.symbol] = { currency: r.currency, rows: r.data || [], updated_at: r.updated_at }; });
    SETTINGS = (se.data && se.data.data) || {};
    IMPORTS = im.data || [];
  } catch (e) { loader("Er ging iets mis bij het ophalen van je gegevens: " + (e.message || e)); return; }
  const stale = neededSymbols().filter(isStale);
  if (stale.length) {
    loader("Koersen bijwerken…");
    try { await refreshPrices(stale); }
    catch (e) { PRICE_ERR = "Koersen konden niet worden bijgewerkt (" + (e.message || e) + "). Je ziet de laatst bekende koersen."; }
  }
  start();
}

/* ------------------------------------------------------------------ koersen */
function neededSymbols() {
  const s = new Set(), used = new Set(RAW.trades.map(t => t.ikey)), curs = new Set();
  RAW.instruments.forEach(i => { if (used.has(i.key) && i.yahoo) s.add(i.yahoo); if (i.currency) curs.add(i.currency); });
  s.add(SETTINGS.benchmark || PP.defaults.benchmark); PP.universes.forEach(([y]) => s.add(y));
  RAW.trades.forEach(t => t.currency && curs.add(t.currency));
  RAW.cash.forEach(c => c.currency && curs.add(c.currency));
  Object.values(PRICES).forEach(p => p.currency && curs.add(p.currency));
  curs.forEach(c => { if (c !== "EUR") s.add(c === "GBp" || c === "GBX" ? "EURGBP=X" : `EUR${c}=X`); });
  return [...s];
}
function isStale(sym) {
  const p = PRICES[sym];
  if (!p || !p.rows || !p.rows.length) return true;
  return Date.now() - Date.parse(p.updated_at || 0) > 6 * 36e5;
}
function firstDate() { return RAW.trades.map(t => t.date).concat(RAW.cash.map(c => c.date)).sort()[0] || todayISO(); }
async function callFn(body) {
  if (MOCK) throw new Error("niet beschikbaar in testmodus");
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error("niet ingelogd");
  const r = await fetch(FN_URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token, apikey: SUPABASE_KEY }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("server " + r.status);
  return r.json();
}
async function refreshPrices(syms) {
  const req = {}, f0 = Math.floor(Date.parse(firstDate() + "T00:00:00Z") / 1000) - 20 * 86400;
  syms.forEach(s => {
    const p = PRICES[s], last = p && p.rows && p.rows.length ? p.rows[p.rows.length - 1][0] : null;
    req[s] = last ? Math.floor(Date.parse(last + "T00:00:00Z") / 1000) - 10 * 86400 : f0;
  });
  const j = await callFn({ symbols: req });
  const now = new Date().toISOString(), ups = [], bad = [];
  Object.entries(j.prices || {}).forEach(([s, res]) => {
    if (!res || res.error || !res.rows || !res.rows.length) { bad.push(s); return; }
    const m = new Map(((PRICES[s] && PRICES[s].rows) || []).map(x => [x[0], x[1]]));
    res.rows.forEach(([d, c]) => m.set(d, c));
    const rows = [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    PRICES[s] = { currency: res.currency || (PRICES[s] || {}).currency || null, rows, updated_at: now };
    ups.push({ user_id: USER.id, symbol: s, currency: PRICES[s].currency, data: rows, updated_at: now });
  });
  if (ups.length) { const { error } = await sb.from("pp_prices").upsert(ups, { onConflict: "user_id,symbol" }); if (error) throw error; }
  if (bad.length) PRICE_ERR = `Geen koersen gevonden voor ${bad.join(", ")}. Controleer het koerssymbool onder Data → Effecten.`;
}

/* ------------------------------------------------------------------ importeren */
let pdfLib = null;
function loadScript(src) { return new Promise((ok, fail) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => fail(new Error("kon de PDF-lezer niet laden")); document.head.append(s); }); }
async function pdfLines(file) {
  if (!pdfLib) { await loadScript(PDFJS + "pdf.min.js"); pdfLib = window.pdfjsLib; pdfLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js"; }
  const doc = await pdfLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const items = tc.items.filter(it => it.str && it.str.trim()).map(it => ({ x: it.transform[4], y: it.transform[5], s: it.str }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    let cur = null;
    items.forEach(it => { if (cur && Math.abs(cur.y - it.y) <= 2.5) cur.parts.push(it); else { cur = { y: it.y, parts: [it] }; lines.push(cur); } });
  }
  return lines.map(l => l.parts.sort((a, b) => a.x - b.x).map(p => p.s).join(" ").replace(/\s+/g, " ").trim());
}
async function parseFile(f) {
  if (/\.pdf$/i.test(f.name)) {
    const p = PP.parseRevolutLines(await pdfLines(f));
    if (!p.read) throw new Error("geen Revolut-transacties gevonden in deze PDF");
    return p;
  }
  const text = await f.text(), kind = PP.detect(f.name, text);
  if (kind === "degiro-account") return PP.parseDegiroAccount(text);
  if (kind === "degiro-trades") return PP.parseDegiroTrades(text);
  throw new Error("onbekend bestand: verwacht een Degiro-export (CSV) of een Revolut-afschrift (PDF)");
}
async function saveParsed(p, filename) {
  const have = {}; RAW.instruments.forEach(i => { have[i.key] = i; });
  const ins = p.instruments.map(i => {
    const e = have[i.key] || {};
    const name = e.name ? (i.name && i.name.length > e.name.length && i.name.startsWith(e.name) ? i.name : e.name) : (i.name || null);
    return { user_id: USER.id, key: i.key, isin: e.isin || i.isin || null, name, yahoo: e.yahoo || i.yahoo || null,
      currency: e.currency || i.currency || null, kind: e.kind || i.kind || null, sector: e.sector || null, exchange: e.exchange || i.exchange || null };
  });
  const look = ins.filter(i => !i.yahoo && i.isin);
  if (look.length) {
    try { const j = await callFn({ search: look.map(i => i.isin) }); look.forEach(i => { i.yahoo = PP.pickYahoo(i, (j.search || {})[i.isin]) || null; }); }
    catch (e) { /* zonder koerssymbool werkt het dashboard met de aankoopkoers */ }
  }
  if (ins.length) {
    const { error } = await sb.from("pp_instruments").upsert(ins, { onConflict: "user_id,key" });
    if (error) throw error;
    ins.forEach(i => { have[i.key] = Object.assign(have[i.key] || {}, i); });
    RAW.instruments = Object.values(have);
  }
  const up = async (table, rows) => {
    let n = 0;
    for (let k = 0; k < rows.length; k += 400) {
      const chunk = rows.slice(k, k + 400).map(r => Object.assign({ user_id: USER.id }, r));
      const { data, error } = await sb.from(table).upsert(chunk, { onConflict: "user_id,ext_id", ignoreDuplicates: true }).select("ext_id");
      if (error) throw error;
      n += (data || []).length;
    }
    return n;
  };
  const tr = await up("pp_trades", p.trades), ca = await up("pp_cash", p.cash);
  // handmatige stortingen die nu ook in de export staan, worden samengevoegd
  const man = RAW.cash.filter(c => c.source === "manual"), dep = p.cash.filter(c => c.kind === "deposit" || c.kind === "withdrawal"), kill = [];
  for (const m of man) {
    const hit = dep.find(d => d.broker === m.broker && Math.abs(Number(d.amount) - Number(m.amount)) < 0.005 && Math.abs(Date.parse(d.date) - Date.parse(m.date)) <= 4 * 864e5);
    if (hit) { kill.push(m.ext_id); if (m.note) await sb.from("pp_cash").update({ note: m.note }).eq("ext_id", hit.ext_id).is("note", null); }
  }
  if (kill.length) await sb.from("pp_cash").delete().in("ext_id", kill).eq("source", "manual");
  await sb.from("pp_imports").insert({ user_id: USER.id, kind: p.kind, filename: String(filename).slice(0, 120), rows: p.read, added: tr + ca });
  return tr + ca;
}
function setupImport() {
  const zone = $("dropZone"), input = $("fileIn"), log = $("importLog");
  const run = async files => {
    files = [...files]; if (!files.length) return;
    log.replaceChildren(); let added = 0, ok = 0;
    for (const f of files) {
      const li = el("li"), st = el("span", "a", "bezig…");
      li.append(el("i", "key sq"), el("span", null, f.name), el("span", "p", ""), st); log.append(li);
      try {
        const p = await parseFile(f);
        const n = MOCK ? 0 : await saveParsed(p, f.name);
        added += n; ok++;
        st.textContent = `${p.read} regels · ${n} nieuw`; st.className = "a up";
      } catch (e) { st.textContent = e.message || String(e); st.className = "a down"; }
    }
    if (ok) {
      const li = el("li"); const b = el("button", "btn pri", added ? "Dashboard bijwerken" : "Klaar");
      b.onclick = () => location.reload(); li.append(el("span"), el("span", null, added ? `${added} nieuwe regels opgeslagen.` : "Alles stond er al in."), el("span"), b); log.append(li);
    }
  };
  zone.onclick = e => { if (e.target !== input) input.click(); };
  input.onchange = () => { run(input.files); input.value = ""; };
  ["dragenter", "dragover"].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add("drag"); }));
  ["dragleave", "drop"].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove("drag"); }));
  zone.addEventListener("drop", e => run(e.dataTransfer.files));
  const ul = $("imports"); ul.replaceChildren();
  if (!IMPORTS.length) ul.append(el("li", "muted", "Nog geen imports."));
  const KIND = { "degiro-account": "Degiro rekeningoverzicht", "degiro-trades": "Degiro transacties", "revolut-pdf": "Revolut afschrift" };
  IMPORTS.forEach(i => {
    const d = new Date(i.created_at), li = el("li");
    const mid = el("span"); mid.append(document.createTextNode(KIND[i.kind] || i.kind)); const sm = el("div", "muted", i.filename || ""); sm.style.fontSize = "12px"; mid.append(sm);
    li.append(el("i", "key sq"), mid, el("span", "p", d.toLocaleDateString("nl-NL", { day: "numeric", month: "short" })), el("span", "a", `${i.added} nieuw`));
    ul.append(li);
  });
}
function setupAccount() {
  $("accMail").textContent = USER.email || "";
  const av = $("avatarBtn"); av.textContent = (USER.email || "?").slice(0, 1).toUpperCase(); av.onclick = () => { location.hash = "#data"; };
  $("logoutBtn").onclick = async () => { if (MOCK) return toast("Testmodus"); await sb.auth.signOut(); };
  $("backupBtn").onclick = () => {
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), settings: SETTINGS, instruments: RAW.instruments, trades: RAW.trades, cash: RAW.cash }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `pensioenplan-backup-${todayISO()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}

/* ------------------------------------------------------------------ acties vanuit het dashboard */
const reloadSoon = () => setTimeout(() => location.reload(), 350);
const CTX = {
  toast,
  priceErr: () => PRICE_ERR,
  settings: () => SETTINGS,
  prices: () => PRICES,
  async saveNote(id, note) {
    if (MOCK) return;
    const { error } = await sb.from("pp_cash").update({ note: note || null }).eq("ext_id", id);
    if (error) throw error;
  },
  async addManual(r) {
    if (MOCK) { toast("Testmodus: niet opgeslagen"); return; }
    const id = "man-" + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
    const { error } = await sb.from("pp_cash").insert({ user_id: USER.id, ext_id: id, broker: r.b, date: r.d, kind: r.a >= 0 ? "deposit" : "withdrawal", amount: r.a, currency: "EUR", note: r.note || null, source: "manual" });
    if (error) { toast("Opslaan mislukt: " + error.message); return; }
    toast("Storting opgeslagen"); reloadSoon();
  },
  async deleteManual(id) {
    if (MOCK) { toast("Testmodus: niet verwijderd"); return; }
    const { error } = await sb.from("pp_cash").delete().eq("ext_id", id).eq("source", "manual");
    if (error) { toast("Verwijderen mislukt: " + error.message); return; }
    reloadSoon();
  },
  async saveSettings(next) {
    if (MOCK) { toast("Testmodus: niet opgeslagen"); return; }
    const { error } = await sb.from("pp_settings").upsert({ user_id: USER.id, data: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) { toast("Opslaan mislukt: " + error.message); return; }
    toast("Instellingen opgeslagen"); reloadSoon();
  },
  async saveInstruments(rows) {
    if (MOCK) { toast("Testmodus: niet opgeslagen"); return; }
    const { error } = await sb.from("pp_instruments").upsert(rows.map(r => Object.assign({ user_id: USER.id, updated_at: new Date().toISOString() }, r)), { onConflict: "user_id,key" });
    if (error) { toast("Opslaan mislukt: " + error.message); return; }
    toast("Effecten opgeslagen, koersen worden opgehaald…"); reloadSoon();
  },
  async refreshNow() {
    if (MOCK) { toast("Testmodus"); return; }
    toast("Koersen bijwerken…", 10000);
    try { PRICE_ERR = null; await refreshPrices(neededSymbols()); toast("Koersen bijgewerkt"); reloadSoon(); }
    catch (e) { toast("Bijwerken mislukt: " + (e.message || e), 5000); }
  }
};

/* ------------------------------------------------------------------ starten */
function start() {
  $("loader").hidden = true; $("auth").hidden = true; $("app").hidden = false;
  setupImport(); setupAccount();
  let PF = null;
  try { PF = PP.build(RAW, PRICES, SETTINGS, todayISO()); }
  catch (e) { console.error(e); toast("Rekenfout: " + (e.message || e), 8000); }
  if (!PF) return mountEmpty();
  try { mount(PF, CTX); }
  catch (e) { console.error(e); toast("Er ging iets mis bij het tekenen van het dashboard: " + (e.message || e), 8000); }
}
function mountEmpty() {
  document.querySelectorAll(".tabs a, .tabbar a").forEach(a => { if (a.dataset.nav !== "data") a.hidden = true; });
  document.querySelectorAll(".needs-data").forEach(x => { x.hidden = true; });
  $("welcome").hidden = false;
  document.querySelectorAll(".view").forEach(v => { v.hidden = v.dataset.view !== "data"; });
  $("freshTxt").textContent = "Nog geen gegevens";
}

/* ==================================================================== het dashboard */
function mount(PF, CTX) {
/* =====================================================================
   BASIS
   ===================================================================== */
const $ = id => document.getElementById(id);
const MN = ["jan","feb","mrt","apr","mei","jun","jul","aug","sep","okt","nov","dec"];
const MNF = ["januari","februari","maart","april","mei","juni","juli","augustus","september","oktober","november","december"];
const DAY = 864e5;
const START = new Date(PF.start+"T12:00:00");
const N = PF.series.length, LAST = N-1;
const col = k => PF.series.map(r=>r[k]);
const V=col(0), DEP=col(1), BM=col(2), BM2=col(3), IDX=col(4), BMI=col(5);
const dOf = i => new Date(START.getTime()+i*DAY);
const iOf = iso => Math.max(0,Math.min(LAST,Math.round((new Date(iso+"T12:00:00")-START)/DAY)));
const fD = i => { const d=dOf(i); return `${d.getDate()} ${MN[d.getMonth()]} ${d.getFullYear()}`; };
const fDs = iso => { const d=new Date(iso+"T12:00:00"); return `${d.getDate()} ${MN[d.getMonth()]}`; };
const nf = (n,d=0) => Number(n).toLocaleString("nl-NL",{minimumFractionDigits:d,maximumFractionDigits:d});
const eur = (n,d=0) => (n<0?"−":"")+"€"+nf(Math.abs(n),d);
const seur = (n,d=0) => (n>=0?"+":"−")+"€"+nf(Math.abs(n),d);
const pct = (n,d=1) => (n==null||!isFinite(n))?"—":nf(n,d)+"%";
const spct = (n,d=1) => (n==null||!isFinite(n))?"—":(n>=0?"+":"−")+nf(Math.abs(n),d)+"%";
const eurK = n => { const a=Math.abs(n); return a>=1e6?"€"+nf(n/1e6,1)+" mln":a>=1000?"€"+nf(n/1000,a%1000&&a<1e4?1:0)+"k":"€"+nf(n,0); };
const eurR = n => { const a=Math.abs(n); if(a<1000) return eur(Math.round(n/10)*10); const p=Math.pow(10,Math.floor(Math.log10(a))-2); return eur(Math.round(n/p)*p); };
const sum = a => a.reduce((s,x)=>s+(x||0),0);
const dirc = n => n>=0?"up":"down";
const arrow = n => n>=0?"▲":"▼";
function h(tag,cls,txt){ const e=document.createElement(tag); if(cls) e.className=cls; if(txt!=null) e.textContent=txt; return e; }
const NS="http://www.w3.org/2000/svg";
function s(tag,attrs,style){ const e=document.createElementNS(NS,tag); for(const k in attrs) e.setAttribute(k,attrs[k]); if(style) e.setAttribute("style",style); return e; }
function st(x,y,t,anchor,style){ const e=s("text",{x,y,"text-anchor":anchor||"start"},style); e.textContent=t; return e; }
function niceStep(r,c){ const raw=r/c, p=Math.pow(10,Math.floor(Math.log10(raw||1))), n=raw/p; return (n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10)*p; }
function ticks(min,max,c){ const step=niceStep(max-min,c); const lo=Math.floor(min/step)*step, hi=Math.ceil(max/step)*step; const t=[]; for(let v=lo; v<=hi+1e-9; v+=step) t.push(v); return {lo,hi,t}; }
const AX="fill:var(--ink-3);font:11px var(--mono)";
function countUp(el,to,fmt,dur=1100){ const t0=performance.now(); const from=0;
  if(matchMedia("(prefers-reduced-motion: reduce)").matches){ el.textContent=fmt(to); return; }
  (function f(t){ const p=Math.min(1,(t-t0)/dur), e=1-Math.pow(1-p,4); el.textContent=fmt(from+(to-from)*e); if(p<1) requestAnimationFrame(f); })(t0); }
function tip(host,x,y,head,rows){
  let tt=host.querySelector(":scope > .tt"); if(!tt){ tt=h("div","tt"); host.append(tt); }
  tt.replaceChildren(h("div","h",head));
  rows.forEach(r=>{ const row=h("div","r"+(r.tot?" tot":"")), k=h("span","k");
    if(r.c){ const key=h("i","key"+(r.dash?" dash":"")+(r.sq?" sq":"")); key.style.setProperty("--c",r.c); k.append(key); }
    k.append(document.createTextNode(r.n)); const b=h("b",r.cls||null,r.v); row.append(k,b); tt.append(row); });
  const w=tt.offsetWidth, th=tt.offsetHeight, W=host.clientWidth, H=host.clientHeight;
  let l=x+16; if(l+w>W) l=x-16-w; tt.style.left=Math.max(0,l)+"px";
  tt.style.top=Math.max(0,Math.min(H-th,y-th/2))+"px"; tt.classList.add("on");
}
function untip(host){ const tt=host.querySelector(":scope > .tt"); if(tt) tt.classList.remove("on"); }

/* =====================================================================
   AFGELEIDE CIJFERS
   ===================================================================== */
const TODAY = dOf(LAST);
const Y = TODAY.getFullYear();
const POS = PF.positions;
const OPEN = POS.filter(p=>p.open).sort((a,b)=>b.value-a.value);
const INV = sum(OPEN.map(p=>p.value));
const CASH = V[LAST]-INV;
const TOT = V[LAST], DEPT = DEP[LAST], GAIN = TOT-DEPT;
const DIVS = PF.dividends.map(([d,sym,g,t])=>({d,sym,g,t,n:g+t}));
const DIV_NET = sum(DIVS.map(x=>x.n)), DIV_TAX = -sum(DIVS.map(x=>x.t));
const DIV_Y = sum(DIVS.filter(x=>x.d.startsWith(Y)).map(x=>x.n));
const FEES = PF.fees.trans+PF.fees.fx+PF.fees.other+PF.fees.revolut;
const FEES_NET = FEES-PF.fees.promo;
const KOERS = TOT-DEPT-DIV_NET+FEES_NET;
const FWD = sum(POS.map(p=>p.fwd||0));
const UNREAL = sum(OPEN.map(p=>p.unreal)), REAL = sum(POS.map(p=>p.realized));
const NAMES = Object.fromEntries(POS.map(p=>[p.sym,p.name]));
// ---- boekhouding: stortingen en opnames uit de exports + eigen invoer (opgeslagen in je database)
const DEPROWS = PF.depositRows.map(r=>Object.assign({},r));
function allDeps(){ return DEPROWS; }
function parseAmount(v){ v=String(v||"").trim().replace(/[€\s]/g,""); if(!v) return null; if(v.includes(",")) v=v.replace(/\./g,"").replace(",","."); else if(/^\d{1,3}(\.\d{3})+$/.test(v)) v=v.replace(/\./g,""); const n=parseFloat(v); return isNaN(n)?null:n; }
const GOAL = PF.goals.minMonthly;
const mk = (y,m) => `${y}-${String(m).padStart(2,"0")}`;
const CUR_M = TODAY.getMonth()+1;
let MDEP={}, streak=0, STREAK_FROM="", AVG12=0;
function rebuildDeps(){
  MDEP={}; allDeps().forEach(x=>{ const k=x.d.slice(0,7); (MDEP[k]=MDEP[k]||{t:0,Degiro:0,Revolut:0,man:0}); MDEP[k].t+=x.a; MDEP[k][x.b]=(MDEP[k][x.b]||0)+x.a; if(x.src==="man") MDEP[k].man+=x.a; });
  streak=0; { let y=Y, m=CUR_M-1; if(m<1){m=12;y--;} while((MDEP[mk(y,m)]||{t:0}).t>=GOAL){ streak++; m--; if(m<1){m=12;y--;} } }
  { let y=Y, m=CUR_M-streak; while(m<1){m+=12;y--;} STREAK_FROM=`${MNF[m-1]} ${y}`; }
  { let t=0,y=Y,m=CUR_M-1; for(let k=0;k<12;k++){ if(m<1){m=12;y--;} t+=(MDEP[mk(y,m)]||{t:0}).t; m--; } AVG12=t/12; }
}
rebuildDeps();
// kleuren per positie (vaste volgorde op ticker, nooit op rang)
const SYMCOL = {}; [...POS].sort((a,b)=>a.first<b.first?-1:a.first>b.first?1:0).forEach((p,i)=>SYMCOL[p.sym]=`var(--c${(i%6)+1})`);
const symc = k => SYMCOL[k]||"var(--neutral)";

/* =====================================================================
   VERDIEPING (lab.js) EN GEDEELDE HULPJES
   ===================================================================== */
const A = LAB.run(PF, CTX.prices());
const RISK = Object.fromEntries(A.risk.map(r=>[r.key,r])), PICK = Object.fromEntries(A.picks.map(p=>[p.key,p]));
const nm = k => (POS.find(p=>p.key===k)||{}).name||k;
// tekst met *nadruk*, veilig opgebouwd (nooit innerHTML met namen uit je exports)
function rich(tag,cls,txt){ const e=h(tag,cls); String(txt).split("*").forEach((t,k)=>e.append(k%2?h("b",null,t):document.createTextNode(t))); return e; }
function logo(sym,cls){ const e=h("span","logo"+(cls?" "+cls:"")), p=(window.LOGOS||{})[sym]; if(p){ const v=s("svg",{viewBox:"0 0 24 24",width:16,height:16,"aria-hidden":"true"}); v.append(s("path",{d:p},"fill:currentColor")); e.append(v); } else e.textContent=sym.slice(0,4); return e; }
// sterkleuren: van koel blauw-wit naar gloeiend, op volgorde van grootte
const TEMP=[[255,122,69],[255,160,92],[255,199,140],[255,228,196],[238,240,246],[206,218,248],[170,192,245],[132,160,232],[100,128,205],[76,100,170]];
const temp=(k,n)=>{ const x=n<2?0:k/(n-1)*(TEMP.length-1), i=Math.min(TEMP.length-2,Math.floor(x)), f=x-i; return `rgb(${TEMP[i].map((v,c)=>Math.round(v+(TEMP[i+1][c]-v)*f))})`; };
function spk(a,w,hh,c){ const mn=Math.min(...a), mx=Math.max(...a), n=a.length, sv=s("svg",{viewBox:`0 0 ${w} ${hh}`,preserveAspectRatio:"none",class:"spk","aria-hidden":"true"}); let d=""; a.forEach((v,i)=>d+=(i?"L":"M")+(i/(n-1)*w).toFixed(1)+","+(hh-2-(v-mn)/((mx-mn)||1)*(hh-5)).toFixed(1)); const id="g"+Math.random().toString(36).slice(2,8); const df=s("defs"), lg=s("linearGradient",{id,x1:0,y1:0,x2:0,y2:1}); lg.append(s("stop",{offset:0},`stop-color:${c};stop-opacity:.32`),s("stop",{offset:1},`stop-color:${c};stop-opacity:0`)); df.append(lg); sv.append(df,s("path",{d:d+`L${w},${hh}L0,${hh}Z`,fill:`url(#${id})`}),s("path",{d,fill:"none","vector-effect":"non-scaling-stroke"},`stroke:${c};stroke-width:1.2`)); return sv; }
const every=(a,n)=>{ const st=Math.max(1,Math.floor(a.length/n)), o=a.filter((_,i)=>i%st===0); if(o[o.length-1]!==a[a.length-1]) o.push(a[a.length-1]); return o; };

/* =====================================================================
   HERO: je vermogen als horizon
   ===================================================================== */
/* ---------- beweging: kort, en uit bij "verminder beweging" ---------- */
const RM=matchMedia("(prefers-reduced-motion: reduce)"), EASE="cubic-bezier(.16,.84,.28,1)";
function rise(els,dy=10,o={}){ if(RM.matches) return; [...els].forEach((e,i)=>e.animate([{opacity:0,transform:`translate3d(${o.dx?o.dx*(1+i*.35):0}px,${dy}px,0)`},{opacity:1,transform:"none"}],{duration:o.dur||460,delay:Math.min(i,14)*(o.step||22)+(o.delay||0),easing:EASE,fill:"backwards"})); }
// elke keuzeknop laat de inhoud van zijn eigen blok opnieuw binnenkomen
document.addEventListener("click",e=>{ const b=e.target.closest(".seg button,#posTable th"); if(b){ const p=b.closest(".panel"); if(!p||RM.matches) return; rise(p.querySelectorAll("tbody tr,.alist li,.lg-r"),9);
    p.querySelectorAll(".ring circle").forEach((c,i)=>c.animate([{strokeDasharray:"0 679"},{strokeDasharray:c.getAttribute("stroke-dasharray")}],{duration:700,delay:i*32,easing:EASE,fill:"backwards"})); rise(p.querySelectorAll(".ring-m span"),6); }
  else if(e.target.closest(".mnav button,.rk th,.rk td")) rise(document.querySelectorAll("#rpGrade span,#rpWhen,#rpLbl,#rpSub,#rpNote,#rpVakken .g,#rpVakken .f"),10); });

const HERO = { r:"ALL", dep:true, bm:true, map:null, run:0 };
function rStart(r){
  if(r==="ALL") return 0;
  const d=new Date(TODAY);
  if(r==="1W") d.setDate(d.getDate()-7); else if(r==="1M") d.setMonth(d.getMonth()-1); else if(r==="3M") d.setMonth(d.getMonth()-3); else if(r==="1J") d.setFullYear(d.getFullYear()-1);
  else if(r==="YTD") return iOf(`${Y-1}-12-31`);
  return Math.max(0,Math.round((d-START)/DAY));
}
const R_LBL={ "1W":"deze week","1M":"afgelopen maand","3M":"afgelopen 3 maanden","YTD":"dit jaar","1J":"afgelopen jaar","ALL":"sinds je start" };
function setBig(el,v){ const whole=Math.floor(Math.abs(v)), c=Math.round((Math.abs(v)-whole)*100);
  el.replaceChildren(document.createTextNode((v<0?"−":"")+"€"+nf(whole,0))); el.append(h("span","cents",","+String(c===100?99:c).padStart(2,"0"))); }
function heroAt(i, animate){
  const i0=rStart(HERO.r);
  const run=++HERO.run; if(animate&&!matchMedia("(prefers-reduced-motion: reduce)").matches){ const t0=performance.now(), f=t=>{ if(run!==HERO.run) return; const p=Math.max(0,Math.min(1,(t-t0)/1300)); setBig($("heroBig"),V[i]*(1-Math.pow(1-p,4))); if(p<1) requestAnimationFrame(f); }; f(t0); } else setBig($("heroBig"),V[i]);
  $("heroWhen").textContent = i===LAST ? "Je vermogen vandaag" : "Je vermogen op "+fD(i);
  const all=HERO.r==="ALL", g=all?V[i]-DEP[i]:(V[i]-V[i0])-(DEP[i]-DEP[i0]), p=all?(DEP[i]?g/DEP[i]*100:0):(IDX[i]/IDX[i0]-1)*100;
  const pg=$("heroGain"); pg.className=dirc(g); pg.textContent=`${seur(g)}  ${spct(p)}`;
  $("heroPeriod").textContent=`${i===LAST?R_LBL[HERO.r]:"in deze periode"}, bij ${eur(DEP[i])} inleg`;
}
function renderHero(anim){
  const to={span:LAST-rStart(HERO.r),z:HERO.r==="ALL"?0:1}, from=HERO.cur; cancelAnimationFrame(HERO.raf);
  if(!anim||!from||RM.matches){ HERO.cur=to; return paintHero(to,1); }
  const t0=performance.now(), f=t=>{ const p=Math.max(0,Math.min(1,(t-t0)/900)), e=p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2, l=(a,b)=>a+(b-a)*e;
    HERO.cur=p<1?{span:Math.exp(l(Math.log(from.span),Math.log(to.span))),z:l(from.z,to.z)}:to; paintHero(HERO.cur,Math.max(0,(p-.72)/.28)); if(p<1) HERO.raf=requestAnimationFrame(f); };
  HERO.raf=requestAnimationFrame(f);
}
// c.span = aantal zichtbare dagen (mag tussen twee dagen in liggen), c.z = 0 begint bij nul, 1 zoomt in op de lijn
function paintHero(c,lab){
  const host=$("hero"), cv=$("heroCv"), W=host.clientWidth, H=host.clientHeight; if(!W) return;
  const small=W<760, f0=LAST-c.span, i0=Math.max(0,Math.floor(f0)), i1=LAST, n=Math.max(1,c.span), top=H*(small?.53:.4), base=H-34, x0=0, x1=W*(small?.84:.85);
  let mx=-1e12, lo=1e12; for(let i=i0;i<=i1;i++) for(const v of [V[i],HERO.dep?DEP[i]:V[i],HERO.bm?BM[i]:V[i]]){ if(v>mx) mx=v; if(v<lo) lo=v; }
  const mn=lo*c.z, pad=(mx-lo)*.25*c.z, X=i=>x0+(i-f0)/n*(x1-x0), Yv=v=>base-(v-(mn-pad))/((mx-mn+pad)||1)*(base-top);
  const seq=[]; for(let i=i0;i<=i1;i++) seq.push(i); const pts=a=>seq.map(i=>[X(i),Yv(a[i])]);
  const g=SCENE.fit(cv,W,H); SCENE.horizon(g,W,H,{pts:pts(V),dep:HERO.dep?pts(DEP):null,bm:HERO.bm?pts(BM):null,top,base,up:V[i1]>=DEP[i1]});
  HERO.map={i0,i1,X,Yv,x0,x1,top,base,H}; if(lab<=0) return; g.globalAlpha=lab;
  g.font=`400 11px ${SCENE.ff()}`; g.textAlign="left";
  ticks(mn,mx,3).t.forEach(v=>{ const y=Yv(v); if(y<top-6||y>base-10) return; g.fillStyle="rgba(160,166,172,.75)"; g.fillText(eurK(v),x1+(small?10:58),y+4); g.fillStyle="rgba(255,255,255,.07)"; g.fillRect(0,y,W,1); }); g.fillStyle="rgba(160,166,172,.75)";
  const months=[]; { const d=dOf(i0); d.setDate(1); d.setMonth(d.getMonth()+1); while(d<=TODAY){ months.push(new Date(d)); d.setMonth(d.getMonth()+1); } }
  g.textAlign="center"; if(n>40){ const st_=Math.max(1,Math.ceil(78/((x1-x0)/Math.max(1,months.length)))); months.forEach((d,k)=>{ if(k%st_) return; const x=X(Math.round((d-START)/DAY)); if(x<30||x>x1-20) return; g.fillText(d.getMonth()===0?String(d.getFullYear()):MN[d.getMonth()],x,H-12); }); }
  else for(let k=0;k<4;k++){ const i=Math.round(i0+n*k/4), d=dOf(i); g.fillText(`${d.getDate()} ${MN[d.getMonth()]}`,Math.max(30,X(i)),H-12); }
  g.globalAlpha=1;
}
{ const host=$("hero"), ln=$("heroLine"), dt=$("heroDot"), lab=$("scrubDate");
  const move=e=>{ const M=HERO.map; if(!M||e.target.closest(".hero-in button")) return; const b=host.getBoundingClientRect(), y=e.clientY-b.top; if(y<M.top-30){ leave(); return; }
    const i=Math.max(M.i0,Math.min(M.i1,Math.round(M.i0+(e.clientX-b.left-M.x0)/(M.x1-M.x0)*(M.i1-M.i0)))), x=M.X(i);
    ln.style.cssText=`opacity:1;left:${x}px;top:${M.Yv(V[i])}px;height:${M.base-M.Yv(V[i])}px`; dt.style.cssText=`opacity:1;left:${x}px;top:${M.Yv(V[i])}px`;
    lab.textContent=HERO.bm?`${fD(i)}   S&P 500: ${eur(BM[i])}`:fD(i); lab.style.left=Math.max(90,Math.min(host.clientWidth-110,x))+"px"; lab.style.top=(M.base-22)+"px"; lab.classList.add("on"); heroAt(i,false); };
  const leave=()=>{ ln.style.opacity=dt.style.opacity=0; lab.classList.remove("on"); heroAt(LAST,false); };
  host.addEventListener("pointermove",move); host.addEventListener("pointerdown",move); host.addEventListener("pointerleave",leave); host.addEventListener("pointerup",e=>{ if(e.pointerType!=="mouse") leave(); }); host.addEventListener("pointercancel",leave); }
$("rangeSeg").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; HERO.r=b.dataset.r; $("rangeSeg").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b)); renderHero(true); heroAt(LAST,false); rise([$("heroGain"),$("heroPeriod")],8); });
document.querySelectorAll(".hero .lg[data-s]").forEach(c=>c.addEventListener("click",()=>{ const k=c.dataset.s; HERO[k]=!HERO[k]; c.classList.toggle("off",!HERO[k]); c.setAttribute("aria-pressed",HERO[k]); renderHero(); }));

/* ---------- lichtkrant met je posities ---------- */
const dayMove=p=>{ const a=PF.raw.pxEur(p.key); let i=LAST; while(i>0&&Math.abs(a[i-1]/a[LAST]-1)<1e-9) i--; return i>0?a[LAST]/a[i-1]-1:0; };
function renderTape(){ const t=$("tape"), mkrow=hide=>{ const r=h("div","tape-r"); if(hide) r.setAttribute("aria-hidden","true"); OPEN.forEach(p=>{ const d=dayMove(p)*100, b=h("button","tk"); b.tabIndex=hide?-1:0; b.append(logo(p.sym,"xs"),h("span","n",p.name),h("span","num",eur(p.value/p.qty,2)),h("span","num "+dirc(d),spct(d,2))); b.onclick=()=>openDrawer(p.sym); r.append(b); }); return r; }; t.replaceChildren(mkrow(false),mkrow(true)); t.style.setProperty("--dur",OPEN.length*6+"s"); }

/* =====================================================================
   KERNCIJFERS
   ===================================================================== */
function stripCell(label,val,meta,cls,art){ const d=h("div","kpi"); d.append(h("div","k-l",label)); d.append(h("div","v num"+(cls?" "+cls:""),val)); const m=h("div","m"); if(meta instanceof Node) m.append(meta); else m.textContent=meta; d.append(m); if(art) d.append(art); return d; }
function renderStrip(){
  const st_=$("strip"); st_.replaceChildren(); const G=V.map((v,i)=>v-DEP[i]), Df=V.map((v,i)=>v-BM[i]), UP="#2bd57f", DN="#ff5560", N_="#dfe3ea";
  st_.append(stripCell("Ingelegd",eur(DEPT),PF.brokers.map(b=>`${b} ${eur(sum(PF.deposits.filter(x=>x[1]===b).map(x=>x[2])))}`).join(", "),"",spk(every(DEP,120),180,40,N_)));
  st_.append(stripCell("Winst",seur(GAIN),`${spct(GAIN/DEPT*100)} op je inleg`,dirc(GAIN),spk(every(G,120),180,40,GAIN>=0?UP:DN)));
  st_.append(stripCell("Tegenover S&P 500",seur(Df[LAST]),Df[LAST]>=0?"voor, met dezelfde stortingen":"achter, met dezelfde stortingen",dirc(Df[LAST]),spk(every(Df,120),180,40,Df[LAST]>=0?UP:DN)));
  st_.append(stripCell(`Rendement ${Y}`,spct(PF.stats.ytd),`S&P 500 ${spct(PF.stats.ytd_bm)}`,dirc(PF.stats.ytd),spk(every(IDX.slice(iOf(`${Y-1}-12-31`)),120),180,40,PF.stats.ytd>=0?UP:DN)));
  const ms=[]; for(let k=11;k>=0;k--){ const d=new Date(TODAY.getFullYear(),TODAY.getMonth()-k,1), key=mk(d.getFullYear(),d.getMonth()+1); ms.push([sum(DIVS.filter(x=>x.d.startsWith(key)).map(x=>x.n)),(MDEP[key]||{t:0}).t]); }
  const bars=(j,c)=>{ const mx=Math.max(...ms.map(x=>x[j]),.01), sv=s("svg",{viewBox:"0 0 180 40",preserveAspectRatio:"none",class:"spk","aria-hidden":"true"}); ms.forEach((x,k)=>{ const hh=Math.max(.8,x[j]/mx*36); sv.append(s("rect",{x:k*15+1,y:40-hh,width:11,height:hh},`fill:${c};opacity:${.35+.65*(k/11)}`)); }); return sv; };
  st_.append(stripCell(`Dividend ${Y}`,eur(DIV_Y,2),`rond ${eur(FWD)} in de komende 12 maanden`,"",bars(0,"#ffb27a")));
  st_.append(stripCell("Inleg per maand",eur(AVG12),`${streak} ${streak===1?"maand":"maanden"} op rij boven ${eur(GOAL)}`,"",bars(1,N_)));
}

/* =====================================================================
   POSITIES OP HET OVERZICHT (met periode, zoals in Getquin)
   ===================================================================== */
let HP="MAX";
function periodPL(p,r){ if(r==="MAX") return {e:p.unreal,r:p.cost?p.unreal/p.cost*100:0}; const a=PF.raw.pxEur(p.key), q=PF.raw.qtyDay[p.key]; let i=r==="1D"?(()=>{ let k=LAST; while(k>0&&Math.abs(a[k-1]/a[LAST]-1)<1e-9) k--; return Math.max(0,k-1); })():rStart(r);
  const v0=q[i]*a[i], tr=PF.raw.trades.filter(t=>t.key===p.key&&t.i>i), e=p.value-v0+sum(tr.map(t=>t.eur)), b=v0-sum(tr.filter(t=>t.qty>0).map(t=>t.eur)); return {e,r:b>0?e/b*100:0}; }
function renderHomePos(){
  const t=$("homePos"); t.replaceChildren(); const th=h("tr"); ["Positie","Aankoop","Waarde","Winst"].forEach(x=>th.append(h("th",null,x))); const hd=h("thead"); hd.append(th); t.append(hd); const tb=h("tbody");
  OPEN.forEach(p=>{ const r=h("tr"), P=periodPL(p,HP); r.tabIndex=0; r.onclick=()=>openDrawer(p.sym); r.onkeydown=e=>{ if(e.key==="Enter") openDrawer(p.sym); };
    const c0=h("td"), w=h("div","who"), n=h("div"); const sub=h("div","b"); sub.append(document.createTextNode(p.sym+" "),h("span","qty","×"+nf(p.qty,p.qty%1?2:0))); n.append(h("div","n",p.name),sub); w.append(logo(p.sym),n); c0.append(w);
    const two=(a,b,ca,cb)=>{ const c=h("td"); c.append(h("div",ca,a),h("div",cb||"b",b)); return c; };
    r.append(c0,two(eur(p.cost,2),eur(p.cost/p.qty,2)),two(eur(p.value,2),eur(p.value/p.qty,2),"strong"),two(seur(P.e,2),spct(P.r,2),dirc(P.e),dirc(P.e))); tb.append(r); }); t.append(tb); }
$("homeSeg").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; HP=b.dataset.p; $("homeSeg").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b)); renderHomePos(); });

/* =====================================================================
   VERDELING: ring
   ===================================================================== */
const LENS={
  posities:{key:p=>p.name}, soort:{key:p=>p.type==="ETF"?"ETF's":"Losse aandelen"}, sector:{key:p=>p.sector||"Overig"}, valuta:{key:p=>p.cur||"EUR"}, broker:{key:null},
};
function brokerSplit(){ const q={}; PF.trades.forEach(([d,b,sym,qty])=>{ const k=b+"|"+sym; q[k]=(q[k]||0)+qty; }); const out={}; PF.brokers.forEach(b=>out[b]=0);
  OPEN.forEach(p=>{ PF.brokers.forEach(b=>{ const qq=q[b+"|"+p.sym]||0; if(qq>1e-9) out[b]+=p.value*qq/p.qty; }); }); if(PF.brokers.length) out[PF.brokers[0]]+=CASH; return out; }
let LENS_ON="posities";
function renderAlloc(){
  const L=LENS[LENS_ON]; let g={}; if(L.key) OPEN.forEach(p=>{ const k=L.key(p); g[k]=(g[k]||0)+p.value; }); else g=brokerSplit();
  if(L.key&&CASH>1) g.Cash=CASH; const keys=Object.keys(g).filter(k=>g[k]>.005).sort((a,b)=>g[b]-g[a]), tot=sum(keys.map(k=>g[k]));
  const sv=$("allocRing"), ul=$("alist"); sv.replaceChildren(); ul.replaceChildren(); const R=108, C=2*Math.PI*R, gap=keys.length>1?7:0; let o=0;
  const mid=(k)=>{ $("ringL").textContent=k||"Totaal"; $("ringV").textContent=k?eur(g[k]):eur(tot); $("ringP").textContent=k?pct(g[k]/tot*100):`${keys.length} ${LENS_ON==="posities"?"onderdelen":"groepen"}`; sv.querySelectorAll("circle").forEach(c=>c.style.opacity=!k||c.dataset.k===k?1:.18); };
  keys.forEach((k,i)=>{ const len=g[k]/tot*C, c=k==="Cash"?"#5b6066":temp(i,keys.length), a=s("circle",{cx:125,cy:125,r:R,fill:"none","stroke-dasharray":`${Math.max(1.5,len-gap)} ${C}`,"stroke-dashoffset":-o,transform:"rotate(-90 125 125)"},`stroke:${c}`); a.dataset.k=k; a.addEventListener("pointerenter",()=>mid(k)); a.addEventListener("pointerleave",()=>mid()); sv.append(a); o+=len;
    const li=h("li"), sw=h("i","key sq"); sw.style.setProperty("--c",c); li.append(sw,h("span",null,k),h("span","p num",pct(g[k]/tot*100,1)),h("span","a num",eur(g[k]))); li.addEventListener("pointerenter",()=>mid(k)); li.addEventListener("pointerleave",()=>mid()); ul.append(li); });
  sv.setAttribute("aria-label",keys.map(k=>`${k} ${pct(g[k]/tot*100,0)}`).join(", ")); mid();
}
$("allocSeg").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; LENS_ON=b.dataset.l; $("allocSeg").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b)); renderAlloc(); });

/* =====================================================================
   PRESTATIE: per jaar en de opbouw van je winst
   ===================================================================== */
function yearRet(){ const o=[]; for(let y=START.getFullYear();y<=Y;y++){ const a=y===START.getFullYear()?0:iOf(`${y-1}-12-31`), b=y===Y?LAST:iOf(`${y}-12-31`); o.push({y,r:(IDX[b]/IDX[a]-1)*100,b:(BMI[b]/BMI[a]-1)*100,e:(V[b]-V[a])-(DEP[b]-(y===START.getFullYear()?0:DEP[a]))+(y===START.getFullYear()?V[a]:0)}); } return o; }
function renderPerf(){
  const Yr=yearRet(), host=$("perfChart"), W=host.clientWidth, H=170; if(W){ const mx=Math.max(...Yr.flatMap(x=>[x.r,x.b,0])), mn=Math.min(...Yr.flatMap(x=>[x.r,x.b,0])), t=24, b=24, Yp=v=>t+(mx-v)/((mx-mn)||1)*(H-t-b), bd=W/Yr.length, bw=Math.min(40,bd/3.2), sv=s("svg",{width:W,height:H,role:"img","aria-label":Yr.map(x=>`${x.y}: jij ${spct(x.r)}, S&P 500 ${spct(x.b)}`).join("; ")});
    sv.append(s("line",{x1:0,x2:W,y1:Yp(0),y2:Yp(0)},"stroke:var(--line-2)")); Yr.forEach((x,k)=>{ const cx=bd*(k+.5); [[x.r,cx-bw-3,x.r>=0?"var(--up)":"var(--down)"],[x.b,cx+3,"#4c5157"]].forEach(([v,xx,c])=>{ sv.append(s("rect",{x:xx,y:Math.min(Yp(v),Yp(0)),width:bw,height:Math.max(1.5,Math.abs(Yp(v)-Yp(0)))},`fill:${c}`),st(xx+bw/2,v>=0?Yp(v)-7:Yp(v)+15,spct(v,0),"middle","fill:var(--ink);font:500 12px var(--font)")); }); sv.append(st(cx,H-4,String(x.y),"middle",AX)); }); host.replaceChildren(sv); }
  const ul=$("perfList"); ul.replaceChildren(); const row=(l,v,c,x)=>{ const li=h("li",x||null); li.append(h("span",null,l),h("span","num "+(c||""),v)); ul.append(li); }, noFx=KOERS-A.fx;
  row("Ingelegd",eur(DEPT)); row("Koerswinst op bedrijven en fondsen",seur(noFx),dirc(noFx)); row("Effect van de dollar",seur(A.fx),dirc(A.fx)); row("Dividend, netto",seur(DIV_NET),"up"); row("Kosten",seur(-FEES_NET),"down"); row("Totale winst",seur(GAIN),dirc(GAIN),"tot");
  row("Rendement per jaar (IRR)",pct(PF.stats.xirr)); row("Rendement van je keuzes (TWR)",spct(IDX[LAST]-100),dirc(IDX[LAST]-100)); row("S&P 500 in dezelfde tijd",spct(BMI[LAST]-100));
}

/* =====================================================================
   DOELEN
   ===================================================================== */
function goals(){
  let hit=0, done=0; for(let m=1;m<CUR_M;m++){ done++; if((MDEP[mk(Y,m)]||{t:0}).t>=GOAL) hit++; }
  const g1=done?hit/done:0, g2=PF.goals.etfPrice?Math.min(1,DIV_Y/PF.goals.etfPrice):0, target=PF.stats.ytd_bm+PF.goals.margin, g3=Math.max(0,Math.min(1,target>0?PF.stats.ytd/target:0));
  return [
    {p:g1,t:`Elke maand minstens ${eur(GOAL)}`,d:`${hit} van ${done} maanden gehaald in ${Y}`,ok:g1>=.75},
    {p:g2,t:`Dividend voor één ${PF.goals.etf}`,d:g2>=1?`${eur(DIV_Y,2)} binnen, doel gehaald`:`${eur(DIV_Y,2)} van ${eur(PF.goals.etfPrice,2)}`,ok:g2>=1},
    {p:g3,t:`S&P 500 verslaan met ${nf(PF.goals.margin,0)}%`,d:`${spct(PF.stats.ytd)} tegen een doel van ${spct(target)}`,ok:PF.stats.ytd>=target},
  ];
}
function renderGoals(){ $("goalYear").textContent=Y; const ul=$("goalList"); ul.replaceChildren(); goals().forEach(g=>{ const li=h("li"), t=h("div","gt"); t.append(h("span",null,g.t),h("span","num "+(g.ok?"up":""),`${Math.round(g.p*100)}%`)); const b=h("div","beam"), i=h("i",g.ok?"ok":null); i.style.width=Math.max(1,g.p*100)+"%"; b.append(i); li.append(t,b,h("div","gd",g.d)); ul.append(li); }); }

/* ---------- stelsel op de pagina Posities ---------- */
function renderOrbits(){ SCENE.orbits($("orbitCv"),A.risk.map(r=>{ const p=POS.find(x=>x.key===r.key), q=p.cost?p.unreal/p.cost:0; return {sym:p.sym,value:p.value,ret:q,label:spct(q*100,0),corr:r.corr}; }),openDrawer); }

/* =====================================================================
   INLEG-HEATMAP
   ===================================================================== */
function renderHeat(){
  const hm=$("heatmap"); hm.replaceChildren();
  const years=[...new Set(Object.keys(MDEP).map(k=>+k.slice(0,4)))].sort(); if(!years.includes(Y)) years.push(Y);
  const max=Math.max(...Object.values(MDEP).map(x=>x.t));
  hm.append(h("div")); MN.forEach(m=>hm.append(h("div","ml",m))); hm.append(h("div","ml th","totaal"));
  years.forEach(y=>{ hm.append(h("div","yl",String(y)));
    for(let m=1;m<=12;m++){ const k=mk(y,m), x=MDEP[k], future=(y>Y)||(y===Y&&m>CUR_M), now=y===Y&&m===CUR_M, before=dOf(0)>new Date(y,m,0);
      const c=h("div","cell"+((before||future)?" none":"")+(now&&!x?" now":""));
      if(x&&x.t>0){ const a=.18+.82*Math.sqrt(x.t/max); c.style.background=`color-mix(in oklab, var(--accent) ${Math.round(a*62)}%, var(--panel-2))`; c.style.borderColor="transparent"; c.textContent=eurK(x.t).replace("€",""); if(x.t>=GOAL) c.append(h("span","ck up","✓")); }
      else if(!before&&!future&&!now){ c.textContent="0"; c.append(h("span","ck down","✕")); }
      else if(now) c.textContent="…";
      c.title=`${MNF[m-1]} ${y}: ${x?`${eur(x.t,2)} (${PF.brokers.map(b=>`${b} ${eur(x[b]||0,2)}`).join(", ")})`:future?"nog niet":"geen inleg"}`;
      hm.append(c); }
    const yt=sum(Object.entries(MDEP).filter(([k])=>k.startsWith(y)).map(([,v])=>v.t)); hm.append(h("div","tot num",eur(yt))); });
  $("hmSub").textContent=`Kleur = hoeveel je die maand inlegde · doel ${eur(GOAL)}`;
  const f=$("hmFoot"); f.replaceChildren();
  const add=(l,v)=>{ const sp=h("span"); sp.append(document.createTextNode(l+" "),h("b",null,v)); f.append(sp); };
  add("Reeks:",`${streak} maanden op rij`); add("Gemiddeld:",`${eur(AVG12)} p/m (12 mnd)`); add("Hoogste:",eur(max));
}

/* =====================================================================
   ACTIVITEIT
   ===================================================================== */
const ICO={dep:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  buy:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  sell:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  div:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="6"/></svg>'};
function events(){
  const ev=[];
  PF.deposits.forEach(([d,b,a])=>ev.push({d,k:a>=0?"dep":"sell",t:a>=0?`Storting naar ${b}`:`Opname bij ${b}`,s:fDs(d),a:seur(a,2),cls:""}));
  PF.trades.forEach(([d,b,sym,q,pr,cur,tot])=>ev.push({d,k:q>0?"buy":"sell",t:`${q>0?"Gekocht":"Verkocht"} ${nf(Math.abs(q),Math.abs(q)%1?2:0)}× ${NAMES[sym]||sym}`,s:`${fDs(d)} · ${b}`,a:eur(Math.abs(tot),2),cls:""}));
  const g={}; DIVS.forEach(x=>{ const k=x.d+x.sym; (g[k]=g[k]||{d:x.d,sym:x.sym,n:0}).n+=x.n; });
  Object.values(g).forEach(x=>{ if(Math.abs(x.n)>.005) ev.push({d:x.d,k:"div",t:`Dividend ${NAMES[x.sym]||x.sym}`,s:fDs(x.d)+" · netto",a:seur(x.n,2),cls:"up"}); });
  return ev.sort((a,b)=>b.d.localeCompare(a.d));
}
function renderFeed(){ const ul=$("feed"); ul.replaceChildren();
  events().slice(0,7).forEach(e=>{ const li=h("li"), ic=h("span","ic "+e.k); ic.innerHTML=ICO[e.k]; const mid=h("div"); mid.append(h("div","t",e.t),h("div","s",e.s)); li.append(ic,mid,h("div","a num "+e.cls,e.a)); ul.append(li); }); }

/* =====================================================================
   BOEKHOUDING
   ===================================================================== */
const BROKERS=PF.brokers.map((b,i)=>[b,`var(--c${(i%6)+1})`]);
const bcol=b=>(BROKERS.find(x=>x[0]===b)||[0,"var(--neutral)"])[1];
let BK_YEAR=Y, BK_F="all";
function renderBoek(){
  const D=allDeps(), tot=sum(D.map(x=>x.a));
  $("bkTitle").textContent=`${eur(tot,2)} ingelegd`;
  const yNow=sum(D.filter(x=>x.d.startsWith(Y)).map(x=>x.a));
  const sameNow=sum(D.filter(x=>x.d.startsWith(Y)&&+x.d.slice(5,7)<CUR_M).map(x=>x.a)), samePrev=sum(D.filter(x=>x.d.startsWith(Y-1)&&+x.d.slice(5,7)<CUR_M).map(x=>x.a));
  const mNow=(MDEP[mk(Y,CUR_M)]||{t:0}).t, prog=sameNow+Math.max(mNow,AVG12)+AVG12*(12-CUR_M);
  const st_=$("bkStrip"); st_.replaceChildren();
  const yy=h("span"); if(samePrev>0&&CUR_M>1){ const d=(sameNow/samePrev-1)*100; yy.append(h("span",dirc(d),spct(d,0)),document.createTextNode(` vs jan–${MN[CUR_M-2]} ${Y-1}`)); } else yy.textContent="alle rekeningen samen";
  st_.append(stripCell(`Dit jaar (${Y})`,eur(yNow,2),yy));
  const mm=h("span",mNow>=GOAL?"up":null,mNow>=GOAL?"✓ doel gehaald":`nog ${eur(GOAL-mNow)} tot je doel`);
  st_.append(stripCell(`Deze maand (${MN[CUR_M-1]})`,eur(mNow,2),mm));
  st_.append(stripCell("Gemiddeld per maand",eur(AVG12),"afgelopen 12 maanden"));
  st_.append(stripCell(`Verwacht eind ${Y}`,eurR(prog),"als je in dit tempo doorgaat"));
  st_.append(stripCell("Stortingen",String(D.filter(x=>x.a>0).length),`gemiddeld ${eur(tot/Math.max(1,D.filter(x=>x.a>0).length))} per keer`));
  const bar=$("bkAccBar"), box=$("bkAcc"); bar.replaceChildren(); box.replaceChildren();
  BROKERS.forEach(([b,c])=>{ const L=D.filter(x=>x.b===b); const t=sum(L.map(x=>x.a)); if(!L.length) return;
    const i=h("i"); i.style.width=(Math.max(0,t)/Math.max(1,tot)*100)+"%"; i.style.background=c; bar.append(i);
    const r=h("div","acc-card"), lg=h("span","logo",b.slice(0,3).toUpperCase()); lg.style.setProperty("--c",c);
    const mid=h("div"); mid.append(h("div","n",b),h("div","s",`${L.length} regels · sinds ${fDs(L[0].d)} ${L[0].d.slice(0,4)}`));
    const v=h("div","v num",eur(t)); v.append(h("small",null,`${pct(t/Math.max(1,tot)*100,0)} · gem. ${eur(t/L.length)}`)); r.append(lg,mid,v); box.append(r); });
  bar.setAttribute("aria-label",BROKERS.map(([b])=>`${b} ${pct(sum(D.filter(x=>x.b===b).map(x=>x.a))/Math.max(1,tot)*100,0)}`).join(", "));
  const years=[...new Set(D.map(x=>+x.d.slice(0,4)))].sort(); if(!years.includes(Y)) years.push(Y); if(!years.includes(BK_YEAR)) BK_YEAR=years[years.length-1];
  const seg=$("bkYearSeg"); seg.replaceChildren(); years.forEach(y=>{ const b=h("button",y===BK_YEAR?"on":null,String(y)); b.onclick=()=>{ BK_YEAR=y; renderBoek(); }; seg.append(b); });
  const t=$("bkYear"); t.replaceChildren(); const th=h("thead"), hr=h("tr"); ["Maand",...BROKERS.map(b=>b[0]),"Totaal","Opgeteld",""].forEach(x=>hr.append(h("th",null,x))); th.append(hr); t.append(th);
  const tb=h("tbody"); let cum=0, cnt=0, ytot=0, hits=0; const ymax=Math.max(1,...Array.from({length:12},(_,k)=>(MDEP[mk(BK_YEAR,k+1)]||{t:0}).t));
  for(let m=1;m<=12;m++){ const x=MDEP[mk(BK_YEAR,m)], fut=BK_YEAR>Y||(BK_YEAR===Y&&m>CUR_M), before=dOf(0)>new Date(BK_YEAR,m,0), cur=BK_YEAR===Y&&m===CUR_M;
    const r=h("tr",(fut||before)?"fut":null); r.append(h("td",null,MNF[m-1]+(cur?" (lopend)":"")));
    if(fut||before){ BROKERS.forEach(()=>r.append(h("td",null,"—"))); r.append(h("td",null,"—"),h("td",null,"—"),h("td",null,"")); tb.append(r); continue; }
    const tt=x?x.t:0; cum+=tt; ytot+=tt; if(!cur||tt>=GOAL){ cnt++; if(tt>=GOAL) hits++; }
    BROKERS.forEach(([b])=>r.append(h("td",null,x&&x[b]?eur(x[b],2):"—")));
    const tc=h("td"); const bb=h("span","bar"); bb.style.width=Math.max(0,Math.round(tt/ymax*60))+"px"; tc.append(bb,h("b",null,eur(tt,2))); r.append(tc);
    r.append(h("td","muted",eur(cum))); r.append(h("td",tt>=GOAL?"up":cur?"muted":"down",tt>=GOAL?"✓":cur?"…":"✕")); tb.append(r); }
  t.append(tb); const tf=h("tfoot"), fr=h("tr"); fr.append(h("td",null,"Totaal"));
  BROKERS.forEach(([b])=>fr.append(h("td",null,eur(sum(D.filter(x=>x.d.startsWith(BK_YEAR)&&x.b===b).map(x=>x.a)),2))));
  fr.append(h("td",null,eur(ytot,2)),h("td",null,""),h("td","up",`${hits}/${cnt}`)); tf.append(fr); t.append(tf);
  $("bkYearSub").textContent=`Gemiddeld ${eur(ytot/Math.max(1,cnt))} per maand · ${hits} van ${cnt} maanden boven je doel van ${eur(GOAL)}`;
  renderLedger(); renderBkChart();
}
function renderLedger(){
  const D=allDeps().filter(x=>BK_F==="all"||(BK_F==="man"?x.src==="man":x.b===BK_F)).reverse();
  $("bkLedgerSub").textContent=`${D.length} regels · ${eur(sum(D.map(x=>x.a)),2)}`;
  const box=$("bkLedger"); box.replaceChildren(); let cur="";
  if(!D.length){ box.append(h("p","muted","Nog niets hier.")); return; }
  D.forEach(x=>{ const k=x.d.slice(0,7);
    if(k!==cur){ cur=k; const hd=h("div","lg-m"); const [yy,mm]=k.split("-"); hd.append(h("span",null,`${MNF[+mm-1]} ${yy}`),h("span",null,eur(sum(D.filter(z=>z.d.startsWith(k)).map(z=>z.a)),2))); box.append(hd); }
    const r=h("div","lg-r"); const ac=h("span","acc"); const ai=h("i"); ai.style.setProperty("--c",bcol(x.b)); ac.append(ai,document.createTextNode(x.b));
    const inp=h("input"); inp.placeholder="Notitie toevoegen…"; inp.setAttribute("aria-label",`Notitie bij storting van ${fDs(x.d)}`);
    inp.value = x.note||"";
    inp.addEventListener("change",()=>{ const v=inp.value.trim().slice(0,120); CTX.saveNote(x.id,v).then(()=>{ x.note=v; CTX.toast("Notitie opgeslagen",1500); }).catch(e=>CTX.toast("Notitie opslaan mislukt: "+(e.message||e),4000)); });
    const del=h("button","del",x.src==="man"?"×":""); if(x.src==="man"){ del.setAttribute("aria-label","Verwijder"); del.onclick=()=>{ if(!confirm("Deze handmatige storting verwijderen?")) return; CTX.deleteManual(x.id); }; } else del.disabled=true;
    r.append(h("span","dt",fDs(x.d)),ac,inp,h("span","src"+(x.src==="man"?" man":""),x.src==="man"?"handmatig":"export"),h("span","amt",eur(x.a,2)),del); box.append(r); });
}
function renderBkChart(){
  const host=$("bkChart"), W=host.clientWidth, H=host.clientHeight; if(!W) return;
  const D=allDeps(), m={t:12,r:58,b:28,l:0}, iw=W-m.l-m.r, ih=H-m.t-m.b, n=LAST+1;
  const C=BROKERS.map(()=>new Array(n).fill(0));
  D.forEach(x=>{ const bi=BROKERS.findIndex(b=>b[0]===x.b); if(bi<0) return; C[bi][Math.max(0,Math.min(LAST,iOf(x.d)))]+=x.a; });
  C.forEach(a=>{ for(let i=1;i<n;i++) a[i]+=a[i-1]; });
  const lo=(bi,i)=>{ let v=0; for(let k=0;k<bi;k++) v+=C[k][i]; return v; }, hi=(bi,i)=>lo(bi,i)+C[bi][i], tot=i=>lo(C.length,i);
  let top=1; for(let i=0;i<n;i++) top=Math.max(top,tot(i));
  const sc=ticks(0,top*1.06,4), X=i=>m.l+i/Math.max(1,LAST)*iw, Yv=v=>m.t+ih-v/sc.hi*ih;
  const svg=s("svg",{width:W,height:H,viewBox:`0 0 ${W} ${H}`,role:"img","aria-label":"Ingelegd geld door de tijd"});
  sc.t.forEach(v=>{ svg.append(s("line",{x1:0,x2:W-m.r+6,y1:Yv(v),y2:Yv(v)},`stroke:${v?"var(--grid)":"var(--line-3)"}`)); svg.append(st(W-m.r+12,Yv(v)+4,eurK(v),"start",AX)); });
  const step=(L,Hh)=>{ let d=`M${X(0)},${Yv(Hh(0))}`; for(let i=1;i<n;i++){ if(Hh(i)!==Hh(i-1)) d+=`H${X(i)}V${Yv(Hh(i))}`; } d+=`H${X(LAST)}`; let b=`V${Yv(L(LAST))}`; for(let i=LAST;i>0;i--){ if(L(i)!==L(i-1)) b+=`H${X(i)}V${Yv(L(i-1))}`; } return d+b+`H${X(0)}Z`; };
  BROKERS.forEach(([b,c],bi)=>svg.append(s("path",{d:step(i=>lo(bi,i),i=>hi(bi,i))},`fill:${c};fill-opacity:.16;stroke:${c};stroke-width:1.3`)));
  const months=[]; { const d=dOf(0); d.setDate(1); d.setMonth(d.getMonth()+1); while(d<=TODAY){ months.push(Math.round((d-START)/DAY)); d.setMonth(d.getMonth()+1); } }
  const stepM=Math.max(1,Math.ceil(64/(iw/Math.max(1,months.length))));
  months.forEach((mi,k)=>{ if(k%stepM) return; const d=dOf(mi); svg.append(st(X(mi),H-8,d.getMonth()===0?`jan '${String(d.getFullYear()).slice(2)}`:MN[d.getMonth()],"middle",AX)); });
  const cross=s("line",{y1:m.t,y2:m.t+ih},"stroke:var(--ink);opacity:.4;visibility:hidden"); svg.append(cross);
  const ov=s("rect",{x:0,y:0,width:W-m.r,height:H,fill:"transparent"}); svg.append(ov);
  ov.addEventListener("pointermove",e=>{ const r=svg.getBoundingClientRect(); let i=Math.round((e.clientX-r.left-m.l)/iw*LAST); i=Math.max(0,Math.min(LAST,i)); const x=X(i); cross.setAttribute("x1",x); cross.setAttribute("x2",x); cross.style.visibility="visible";
    tip(host,x,Yv(tot(i)),fD(i),BROKERS.map(([b,c],bi)=>({n:b,c,sq:1,v:eur(C[bi][i],2)})).concat([{n:"Totaal ingelegd",v:eur(tot(i),2),tot:1}])); });
  ov.addEventListener("pointerleave",()=>{ cross.style.visibility="hidden"; untip(host); });
  [...host.querySelectorAll("svg")].forEach(x=>x.remove()); host.prepend(svg);
}
$("bkFilter").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; BK_F=b.dataset.f; $("bkFilter").querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===b)); renderLedger(); });
$("bkAddBtn").addEventListener("click",()=>{ const f=$("bkForm"); f.hidden=false; $("bkD").value=new Date().toISOString().slice(0,10); $("bkLedgerPanel").scrollIntoView({behavior:"smooth",block:"start"}); setTimeout(()=>$("bkA").focus(),350); });
$("bkForm").addEventListener("submit",e=>{ e.preventDefault(); const a=parseAmount($("bkA").value), d=$("bkD").value, err=$("bkErr");
  if(!d||a==null||a===0){ err.textContent="Vul een datum en een bedrag in (met een minteken voor een opname)."; err.hidden=false; return; } err.hidden=true;
  $("bkForm").querySelector("button[type=submit]").disabled=true;
  CTX.addManual({d,b:$("bkB").value,a:Math.round(a*100)/100,note:$("bkN").value.trim().slice(0,120)}); });

/* =====================================================================
   RAPPORT
   ===================================================================== */
const VAKKEN=[["disc","Discipline",.35,"Heb je je maanddoel ingelegd?","Precies je doel = 7,5 · 2× je doel = 10 · daaronder naar verhouding."],
  ["rend","Rendement",.35,"Deed je portfolio het beter dan de S&P 500?","Gelijk aan de S&P 500 = 6,5 · elk procentpunt verschil telt ±0,9."],
  ["kost","Kosten",.15,"Hoeveel ging er op aan kosten?","Geen kosten = 10 · elke 1% kosten op je orders kost 2 punten."],
  ["div","Dividend",.15,"Lig je op schema voor je ETF-doel?","Precies op schema = 8 · daarboven tot 10 · daaronder naar verhouding."]];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), r1=v=>Math.round(v*10)/10;
const gWord=g=>g>=9.5?"Uitstekend":g>=8.5?"Zeer goed":g>=7.5?"Goed":g>=6.5?"Ruim voldoende":g>=5.5?"Voldoende":g>=4.5?"Onvoldoende":"Ruim onvoldoende";
const gCls=g=>g>=7?"ok":g>=5.5?"mid":"bad";
const fg=g=>g==null?"—":nf(g,1);
function mEnd(y,m){ return Math.min(LAST,Math.round((new Date(y,m,0,12)-START)/DAY)); }
const MONTHS=[]; { const d=new Date(dOf(0)); d.setDate(1); while(d<=TODAY){ MONTHS.push([d.getFullYear(),d.getMonth()+1]); d.setMonth(d.getMonth()+1); } }
function monthReport(y,m){
  const key=mk(y,m), i1=mEnd(y,m), i0=Math.max(0,m===1?mEnd(y-1,12):mEnd(y,m-1)), partial=(y===Y&&m===CUR_M);
  const dep=(MDEP[key]||{t:0}).t, r=dep/GOAL; const g={};
  g.disc = (partial&&dep<GOAL) ? null : (r>=1?Math.min(10,7.5+(r-1)*2.5):1+6.5*r);
  let rp=null, rs=null; const v0=V[i0];
  if(v0>=500&&i1>i0){ rp=(IDX[i1]/IDX[i0]-1)*100; rs=(BMI[i1]/BMI[i0]-1)*100; g.rend=clamp(6.5+.9*(rp-rs),1,10); } else g.rend=null;
  const tr=PF.trades.filter(t=>t[0].startsWith(key)), vol=sum(tr.map(t=>Math.abs(t[6]))), fees=sum(tr.map(t=>t[7]))+sum((PF.feesOther||[]).filter(f=>f[0].startsWith(key)).map(f=>f[1]));
  let fp=null; if(vol>0){ fp=fees/vol*100; g.kost=clamp(10-2*fp,1,10); } else g.kost = fees>0?6:null;
  let dy=null, need=null; if(y>=PF.goals.divFrom){ dy=sum(DIVS.filter(x=>x.d.startsWith(String(y))&&x.d.slice(0,7)<=key).map(x=>x.n)); need=PF.goals.etfPrice*m/12; g.div=clamp(dy/need>=1?8+(dy/need-1)*8:1+7*(dy/need),1,10); } else g.div=null;
  let ws=0, gs=0; VAKKEN.forEach(([k,,w])=>{ if(g[k]!=null){ ws+=w; gs+=w*g[k]; } });
  for(const k in g) if(g[k]!=null) g[k]=r1(g[k]);
  return {y,m,key,partial,dep,r,rp,rs,fees,vol,fp,dy,need,v0,g,tot:ws?r1(gs/ws):null};
}
let REPORTS=[], RP_SEL=0;
function buildReports(){ REPORTS=MONTHS.map(([y,m])=>monthReport(y,m)); }
buildReports(); RP_SEL=Math.max(0,REPORTS.length-2);
function fact(R,k){
  if(k==="disc") return R.partial&&R.dep<GOAL?`Deze maand nog bezig: ${eur(R.dep)} van ${eur(GOAL)}.`:R.r>=1?`Je legde ${eur(R.dep)} in, ${nf(R.r,1)}× je doel.`:`Je legde ${eur(R.dep)} in, ${eur(GOAL-R.dep)} onder je doel.`;
  if(k==="rend") return R.rp==null?"Niet beoordeeld: te weinig vermogen aan het begin van de maand voor een eerlijk cijfer.":`Jij ${spct(R.rp)}, de S&P 500 ${spct(R.rs)}: ${R.rp>=R.rs?"je versloeg de index":"de index deed het beter"}.`;
  if(k==="kost") return R.vol>0?`${eur(R.fees,2)} kosten op ${eur(R.vol)} aan orders (${pct(R.fp,2)}).`:R.fees>0?`${eur(R.fees,2)} vaste kosten, geen orders.`:"Geen orders, dus geen kosten.";
  if(k==="div") return R.dy==null?`Je dividenddoel geldt vanaf ${PF.goals.divFrom}.`:`${eur(R.dy,2)} dividend binnen dit jaar; op schema was ${eur(R.need,2)}.`;
}
function renderBanner(){
  const R=REPORTS[REPORTS.length-2]||REPORTS[REPORTS.length-1]; const b=$("rapBanner"); b.replaceChildren();
  const gr=h("div","grade g-"+gCls(R.tot)); gr.style.setProperty("--p",R.tot*10); gr.append(h("span",null,fg(R.tot)));
  const mid=h("div"); mid.append(h("div","t",`Rapport ${MNF[R.m-1]}: ${gWord(R.tot).toLowerCase()}`),h("div","s","Je maandcijfer voor discipline, rendement, kosten en dividend"));
  const vk=h("div","vk"); VAKKEN.forEach(([k,n])=>{ const c=h("span","vk-chip"); c.append(document.createTextNode(n),h("b",R.g[k]==null?"muted":"gt-"+gCls(R.g[k]),fg(R.g[k]))); vk.append(c); });
  b.append(gr,mid,vk);
}
function renderRapport(){
  const R=REPORTS[RP_SEL]; if(!R) return;
  $("rpMonth").textContent=`${MNF[R.m-1]} ${R.y}`; $("rpPrev").disabled=RP_SEL===0; $("rpNext").disabled=RP_SEL===REPORTS.length-1;
  const gr=$("rpGrade"); gr.className="grade lg g-"+gCls(R.tot); gr.style.setProperty("--p",R.tot*10); gr.firstChild.textContent=fg(R.tot);
  $("rpWhen").textContent=R.partial?"Voorlopig · deze maand loopt nog":`Eindcijfer ${MNF[R.m-1]} ${R.y}`;
  $("rpLbl").textContent=gWord(R.tot);
  const prev=REPORTS[RP_SEL-1]; $("rpSub").textContent=prev?`Vorige maand: ${fg(prev.tot)} (${R.tot>=prev.tot?"+":"−"}${nf(Math.abs(R.tot-prev.tot),1)})`:"Je eerste maand";
  const av=VAKKEN.filter(([k])=>R.g[k]!=null).map(([k,n])=>[k,n,R.g[k]]).sort((a,b)=>b[2]-a[2]);
  const note=$("rpNote"); note.replaceChildren(h("span","h","Opmerking"));
  if(av.length){ const best=av[0], worst=av[av.length-1];
    note.append(document.createTextNode("Sterkste vak: "),h("b",null,`${best[1]} (${fg(best[2])})`),document.createTextNode(". "+fact(R,best[0])+" "));
    if(worst[2]<best[2]) note.append(document.createTextNode("Aandachtspunt: "),h("b",null,`${worst[1]} (${fg(worst[2])})`),document.createTextNode(". "+fact(R,worst[0])));
  }
  const vb=$("rpVakken"); vb.replaceChildren();
  VAKKEN.forEach(([k,n,w,q,how])=>{ const g=R.g[k]; const c=h("div","panel s3 vak"); const top=h("div","top"); top.append(h("h3",null,n),h("span","wt",`weegt ${Math.round(w*100)}%`)); top.firstChild.style.cssText="margin:0;font-size:18px;font-weight:600;letter-spacing:-.02em;color:var(--silver)";
    const gg=h("div","g num "+(g==null?"muted":"gt-"+gCls(g)),fg(g)); const vbar=h("div","vbar g-"+(g==null?"bad":gCls(g))), vi=h("i"); vi.style.width=(g||0)*10+"%"; vbar.append(vi);
    c.append(top,h("div","muted",q),gg,vbar,h("p","f",fact(R,k)),h("div","how",how)); c.querySelector(".muted").style.fontSize="12.5px"; c.querySelector(".f").style.margin="12px 0 0"; vb.append(c); });
  // rapportkaart
  const t=$("rpCard"); t.replaceChildren(); const th=h("thead"), hr=h("tr"); hr.append(h("th",null,""));
  REPORTS.forEach((x,k)=>{ const c=h("th",k===RP_SEL?"sel":null); c.append(document.createTextNode(MN[x.m-1]),h("i",null,"'"+String(x.y).slice(2))); c.onclick=()=>{ RP_SEL=k; renderRapport(); }; hr.append(c); }); th.append(hr); t.append(th);
  const tb=h("tbody");
  VAKKEN.concat([["tot","Eindcijfer"]]).forEach(([k,n])=>{ const r=h("tr",k==="tot"?"tot":null); r.append(h("td",null,n));
    REPORTS.forEach((x,i)=>{ const g=k==="tot"?x.tot:x.g[k]; const c=h("td",(g==null?"na":g<5.5?"bad":g>=7.5?"ok":"")+(i===RP_SEL?" sel":""),fg(g)); c.onclick=()=>{ RP_SEL=i; renderRapport(); }; c.title=`${n} · ${MNF[x.m-1]} ${x.y}`; r.append(c); }); tb.append(r); });
  t.append(tb);
  const yr=REPORTS.filter(x=>x.y===R.y&&!x.partial); $("rpTrendSub").textContent=`Gemiddeld in ${R.y}: ${fg(r1(sum(yr.map(x=>x.tot))/Math.max(1,yr.length)))} · ${yr.filter(x=>x.tot>=5.5).length} van ${yr.length} maanden voldoende`;
  renderTrend();
}
function renderTrend(){
  const host=$("rpTrend"), W=host.clientWidth, H=host.clientHeight; if(!W) return;
  const m={t:14,r:16,b:28,l:30}, iw=W-m.l-m.r, ih=H-m.t-m.b, n=REPORTS.length, X=k=>m.l+(n<2?iw/2:k/(n-1)*iw), Yv=g=>m.t+ih-(g-1)/9*ih;
  const svg=s("svg",{width:W,height:H,viewBox:`0 0 ${W} ${H}`,role:"img","aria-label":"Eindcijfer per maand"});
  [1,4,5.5,7,10].forEach(g=>{ svg.append(s("line",{x1:m.l,x2:W-m.r,y1:Yv(g),y2:Yv(g)},g===5.5?"stroke:var(--down);stroke-dasharray:4 4;opacity:.6":"stroke:var(--grid)")); svg.append(st(m.l-8,Yv(g)+4,nf(g,g%1?1:0),"end",AX)); });
  svg.append(st(W-m.r,Yv(5.5)-6,"voldoende","end","fill:var(--down-ink);font:11px var(--mono);opacity:.8"));
  let d=""; REPORTS.forEach((x,k)=>d+=(k?"L":"M")+X(k).toFixed(1)+","+Yv(x.tot).toFixed(1)); svg.append(s("path",{d,fill:"none",class:"glow"},"stroke:var(--accent);stroke-width:2;stroke-linejoin:round"));
  REPORTS.forEach((x,k)=>{ const c=s("circle",{cx:X(k),cy:Yv(x.tot),r:k===RP_SEL?6:4.5},`fill:var(--${x.tot>=7?"up":x.tot>=5.5?"warn":"down"});stroke:var(--panel);stroke-width:2;cursor:pointer${x.partial?";opacity:.5":""}`);
    c.addEventListener("click",()=>{ RP_SEL=k; renderRapport(); }); c.addEventListener("pointerenter",()=>tip(host,X(k),Yv(x.tot),`${MNF[x.m-1]} ${x.y}${x.partial?" · voorlopig":""}`,[{n:"Eindcijfer",v:fg(x.tot)},...VAKKEN.map(([kk,nn])=>({n:nn,v:fg(x.g[kk])}))])); c.addEventListener("pointerleave",()=>untip(host)); svg.append(c);
    if(k%(iw/n<34?2:1)===0) svg.append(st(X(k),H-8,MN[x.m-1],"middle",AX)); });
  [...host.querySelectorAll("svg")].forEach(x=>x.remove()); host.prepend(svg);
}
$("rpPrev").addEventListener("click",()=>{ if(RP_SEL>0){ RP_SEL--; renderRapport(); } });
$("rpNext").addEventListener("click",()=>{ if(RP_SEL<REPORTS.length-1){ RP_SEL++; renderRapport(); } });

/* =====================================================================
   POSITIES
   ===================================================================== */
const SORT={k:"value",dir:-1};
function spark(sym,w=86,hh=26){ const P=PF.px[sym]; if(!P) return h("span"); const a=P.eur.slice(-90); const mn=Math.min(...a), mx=Math.max(...a);
  const sv=s("svg",{width:w,height:hh,viewBox:`0 0 ${w} ${hh}`}); let d=""; a.forEach((v,i)=>{ d+=(i?"L":"M")+(i/(a.length-1)*(w-4)+2).toFixed(1)+","+(hh-3-(v-mn)/((mx-mn)||1)*(hh-6)).toFixed(1); });
  const upish=a[a.length-1]>=a[0]; sv.append(s("path",{d,fill:"none"},"stroke:var(--ink-3);stroke-width:1.4;stroke-linejoin:round"));
  sv.append(s("circle",{cx:w-2,cy:hh-3-(a[a.length-1]-mn)/((mx-mn)||1)*(hh-6),r:2.6},`fill:var(--${upish?"up":"down"})`)); return sv; }
function renderPositions(){
  $("posTitle").textContent=`${OPEN.length} posities, ${eur(INV)}`;
  $("posLead").textContent=`Verdeeld over ${PF.brokers.join(" en ")}. Koersen van ${PF.priceAsof?fDs(PF.priceAsof)+" "+PF.priceAsof.slice(0,4):"—"}, omgerekend naar euro's.`;
  const ps=$("posStrip"); ps.replaceChildren();
  ps.append(stripCell("Waarde posities",eur(INV),`plus ${eur(CASH,2)} cash`));
  ps.append(stripCell("Ongerealiseerd",seur(UNREAL),"winst op wat je nu hebt",dirc(UNREAL)));
  ps.append(stripCell("Gerealiseerd",seur(REAL),"winst op wat je verkocht",dirc(REAL)));
  ps.append(stripCell("Dividend ontvangen",eur(DIV_NET,2),"netto, sinds start"));
  const cols=[["name","Positie"],["qty","Aantal"],["avg","Gem. aankoop"],["price","Koers"],["value","Waarde"],["w","Gewicht"],["unreal","Winst"],["ret","Rendement"],["spark","90 dagen"]];
  const rows=OPEN.map(p=>Object.assign({},p,{avg:p.cost/p.qty,priceE:p.value/p.qty,w:p.value/INV,ret:p.unreal/p.cost}));
  rows.sort((a,b)=>{ const k=SORT.k==="price"?"priceE":SORT.k; const x=a[k],y=b[k]; return (typeof x==="string"?x.localeCompare(y):x-y)*SORT.dir; });
  const t=$("posTable"); t.replaceChildren(); const th=h("thead"), tr=h("tr");
  cols.forEach(([k,l])=>{ const c=h("th",SORT.k===k?"on":null,l+(SORT.k===k?(SORT.dir<0?" ↓":" ↑"):"")); if(k!=="spark") c.onclick=()=>{ SORT.dir=SORT.k===k?-SORT.dir:-1; SORT.k=k; renderPositions(); }; tr.append(c); });
  th.append(tr); t.append(th); const tb=h("tbody");
  rows.forEach(p=>{ const r=h("tr"); r.onclick=()=>openDrawer(p.sym);
    const who=h("div","who"), lg=logo(p.sym); const nm=h("div"); nm.append(h("div","n",p.name),h("div","b",`${p.sym} · ${p.broker.replace("+"," + ")}`)); who.append(lg,nm);
    const c0=h("td"); c0.append(who); r.append(c0);
    r.append(h("td",null,nf(p.qty,p.qty%1?3:0)), h("td",null,eur(p.avg,2)), h("td",null,eur(p.priceE,2)), h("td",null,eur(p.value)));
    const wt=h("td"); wt.append(document.createTextNode(pct(p.w*100,0))); const wb=h("span","wbar"), wi=h("i"); wi.style.width=(p.w/OPEN[0].value*INV*100)+"%"; wb.append(wi); wt.append(wb); r.append(wt);
    r.append(h("td",dirc(p.unreal),seur(p.unreal)), h("td",dirc(p.ret),spct(p.ret*100)));
    const sp=h("td"); sp.append(spark(p.sym)); r.append(sp); tb.append(r); });
  t.append(tb);
  // trackrecord
  const R=POS.filter(p=>Math.abs(p.realized)>.01).sort((a,b)=>b.realized-a.realized); const mx=Math.max(...R.map(p=>Math.abs(p.realized)));
  const wins=R.filter(p=>p.realized>0).length; $("trSub").textContent=`${wins} van ${R.length} met winst · samen ${seur(REAL)}`;
  const box=$("trackrecord"); box.replaceChildren();
  R.forEach(p=>{ const row=h("div","tr-row"); row.append(h("span",null,p.name)); const b=h("div","tr-bar"), i=h("i"); const w=Math.abs(p.realized)/mx*50;
    i.style.width=w+"%"; i.style.left=p.realized>=0?"50%":(50-w)+"%"; i.style.background=p.realized>=0?"var(--up)":"var(--down)"; b.append(i); row.append(b, h("b","num "+dirc(p.realized),seur(p.realized))); row.lastChild.style.textAlign="right"; box.append(row); });
  // kosten
  $("costBig").textContent=eur(FEES,2);
  $("costTxt").textContent=`${pct(FEES/DEPT*100,1)} van alles wat je inlegde. Gemiddeld ${eur(FEES/PF.fees.orders,2)} per order, ${PF.fees.orders} orders in totaal.${PF.fees.promo>0?` Je kreeg ${eur(PF.fees.promo,2)} promotiekorting terug.`:""}`;
  const C=[["Transactiekosten",PF.fees.trans,"var(--c1)"],["Valutakosten (AutoFX)",PF.fees.fx,"var(--c2)"],["Aansluitingskosten beurzen",PF.fees.other,"var(--c3)"],["Revolut",PF.fees.revolut,"var(--c4)"]];
  const cb=$("costBar"), cl=$("costList"); cb.replaceChildren(); cl.replaceChildren();
  C.forEach(([l,v,c])=>{ const i=h("i"); i.style.width=(v/FEES*100)+"%"; i.style.background=c; cb.append(i); const li=h("li"), sw=h("i","key sq"); sw.style.setProperty("--c",c); li.append(sw,h("span",null,l),h("span","p num",pct(v/FEES*100,0)),h("span","a num",eur(v,2))); cl.append(li); });
}

/* ---------- drawer ---------- */
function openDrawer(sym){
  const p=POS.find(x=>x.sym===sym); if(!p) return; const dr=$("drawer"); dr.replaceChildren();
  const head=h("div"); head.style.cssText="display:flex;align-items:center;gap:12px";
  const lg=logo(sym); const nm=h("div"); nm.style.flex="1"; nm.append(h("div","n",p.name),h("div","b muted",`${sym} · ${p.broker.replace("+"," + ")} · ${p.type}`)); nm.firstChild.style.fontWeight="600";
  const x=h("button","ibtn","✕"); x.setAttribute("aria-label","Sluiten"); x.onclick=closeDrawer; head.append(lg,nm,x); dr.append(head);
  const big=h("div","big num"); big.style.fontSize="64px"; big.style.margin="26px 0 10px"; setBig(big,p.value); dr.append(big);
  const rp=p.unreal/p.cost*100; const d=h("div","hero-delta"); d.append(h("span",dirc(p.unreal),`${seur(p.unreal)}  ${spct(rp)}`),h("span","muted","sinds je eerste aankoop")); dr.append(d);
  { const k=PICK[p.key], r=RISK[p.key]; if(k){ const t=h("div"); t.style.marginTop="22px"; t.append(rich("p","case",`In de S&P 500 had hetzelfde geld je *${eur(Math.abs(k.diff))} ${k.diff>=0?"minder":"meer"}* opgeleverd.`)); if(r) t.append(rich("p","case",`Het is *${pct(r.w*100,0)}* van je posities en zorgt voor *${pct(r.share*100,0)}* van je schommelingen.`)); dr.append(t); } }
  const ch=h("div","chart"); ch.style.height="230px"; ch.style.marginTop="18px"; dr.append(ch);
  const g=h("div","dgrid"); const mini=(l,v,c)=>{ const m=h("div","mini"); m.append(h("div","l",l),h("div","v num"+(c?" "+c:""),v)); g.append(m); };
  mini("Aantal",nf(p.qty,p.qty%1?4:0)); mini("Gem. aankoopprijs",eur(p.cost/p.qty,2)); mini("Huidige koers",eur(p.value/p.qty,2)); mini("Ingelegd (incl. kosten)",eur(p.cost,2));
  mini("Dividend ontvangen",eur(p.div,2)); mini("Gerealiseerd",seur(p.realized,2),Math.abs(p.realized)>.01?dirc(p.realized):"");
  dr.append(g); dr.append(h("div","eyebrow","Transacties"));
  const ul=h("ul","dlist"); PF.trades.filter(t=>t[2]===sym).reverse().forEach(([dd,b,s_,q,pr,cur,tot,fee])=>{ const li=h("li"); li.append(h("span",null,`${fDs(dd)} ${dd.slice(0,4)} · ${q>0?"Koop":"Verkoop"} ${nf(Math.abs(q),Math.abs(q)%1?4:0)} @ ${cur==="USD"?"$":"€"}${nf(pr,2)}`),h("span","num",`${eur(Math.abs(tot),2)}`)); ul.append(li); });
  dr.append(ul);
  { const m=document.querySelector("main"); m.style.transformOrigin=`50% ${scrollY+innerHeight/2-m.offsetTop}px`; } document.body.classList.add("deep"); rise(dr.children,16,{delay:120,step:38,dur:520});
  $("scrim").classList.add("on"); dr.classList.add("on"); dr.setAttribute("aria-hidden","false");
  requestAnimationFrame(()=>drawerChart(ch,p));
}
function drawerChart(host,p){
  const P=PF.px[p.sym]; if(!P) return; const W=host.clientWidth, H=host.clientHeight, m={t:12,r:52,b:24,l:0}, iw=W-m.l-m.r, ih=H-m.t-m.b;
  const a=P.eur, s0=iOf(P.start); const avg=p.cost/p.qty; const sc=ticks(Math.min(...a,avg)*.95,Math.max(...a,avg)*1.04,4);
  const X=k=>m.l+k/(a.length-1)*iw, Yv=v=>m.t+ih-(v-sc.lo)/(sc.hi-sc.lo)*ih;
  const svg=s("svg",{width:W,height:H,viewBox:`0 0 ${W} ${H}`});
  sc.t.forEach(v=>{ if(v<sc.lo||v>sc.hi) return; svg.append(s("line",{x1:0,x2:W-m.r+6,y1:Yv(v),y2:Yv(v)},"stroke:var(--grid)")); svg.append(st(W-m.r+12,Yv(v)+4,"€"+nf(v,v<100?1:0),"start",AX)); });
  let d=""; a.forEach((v,k)=>d+=(k?"L":"M")+X(k).toFixed(1)+","+Yv(v).toFixed(1));
  svg.append(s("path",{d:d+`L${X(a.length-1)},${m.t+ih}L0,${m.t+ih}Z`},"fill:var(--accent);opacity:.08"));
  svg.append(s("line",{x1:0,x2:W-m.r,y1:Yv(avg),y2:Yv(avg)},"stroke:var(--warn);stroke-dasharray:4 4;stroke-width:1.2"));
  svg.append(st(W-m.r-4,Yv(avg)+(Yv(avg)>m.t+ih-20?-6:15),"gem. aankoop "+eur(avg,2),"end","fill:var(--warn-ink);font:11px var(--mono);paint-order:stroke;stroke:var(--panel);stroke-width:4px"));
  svg.append(s("path",{d,fill:"none",class:"glow"},"stroke:var(--accent);stroke-width:2"));
  PF.trades.filter(t=>t[2]===p.sym).forEach(([dd,b,s_,q])=>{ const k=iOf(dd)-s0; if(k<0||k>=a.length) return; const x=X(k), y=Yv(a[k]);
    const tri=q>0?`M${x},${y+5}l-5,9h10z`:`M${x},${y-5}l-5,-9h10z`; svg.append(s("path",{d:tri},`fill:var(--${q>0?"up":"down"});stroke:var(--panel);stroke-width:1.5`)); });
  const dd0=new Date(P.start+"T12:00:00"); svg.append(st(0,H-6,`${MN[dd0.getMonth()]} ${dd0.getFullYear()}`,"start",AX)); svg.append(st(W-m.r,H-6,"nu","end",AX));
  host.replaceChildren(svg);
  const lg=h("div","chips"); lg.style.marginTop="10px"; [["▲ aankoop","up"],["▼ verkoop","down"]].forEach(([t,c])=>lg.append(h("span","chip "+c,t))); host.after(lg);
}
function closeDrawer(){ document.body.classList.remove("deep"); $("scrim").classList.remove("on"); $("drawer").classList.remove("on"); $("drawer").setAttribute("aria-hidden","true"); }
$("scrim").addEventListener("click",closeDrawer); document.addEventListener("keydown",e=>{ if(e.key==="Escape") closeDrawer(); });

/* =====================================================================
   DIVIDEND
   ===================================================================== */
function renderDividend(){
  $("divTitle").textContent=`${eur(DIV_NET,2)} netto ontvangen`;
  $("divLead").textContent=`Sinds je start, van ${new Set(DIVS.filter(x=>x.g>0).map(x=>x.sym)).size} verschillende posities. Met wat je nu hebt verwacht je ongeveer ${eur(FWD,2)} in de komende 12 maanden.`;
  const ds=$("divStrip"); ds.replaceChildren();
  ds.append(stripCell(`Dit jaar (${Y})`,eur(DIV_Y,2),`${DIVS.filter(x=>x.d.startsWith(Y)&&x.g>0).length} uitkeringen`));
  ds.append(stripCell("Verwacht komende 12 mnd",eur(FWD,2),"op basis van je huidige posities"));
  ds.append(stripCell("Dividendrendement",pct(FWD/INV*100,2),"verwacht dividend ÷ waarde"));
  ds.append(stripCell("Ingehouden belasting",eur(DIV_TAX,2),"dividendbelasting, sinds start"));
  // maandgrafiek
  const host=$("divChart"), W=host.clientWidth, H=host.clientHeight;
  if(W){ const months=[]; { const d=new Date(dOf(0)); d.setDate(1); while(d<=TODAY){ months.push(mk(d.getFullYear(),d.getMonth()+1)); d.setMonth(d.getMonth()+1); } }
    const agg=months.map(k=>{ const L=DIVS.filter(x=>x.d.startsWith(k)); return {k,n:sum(L.map(x=>x.n)),t:-sum(L.map(x=>x.t)),L}; });
    const m={t:14,r:8,b:38,l:44}, iw=W-m.l-m.r, ih=H-m.t-m.b; const sc=ticks(0,Math.max(...agg.map(a=>a.n+a.t))*1.15,4);
    const Yv=v=>m.t+ih-v/sc.hi*ih, band=iw/agg.length, bw=Math.min(22,band*.6);
    const svg=s("svg",{width:W,height:H,viewBox:`0 0 ${W} ${H}`,role:"img","aria-label":"Dividend per maand"});
    sc.t.forEach(v=>{ svg.append(s("line",{x1:m.l,x2:W-m.r,y1:Yv(v),y2:Yv(v)},`stroke:${v?"var(--grid)":"var(--line-3)"}`)); svg.append(st(m.l-8,Yv(v)+4,"€"+nf(v,0),"end",AX)); });
    agg.forEach((a,k)=>{ const x=m.l+band*k+(band-bw)/2; const [yy,mm]=a.k.split("-");
      if(a.n>0){ const hN=a.n/sc.hi*ih, hT=a.t/sc.hi*ih; svg.append(s("rect",{x,y:Yv(a.n),width:bw,height:hN},"fill:#ffb27a"));
        if(hT>2.5){ const yT=Yv(a.n)-hT; svg.append(s("path",{d:`M${x},${yT+hT-2}V${yT+Math.min(4,hT-2)}a4,4 0 0 1 4,-4h${bw-8}a4,4 0 0 1 4,4V${yT+hT-2}Z`},"fill:var(--neutral)")); } }
      if(k%(band<26?2:1)===0) svg.append(st(x+bw/2,H-20,MN[+mm-1],"middle",AX));
      if(+mm===1||k===0) svg.append(st(x+bw/2,H-4,yy,"middle",AX+";fill:var(--ink-2)"));
      const hit=s("rect",{x:m.l+band*k,y:m.t,width:band,height:ih,fill:"transparent"});
      hit.addEventListener("pointerenter",()=>{ const by={}; a.L.forEach(x=>by[x.sym]=(by[x.sym]||0)+x.n); const rows=Object.entries(by).filter(([,v])=>Math.abs(v)>.005).sort((p,q)=>q[1]-p[1]).map(([k2,v])=>({n:NAMES[k2]||k2,v:eur(v,2)}));
        rows.push({n:"Totaal netto",v:eur(a.n,2),tot:1}); if(a.t>0) rows.push({n:"Belasting",v:eur(a.t,2)}); tip(host,m.l+band*(k+.5),Yv(a.n+a.t),`${MNF[+mm-1]} ${yy}`,rows.length>1?rows:[{n:"Geen dividend",v:"—"}]); });
      hit.addEventListener("pointerleave",()=>untip(host)); svg.append(hit); });
    [...host.querySelectorAll("svg")].forEach(x=>x.remove()); host.prepend(svg); }
  // ETF-doel
  const pr=PF.goals.etfPrice, p=Math.min(1,DIV_Y/pr);
  $("etfH").textContent=`Doel: 1 hele ${PF.goals.etf}`;
  $("etfSub").textContent=`${PF.goals.etfName} · koers ${eur(pr,2)}`;
  $("etfBig").textContent=`${Math.round(p*100)}%`; $("etfTxt").textContent= p>=1?`Gehaald! Je hebt dit jaar genoeg dividend voor een hele ${PF.goals.etf}.`:`Nog ${eur(pr-DIV_Y,2)} dividend nodig vóór 31 december. Verwacht in de rest van ${Y}: ongeveer ${eur(restYearFwd(),2)}.`;
  $("etfTag").replaceChildren(h("span","tag "+(p>=1?"ok":p>=.75?"warn":"bad"),p>=1?"✓ Gehaald":p>=.75?"Bijna":"Achter"));
  requestAnimationFrame(()=>{ $("etfMeter").style.transition="width 1.2s cubic-bezier(.2,.8,.2,1)"; $("etfMeter").style.width=(p*100)+"%"; });
  const ef=$("etfFoot"); ef.replaceChildren(); [["Binnen",eur(DIV_Y,2)],["Doel",eur(pr,2)]].forEach(([l,v])=>{ const sp=h("span"); sp.append(document.createTextNode(l+" "),h("b",null,v)); ef.append(sp); });
  // kalender
  const cal=$("divCal"); cal.replaceChildren(); const ms=[]; { const d=new Date(TODAY); d.setDate(1); d.setMonth(d.getMonth()-11); for(let k=0;k<12;k++){ ms.push(mk(d.getFullYear(),d.getMonth()+1)); d.setMonth(d.getMonth()+1); } }
  cal.style.gridTemplateColumns=`minmax(140px,1.4fr) repeat(12,minmax(34px,1fr)) 80px`; cal.style.minWidth="640px";
  cal.append(h("div")); ms.forEach(k=>cal.append(h("div","ml",MN[+k.slice(5)-1]))); cal.append(h("div","ml","12 mnd"));
  const syms=OPEN.map(p=>p.sym).filter(sy=>DIVS.some(x=>x.sym===sy&&ms.includes(x.d.slice(0,7))&&x.g>0));
  const mxv=Math.max(...syms.flatMap(sy=>ms.map(k=>sum(DIVS.filter(x=>x.sym===sy&&x.d.startsWith(k)).map(x=>x.n)))));
  syms.forEach(sy=>{ cal.append(h("div","pl",NAMES[sy])); let tt=0;
    ms.forEach(k=>{ const v=sum(DIVS.filter(x=>x.sym===sy&&x.d.startsWith(k)).map(x=>x.n)); tt+=v; const c=h("div","c"); if(v>.005){ const i=h("i"); const sz=8+Math.sqrt(v/mxv)*16; i.style.width=i.style.height=sz+"px"; c.append(i); c.title=`${NAMES[sy]} · ${MNF[+k.slice(5)-1]}: ${eur(v,2)}`; } cal.append(c); });
    const tv=h("div","num",eur(tt,2)); tv.style.textAlign="right"; tv.style.fontSize="13px"; cal.append(tv); });
}
function qtyAt(sym,iso){ return sum(PF.trades.filter(t=>t[2]===sym&&t[0]<iso).map(t=>t[3])); }
function restYearFwd(){ // verwacht rest van dit jaar: uitkeringen uit dezelfde maanden vorig jaar, per aandeel × huidig aantal
  let t=0; OPEN.forEach(p=>{ DIVS.filter(x=>x.sym===p.sym&&x.d.startsWith(Y-1)&&+x.d.slice(5,7)>CUR_M).forEach(x=>{ const q=qtyAt(p.sym,x.d); if(q>0) t+=x.n/q*p.qty; }); }); return t; }

/* =====================================================================
   TOEKOMST
   ===================================================================== */
const FUT={m:Math.round(AVG12/10)*10,r:PF.forecast.rate,y:Y+20,real:false}, VOL=clamp(A.tail.vol||.16,.08,.35);
function futModel(o){ const months=(o.y-Y)*12+(12-CUR_M)+1, rm=Math.pow(1+o.r/100,1/12)-1; let v=TOT,c=TOT; const P=[{k:0,v,c}];
  for(let k=1;k<=months;k++){ v=v*(1+rm)+o.m; c+=o.m; const df=o.real?Math.pow(1+PF.forecast.inflation/100,k/12):1; P.push({k,v:v/df,c:c/df}); } return P; }
function renderFuture(){
  $("fM").value=FUT.m; $("fR").value=FUT.r; $("fY").value=FUT.y; $("fReal").checked=FUT.real;
  $("fMv").textContent=eur(FUT.m); $("fRv").textContent=pct(FUT.r,1); $("fYv").textContent=FUT.y;
  $("fRealLbl").textContent=`In euro's van nu (${nf(PF.forecast.inflation,1)}% inflatie)`;
  $("fMh").textContent=`Je gemiddelde afgelopen 12 maanden: ${eur(AVG12)}`; $("fYh").textContent=`Over ${FUT.y-Y} jaar`;
  $("futLead").textContent=`Vanaf je vermogen van vandaag (${eur(TOT)}), met echte cijfers als startpunt.`;
  const P=futModel(FUT), E=P[P.length-1];
  $("fLbl").textContent=`Verwacht vermogen eind ${FUT.y}${FUT.real?", in euro's van nu":""}`; $("fBig").textContent=eurR(E.v);
  const n=P.length-1, C=LAB.cone(TOT,FUT.m,FUT.r,VOL,n); if(FUT.real){ const df=k=>Math.pow(1+PF.forecast.inflation/100,k/12); [C.p10,C.p90,...C.paths].forEach(a=>{ for(let k=0;k<=n;k++) a[k]/=df(k); }); } C.p50=P.map(p=>p.v);
  $("fBand").textContent=`In 8 van de 10 gevallen kom je tussen ${eurR(C.p10[n])} en ${eurR(C.p90[n])} uit`;
  $("fIncome").textContent=`Rond ${eurR(E.v*.04/12)} per maand uit te keren met de 4%-regel`;
  $("fNote").textContent=`Elke dunne lijn is een van 400 mogelijke toekomsten met jouw inleg en de schommelingen van je huidige portfolio (${pct(VOL*100,0)} per jaar). De felle lijn rekent met een vast rendement.`;
  $("fS").textContent=eur(TOT); $("fD").textContent=eurR(E.c-TOT); $("fG").textContent=(E.v>=E.c?"+":"")+eurR(E.v-E.c); $("fCT").textContent=`Groei tot en met ${FUT.y}`;
  const host=$("futChart"), W=host.clientWidth, H=host.clientHeight;
  if(W){ const wide=W>900, m={t:30,r:wide?90:52,b:30,l:0}, iw=W-m.l-m.r, ih=H-m.t-m.b, sc=ticks(0,Math.max(E.v*1.5,C.p90[n]*1.05),4), X=k=>m.l+k/n*iw, Yv=v=>m.t+ih-v/sc.hi*ih;
    let cv=host.querySelector("canvas"); if(!cv){ cv=document.createElement("canvas"); host.prepend(cv); } const g=SCENE.fit(cv,W,H); g.save(); g.beginPath(); g.rect(0,0,X(n)+2,H); g.clip(); SCENE.cone(g,{W,X,Y:Yv,c:C,m:n}); g.restore();
    const svg=s("svg",{width:W,height:H,viewBox:`0 0 ${W} ${H}`,role:"img","aria-label":$("fLbl").textContent+" "+$("fBig").textContent});
    sc.t.forEach(v=>{ svg.append(s("line",{x1:0,x2:X(n),y1:Yv(v),y2:Yv(v)},"stroke:var(--grid)")); svg.append(st(X(n)+10,Yv(v)+4,eurK(v),"start",AX)); });
    const stp=FUT.y-Y>30?10:FUT.y-Y>8?5:1; for(let yy=Math.ceil((Y+1)/stp)*stp; yy<=FUT.y; yy+=stp){ const k=(yy-Y)*12+(12-CUR_M)-11; if(k>0&&X(k)>24) svg.append(st(X(k),H-8,String(yy),"middle",AX)); }
    let dc=""; P.forEach((p,k)=>{ dc+=(k?"L":"M")+X(k).toFixed(1)+","+Yv(p.c).toFixed(1); }); svg.append(s("path",{d:dc,fill:"none"},"stroke:#c8ced6;stroke-width:1;opacity:.55"));
    let lastX=-99; [10000,25000,50000,100000,250000,500000,1000000].filter(L=>L>TOT).forEach(L=>{ const k=P.findIndex(p=>p.v>=L); if(k<1) return; const x=X(k), y=Yv(L); if(x-lastX<(wide?110:84)) return; lastX=x;
      svg.append(s("circle",{cx:x,cy:y,r:11},"fill:#ff8a4c;opacity:.3"),s("circle",{cx:x,cy:y,r:4},"fill:#fff")); const yr=Y+Math.floor((CUR_M-1+k)/12), e=x>X(n)-90; svg.append(st(x+(e?-8:0),y-16,`${eurK(L)} in ${yr}`,e?"end":x<50?"start":"middle","fill:var(--ink);font:500 12.5px var(--font);paint-order:stroke;stroke:#000;stroke-width:4px")); });
    const cross=s("line",{y1:m.t,y2:m.t+ih},"stroke:var(--line-3);visibility:hidden"); svg.append(cross); const ov=s("rect",{x:0,y:0,width:X(n),height:H,fill:"transparent"}); svg.append(ov);
    ov.addEventListener("pointermove",e=>{ const r=svg.getBoundingClientRect(); const k=Math.max(0,Math.min(n,Math.round((e.clientX-r.left)/iw*n))), x=X(k); cross.setAttribute("x1",x); cross.setAttribute("x2",x); cross.style.visibility="visible"; const yr=Y+Math.floor((CUR_M-1+k)/12), mo=(CUR_M-1+k)%12;
      tip(host,x,Yv(P[k].v),`${MNF[mo]} ${yr}`,[{n:"Mooi weer (1 op 10)",v:eurR(C.p90[k])},{n:"Verwacht",c:"#ffb27a",v:eurR(P[k].v)},{n:"Zwaar weer (1 op 10)",v:eurR(C.p10[k])},{n:"Zelf ingelegd",c:"#c8ced6",v:eurR(P[k].c),tot:1}]); });
    ov.addEventListener("pointerleave",()=>{ cross.style.visibility="hidden"; untip(host); }); [...host.querySelectorAll("svg")].forEach(x=>x.remove()); cv.after(svg); }
  const W2=$("whatif"); W2.replaceChildren();
  [[`${eur(50)} per maand meer`,{m:FUT.m+50}],[`${eur(100)} per maand meer`,{m:FUT.m+100}],["1% meer rendement",{r:FUT.r+1}],["5 jaar langer doorgaan",{y:FUT.y+5}],[`${eur(100)} per maand minder`,{m:Math.max(0,FUT.m-100)}]].forEach(([t,ch])=>{
    const A=futModel(Object.assign({},FUT,ch)); const dlt=A[A.length-1].v-E.v; const li=h("li"); li.append(h("span",null,t),h("b",dirc(dlt),(dlt>=0?"+":"−")+eurR(Math.abs(dlt)).replace("−",""))); W2.append(li); });
}
let futRaf=0;
[["fM","m"],["fR","r"],["fY","y"]].forEach(([id,k])=>$(id).addEventListener("input",e=>{ FUT[k]=+e.target.value; cancelAnimationFrame(futRaf); futRaf=requestAnimationFrame(renderFuture); }));
$("fReal").addEventListener("change",e=>{ FUT.real=e.target.checked; renderFuture(); });

/* =====================================================================
   DATA
   ===================================================================== */
function renderData(){
  const bs=brokerSplit(), ul=$("recon"); ul.replaceChildren();
  PF.brokers.forEach((b,k)=>{ const li=h("li"), sw=h("i","key sq"); sw.style.setProperty("--c",`var(--c${(k%6)+1})`); li.append(sw,h("span",null,`${b} (posities + cash)`),h("span","p",""),h("span","a num",eur(bs[b]||0,2))); ul.append(li); });
  { const li=h("li"), sw=h("i","key sq"); sw.style.setProperty("--c","var(--ink)"); li.append(sw,h("span",null,"Totaal"),h("span","p",""),h("span","a num",eur(TOT,2))); ul.append(li); }
  const S=CTX.settings()||{}, g=PF.goals;
  $("sMin").value=nf(g.minMonthly,0); $("sMargin").value=nf(g.margin,1); $("sDivFrom").value=g.divFrom; $("sRate").value=nf(PF.forecast.rate,1); $("sInfl").value=nf(PF.forecast.inflation,1);
  const sel=$("sEtf"); sel.replaceChildren(); OPEN.forEach(p=>{ const o=h("option",null,`${p.name} (${p.sym})`); o.value=p.key; if(p.key===g.etfKey) o.selected=true; sel.append(o); });
  $("setForm").onsubmit=e=>{ e.preventDefault(); const num=id=>parseAmount($(id).value);
    const next=Object.assign({},S,{goals:{minMonthly:num("sMin")??g.minMonthly,etfKey:sel.value||null,margin:num("sMargin")??g.margin,divFrom:Math.round(num("sDivFrom")||g.divFrom)},forecast:{rate:num("sRate")??PF.forecast.rate,inflation:num("sInfl")??PF.forecast.inflation}});
    CTX.saveSettings(next); };
  $("pxSub").textContent=PF.priceAsof?`Laatste koers: ${fDs(PF.priceAsof)} ${PF.priceAsof.slice(0,4)} · bron: Yahoo Finance`:"Nog geen koersen";
  $("pxWarn").textContent=CTX.priceErr()||(PF.missing.length?`Geen koers voor: ${PF.missing.join(", ")}. Daar rekenen we met de laatste aankoopkoers; vul hieronder een koerssymbool in.`:"Worden automatisch bijgewerkt als je het dashboard opent (hooguit elke 6 uur).");
  $("pxBtn").onclick=()=>CTX.refreshNow();
  const SECT=[...new Set(["Wereldwijde ETF","S&P 500-ETF","Dividend-ETF","Nasdaq-ETF","Technologie","Communicatie","Consument","Financieel","Gezondheidszorg","Industrie","Energie","Vastgoed","Overig"].concat(PF.instruments.map(i=>i.sector).filter(Boolean)))];
  $("secList").replaceChildren(...SECT.map(x=>{ const o=document.createElement("option"); o.value=x; return o; }));
  const t=$("insTable"); t.replaceChildren(); const th=h("thead"), hr=h("tr"); ["Effect","ISIN","Koerssymbool","Soort","Sector","Laatste koers"].forEach(x=>hr.append(h("th",null,x))); th.append(hr); t.append(th);
  const tb=h("tbody"); const cell=x=>{ const c=h("td"); c.append(x); return c; };
  PF.instruments.forEach(i=>{ const r=h("tr",i.open?null:"closed"); r.dataset.key=i.key;
    const nm=h("input","inp"); nm.value=i.name; nm.dataset.f="name"; nm.setAttribute("aria-label","Naam");
    const c0=h("td"); c0.append(nm); if(!i.open){ const v=h("div","muted","verkocht"); v.style.fontSize="12px"; c0.append(v); }
    const ys=h("input","inp"); ys.value=i.yahoo||""; ys.dataset.f="yahoo"; ys.placeholder="bijv. VWRL.AS"; ys.setAttribute("aria-label","Koerssymbool");
    const kd=document.createElement("select"); kd.className="inp"; kd.dataset.f="kind"; ["ETF","Aandeel"].forEach(v=>{ const o=h("option",null,v); o.value=v; if(i.kind===v) o.selected=true; kd.append(o); });
    const sc_=h("input","inp"); sc_.value=i.sector||""; sc_.dataset.f="sector"; sc_.setAttribute("list","secList"); sc_.placeholder=i.kind==="ETF"?"bijv. Wereldwijde ETF":"bijv. Technologie";
    r.append(c0,h("td","muted",i.isin||"—"),cell(ys),cell(kd),cell(sc_),h("td",i.last?"muted":"down",i.last?`${nf(i.last[1],2)} ${i.cur} · ${fDs(i.last[0])}`:"geen koers")); tb.append(r); });
  t.append(tb);
  $("insSave").onclick=()=>{ const rows=[...tb.querySelectorAll("tr")].map(r=>{ const o={key:r.dataset.key}; r.querySelectorAll("[data-f]").forEach(f=>{ o[f.dataset.f]=f.value.trim()||null; }); return o; }); CTX.saveInstruments(rows); };
}

/* =====================================================================
   INZICHTEN: elke bevinding is een scène
   ===================================================================== */
function sceneSvg(host,H,label){ const W=host.clientWidth||600, sv=s("svg",{width:W,height:H,viewBox:`0 0 ${W} ${H}`,role:"img","aria-label":label}); host.replaceChildren(sv); return {W,sv}; }
const LT="fill:var(--ink-2);font:400 13px var(--font)", LB="fill:var(--ink);font:500 13px var(--font)";
function beams(host,items,fmt,label){ const row=34, H=items.length*row+6, {W,sv}=sceneSvg(host,H,label), lw=Math.min(190,W*.34), vw=74, neg=items.some(i=>i.v<0), pos=items.some(i=>i.v>0), mx=Math.max(...items.map(i=>Math.abs(i.v)),.01), sp=W-lw-vw, z=neg&&pos?lw+sp/2:neg?lw+sp:lw, sc=(neg&&pos?sp/2:sp)/mx;
  sv.append(s("line",{x1:z,x2:z,y1:0,y2:H},"stroke:var(--line-2)")); items.forEach((it,k)=>{ const y=k*row+20, x=z+it.v*sc, c=it.c||(it.v>=0?"var(--up)":"var(--down)"); const t=st(0,y+4,it.n,"start",it.hot?LB:LT); if(it.n.length>24&&lw<190) t.textContent=it.n.slice(0,20)+"…"; sv.append(t); [[9,.12],[4,.25],[1.4,1]].forEach(([w,o])=>sv.append(s("line",{x1:z,x2:x,y1:y,y2:y},`stroke:${c};stroke-width:${w};opacity:${o};stroke-linecap:round`))); sv.append(s("circle",{cx:x,cy:y,r:3.4},"fill:#fff"),s("circle",{cx:x,cy:y,r:8},`fill:${c};opacity:.3`),st(W,y+4,fmt(it.v),"end",`fill:${it.v>=0?"var(--up)":"var(--down)"};font:500 13px var(--font)`)); }); }

function scenes(){
  const L=[], d=V.map((v,i)=>v-BM[i]), lead=d[LAST]; let cross=null; for(let i=LAST;i>0;i--) if((d[i]>=0)!==(d[i-1]>=0)){ cross=i; break; }
  const worst=A.picks[A.picks.length-1], top=A.picks[0], twr=IDX[LAST]-100, btwr=BMI[LAST]-100, paradox=twr>btwr&&lead<0;
  const peak=d.reduce((m,x,i)=>x>d[m]?i:m,0);
  // 1. benchmark
  L.push({tag:"Benchmark",h:lead>=0?`Je ligt ${eur(lead)} voor op de index`:`Je ligt ${eur(-lead)} achter op de index`,
    p:[`Met precies dezelfde stortingen in de S&P 500 had je nu *${eur(BM[LAST])}*. Jij hebt *${eur(TOT)}*.`+(cross&&LAST-cross<200?` Sinds *${fD(cross)}* sta je ${lead>=0?"weer voor":"achter"}.`:""),
       d[peak]>50?`Je beste moment was ${fD(peak)}: toen lag je ${eur(d[peak])} voor.`:"",
       paradox?`Opvallend: je keuzes zelf deden *${spct(twr,0)}* en de index ${spct(btwr,0)}. Toch heb je minder geld. Je won toen er weinig in zat en bleef achter toen er veel in zat.`:""],
    ev:["sterk","Dit zijn harde bedragen, geen schatting."],hh:320,draw:host=>{ const {W,sv}=sceneSvg(host,320,"Verschil met de S&P 500 door de tijd"), sc=ticks(Math.min(...d)*1.1,Math.max(...d)*1.1,4), X=i=>i/LAST*(W-56), Yy=v=>12+(sc.hi-v)/(sc.hi-sc.lo)*280; sc.t.forEach(v=>sv.append(s("line",{x1:0,x2:W-56,y1:Yy(v),y2:Yy(v)},`stroke:${v?"var(--grid)":"var(--line-3)"}`),st(W-46,Yy(v)+4,(v>0?"+":v<0?"−":"")+eurK(Math.abs(v)),"start",AX)));
      const id="k"+Math.random().toString(36).slice(2,7), df=s("defs"); [["a",0,Yy(0)],["b",Yy(0),320]].forEach(([k,y0,y1])=>{ const c=s("clipPath",{id:id+k}); c.append(s("rect",{x:0,y:y0,width:W,height:Math.max(0,y1-y0)})); df.append(c); }); sv.append(df); let p=""; d.forEach((v,i)=>p+=(i?"L":"M")+X(i).toFixed(1)+","+Yy(v).toFixed(1)); const ar=p+`L${X(LAST)},${Yy(0)}L0,${Yy(0)}Z`;
      [["a","var(--up)"],["b","var(--down)"]].forEach(([k,c])=>{ sv.append(s("path",{d:ar,"clip-path":`url(#${id}${k})`},`fill:${c};opacity:.14`),s("path",{d:p,fill:"none","clip-path":`url(#${id}${k})`},`stroke:${c};stroke-width:7;opacity:.16`),s("path",{d:p,fill:"none","clip-path":`url(#${id}${k})`},`stroke:${c};stroke-width:1.5`)); }); sv.append(s("circle",{cx:X(LAST),cy:Yy(lead),r:4},"fill:#fff"),st(0,314,fD(0),"start",AX),st(X(LAST),314,"nu","end",AX)); }});
  // 2. knelpunt
  { const share=lead<0&&worst.diff<0?Math.abs(worst.diff/lead):0; L.push({tag:"Knelpunt",h:`${worst.name} is je zwaarste rem`,
    p:[`Hetzelfde geld in de index had je bij ${worst.name} *${eur(-worst.diff)}* meer opgeleverd.`+(share>=1?` Dat ene aandeel verklaart je *hele* achterstand op de S&P 500.`:""),`${A.pickSum.better} van je ${A.pickSum.n} keuzes versloegen de index. Je beste was *${top.name}* met ${seur(top.diff)}. Je losse aandelen staan samen op ${seur(A.pickSum.stocks)}, je ETF's op ${seur(A.pickSum.etf)}.`],
    ev:["sterk","Per aankoop en verkoop nagerekend op dezelfde dag."],draw:host=>beams(host,A.picks.map(p=>({n:p.name+(p.open?"":" (verkocht)"),v:p.diff,hot:p===worst||p===top})),v=>seur(v),"Verschil met de index per keuze")}); }
  // 3. parallelle werelden
  { const u=A.uni, me=u.findIndex(x=>x.name==="Jij"), b=u[0], w=u[u.length-1]; L.push({tag:"Wat als",h:me===0?"Van alle werelden is die van jou de beste":`In ${me} ${me===1?"andere wereld was":"andere werelden was"} je rijker geweest`,
    p:[`Zelfde bedragen, zelfde dagen, andere bestemming. ${me===0?`Niemand kwam boven jouw ${eur(TOT)}.`:`*${b.name}* had je ${eur(b.end)} opgeleverd.`} ${w.name} was de slechtste: ${eur(w.end)}.`,`Tussen de beste en de slechtste zit *${eur(b.end-w.end)}*, met exact dezelfde inleg. Welke wereld wint, weet je pas achteraf: over een andere periode ziet deze lijst er anders uit.`],
    ev:["sterk","Echte koersen in euro's, zonder transactiekosten."],hh:380,draw:host=>{ const {W,sv}=sceneSvg(host,380,"Je stortingen in andere beleggingen"), mx=Math.max(...u.flatMap(x=>x.a)), rw=W<520?104:150, X=i=>i/LAST*(W-rw), Yy=v=>10+(1-v/(mx*1.03))*338; ticks(0,mx,4).t.forEach(v=>{ if(v<=mx) sv.append(s("line",{x1:0,x2:W-rw,y1:Yy(v),y2:Yy(v)},"stroke:var(--grid)"),st(0,Yy(v)-5,v?eurK(v):"","start",AX)); });
      const cl=["#ffd9b5","#8fb0ff","#c9d3ea","#7f8aa3","#e6c477","#a78bda","#5f666d"], lab=u.map((x,k)=>({x,y:Yy(x.end),c:x.name==="Jij"?"#ff8a4c":cl[k%cl.length]})).sort((a,b)=>a.y-b.y); lab.forEach((q,k)=>{ q.ly=k?Math.max(q.y,lab[k-1].ly+30):Math.max(12,q.y); }); const ov=lab.length?lab[lab.length-1].ly-352:0; if(ov>0) for(let k=lab.length-1;k>=0;k--) lab[k].ly=Math.min(lab[k].ly,(k===lab.length-1?352:lab[k+1].ly-30));
      lab.sort((a,b)=>(a.x.name==="Jij")-(b.x.name==="Jij")).forEach(q=>{ let p=""; q.x.a.forEach((v,i)=>{ if(i%2===0||i===LAST) p+=(p?"L":"M")+X(i).toFixed(1)+","+Yy(v).toFixed(1); }); const me_=q.x.name==="Jij"; if(me_) sv.append(s("path",{d:p,fill:"none"},"stroke:#ff8a4c;stroke-width:9;opacity:.16")); sv.append(s("path",{d:p,fill:"none"},`stroke:${q.c};stroke-width:${me_?2:1.1};opacity:${me_?1:.8}`),s("path",{d:`M${X(LAST)},${q.y}L${X(LAST)+12},${q.ly}`,fill:"none"},`stroke:${q.c};opacity:.5`),st(X(LAST)+17,q.ly,q.x.name,"start",me_?LB:LT),st(X(LAST)+17,q.ly+14,eur(q.x.end),"start","fill:var(--ink-3);font:400 11.5px var(--font)")); }); }}); }
  // 4. constellatie
  { const t=A.pairs.twin; L.push({tag:"Spreiding",h:`Je ${A.bets.n} posities gedragen zich als ${nf(A.bets.eff,1)}`,
    p:[`Veel van wat je hebt, beweegt samen. Elke lijn verbindt twee posities die mee omhoog en omlaag gaan: hoe feller, hoe sterker.`,t&&t.r>.95?`De oranje lijn is het opvallendst: *${t.a.name}* en *${t.b.name}* bewegen voor ${pct(t.r*100,1)} gelijk. In de praktijk is dat *één belegging* die je twee keer hebt.`:t?`Het sterkste paar is *${t.a.name}* en *${t.b.name}*, met een samenhang van ${nf(t.r,2)}.`:"",A.pairs.opp?`Echte spreiding komt van ${A.pairs.opp.a.name} en ${A.pairs.opp.b.name}: die trekken zich bijna niets van elkaar aan.`:""],
    ev:["redelijk","Gemeten over weekkoersen sinds begin 2025. Samenhang kan verschuiven, en in een crash stijgt die meestal."],hh:520,cls:"tall",draw:host=>{ let c=host.querySelector("canvas"); if(!c){ c=document.createElement("canvas"); c.setAttribute("role","img"); c.setAttribute("aria-label","Samenhang tussen je posities"); host.replaceChildren(c); } SCENE.globe(c,A.corr.keys,A.corr.m); },hint:"Sleep om te draaien"}); }
  // 5. vijf dagen
  { const q=A.dayStats, share=GAIN>0?q.topEur/GAIN:0; L.push({tag:"Uitschieters",h:share>=1?"Vijf dagen verdienden meer dan je hele winst":`Vijf dagen verdienden ${pct(share*100,0)} van je winst`,
    p:[`Je vijf beste beursdagen leverden samen *${eur(q.topEur)}* op. Je totale winst is ${eur(GAIN)}. Alle andere ${q.n-5} dagen samen ${q.topEur>GAIN?"kostten dus per saldo geld":"deden de rest"}.`,`Had je die vijf gemist, dan was je rendement ${spct(q.noBest*100,0)} geweest in plaats van *${spct(q.all*100,0)}*. Daarom is in en uit stappen zo gevaarlijk: je weet nooit vooraf welke dagen het zijn. Eerlijk is eerlijk: zonder je vijf *slechtste* dagen was het ${spct(q.noWorst*100,0)}.`,`Op ${pct(q.green/q.n*100,0)} van de dagen stond je in de plus. Nauwelijks vaker dan kop of munt, en toch groeit het.`],
    ev:["sterk",`Alle ${q.n} beursdagen met meer dan €500 vermogen.`],hh:340,draw:host=>{ const {W,sv}=sceneSvg(host,340,"Elke stip is één beursdag"), D=A.days.filter(x=>V[x.i-1]>=500), lim=Math.max(...D.map(x=>Math.abs(x.r)))*1.04, nb=Math.max(24,Math.min(61,Math.floor(W/11))|1), bins=Array.from({length:nb},()=>[]); D.forEach(x=>bins[Math.min(nb-1,Math.max(0,Math.floor((x.r+lim)/(2*lim)*nb)))].push(x)); const mxn=Math.max(...bins.map(b=>b.length)), step=Math.min(9,290/mxn), best=new Set([...D].sort((a,b)=>b.r-a.r).slice(0,5).map(x=>x.i));
      sv.append(s("line",{x1:0,x2:W,y1:306,y2:306},"stroke:var(--line-2)")); bins.forEach((b,k)=>b.sort((x,y)=>x.i-y.i).forEach((x,j)=>{ const cx=(k+.5)*W/nb, cy=300-j*step, hot=best.has(x.i); if(hot) sv.append(s("circle",{cx,cy,r:11},"fill:#ff8a4c;opacity:.28")); const c=s("circle",{cx,cy,r:hot?4.4:Math.min(3,step*.36)},`fill:${hot?"#ffe0c2":x.r>=0?"var(--up)":"var(--down)"};opacity:${hot?1:.72}`), tt=s("title"); tt.textContent=`${fD(x.i)}: ${spct(x.r*100,2)}, ${seur(x.e)}`; c.append(tt); sv.append(c); })); [[-lim,"start",0],[0,"middle",W/2],[lim,"end",W]].forEach(([v,a,x])=>sv.append(st(x,328,v?spct(v*100,1):"0%",a,AX))); }}); }
  // 6. risico
  { const r=[...A.risk].sort((a,b)=>b.share/b.w-a.share/a.w), big=[...A.risk].sort((a,b)=>b.share-a.share)[0], calm=[...A.risk].sort((a,b)=>a.share/a.w-b.share/b.w)[0]; L.push({tag:"Risico",h:`${big.name} bepaalt je dag`,
    p:[`${big.name} is ${pct(big.w*100,0)} van je geld, maar zorgt voor *${pct(big.share*100,0)}* van alle schommelingen.`,`Ook ${r[0].name} weegt zwaarder dan je denkt: ${pct(r[0].w*100,1)} van je geld, ${pct(r[0].share*100,1)} van de onrust. ${calm.name} doet het omgekeerde: ${pct(calm.w*100,0)} van je geld en maar ${pct(calm.share*100,0)} van het risico.`],
    ev:["redelijk","Op basis van weekbewegingen sinds begin 2025, met je posities van nu."],leg:[["#dfe3ea","Deel van je geld"],["#ff8a4c","Deel van de schommelingen"]],draw:host=>{ const it=[...A.risk].sort((a,b)=>b.share-a.share), row=36, H=it.length*row+8, {W,sv}=sceneSvg(host,H,"Gewicht tegenover risico per positie"), lw=Math.min(190,W*.36), mx=Math.max(...it.flatMap(x=>[x.w,x.share])), X=v=>lw+v/mx*(W-lw-12); it.forEach((x,k)=>{ const y=k*row+20, a=X(x.w), b=X(x.share), up=x.share>x.w; sv.append(s("line",{x1:lw,x2:W,y1:y,y2:y},"stroke:var(--grid)"),st(0,y+4,x.name.length>22&&lw<180?x.name.slice(0,18)+"…":x.name,"start",LT),s("line",{x1:a,x2:b,y1:y,y2:y},`stroke:${up?"#ff8a4c":"#6f7a88"};stroke-width:6;opacity:.22`),s("line",{x1:a,x2:b,y1:y,y2:y},`stroke:${up?"#ff8a4c":"#8d97a5"};stroke-width:1.4`),s("circle",{cx:a,cy:y,r:3.6},"fill:#dfe3ea"),s("circle",{cx:b,cy:y,r:9},"fill:#ff8a4c;opacity:.2"),s("circle",{cx:b,cy:y,r:4},"fill:#ff8a4c")); const tt=s("title"); tt.textContent=`${x.name}: ${pct(x.w*100)} van je geld, ${pct(x.share*100)} van het risico`; sv.lastChild.append(tt); }); }}); }
  // 7. storm
  { const T=A.tail, w20=A.stress[1]; L.push({tag:"Storm",h:`Bij een crash van 20% verlies je rond ${eurR(-w20.e)}`,
    p:[`Je portfolio beweegt ongeveer *${nf(A.pbeta,2)}×* zo hard als de S&P 500. Daalt die 20%, dan zakt jouw vermogen naar verwachting ${pct(20*A.pbeta,0)}.`,`Een slechte dag (1 op de 20) kost je nu minstens *${eur(-T.var95)}*. En zou ${fD(T.worst.i)} zich herhalen met wat je vandaag hebt, dan verlies je op één dag *${eur(-T.worst.e)}*.`,A.tail.dd<-.05?`Het zwaarste stuk was ${fDs(PF.raw.iso(A.tail.ddFrom))} tot ${fD(A.tail.ddTo)}. Met je posities van nu was je toen *${pct(-A.tail.dd*100,0)}* gezakt.`:""],
    ev:["matig","Een schatting. Echte crashes verlopen grilliger dan een gemiddelde."],draw:host=>beams(host,[{n:"Slechte dag (1 op 20)",v:T.var95},{n:`Herhaling ${fDs(PF.raw.iso(T.worst.i))} ${dOf(T.worst.i).getFullYear()}`,v:T.worst.e},...A.stress.map(x=>({n:`S&P 500 ${x.d}%`.replace("-","−"),v:x.e}))],v=>eurR(v),"Geschat verlies per scenario")}); }
  // 8. kunde of geluk
  { const k=A.skill, pr=1-k.pLuck; L.push({tag:"Track record",h:pr>.95?"Dit lijkt meer dan geluk":pr<.2?"Dit lijkt meer dan pech":"Nog te vroeg om van talent te spreken",
    p:[k.t>=0?`Je keuzes deden het gemiddeld *${spct(k.perWeek*100,2)}* per week beter dan de index. De kans dat puur toeval zo'n reeks geeft, is ongeveer *${pct(k.pLuck*100,0)}*. Pas onder de 5% spreek je van bewijs.`:`Je keuzes deden het gemiddeld *${spct(k.perWeek*100,2)}* per week slechter dan de index. Dat kan nog goed toeval zijn.`,k.years&&k.years<200?`In dit tempo heb je ongeveer *${nf(k.years,0)} jaar* nodig om het echt te weten. Dat geldt trouwens voor bijna elke belegger.`:"",`Je versloeg de index in ${k.beatWeeks} van de ${k.weeks} weken. In goede weken pak je ${pct(k.up*100,0)} van de stijging, in slechte ${pct(k.down*100,0)} van de daling.`],
    ev:["sterk",`Gangbare statistische toets over ${k.weeks} weken.`],hh:300,draw:host=>{ const {W,sv}=sceneSvg(host,300,"Kans op toeval"), X=z=>W/2+z*W/7.4, f=z=>Math.exp(-z*z/2), Yy=v=>250-v*205, t=Math.max(-3.4,Math.min(3.4,k.t)); let p="",q=""; for(let z=-3.6;z<=3.61;z+=.06) p+=(p?"L":"M")+X(z).toFixed(1)+","+Yy(f(z)).toFixed(1); for(let z=t;z<=3.6;z+=.06) q+=(q?"L":"M")+X(z).toFixed(1)+","+Yy(f(z)).toFixed(1); sv.append(s("path",{d:q+`L${X(3.6)},250L${X(t)},250Z`},"fill:#ff8a4c;opacity:.22"),s("path",{d:p,fill:"none"},"stroke:#dfe3ea;stroke-width:7;opacity:.1"),s("path",{d:p,fill:"none"},"stroke:#dfe3ea;stroke-width:1.3"),s("line",{x1:0,x2:W,y1:250,y2:250},"stroke:var(--line-2)"),s("line",{x1:X(1.645),x2:X(1.645),y1:60,y2:250},"stroke:var(--up);stroke-dasharray:3 5"),st(X(1.645)+8,72,"vanaf hier: kunde","start","fill:var(--up);font:400 12.5px var(--font)"),s("line",{x1:X(t),x2:X(t),y1:Yy(f(t))-34,y2:250},"stroke:#ff8a4c;stroke-width:1.4"),s("circle",{cx:X(t),cy:Yy(f(t))-34,r:12},"fill:#ff8a4c;opacity:.3"),s("circle",{cx:X(t),cy:Yy(f(t))-34,r:4.5},"fill:#fff"),st(X(t),Yy(f(t))-52,"jij","middle",LB),st(0,274,"pech","start",AX),st(W/2,274,"toeval","middle",AX),st(W,274,"kunde","end",AX)); }}); }
  // 9. gedrag
  { const t=A.timingAvg, ad=A.adds, g=A.sellNet, sl=[...A.sells].sort((a,b)=>b.diff-a.diff), res={}; sl.forEach(x=>{ const r=res[x.key]=res[x.key]||{n:nm(x.key),v:0}; r.v+=x.diff; }); const it=Object.values(res).sort((a,b)=>b.v-a.v); L.push({tag:"Gedrag",h:g>=0?`Verkopen bespaarde je ${eur(g)}`:`Verkopen kostte je ${eur(-g)}`,
    p:[`Alles wat je ooit verkocht, vergeleken met wat het nu waard zou zijn. ${it[0]&&it[0].v>0?`*${it[0].n}* loslaten was je beste besluit (${seur(it[0].v)}).`:""} ${it.length&&it[it.length-1].v<0?`${it[it.length-1].n} verkocht je te vroeg (${seur(it[it.length-1].v)}).`:""}`,ad.dip+ad.chase>4?(ad.chase>ad.dip?`Je koopt vooral winnaars bij: *${ad.chase} van de ${ad.dip+ad.chase}* keer lag de koers boven je eigen gemiddelde.`:`Je koopt vooral bij als het daalt: *${ad.dip} van de ${ad.dip+ad.chase}* keer.`):"",`Je instapmoment ligt gemiddeld op ${pct(t*100,0)} tussen het laagste en hoogste punt van de maand eromheen. ${t<.45?"Iets beter dan gemiddeld.":t>.55?"Aan de dure kant.":"Precies in het midden, zoals toeval zou doen."}`],
    ev:["matig",`${A.sells.length} verkopen is weinig. Volgend jaar kan dit beeld anders zijn.`],draw:host=>beams(host,it,v=>seur(v),"Resultaat van verkopen tegenover vasthouden")}); }
  // 10. opbouw winst
  { const noFx=KOERS-A.fx, sh=GAIN>0?A.fx/GAIN:0, fe=A.fees; L.push({tag:"Winstopbouw",h:sh>.15?`${pct(sh*100,0)} van je winst komt van de dollar`:sh<-.05?"De dollar werkte je tegen":"Je winst komt uit je keuzes",
    p:[`Van je ${eur(GAIN)} winst komt *${eur(A.fx)}* doordat de dollar van waarde veranderde, niet doordat je bedrijven beter presteerden.`,fe.ofGain?`Kosten slokten *${pct(fe.ofGain*100,0)}* van je brutowinst op. Kleine orders zijn duur: onder de €100 betaalde je ${pct(A.feeSize.small*100,1)}, boven de €250 nog maar ${pct(A.feeSize.big*100,1)}.`:""],
    ev:["sterk","Dag voor dag berekend voor je Amerikaanse aandelen. In je ETF's zit ook een dollareffect, dat telt hier niet mee."],draw:host=>beams(host,[{n:"Koers van bedrijven en fondsen",v:noFx},{n:"Effect van de dollar",v:A.fx},{n:"Dividend, netto",v:DIV_NET},{n:"Kosten",v:-FEES_NET},{n:"Totale winst",v:GAIN,hot:1,c:"#ff8a4c"}],v=>seur(v),"Opbouw van je winst")}); }
  // 11. sneeuwbal
  if(A.snow.need&&A.snow.perMonth>0){ const w=A.snow, dt=new Date(TODAY.getFullYear(),TODAY.getMonth()+w.months,1), rt=PF.forecast.rate; L.push({tag:"Kantelpunt",h:w.months?`In ${MNF[dt.getMonth()]} ${dt.getFullYear()} verdient je geld meer dan jij inlegt`:"Je geld verdient al meer dan jij inlegt",
    p:[`Nu legt jouw geld er zelf ongeveer *${eur(w.now)}* per maand bij, en jij *${eur(w.perMonth)}*. Bij ${eurR(w.need)} draait dat om.`,`Tot die tijd telt wat je inlegt zwaarder dan welk aandeel je kiest. Daarna is het andersom.`],
    ev:["matig",`Gerekend met ${nf(rt,1)}% per jaar, instelbaar bij Data. Geen garantie.`],hh:320,draw:host=>{ const n=Math.max(36,Math.min(480,Math.round(w.months*1.5))), rm=Math.pow(1+rt/100,1/12)-1, a=[]; let v=TOT; for(let m=0;m<=n;m++){ a.push(v*rm); v=v*(1+rm)+w.perMonth; } const {W,sv}=sceneSvg(host,320,"Groei per maand tegenover inleg per maand"), mx=Math.max(a[n],w.perMonth)*1.08, X=m=>m/n*(W-10), Yy=y=>14+(1-y/mx)*266; let p=""; a.forEach((y,m)=>p+=(m?"L":"M")+X(m).toFixed(1)+","+Yy(y).toFixed(1));
      sv.append(s("line",{x1:0,x2:W,y1:Yy(w.perMonth),y2:Yy(w.perMonth)},"stroke:#dfe3ea;stroke-width:1;opacity:.7"),st(0,Yy(w.perMonth)-9,`jouw inleg, ${eur(w.perMonth)} per maand`,"start",LT),s("path",{d:p+`L${X(n)},${Yy(0)}L0,${Yy(0)}Z`},"fill:#ff8a4c;opacity:.09"),s("path",{d:p,fill:"none"},"stroke:#ff8a4c;stroke-width:9;opacity:.16"),s("path",{d:p,fill:"none"},"stroke:#ffb27a;stroke-width:1.8"),st(X(n)-64,Yy(a[n])+4,"wat je geld verdient","end","fill:#ffb27a;font:400 13px var(--font)")); if(w.months<=n){ const x=X(w.months), y=Yy(w.perMonth); [[34,.1],[16,.28],[4.5,1]].forEach(([r,o])=>sv.append(s("circle",{cx:x,cy:y,r},`fill:${r<5?"#fff":"#ff8a4c"};opacity:${o}`))); } for(let yy=Y+2;;yy+=Math.max(2,Math.ceil(n/12/5))){ const m=(yy-Y)*12-(CUR_M-1); if(m>=n) break; sv.append(st(X(m),312,String(yy),"middle",AX)); } }}); }
  return L;
}
let SC=null;
function renderLab(){
  const host=$("lab"); if(!SC){ SC=scenes(); host.replaceChildren(); const nav=$("labNav"); nav.replaceChildren();
    SC.forEach((c,k)=>{ const e=h("section","scene"+(k%2?" flip":"")+(c.cls?" "+c.cls:"")); e.id="s"+k; const tx=h("div","sc-t"); tx.append(h("div","sc-tag",c.tag),h("h2",null,c.h)); c.p.filter(x=>x&&x.trim()).forEach(x=>tx.append(rich("p",null,x))); const ev=h("div","ev ev-"+c.ev[0]); ev.append(h("i"),h("span",null,`Bewijs: ${c.ev[0]}. ${c.ev[1]}`)); tx.append(ev);
      const v=h("div","sc-v"); if(c.leg){ const l=h("div","legend"); c.leg.forEach(([cc,t])=>{ const q=h("span"), i=h("i","key sq"); i.style.setProperty("--c",cc); q.append(i,document.createTextNode(t)); l.append(q); }); v.append(l); } const b=h("div","sc-b"); if(c.cls==="tall") b.style.height=(innerWidth<760?380:c.hh)+"px"; v.append(b); if(c.hint) v.append(h("div","sc-hint",c.hint)); c.b=b; e.append(tx,v); host.append(e);
      const a=h("button"); a.setAttribute("aria-label",c.h); a.title=c.h; a.onclick=()=>e.scrollIntoView({behavior:"smooth",block:"center"}); nav.append(a); });
    const io=new IntersectionObserver(es=>es.forEach(x=>{ if(x.isIntersecting){ x.target.classList.add("in"); } }),{threshold:.15}); host.querySelectorAll(".scene").forEach(x=>io.observe(x));
    const io2=new IntersectionObserver(es=>es.forEach(x=>{ if(x.isIntersecting){ const k=+x.target.id.slice(1); [...nav.children].forEach((b,j)=>b.classList.toggle("on",j===k)); } }),{rootMargin:"-45% 0px -45% 0px"}); host.querySelectorAll(".scene").forEach(x=>io2.observe(x)); }
  SC.forEach(c=>c.draw(c.b));
}
function renderFinds(){ if(!SC) { const L=scenes(); const pick=[L[0],L[1],L[4]]; const ul=$("finds"); ul.replaceChildren(); pick.forEach(c=>{ const a=h("a","find"); a.href="#inzichten"; a.append(h("div","sc-tag",c.tag),h("h3",null,c.h),rich("p",null,c.p[0])); ul.append(a); }); } }

/* =====================================================================
   NAVIGATIE
   ===================================================================== */
const VIEWS=["overzicht","posities","inzichten","dividend","toekomst","boekhouding","rapport","data"];
let firstHero=true;
function draw(){
  const v=current();
  if(v==="overzicht"){ renderHero(); renderPerf(); }
  if(v==="inzichten") renderLab();
  if(v==="boekhouding") renderBkChart();
  if(v==="rapport") renderTrend();
  if(v==="posities") renderOrbits();
  if(v==="dividend") renderDividend();
  if(v==="toekomst") renderFuture();
}
function current(){ const v=location.hash.slice(1); return VIEWS.includes(v)?v:"overzicht"; }
let shown=null, navTok=0;
{ const l=h("i","tabline"); document.querySelector(".tabs").append(l); }
function tabline(){ const a=document.querySelector(".tabs a.active"), l=document.querySelector(".tabline"); if(a&&l) l.style.cssText=`opacity:1;width:${a.offsetWidth}px;transform:translateX(${a.offsetLeft}px)`; }
function swap(v){ document.querySelectorAll(".view").forEach(x=>x.hidden=x.dataset.view!==v); shown=v; window.scrollTo(0,0); draw(); }
function route(){ const v=current(), tok=++navTok;
  const MORE=["rapport","dividend","toekomst","data"];
  document.querySelectorAll("[data-nav]").forEach(a=>{ const on=a.dataset.nav===v||(a.dataset.nav==="meer"&&MORE.includes(v)); a.classList.toggle("active",on); a.toggleAttribute("aria-current",a.dataset.nav===v); }); tabline();
  $("sheet").classList.remove("on"); closeDrawer();
  if(!shown||shown===v||RM.matches) return swap(v);
  // overgang: het oude scherm wijkt, de sterren schuiven mee, het nieuwe komt binnen
  const main=document.querySelector("main"), sky=$("sky"), dir=VIEWS.indexOf(v)>VIEWS.indexOf(shown)?1:-1;
  main.style.transformOrigin=`50% ${scrollY+innerHeight*.45-main.offsetTop}px`;
  const out=main.animate([{opacity:1,transform:"none"},{opacity:0,transform:`translateX(${(innerWidth<760?-36:-70)*dir}px)`}],{duration:170,easing:"cubic-bezier(.5,0,.9,.4)",fill:"forwards"}); sky.animate([{transform:"scale(1.12)"},{transform:`scale(1.12) translateX(${-3.4*dir}%)`,offset:.35},{transform:"scale(1.12)"}],{duration:2200,easing:"cubic-bezier(.3,.1,.2,1)"});
  setTimeout(()=>{ if(tok!==navTok){ out.cancel(); return; } swap(v); out.cancel(); main.style.transformOrigin=`50% ${innerHeight*.45}px`;
    main.animate([{opacity:0},{opacity:1}],{duration:620,easing:EASE}); rise([...document.querySelector(".view:not([hidden])").children].slice(0,6),0,{dx:(innerWidth<760?36:70)*dir,dur:600,step:40}); },165);
}
addEventListener("resize",tabline); if(document.fonts) document.fonts.ready.then(tabline);
window.addEventListener("hashchange",route);
let raf=0; new ResizeObserver(()=>{ cancelAnimationFrame(raf); raf=requestAnimationFrame(draw); }).observe(document.querySelector("main"));
$("meerBtn").addEventListener("click",e=>{ e.preventDefault(); e.stopPropagation(); $("sheet").classList.toggle("on"); });
document.addEventListener("click",e=>{ if(!e.target.closest("#sheet")) $("sheet").classList.remove("on"); });
$("freshTxt").textContent=PF.priceAsof?`Koersen ${fDs(PF.priceAsof)}`:"Geen koersen";
if(CTX.priceErr()||PF.missing.length){ $("freshTxt").parentElement.classList.add("warn"); $("freshTxt").parentElement.title=CTX.priceErr()||("Geen koers voor: "+PF.missing.join(", ")); }
$("bkB").replaceChildren(...PF.brokers.map(b=>h("option",null,b)));
{ const bf=$("bkFilter"); bf.replaceChildren(); [["all","Alles"],...PF.brokers.map(b=>[b,b]),["man","Handmatig"]].forEach(([f,l],k)=>{ const x=h("button",k?null:"on",l); x.dataset.f=f; bf.append(x); }); }
{ const ch=$("bkChips"); ch.replaceChildren(); BROKERS.forEach(([b,c])=>{ const x=h("span","chip"), k=h("i","key sq"); k.style.setProperty("--c",c); x.append(k,document.createTextNode(b)); ch.append(x); }); }
LENS.broker.fixed=PF.brokers;
renderBanner(); renderBoek(); renderRapport();
renderTape(); renderStrip(); renderGoals(); renderFinds(); renderHomePos(); renderAlloc(); renderHeat(); renderFeed(); renderPositions(); renderData();
route(); heroAt(LAST,true);

}

boot();
})();
