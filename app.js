(() => {
"use strict";
L10N.dom(document.body);   // index.html texts in the chosen language
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $("#app"), noteList = $("#noteList"), edBody = $("#edBody"), edTitle = $("#edTitle"), pagePane = $("#pagePane");
const MAX_DOC = 3500000;                 // one OneDrive file per note (simple upload limit is 4 MB)
const MAX_FILE = 100 * 1024 * 1024;

const S = { items: new Map(), filter: { type: "home" }, query: "", sort: "updated", activeId: null, readOnly: false, ready: false, me: null, myName: "", names: {}, cal: null, filesKind: "all", pageStale: false };
let drag = null; // Home tile being dragged

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isNarrow = () => window.matchMedia("(max-width: 680px)").matches;
const isDrawer = () => window.matchMedia("(max-width: 1000px)").matches;
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
const ic = (id, cls = "ic") => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const byUpdated = (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);
const byName = (x, y) => (x.name || "").localeCompare(y.name || "", "it");
const fmtSize = (b) => !b ? "" : b < 1024 ? b + _t(" B") : b < 1048576 ? Math.round(b / 1024) + _t(" KB") : (b / 1048576).toFixed(1).replace(".", ",") + _t(" MB");
const extOf = (name) => { const m = /\.([a-z0-9]{1,6})$/i.exec(name || ""); return m ? m[1].toUpperCase() : "FILE"; };

const fTime = new Intl.DateTimeFormat(L10N.locale, { hour: "2-digit", minute: "2-digit" });
const fDay = new Intl.DateTimeFormat(L10N.locale, { day: "numeric", month: "short" });
const fFull = new Intl.DateTimeFormat(L10N.locale, { day: "numeric", month: "short", year: "numeric" });
const fLong = new Intl.DateTimeFormat(L10N.locale, { weekday: "long", day: "numeric", month: "long" });
const fMonth = new Intl.DateTimeFormat(L10N.locale, { month: "long", year: "numeric" });
const fWhen = new Intl.DateTimeFormat(L10N.locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const hm = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
const remLabel = (ts) => { const d = new Date(ts); return dueLabel(ymd(d)) + " " + hm(d); };
function relDate(ts) {
  if (!ts) return "";
  const d = new Date(ts), now = new Date(), diff = (now - d) / 1000;
  if (diff < 60) return _t("adesso");
  if (diff < 0) return fWhen.format(d);
  if (diff < 3600) return Math.floor(diff / 60) + _t(" min fa");
  if (d.toDateString() === now.toDateString()) return "oggi, " + fTime.format(d);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "ieri, " + fTime.format(d);
  return d.getFullYear() === now.getFullYear() ? fDay.format(d) : fFull.format(d);
}
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const todayStr = () => ymd(new Date());
const parseYmd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y || 1970, (m || 1) - 1, d || 1); };
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
function dueLabel(s) {
  if (!s) return "";
  const t = todayStr();
  if (s === t) return _t("Oggi");
  if (s === addDays(t, 1)) return _t("Domani");
  if (s === addDays(t, -1)) return _t("Ieri");
  const d = parseYmd(s);
  return d.getFullYear() === new Date().getFullYear() ? fDay.format(d) : fFull.format(d);
}
function dueClass(s, done) { if (!s || done) return ""; const t = todayStr(); return s < t ? " late" : s === t ? " today" : ""; }

const parseCache = new Map();
function parsed(id, html) {
  const c = parseCache.get(id);
  if (c && c.html === html) return c;
  const t = document.createElement("template");
  t.innerHTML = html || "";
  t.content.querySelectorAll("div.toc").forEach((x) => x.remove());
  t.content.querySelectorAll("div.fcx").forEach((x) => { const d = flowParse(x.dataset.flow); x.textContent = d ? flowText(d) : ""; });
  const atts = [];
  t.content.querySelectorAll("img, a[data-asset], a[data-od]").forEach((el) => {
    const od = el.dataset.od || "";
    if (el.tagName === "IMG") atts.push({ kind: "img", src: od ? "" : el.getAttribute("src") || "", od, name: el.getAttribute("alt") || _t("Immagine"), asset: el.dataset.asset || "" });
    else atts.push({ kind: "doc", src: od ? "" : el.getAttribute("href") || "", od, name: el.dataset.name || el.textContent.trim() || _t("File"), size: +el.dataset.size || 0, asset: el.dataset.asset || "" });
  });
  const firstImg = atts.find((a) => a.kind === "img");
  const img = firstImg ? { src: firstImg.od ? "od:" + firstImg.od : firstImg.src } : null;
  const links = [...new Set([...t.content.querySelectorAll("a[data-note]")].map((a) => a.dataset.note))];
  t.content.querySelectorAll("p,li,h1,h2,h3,div,blockquote,pre,br,tr,td,th").forEach((e) => e.append(" "));
  const out = { html, text: (t.content.textContent || "").replace(/\s+/g, " ").trim(), img: img ? img.src : null, atts, links };
  parseCache.set(id, out);
  return out;
}
const emptySnip = (p) => p.atts.some((a) => a.kind === "img" && /^(Schizzo|Sketch)/.test(a.name)) ? _t("Nota a mano") : p.atts.some((a) => a.kind === "img") ? _t("Immagine") : _t("Nessun contenuto");

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3600);
}

/* ---------- dialogs ---------- */
/* fields: [{name, label, type: text|date|time|select|checkbox, value, options:[{value,label}|{group, options}]}]
   extra: [{label, value, danger}] — extra buttons; resolves {action, values} or null. */
function dialog({ title, text = "", fields = [], ok = "OK", danger = false, extra = [], cancel = _t("Annulla") }) {
  return new Promise((resolve) => {
    closeMenu();
    const root = $("#modal"), form = $("#modalForm"), box = $("#modalFields"), okBtn = $("#modalOk"), ex = $("#modalExtra");
    $("#modalTitle").textContent = title;
    $("#modalText").textContent = text; $("#modalText").hidden = !text; $("#modalText").className = ""; okBtn.disabled = false;
    const opt = (o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`;
    box.innerHTML = fields.map((f, i) => {
      const id = "mf" + i;
      if (f.type === "checkbox") return `<label class="chk-l"><input type="checkbox" id="${id}"${f.value ? " checked" : ""}>${esc(f.label)}</label>`;
      const lab = f.label ? esc(f.label) : "";
      if (f.type === "select") return `<label class="fld">${lab}<select id="${id}">${f.options.map((o) => o.group ? `<optgroup label="${esc(o.group)}">${o.options.map(opt).join("")}</optgroup>` : opt(o)).join("")}</select></label>`;
      return `<label class="fld">${lab}<input id="${id}" type="${f.type || "text"}" value="${esc(f.value ?? "")}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ""} autocomplete="off"${f.label ? "" : _t(' aria-label="Valore"')}></label>`;
    }).join("");
    fields.forEach((f, i) => { if (f.type === "select") $("#mf" + i).value = f.value ?? ""; });
    ex.innerHTML = extra.map((e, i) => `<button type="button" class="btn${e.danger ? " danger-o" : ""}" data-x="${i}">${esc(e.label)}</button>`).join("");
    okBtn.textContent = ok; okBtn.className = "btn " + (danger ? "danger" : "primary");
    $("#modalCancel").textContent = cancel || ""; $("#modalCancel").hidden = cancel === null;
    root.hidden = false;
    setTimeout(() => { const first = box.querySelector("input:not([type=checkbox]),select"); if (first) { first.focus(); if (first.select && first.type !== "date" && first.type !== "time") first.select(); } else okBtn.focus(); }, 0);
    const values = () => Object.fromEntries(fields.map((f, i) => { const el = $("#mf" + i); return [f.name, f.type === "checkbox" ? el.checked : el.value]; }));
    const done = (v) => { root.hidden = true; box.innerHTML = ""; form.onsubmit = null; root.onclick = null; root.onkeydown = null; ex.onclick = null; resolve(v); };
    form.onsubmit = (e) => { e.preventDefault(); done({ action: "ok", values: values() }); };
    $("#modalCancel").onclick = () => done(null);
    ex.onclick = (e) => { const b = e.target.closest("[data-x]"); if (b) done({ action: extra[+b.dataset.x].value, values: values() }); };
    root.onclick = (e) => { if (e.target === root) done(null); };
    root.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
  });
}
async function ask({ title, text = "", input, ok = "OK", danger = false }) {
  const r = await dialog({ title, text, ok, danger, fields: input !== undefined ? [{ name: "v", value: input }] : [] });
  if (!r) return null;
  return input !== undefined ? String(r.values.v).trim() : true;
}

/* ---------- popover menu ---------- */
let popOff = null;
function openMenu(anchor, items, opts = {}) {
  closeMenu();
  items = items.filter(Boolean);
  if (!items.length) return;
  const pop = $("#pop");
  pop.innerHTML = items.map((it, i) => it === "-" ? "<hr>" : it.head ? `<div class="hd">${esc(it.head)}</div>` :
    `<button type="button" role="menuitem" data-i="${i}"${it.danger ? ' class="danger"' : ""}${it.disabled ? " disabled" : ""}>${it.swatch ? `<span class="sw ${it.swatch}"></span>` : it.icon ? ic(it.icon) : ""}<span>${esc(it.label)}</span>${it.k ? `<span class="k">${esc(it.k)}</span>` : ""}</button>`).join("");
  placePop(anchor, opts);
  const first = pop.querySelector("button:not([disabled])");
  if (first) first.focus();
  pop.onclick = (e) => { const b = e.target.closest("[data-i]"); if (!b || b.disabled) return; const it = items[+b.dataset.i]; closeMenu(); if (it.action) it.action(); };
  pop.onkeydown = (e) => {
    const bs = $$("button:not([disabled])", pop), k = bs.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); bs[(k + 1) % bs.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); bs[(k - 1 + bs.length) % bs.length].focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(); if (anchor instanceof Element) anchor.focus(); }
  };
  armOutside();
}
function placePop(anchor, opts = {}) {
  const pop = $("#pop");
  pop.hidden = false;
  let x, y;
  if (anchor instanceof Element) {
    const r = anchor.getBoundingClientRect();
    x = opts.alignRight ? r.right - pop.offsetWidth : r.left;
    y = r.bottom + 4;
    if (y + pop.offsetHeight > innerHeight - 8) y = Math.max(8, r.top - pop.offsetHeight - 4);
  } else { x = anchor.x; y = anchor.y; if (y + pop.offsetHeight > innerHeight - 8) y = innerHeight - pop.offsetHeight - 8; }
  pop.style.left = Math.max(8, Math.min(x, innerWidth - pop.offsetWidth - 8)) + "px";
  pop.style.top = Math.max(8, y) + "px";
}
function armOutside() {
  const pop = $("#pop");
  const out = (e) => { if (!pop.contains(e.target)) closeMenu(); };
  setTimeout(() => document.addEventListener("mousedown", out, true), 0);
  popOff = () => document.removeEventListener("mousedown", out, true);
}
function closeMenu() { const pop = $("#pop"); if (pop.hidden) return; pop.hidden = true; pop.classList.remove("paper-pop"); if (popOff) { popOff(); popOff = null; } }

/* ---------- storage ----------
   Every note, notebook, task, event and preference is one record. The copy on this device (IndexedDB)
   is what the app reads, so it opens instantly and keeps working offline. When signed in, records are
   kept in sync with the user's OneDrive app folder (items/<id>.json); images and attachments are files
   in files/. Without an account ("local" mode) everything stays on this device only. */
const Cloud = window.Cloud;
const idb = Cloud.IDB;
const sameMs = (a, b) => (a || 0) === (b || 0);
async function pool(list, n, fn) {
  let i = 0;
  const run = async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, run));
}
function saveBlob(filename, data, type = "text/plain;charset=utf-8") {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const safeFile = (name) => (String(name || "file").normalize("NFC").replace(/[\\/:*?"<>|#%&{}~\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 90).replace(/[. ]+$/, "") || "file");

const Store = {
  mode: "loading",               // "cloud" (OneDrive) | "local" (this device only)
  assets: null, user: null, sample: null, sharedOk: false,
  downloads: { save: async ({ filename, data }) => saveBlob(filename, data) },
  recs: new Map(),               // id -> { data, eTag, dirty, deleted, ver }
  pending: new Set(), inflight: new Set(), upq: [],
  syncing: false, again: false, lastSync: 0, lastPull: 0, offline: false, needAuth: false, syncErr: "", progress: "",
  pushTimer: null, loopTimer: null, persistOk: true,

  async init() {
    this.persistOk = await idb.open(window.QUADERNO_IDB_NAME || "quaderno");
    if (!this.persistOk) toast(_t("Questo browser non permette di salvare dati sul dispositivo: le note restano solo finché la pagina è aperta."));
    let red = null;
    if (Cloud.Auth.configured) { try { red = await Cloud.Auth.handleRedirect(); } catch (e) { red = { error: "network" }; } }
    if (red && red.calendar) { onCalRedirect(red); red = null; }        // back from connecting the calendar account
    if (red && red.todo) {                                                // back from the To Do sign-in
      if (!red.ok) { lsSet("quaderno.todoPending", ""); const why = String(red.description || red.error || "").split("\n")[0].slice(0, 200); setTimeout(() => dialog({ title: _t("Microsoft To Do"), text: _t("Il collegamento a To Do non è riuscito.\n\nRisposta di Microsoft: ") + why, ok: _t("Chiudi"), cancel: null }), 900); }
      red = null;
    }
    if (red && red.onote) {                                               // back from the sign-in of the Outlook notes
      if (!red.ok) { lsSet("quaderno.onotePending", ""); const why = String(red.description || red.error || "").split("\n")[0].slice(0, 200); setTimeout(() => dialog({ title: _t("Note di Outlook"), text: _t("Il collegamento alle Note di Outlook non è riuscito.\n\nRisposta di Microsoft: ") + why, ok: _t("Chiudi"), cancel: null }), 900); }
      red = null;
    }
    Cloud.Auth.load();
    if (red && red.ok) { try { sessionStorage.removeItem("quaderno.silent"); } catch (e) {} }
    if (red && red.ok && red.reset) PIN.resetOk = true;               // back from "PIN dimenticato?": password typed again
    if (red && red.error && !red.silent) PIN.resetOk = false;
    if (Cloud.Auth.configured && Cloud.Auth.signedIn) {
      if (red && red.error && red.silent) this.needAuth = true;     // the quiet re-login did not work: ask later
      return this.start("cloud");
    }
    if (lsGet("quaderno.mode") === "local") return this.start("local");
    showWelcome(red && red.error ? _t("Accesso non riuscito: ") + (red.description || red.error).split("\n")[0].slice(0, 220) : "");
  },

  async start(mode) {
    this.mode = mode;
    hideWelcome();
    if (mode === "cloud") {
      const acc = Cloud.Auth.account || {};
      S.me = acc.id || "me"; S.myName = acc.name || acc.username || "";
      const prev = await idb.get("meta", "account");
      if (prev && prev !== S.me) { await this.wipeLocal(); forgetProfile(); }   // someone else's copy on this device
      await idb.set("meta", "account", S.me);
      lsSet("quaderno.mode", "cloud");
    } else { S.me = "local"; S.myName = ""; }
    this.assets = Files;
    await this.loadCache();
    if (mode === "cloud" && !(await idb.get("meta", "linked"))) {
      // First sign-in on this device: whatever was written here before (local mode) goes to OneDrive too.
      for (const [id, rec] of this.recs) if (!rec.eTag) { rec.dirty = true; this.pending.add(id); await idb.set("items", id, rec); if (rec.data && rec.data.kind === "note") OD.schedule(id); }
      await idb.set("meta", "linked", true);
    }
    onReady();
    if (mode === "cloud") switchDone();
    if (PostIt.later) { PostIt.later = false; PostIt.reconcile(); }   // the notes opened after the welcome screen
    if (mode === "cloud") {
      this.sync();
      this.loopTimer = setInterval(() => this.sync(), 60000);
      AutoBackup.start();
      addEventListener("online", () => { this.offline = false; this.sync(); });
      addEventListener("offline", () => { this.offline = true; updateSync(); });
      document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - this.lastPull > 15000) this.sync(); });
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    updateSync();
  },

  async loadCache() {
    this.recs = new Map(); S.items = new Map(); this.pending = new Set();
    for (const [id, rec] of await idb.entries("items")) {
      if (!rec || typeof rec !== "object") continue;
      this.recs.set(id, rec);
      if (!rec.deleted && rec.data) S.items.set(id, rec.data);
      if (rec.dirty) this.pending.add(id);
    }
    this.upq = (await idb.get("meta", "upq")) || [];
  },
  async wipeLocal() {
    await PostIt.clearAll();                               // the notes leave this device: their post-its too
    await Hist.settle();                                   // nothing of this profile may be written after the wipe
    await idb.wipe();
    Hist.chain.clear();
    this.recs = new Map(); S.items = new Map(); this.pending = new Set(); this.upq = [];
    Files.forget();
  },

  put(id, data) {
    const clean = { ...data }; delete clean._shared; delete clean.id;
    const prev = S.items.get(id);
    S.items.set(id, clean);
    const old = this.recs.get(id) || {};
    const rec = { data: clean, eTag: old.eTag || null, dirty: true, deleted: false, ver: (old.ver || 0) + 1 };
    this.recs.set(id, rec); this.pending.add(id);
    idb.set("items", id, rec).catch(() => toast(_t("Non riesco a salvare su questo dispositivo: lo spazio del browser è pieno o bloccato.")));
    Hist.onPut(id, prev, clean);
    OD.onPut(id, clean, prev);
    PostIt.onPut(id, clean);
    this.schedulePush();
  },
  remove(id) {
    const prev = S.items.get(id);
    S.items.delete(id);
    const old = this.recs.get(id);
    if (!old || (!old.eTag && !this.inflight.has(id))) {
      this.recs.delete(id); this.pending.delete(id); idb.del("items", id).catch(() => {});
    } else {
      const rec = { data: null, eTag: old.eTag, dirty: true, deleted: true, ver: (old.ver || 0) + 1 };
      this.recs.set(id, rec); this.pending.add(id); idb.set("items", id, rec).catch(() => {});
    }
    if (prev && prev.kind === "note") { OD.schedule(id); Hist.drop(id); }
    PostIt.onRemove(id);
    this.schedulePush();
  },
  schedulePush() {
    updateSync();
    if (this.mode !== "cloud") return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.sync({ pushOnly: true }), 1200);
  },
  async queueUpload(path) {
    if (!this.upq.includes(path)) this.upq.push(path);
    await idb.set("meta", "upq", this.upq);
    this.schedulePush();
  },

  async sync({ pushOnly = false } = {}) {
    if (this.mode !== "cloud" || this.needAuth) { updateSync(); return; }
    if (this.syncing) { this.again = true; return; }
    this.syncing = true; updateSync();
    try {
      await this.uploadFiles();
      await this.push();
      await Hist.push();
      if (!pushOnly || Date.now() - this.lastPull > 60000) await this.pull();
      this.lastSync = Date.now(); this.offline = false; this.syncErr = "";
      OD.retryNow();
      try { sessionStorage.removeItem("quaderno.silent"); } catch (e) {}
    } catch (e) { this.syncFailed(e); }
    this.syncing = false; this.progress = "";
    if (this.again) { this.again = false; setTimeout(() => this.sync({ pushOnly: true }), 300); }
    updateSync(); OD.render();
  },
  syncFailed(e) {
    const code = e && e.code;
    if (code === "offline") { this.offline = true; return; }
    if (code === "reauth") {
      let tried = false;
      try { tried = sessionStorage.getItem("quaderno.silent") === "1"; sessionStorage.setItem("quaderno.silent", "1"); } catch (er) { tried = true; }
      if (!tried && !this.leaving && !ed.dirty && $("#modal").hidden) {      // quietly renew the Microsoft sign-in (usually comes straight back)
        flushEditor();
        Cloud.Auth.signIn({ silent: true, hint: (Cloud.Auth.account || {}).username || "" }).catch(() => {});
        return;
      }
      this.needAuth = true; setBanner("");
      return;
    }
    if (code === "quotaLimitReached") this.syncErr = _t("OneDrive è pieno: libera spazio per continuare a salvare.");
    else this.syncErr = _t("Sincronizzazione non riuscita (") + (e && e.message ? String(e.message).slice(0, 80) : _t("errore")) + _t("). Riprovo tra poco.");
  },

  async uploadFiles() {
    const list = [...this.upq];
    await pool(list, 3, async (path) => {
      const blob = await idb.get("blobs", path);
      if (blob) { this.progress = _t("Carico gli allegati su OneDrive…"); updateSync(); await Cloud.Drive.put(path, blob, { contentType: blob.type || "application/octet-stream" }); }
      this.upq = this.upq.filter((p) => p !== path);
      await idb.set("meta", "upq", this.upq);
    });
  },

  async push() {
    const ids = [...this.pending];
    let done = 0;
    await pool(ids, 4, async (id) => {
      const rec = this.recs.get(id);
      if (!rec || !rec.dirty) { this.pending.delete(id); return; }
      const ver = rec.ver, path = "items/" + id + ".json";
      this.inflight.add(id);
      if (ids.length > 10) { this.progress = `${_t("Salvo su OneDrive:")} ${++done} ${_t("di")} ${ids.length}`; updateSync(); }
      try {
        if (rec.deleted) {
          await Cloud.Drive.remove(path);
          const cur = this.recs.get(id);
          if (cur && cur.ver === ver) { this.recs.delete(id); this.pending.delete(id); await idb.del("items", id); }
          return;
        }
        let item;
        try { item = await Cloud.Drive.putJson(path, rec.data, { ifMatch: rec.eTag || "" }); }
        catch (e) {
          if (e.status !== 412) throw e;
          // Changed on another device since this one last saw it: the most recent edit wins.
          const meta = await Cloud.Drive.meta(path).catch(() => null);
          const txt = meta ? await Cloud.Drive.downloadText(meta).catch(() => null) : null;
          let remote = null; try { remote = txt ? JSON.parse(txt) : null; } catch (er) {}
          if (remote && remote.kind && (remote.updatedAt || 0) > (rec.data.updatedAt || 0)) {
            const cur = this.recs.get(id);
            if (cur && cur.ver === ver) { if (rec.data.kind === "note" && !Hist.same(rec.data, remote)) Hist.keep(id, rec.data); this.applyRemote(id, remote, meta.eTag); this.pending.delete(id); renderAll(true); }
            return;
          }
          if (remote && remote.kind === "note" && !Hist.same(rec.data, remote)) Hist.keep(id, remote);
          item = await Cloud.Drive.putJson(path, rec.data, {});
        }
        const cur = this.recs.get(id);
        if (!cur) return;
        cur.eTag = item && item.eTag || cur.eTag;
        if (cur.ver === ver) { cur.dirty = false; this.pending.delete(id); }
        await idb.set("items", id, cur);
      } finally { this.inflight.delete(id); }
    });
  },

  async pull() {
    const list = await Cloud.Drive.list("items");
    this.lastPull = Date.now();
    const remote = new Map();
    for (const it of list) { const m = /^([\w.~-]{1,200})\.json$/.exec(it.name || ""); if (m && it.file) remote.set(m[1], it); }
    let changed = 0;
    for (const [id, rec] of [...this.recs]) {
      if (rec.eTag && !rec.dirty && !remote.has(id)) { this.recs.delete(id); S.items.delete(id); await idb.del("items", id); PostIt.onRemove(id); Hist.drop(id, true); changed++; }
    }
    const want = [];
    for (const [id, it] of remote) { const rec = this.recs.get(id); if (!rec || (!rec.dirty && rec.eTag !== it.eTag)) want.push([id, it]); }
    let done = 0;
    await pool(want, 6, async ([id, it]) => {
      const txt = await Cloud.Drive.downloadText(it);
      let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
      done++;
      if (!data || typeof data !== "object" || !data.kind) return;
      const cur = this.recs.get(id);
      if (cur && cur.dirty) return;                      // edited here meanwhile: this device's version is uploaded next
      this.applyRemote(id, data, it.eTag); changed++;
      if (want.length > 15) { this.progress = `${_t("Scarico da OneDrive:")} ${done} ${_t("di")} ${want.length}`; updateSync(); if (done % 40 === 0) renderAll(true); }
    });
    if (changed) renderAll(true);
  },
  applyRemote(id, data, eTag) {
    const old = this.recs.get(id) || {};
    const rec = { data, eTag: eTag || null, dirty: false, deleted: false, ver: (old.ver || 0) + 1 };
    this.recs.set(id, rec); S.items.set(id, data);
    idb.set("items", id, rec).catch(() => {});
    PostIt.onPut(id, data);                                // changed on another device: the post-it follows
  },
};

/* ---------- images and attachments ----------
   In a note an image is <img data-od="files/…"> and a file is <a class="att" data-od="files/…">.
   The bytes live in OneDrive (files/…) and in this device's cache; the page shows them through blob: URLs,
   which are never saved into the note. */
const OD_PATH_RE = /^files\/[^/\\:*?"<>|#%]{1,200}$/;
const Files = {
  urls: new Map(),
  async upload(file) {
    const path = "files/" + newId("f") + "-" + safeFile(file.name);
    try { await idb.set("blobs", path, file); } catch (e) { throw Object.assign(new Error("cache"), { code: "quota_exceeded" }); }
    await Store.queueUpload(path);
    return { path, sizeBytes: file.size };
  },
  async blob(path) {
    let b = null;
    try { b = await idb.get("blobs", path); } catch (e) {}
    if (b) return b;
    if (Store.mode !== "cloud") return null;
    b = await Cloud.Drive.download(path);
    if (b) idb.set("blobs", path, b).catch(() => {});
    return b;
  },
  url(path) {
    if (!this.urls.has(path)) {
      const p = this.blob(path).then((b) => (b ? URL.createObjectURL(b) : null));
      this.urls.set(path, p);
      p.then((u) => { if (!u) this.urls.delete(path); }, () => this.urls.delete(path));
    }
    return this.urls.get(path);
  },
  forget() { for (const p of this.urls.values()) p.then((u) => u && URL.revokeObjectURL(u), () => {}); this.urls.clear(); },
};
function fillOd(img) {
  const p = img.dataset.od;
  if (!p || img.getAttribute("src")) return;
  Files.url(p).then((u) => { if (u && img.dataset.od === p && !img.getAttribute("src")) img.src = u; }).catch(() => {});
}
const odObserver = "IntersectionObserver" in window ? new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) { odObserver.unobserve(en.target); fillOd(en.target); } }), { rootMargin: "300px" }) : null;
function hydrate(root, lazy) { root.querySelectorAll("div.fcx").forEach((x) => flowFill(x)); root.querySelectorAll("img[data-od]:not([src])").forEach((img) => (lazy && odObserver ? odObserver.observe(img) : fillOd(img))); }
async function openAttachment(a) {
  const p = a.dataset.od, name = a.dataset.name || a.textContent.trim() || "file";
  if (!p) { if (a.href) openUrl(a.href); return; }
  toast(_t("Apro “") + name + "”…");
  try {
    const b = await Files.blob(p);
    if (!b) { toast(_t("Non trovo questo file: forse non è ancora stato caricato da un altro dispositivo.")); return; }
    if (/^(image\/|application\/pdf|text\/plain|video\/|audio\/)/.test(b.type)) { const u = await Files.url(p); if (u) openUrl(u); }
    else saveBlob(name, b);
    $("#toast").hidden = true;
  } catch (e) { toast(e && e.code === "offline" ? _t("Sei offline e questo file non è sul dispositivo.") : _t("Non riesco ad aprire il file.")); }
}

function updateSync() {
  const dot = $("#syncDot"), txt = $("#syncText");
  const busy = Store.syncing || Store.pending.size > 0 || Store.upq.length > 0 || ed.dirty;
  dot.className = "dot";
  let t, cls = "ok";
  if (Store.mode === "loading") { txt.textContent = _t("Apro le note…"); return; }
  if (S.readOnly) { cls = "err"; t = _t("Sola lettura"); }
  else if (Store.mode === "local") { t = busy && ed.dirty ? _t("Salvataggio…") : _t("Salvato su questo dispositivo"); cls = busy && ed.dirty ? "busy" : "ok"; }
  else if (Store.needAuth) { cls = "err"; t = _t("Accedi di nuovo per sincronizzare"); }
  else if (Store.offline) { cls = "busy"; t = _t("Offline: salvo sul dispositivo"); }
  else if (Store.syncErr) { cls = "err"; t = Store.syncErr; }
  else if (Store.progress) { cls = "busy"; t = Store.progress; }
  else if (busy) { cls = "busy"; t = _t("Salvataggio su OneDrive…"); }
  else t = Store.lastSync ? _t("Sincronizzato con OneDrive") : _t("Collegamento a OneDrive…");
  dot.classList.add(cls);
  txt.textContent = t;
  dot.parentElement.title = t + (Store.lastSync ? _t(" · ultima sincronizzazione ") + relDate(Store.lastSync) : "");
  dot.parentElement.style.cursor = Store.needAuth ? "pointer" : "";
  const ss = $("#saveState");
  if (ss) ss.textContent = ed.dirty ? _t("Salvataggio…") : ed.id ? (Store.mode === "cloud" && (Store.pending.has(ed.id) || Store.offline) ? _t("Salvata sul dispositivo") : _t("Salvata")) : "";
}
function setBanner(msg) { const b = $("#banner"); b.textContent = msg; b.hidden = !msg; }

function showWelcome(msg) {
  PIN.unlock(); lsSet("quaderno.pinon", "");           // no notes on this device without an account
  const w = $("#welcome");
  w.hidden = false;
  const conf = Cloud.Auth.configured;
  $("#btnSignIn").disabled = !conf;
  $("#welcomeMsg").textContent = msg || (conf ? "" : _t("Per salvare in OneDrive manca ancora il codice dell'app Microsoft nel file config.js (vedi LEGGIMI). Intanto puoi usare Quaderno solo su questo dispositivo."));
}
function hideWelcome() { $("#welcome").hidden = true; }

/* What belongs to the previous profile besides the notes: last note, PIN lock, the calendar, To Do and Google sign-ins. */
function forgetProfile() {
  ["quaderno.last", "quaderno.pinon", "quaderno.pinfail", "quaderno.calmode", "quaderno.todoPending", "quaderno.todoAsked", "quaderno.onotePending", "quaderno.gcal", "quaderno.abk", "quaderno.abktry", "quaderno.abkerr"].forEach((k) => lsSet(k, ""));
  Cloud.CalAuth.signOut(); Cloud.TodoAuth.signOut(); Cloud.NotesAuth.signOut(); Cloud.GAuth.signOut();
}
/* "Cambia profilo…": saves what is waiting, then Microsoft's page lets the user pick another account.
   Nothing is deleted here: Store.start() erases the previous profile only once the new one has really signed in,
   so whoever changes their mind on Microsoft's page comes back to their own notes. */
async function switchProfile() {
  flushEditor();
  const who = (Cloud.Auth.account || {}).username || S.myName || _t("Il tuo account Microsoft");
  if (!(await ask({ title: _t("Cambiare profilo?"), text: _t("Ora sei in: ") + who + _t("\n\nSi apre la pagina di Microsoft: scegli un altro account, oppure «Usa un altro account». Appena entri nel nuovo profilo, quello di adesso viene scollegato e la copia delle sue note viene cancellata da questo dispositivo, insieme agli accessi a calendario, To Do e Google. Le note restano nel suo OneDrive.\n\nSe torni indietro senza accedere, resti in questo profilo."), ok: _t("Scegli il profilo") }))) return;
  if (navigator.onLine === false) { toast(_t("Sei offline: per cambiare profilo serve la connessione.")); return; }
  const waiting = () => Store.pending.size + Store.upq.length;
  Store.leaving = true;                                      // no quiet re-login while leaving
  try {
    if (waiting() && !Store.needAuth) {
      toast(_t("Salvo le ultime modifiche su OneDrive…"));
      for (const end = Date.now() + 30000; waiting() && !Store.needAuth && Date.now() < end;) {
        if (Store.syncing) { await new Promise((r) => setTimeout(r, 200)); continue; }
        const n = waiting();
        await Store.sync({ pushOnly: true });
        if (waiting() >= n) break;                           // not getting through: let the user decide
      }
    }
    if (waiting()) {
      const n = waiting();
      const ok = await ask({ title: _t("Modifiche non salvate su OneDrive"), text: `${n === 1 ? _t("1 modifica non è ancora arrivata su OneDrive e andrebbe persa.") : n + _t(" modifiche non sono ancora arrivate su OneDrive e andrebbero perse.")} ${_t("Se entri in un altro profilo adesso, non si può recuperare.")}`, ok: _t("Cambia lo stesso"), danger: true });
      if (!ok) return;
    }
    WALLET.forget();
    try { sessionStorage.setItem("quaderno.switch", S.me); } catch (e) {}
    await Cloud.Auth.signIn();
  } catch (e) { try { sessionStorage.removeItem("quaderno.switch"); } catch (er) {} toast(_t("Non riesco ad aprire la pagina di Microsoft adesso.")); }
  finally { Store.leaving = false; }
}
/* Back from Microsoft's page: says which profile is open now. */
function switchDone() {
  let from = null;
  try { from = sessionStorage.getItem("quaderno.switch"); sessionStorage.removeItem("quaderno.switch"); } catch (e) {}
  if (!from) return;
  const who = (Cloud.Auth.account || {}).username || S.myName;
  toast((from === S.me ? _t("Profilo non cambiato: sei ancora in ") : _t("Ora sei nel profilo ")) + who);
}
/* Another tab changed profile or signed out: this one must not keep writing the old notes. */
addEventListener("storage", (e) => {
  if (Store.mode !== "cloud" || (e.key !== "quaderno.auth" && e.key !== null)) return;
  let id = ""; try { id = ((JSON.parse(lsGet("quaderno.auth") || "null") || {}).account || {}).id || ""; } catch (er) {}
  if (id === S.me) return;
  clearTimeout(ed.timer); clearTimeout(Store.pushTimer); ed.dirty = false;
  Store.mode = "loading";
  location.reload();
});

async function signOut() {
  flushEditor();
  WALLET.forget();
  const local = Store.mode === "local";
  const waiting = Store.pending.size + Store.upq.length;
  const ok = await ask({
    title: local ? _t("Cancellare le note da questo dispositivo?") : _t("Uscire da Quaderno?"),
    text: local ? _t("In questa modalità le note esistono solo su questo dispositivo: verranno cancellate per sempre. Se vuoi tenerle, prima fai un Backup completo oppure collega OneDrive.")
      : (waiting ? `${_t("Attenzione:")} ${waiting === 1 ? _t("1 modifica non è ancora arrivata") : waiting + _t(" modifiche non sono ancora arrivate")} ${_t("su OneDrive e andrebbe persa.")} ` : _t("Le tue note restano al sicuro nel tuo OneDrive. ")) + _t("Da questo dispositivo verrà cancellata la copia delle note."),
    ok: local ? _t("Cancella") : _t("Esci"), danger: local || !!waiting,
  });
  if (!ok) return;
  await Store.wipeLocal();
  lsSet("quaderno.mode", ""); forgetProfile();
  if (local) { location.reload(); return; }
  Cloud.Auth.save(null);
  location.assign(Cloud.Auth.signOutUrl());
}
async function connectOneDrive() {
  if (!Cloud.Auth.configured) { toast(_t("Manca il codice dell'app Microsoft in config.js: vedi LEGGIMI.")); return; }
  flushEditor();
  try { await Cloud.Auth.signIn(); } catch (e) { toast(_t("Accesso non disponibile.")); }
}

async function loadMe() {}
async function resolveNames() {}
const personName = (id) => (id === S.me ? "te" : _t("qualcuno"));

/* ---------- data access ---------- */
const all = (kind) => { const a = []; for (const [id, d] of S.items) if (d && d.kind === kind) a.push({ id, ...d }); return a; };
const notes = () => all("note");
const liveNotes = () => notes().filter((n) => !n.trashed && !n.isTemplate);
const notebooks = () => all("notebook").sort(byName);
const spaces = () => all("space").sort(byName);
const tasks = () => all("task");
const events = () => all("event");
const P = () => S.items.get("prefs") || {};
function setPrefs(patch) { if (S.readOnly) return; const cur = { ...P() }; delete cur._shared; Store.put("prefs", { ...cur, kind: "prefs", ...patch }); }
const nbName = (id) => { const n = S.items.get(id); return n && (n.kind === "notebook" || n.kind === "space") ? n.name || _t("Senza nome") : ""; };
const containerName = (n) => nbName(n.spaceId || n.notebookId);
const hasContainer = (n) => !!nbName(n.spaceId || n.notebookId);
const sharedOn = () => false;            // shared spaces need a shared server: not in the standalone app
/* An <img> for a note image, whatever its origin: OneDrive (od:…) or a web address. */
function imgTag(src, cls = "") {
  if (!src) return "";
  if (src.startsWith("od:")) return `<img${cls ? ` class="${cls}"` : ""} data-od="${esc(src.slice(3))}" alt="" loading="lazy">`;
  return /^https:/.test(src) ? `<img${cls ? ` class="${cls}"` : ""} src="${esc(src)}" alt="" loading="lazy">` : "";
}
function allTags() { const m = new Map(); liveNotes().forEach((n) => (n.tags || []).forEach((t) => m.set(t, (m.get(t) || 0) + 1))); return m; }

function defaultNotebook() {
  if (S.filter.type === "notebook" && S.items.get(S.filter.id)) return S.filter.id;
  const nbs = notebooks().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (nbs.length) return nbs[0].id;
  const id = newId("b");
  Store.put(id, { kind: "notebook", name: _t("Il mio taccuino"), createdAt: Date.now() });
  return id;
}
function containerForNew() {
  const f = S.filter;
  if (f.type === "space" && S.items.get(f.id)) return { spaceId: f.id, createdBy: S.me };
  return { notebookId: defaultNotebook() };
}

const PAGE_TYPES = new Set(["home", "tasks", "files", "calendar", "notebooks", "tags", "spaces"]);
const RECENT_MAX = 30; // notes listed in "Note recenti"
const LIST_TYPES = new Set(["all", "recent", "starred", "reminders", "notebook", "tag", "templates", "shared", "space", "trash"]);
const activeReminders = () => liveNotes().filter((n) => n.reminder && !n.reminderDone).sort((a, b) => a.reminder - b.reminder);

/* Search syntax: words, "exact phrase", -exclude, tag:x (tag:x* prefix), -tag:x, taccuino:x / notebook:x,
   titolo:x / intitle:x, todo:true|false|*, promemoria:* / reminder:* */
function parseQuery(q) {
  const out = { terms: [], neg: [], tag: [], notebook: [], intitle: [], todo: null, reminder: false, empty: true };
  const re = /(-?)(?:(tag|notebook|taccuino|intitle|titolo|todo|promemoria|reminder):)?("([^"]*)"|\S+)/gi;
  let m;
  while ((m = re.exec(q || ""))) {
    const neg = !!m[1], key = (m[2] || "").toLowerCase();
    const val = norm(m[4] !== undefined ? m[4] : m[3]);
    out.empty = false;
    if (key === "tag") out.tag.push({ v: val, neg });
    else if (key === "notebook" || key === "taccuino") out.notebook.push(val);
    else if (key === "intitle" || key === "titolo") out.intitle.push(val);
    else if (key === "todo") out.todo = val;
    else if (key === "promemoria" || key === "reminder") out.reminder = true;
    else if (val) (neg ? out.neg : out.terms).push(val);
  }
  return out;
}
function matchQuery(n, q) {
  if (q.empty) return true;
  const tags = (n.tags || []).map(norm);
  for (const t of q.tag) {
    const hit = t.v.endsWith("*") ? tags.some((x) => x.startsWith(t.v.slice(0, -1))) : tags.includes(t.v);
    if (hit === t.neg) return false;
  }
  const nb = norm(containerName(n));
  if (q.notebook.some((v) => !nb.includes(v))) return false;
  const title = norm(n.title);
  if (q.intitle.some((v) => !title.includes(v))) return false;
  if (q.todo !== null) {
    const h = n.html || "";
    if (q.todo === "true" && !h.includes('data-checked="true"')) return false;
    if (q.todo === "false" && !h.includes('data-checked="false"')) return false;
    if (q.todo !== "true" && q.todo !== "false" && !h.includes("data-checked")) return false;
  }
  if (q.reminder && !(n.reminder && !n.reminderDone)) return false;
  if (q.terms.length || q.neg.length) {
    const hay = norm((n.title || "") + " " + parsed(n.id, n.html).text + " " + (n.tags || []).join(" ") + " " + containerName(n));
    if (!q.terms.every((t) => hay.includes(t))) return false;
    if (q.neg.some((t) => hay.includes(t))) return false;
  }
  return true;
}

function visibleNotes() {
  const f = S.filter;
  let arr = notes().filter((n) => (f.type === "trash" ? n.trashed : !n.trashed));
  if (f.type === "templates") arr = arr.filter((n) => n.isTemplate);
  else if (f.type !== "trash") arr = arr.filter((n) => !n.isTemplate);
  if (f.type === "starred") arr = arr.filter((n) => n.pinned);
  if (f.type === "reminders") arr = arr.filter((n) => n.reminder && !n.reminderDone);
  if (f.type === "notebook") arr = arr.filter((n) => n.notebookId === f.id && !n.spaceId);
  if (f.type === "space") arr = arr.filter((n) => n.spaceId === f.id);
  if (f.type === "tag") arr = arr.filter((n) => (n.tags || []).includes(f.tag));
  if (f.type === "shared") arr = arr.filter((n) => n._shared && n.createdBy && n.createdBy !== S.me);
  const q = parseQuery(S.query);
  if (!q.empty) arr = arr.filter((n) => matchQuery(n, q));
  if (f.type === "reminders") arr.sort((a, b) => a.reminder - b.reminder);
  else if (S.sort === "title") arr.sort((a, b) => (a.title || "￿").localeCompare(b.title || "￿", "it"));
  else if (S.sort === "created") arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  else arr.sort(byUpdated);
  if (f.type === "recent") arr = arr.sort(byUpdated).slice(0, RECENT_MAX); // always newest first
  return arr;
}

/* ---------- shortcuts ---------- */
function shortcutItems() {
  const out = [];
  liveNotes().filter((n) => n.pinned).sort(byUpdated).forEach((n) => out.push({ t: "note", id: n.id, label: n.title || _t("Senza titolo") }));
  const tags = allTags();
  (P().shortcuts || []).forEach((s) => {
    const it = S.items.get(s.id);
    if (s.t === "notebook" && it && it.kind === "notebook") out.push({ t: "notebook", id: s.id, label: nbName(s.id) });
    else if (s.t === "space" && it && it.kind === "space") out.push({ t: "space", id: s.id, label: nbName(s.id) });
    else if (s.t === "tag" && tags.has(s.id)) out.push({ t: "tag", id: s.id, label: s.id });
  });
  return out;
}
const isShortcut = (t, id) => (P().shortcuts || []).some((s) => s.t === t && s.id === id);
function toggleShortcut(t, id) {
  const cur = P().shortcuts || [];
  const on = isShortcut(t, id);
  setPrefs({ shortcuts: on ? cur.filter((s) => !(s.t === t && s.id === id)) : [...cur, { t, id }] });
  renderAll();
  toast(on ? _t("Tolto dalle scorciatoie") : _t("Aggiunto alle scorciatoie"));
}
const scIcon = { note: "i-notes", notebook: "i-book", space: "i-space", tag: "i-tag" };
const scAttr = (s) => `data-${s.t === "notebook" ? "nb" : s.t}="${esc(s.id)}"`;

/* ---------- sidebar ---------- */
const SECTIONS = [
  { key: "home", label: _t("Home"), icon: "i-home" },
  { key: "shortcuts", label: _t("Scorciatoie"), icon: "i-star", kids: true },
  { key: "recent", label: _t("Note recenti"), icon: "i-clock", kids: true },
  { key: "all", label: _t("Note"), icon: "i-notes" },
  { key: "tasks", label: _t("Attività"), icon: "i-task" },
  { key: "reminders", label: _t("Promemoria"), icon: "i-bell", quick: true },   // a quick button under Schizzo and Vocale, not a menu item
  { key: "files", label: _t("File (sezione)"), icon: "i-clip" },
  { key: "calendar", label: _t("Calendario"), icon: "i-cal" },
  { key: "templates", label: _t("Modelli"), icon: "i-tpl" },
  { key: "notebooks", label: _t("Taccuini"), icon: "i-book", kids: true, add: "nb" },
  { key: "tags", label: _t("Tag"), icon: "i-tag", kids: true },
  { key: "shared", label: _t("Condivisi con me"), icon: "i-users", cloud: true },
  { key: "trash", label: _t("Cestino"), icon: "i-trash" },
];
const SEC = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));
const goFilter = (key) => (key === "shortcuts" ? { type: "starred" } : { type: key });
/* Every group of the menu (and every stack, notebook list…) starts closed each time Quaderno opens;
   what the user opens or closes is remembered only until the app is closed. */
const openDefault = () => false;
lsSet("quaderno.open", "");
function openMap() { try { return JSON.parse(lsGet("quaderno.open") || "{}") || {}; } catch (e) { return {}; } }
function isOpen(k) { const o = openMap(); return k in o ? !!o[k] : openDefault(k); }
let slideStack = "";                                    // the stack just opened by a click: its notebooks slide down once
/* A stack works like a menu: it is rolled up, a click unrolls its notebooks one after another, and it rolls
   up again when a notebook is chosen. Only one stack is open at a time. */
const rollMs = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180);
const stackKids = (st) => [...document.querySelectorAll("#nav [data-stack-kids]")].find((k) => k.dataset.stackKids === st);
function rollUp(st) {
  const k = stackKids(st);
  if (!k || !rollMs()) return Promise.resolve();
  k.style.maxHeight = k.scrollHeight + "px"; void k.offsetHeight;
  k.classList.add("rolling"); k.style.maxHeight = "0px";
  return new Promise((r) => setTimeout(r, rollMs()));
}
function keepStacks(st) {                               // closes every stack, then opens st (if given), without drawing
  const o = openMap();
  Object.keys(o).forEach((k) => { if (k.startsWith("stack:")) o[k] = false; });
  if (st) o["stack:" + st] = true;
  lsSet("quaderno.open", JSON.stringify(o));
}
async function setStackOpen(st, on) {
  if (!on) await rollUp(st);
  keepStacks(on ? st : "");
  slideStack = on ? st : ""; renderSidebar(); slideStack = "";
  if (app.classList.contains("paged")) renderPage(true);
  const k = on && rollMs() && stackKids(st);
  if (k && k.animate) k.animate([{ maxHeight: "0px" }, { maxHeight: k.scrollHeight + "px" }], { duration: 240, easing: "ease-out" });
}
function toggleOpen(k) { const o = openMap(); o[k] = !isOpen(k); lsSet("quaderno.open", JSON.stringify(o)); renderSidebar(); if (app.classList.contains("paged")) renderPage(true); }

function sectionActive(key) { const t = S.filter.type; return key === "shortcuts" ? t === "starred" : t === key; }
function sectionCount(key) {
  switch (key) {
    case "all": return liveNotes().length;
    case "tasks": return tasks().filter((t) => !t.done).length;
    case "reminders": return activeReminders().length;
    case "files": return liveNotes().reduce((s, n) => s + parsed(n.id, n.html).atts.length, 0);
    case "templates": return notes().filter((n) => n.isTemplate && !n.trashed).length;
    case "shared": return notes().filter((n) => n._shared && !n.trashed && !n.isTemplate && n.createdBy && n.createdBy !== S.me).length;
    case "trash": return notes().filter((n) => n.trashed).length;
    default: return 0;
  }
}
/* the colour chosen for a notebook's icon, as a class to add to it */
const nbTint = (nb) => nb && TOC_COL.test(nb.color || "") ? " nbk-" + nb.color : "";
const kid = (attrs, icon, label, n, active, tint) => `<button class="nav-item${active ? " active" : ""}" type="button" ${attrs} title="${esc(label)}">${ic(icon, "ic" + (tint || ""))}<span class="lbl">${esc(label)}</span>${n ? `<span class="n">${n}</span>` : ""}</button>`;

function kidsHtml(key) {
  const f = S.filter, live = liveNotes();
  if (key === "recent") {
    const rec = liveNotes().sort(byUpdated).slice(0, 6);
    return rec.length ? rec.map((n) => kid(`data-note="${esc(n.id)}"`, "i-notes", n.title || _t("Senza titolo"), "", S.activeId === n.id && LIST_TYPES.has(f.type))).join("") : `<div class="nav-empty">${_t("Le note che modifichi compaiono qui.")}</div>`;
  }
  if (key === "shortcuts") {
    const items = shortcutItems();
    if (!items.length) return `<div class="nav-empty">${_t("Tocca la stella in una nota, o usa il tasto destro su un taccuino o un tag.")}</div>`;
    return items.map((s) => kid(scAttr(s), scIcon[s.t], s.label, "",
      s.t === "note" ? S.activeId === s.id && LIST_TYPES.has(f.type) : s.t === "tag" ? f.type === "tag" && f.tag === s.id : (f.type === "notebook" || f.type === "space") && f.id === s.id, s.t === "notebook" ? nbTint(S.items.get(s.id)) : "")).join("");
  }
  if (key === "notebooks") {
    const nbs = notebooks();
    if (!nbs.length) return `<div class="nav-empty">${_t("Nessun taccuino.")}</div>`;
    const nbBtn = (nb) => kid(`data-nb="${esc(nb.id)}"`, "i-book", nb.name || _t("Senza nome"), live.filter((n) => n.notebookId === nb.id && !n.spaceId).length || "", f.type === "notebook" && f.id === nb.id, nbTint(nb));
    const stacks = [...new Set(nbs.map((n) => n.stack).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
    let h = "";
    for (const st of stacks) {
      const op = isOpen("stack:" + st), inSt = nbs.filter((n) => n.stack === st);
      h += `<div class="nav-row"><button class="caret" type="button" data-toggle="stack:${esc(st)}" aria-expanded="${op}" aria-label="${op ? _t("Comprimi") : _t("Espandi")} ${_t("la pila")} ${esc(st)}">${ic("i-caret")}</button><button class="nav-item${f.type === "notebook" && inSt.some((n) => n.id === f.id) ? " active" : ""}" type="button" data-stack="${esc(st)}" aria-expanded="${op}" title="${_t("Pila:")} ${esc(st)} — ${op ? _t("clic per chiudere") : _t("clic per vedere i taccuini")}">${ic("i-stack")}<span class="lbl">${esc(st)}</span><span class="n">${inSt.length}</span></button></div>`;
      if (op) h += `<div class="nav-kids stack-kids${slideStack === st ? " slide" : ""}" data-stack-kids="${esc(st)}">${inSt.map((n, i) => nbBtn(n).replace("<button ", `<button style="--i:${i}" `)).join("")}</div>`;
    }
    return h + nbs.filter((n) => !n.stack).map(nbBtn).join("");
  }
  if (key === "tags") {
    const m = allTags(), tags = [...m.keys()].sort((a, b) => a.localeCompare(b, "it"));
    return tags.length ? tags.map((t) => kid(`data-tag="${esc(t)}"`, "i-tag", t, m.get(t), f.type === "tag" && f.tag === t)).join("") : `<div class="nav-empty">${_t("I tag che aggiungi alle note compaiono qui.")}</div>`;
  }
  if (key === "spaces") {
    const sps = spaces();
    return sps.length ? sps.map((s) => kid(`data-space="${esc(s.id)}"`, "i-space", s.name || _t("Senza nome"), live.filter((n) => n.spaceId === s.id).length || "", f.type === "space" && f.id === s.id)).join("") : `<div class="nav-empty">${_t("Nessuno spazio. Crea uno spazio per lavorare insieme ad altri.")}</div>`;
  }
  return "";
}

function renderSidebar() {
  const hidden = new Set(P().hidden || []);
  let h = "";
  for (const s of SECTIONS) {
    if (s.quick || hidden.has(s.key) || (s.cloud && !sharedOn())) continue;
    const c = sectionCount(s.key);
    const open = s.kids && isOpen(s.key);
    const addLbl = s.add === "nb" ? _t("Nuovo taccuino") : _t("Nuovo spazio");
    h += `<div class="nav-row">${s.kids ? `<button class="caret" type="button" data-toggle="${s.key}" aria-expanded="${open}" aria-label="${open ? _t("Comprimi") : _t("Espandi")} ${esc(s.label)}">${ic("i-caret")}</button>` : `<span class="caret-sp"></span>`}<button class="nav-item${sectionActive(s.key) ? " active" : ""}" type="button" data-go="${s.key}" data-sec="${s.key}" title="${esc(s.label)}">${ic(s.icon)}<span class="lbl">${esc(s.label)}</span><span class="n">${c || ""}</span></button>${s.add && !S.readOnly ? `<button class="nav-add" type="button" data-add="${s.add}" aria-label="${addLbl}" title="${addLbl}">${ic("i-plus", "ic sm")}</button>` : ""}</div>`;
    if (open) h += `<div class="nav-kids">${kidsHtml(s.key)}</div>`;
  }
  if (hidden.size && P().showMore !== false) h += `<div class="nav-row"><span class="caret-sp"></span><button class="nav-item" type="button" id="btnMoreNav" title="${_t("Altro")}" aria-haspopup="menu">${ic("i-more")}<span class="lbl">${_t("Altro")}</span></button></div>`;
  $("#nav").innerHTML = h;
  const tags = [...allTags().keys()].sort((a, b) => a.localeCompare(b, "it"));
  $("#tagSuggest").innerHTML = tags.map((t) => `<option value="${esc(t)}"></option>`).join("");
  $("#btnNew").disabled = S.readOnly; $("#btnNew2").disabled = S.readOnly;
  ["#btnSketch", "#btnSketch2", "#btnVoice", "#btnVoice2"].forEach((s) => ($(s).disabled = S.readOnly));
  const rc = sectionCount("reminders");
  $("#remCount").textContent = rc || "";
  $("#btnRem").classList.toggle("active", sectionActive("reminders"));
  $("#btnRem").title = _t("Promemoria") + (rc ? ": " + rc + _t(" da fare") : _t(": nessuno da fare"));
  updateMuteBtn();
  applyLook();
  renderAcct();
}

function renderAcct() {
  const name = S.myName || _t("Quaderno");
  $("#acctName").textContent = name;
  // the account button shows the Quaderno logo (icons/icon-192.png), not an initial
  const rail = app.classList.contains("rail");
  const b = $("#btnCollapse");
  b.innerHTML = ic(rail ? "i-expand" : "i-collapse");
  b.title = rail ? _t("Espandi il menu") : _t("Comprimi il menu");
  b.setAttribute("aria-label", b.title);
}

/* ---------- note list ---------- */
function listTitle() {
  const f = S.filter;
  return ({ recent: _t("Note recenti"), starred: _t("Scorciatoie"), reminders: _t("Promemoria"), trash: _t("Cestino"), templates: _t("Modelli"), shared: _t("Condivisi con me") })[f.type]
    || (f.type === "notebook" ? nbName(f.id) || _t("Taccuino") : f.type === "space" ? nbName(f.id) || _t("Spazio") : f.type === "tag" ? "#" + f.tag : _t("Note"));
}

function renderList() {
  if (!S.ready || app.classList.contains("paged")) return;
  const arr = visibleNotes();
  $("#listTitle").textContent = listTitle();
  $("#listCount").textContent = (arr.length === 1 ? "1 " : arr.length + " ") + (S.filter.type === "templates" ? (arr.length === 1 ? _t("modello") : _t("modelli")) : arr.length === 1 ? _t("nota") : _t("note"));
  const f = S.filter, acts = $("#listActions");
  if (S.readOnly) acts.innerHTML = "";
  else if (f.type === "notebook") acts.innerHTML = `<button class="text-btn" type="button" data-act="nb-menu" aria-haspopup="menu">${_t("Azioni ⋯")}</button>`;
  else if (f.type === "space") acts.innerHTML = `<button class="text-btn" type="button" data-act="space-menu" aria-haspopup="menu">${_t("Azioni ⋯")}</button>`;
  else if (f.type === "templates") acts.innerHTML = `<button class="text-btn" type="button" data-act="from-tpl">${_t("Usa un modello")}</button>`;
  else if (f.type === "trash" && arr.length) acts.innerHTML = `<button class="text-btn danger" type="button" data-act="empty-trash">${_t("Svuota cestino")}</button>`;
  else acts.innerHTML = "";

  if (!arr.length) {
    const total = liveNotes().length;
    let html;
    const newBtn = (label = _t("Nuova nota")) => S.readOnly ? "" : `<span class="row"><button class="btn primary" type="button" data-act="new">${label}</button></span>`;
    if (S.query) html = `<strong>${_t("Nessun risultato")}</strong><span>${_t("Nessuna nota corrisponde a “")}${esc(S.query)}”.</span><span>${_t("Puoi cercare anche con")} <code>tag:casa</code>, <code>-tag:casa</code>, <code>taccuino:lavoro</code>, <code>titolo:spesa</code>, <code>todo:false</code>, <code>promemoria:*</code>, <code>"frase esatta"</code> ${_t("e")} <code>-parola</code>.</span>`;
    else if (f.type === "reminders") html = `<strong>${_t("Nessun promemoria")}</strong><span>${_t("Apri una nota e tocca la campanella in alto per farti ricordare qualcosa a un giorno e un'ora precisi.")}</span>`;
    else if (f.type === "trash") html = `<strong>${_t("Il cestino è vuoto")}</strong><span>${_t("Le note eliminate restano qui finché non svuoti il cestino.")}</span>`;
    else if (f.type === "starred") html = `<strong>${_t("Nessuna scorciatoia")}</strong><span>${_t("Tocca la stella in una nota per ritrovarla qui. Per taccuini e tag usa il tasto destro nel menu.")}</span>`;
    else if (f.type === "templates") html = `<strong>${_t("Nessun modello tuo")}</strong><span>${_t("Crea un modello qui, oppure apri una nota e scegli ⋯ › Salva come modello.")}</span>${S.readOnly ? "" : `<span class="row"><button class="btn primary" type="button" data-act="new">${_t("Nuovo modello")}</button><button class="btn" type="button" data-act="from-tpl">${_t("Modelli pronti")}</button></span>`}`;
    else if (f.type === "shared") html = `<strong>${_t("Niente di condiviso con te")}</strong><span>${_t("Qui compaiono le note che altre persone scrivono negli spazi condivisi.")}</span>`;
    else if (f.type === "space") html = `<strong>${_t("Spazio vuoto")}</strong><span>${_t("Le note di questo spazio sono visibili a tutte le persone con cui condividi Quaderno.")}</span>${newBtn()}`;
    else if (!total && !S.readOnly) html = `<strong>${_t("Il tuo quaderno è vuoto")}</strong><span>${_t("Scrivi la prima nota, importa da Evernote o carica qualche nota di esempio.")}</span><span class="row"><button class="btn primary" type="button" data-act="new">${_t("Nuova nota")}</button><button class="btn" type="button" data-act="import">${_t("Importa da Evernote")}</button><button class="btn" type="button" data-act="samples">${_t("Note di esempio")}</button></span>`;
    else html = `<strong>${_t("Nessuna nota qui")}</strong>${newBtn()}`;
    noteList.innerHTML = `<div class="list-empty">${html}</div>`;
    return;
  }
  const authors = [];
  noteList.innerHTML = arr.map((n) => {
    const p = parsed(n.id, n.html);
    const meta = [`<span>${esc(relDate(S.sort === "created" ? n.createdAt : n.updatedAt))}</span>`];
    if (f.type !== "notebook" && f.type !== "space" && containerName(n)) meta.push(`<span>· ${esc(containerName(n))}</span>`);
    if (n._shared && n.createdBy) { authors.push(n.createdBy); meta.push(`<span>${_t("· di")} ${esc(personName(n.createdBy))}</span>`); }
    if (n.isTemplate && f.type !== "templates") meta.push(`<span class="badge">${_t("Modello")}</span>`);
    if (n.reminder && !n.reminderDone) meta.push(`<span title="${_t("Promemoria")}"${n.reminder < Date.now() ? ' style="color:var(--danger)"' : ""}>🔔 ${esc(remText(n))}</span>`);
    if (p.atts.length) meta.push(`<span title="${_t("Allegati")}">📎 ${p.atts.length}</span>`);
    (n.tags || []).slice(0, 3).forEach((t) => meta.push(`<span class="chip">${esc(t)}</span>`));
    const thumb = imgTag(p.img && p.img.src, "thumb");
    return `<button class="card${n.id === S.activeId ? " active" : ""}" type="button" data-id="${esc(n.id)}">
      <span class="card-main">
        <span class="card-title">${paperColor(n) ? `<span class="ppdot pp-${paperColor(n)}" title="${_t("Sfondo colorato")}"></span>` : ""}${n.pinned ? ic("i-star") : ""}<span>${esc(n.title || _t("Senza titolo"))}</span></span>
        <span class="card-snip">${esc(p.text.slice(0, 220)) || `<em>${emptySnip(p)}</em>`}</span>
        <span class="card-meta">${meta.join("")}</span>
      </span>${thumb}</button>`;
  }).join("");
  if (authors.length) resolveNames(authors);
  hydrate(noteList, true);
}

function renderAll(fromRemote) {
  if (S.ready) PIN.watch();
  renderSidebar();
  if (app.classList.contains("paged")) renderPage();
  else {
    renderList();
    if (fromRemote) syncEditorFromRemote(); else renderEditorMeta();
    if (MV.on) MV.render();
  }
  updateSync();
}

/* ---------- views ---------- */
function setView(v) { app.dataset.view = v; }
function openDrawer() { app.classList.add("drawer"); }
function closeDrawer() { app.classList.remove("drawer"); }

function showView() {
  const paged = PAGE_TYPES.has(S.filter.type);
  app.classList.toggle("paged", paged);
  pagePane.hidden = !paged;
  if (paged) S.pageStale = true;
  renderAll();
}

function setFilter(f) {
  flushEditor();
  S.filter = f;
  closeDrawer(); closeMenu();
  if (S.query && !LIST_TYPES.has(f.type)) { S.query = ""; $("#search").value = ""; }
  showView();
  if (PAGE_TYPES.has(f.type)) { renderPage(true); pagePane.scrollTop = 0; return; }
  if (!isNarrow()) {
    const vis = visibleNotes();
    if (!MV.on && !vis.some((n) => n.id === S.activeId)) openNote(vis[0] ? vis[0].id : null);
  } else setView("list");
  noteList.scrollTop = 0;
}

function goNote(id) {
  const n = S.items.get(id);
  if (!n || n.kind !== "note") { toast(_t("Questa nota non esiste più.")); return; }
  flushEditor();
  const f = S.filter;
  const fits = LIST_TYPES.has(f.type) && (f.type === "trash" ? n.trashed : !n.trashed) && (f.type === "templates" ? n.isTemplate : !n.isTemplate || f.type === "trash");
  if (!fits) S.filter = n.trashed ? { type: "trash" } : n.isTemplate ? { type: "templates" } : { type: "all" };
  S.query = ""; $("#search").value = "";
  closeDrawer(); closeMenu();
  showView();
  openNote(id);
}

/* ---------- editor ---------- */
const ed = { id: null, stamp: 0, dirty: false, timer: null };

/* ---------- multi view: up to 5 notes side by side in the editor area ----------
   The active window holds the real editor (#edWrap is moved into it), with every tool; the other windows show
   their note and become active with a click. Layouts: "tile" (side by side), "cascade" (overlapping windows to
   drag and resize); any window can be minimised to the strip at the bottom. This device only, not saved. */
const MV_MAX = 5, MV_COL = 200; // most windows; narrowest column when dragged
const MV = {
  on: false, ids: [], active: null, layout: "tile", min: new Set(), pos: {}, cols: {}, z: [], wins: new Map(), replace: false, stamps: new Map(),
  el: (s) => document.getElementById(s),
  _e: null,
  get edw() { return this._e || (this._e = document.getElementById("edWrap")); },
  /* Puts the editor back in its place, so removing a window never takes the editor with it. */
  park() { const e = this.edw; if (e.parentNode !== $("#editorPane")) $("#editorPane").insertBefore(e, this.el("mvBar")); },
  start() {
    if (this.on) return;
    if (isNarrow()) { toast(_t("La vista multipla serve uno schermo più largo: usala sul PC o sul tablet.")); return; }
    if (!ed.id) { toast(_t("Apri prima una nota.")); return; }
    flushEditor();
    this.on = true; this.ids = [ed.id]; this.active = ed.id; this.min.clear(); this.pos = {}; this.cols = {}; this.z = [ed.id]; this.stamps.clear();
    $("#editorPane").classList.add("mv");
    this.el("mvBar").hidden = false; this.el("mvArea").hidden = false;
    this.render();
    toast(_t("Vista multipla: tocca altre note nell'elenco per aprirle qui accanto, fino a 5."));
  },
  stop() {
    if (!this.on) return;
    flushEditor();
    const keep = this.active;
    this.on = false;
    $("#editorPane").insertBefore(this.edw, this.el("mvBar"));
    this.wins.forEach((w) => w.remove()); this.wins.clear();
    $("#editorPane").classList.remove("mv");
    ["mvBar", "mvArea", "mvDock"].forEach((x) => (this.el(x).hidden = true));
    this.ids = []; this.min.clear(); this.active = null;
    ed.id = null; openNote(keep || null);
  },
  full() { return this.ids.length >= MV_MAX; },
  open(id) {
    const n = S.items.get(id);
    if (!n || n.kind !== "note") return;
    if (!this.ids.includes(id)) {
      if (this.full()) {
        if (!this.replace || !this.active) { this.limit(); return; }
        flushEditor();
        this.ids[this.ids.indexOf(this.active)] = id;
        toast(_t("Limite di 5 note raggiunto: la nuova nota ha preso il posto di quella attiva."));
      } else this.ids.push(id);
    }
    this.activate(id);
  },
  limit() {
    toast(_t("Puoi vedere al massimo 5 note insieme. Chiudi una finestra (×) per aprirne un'altra."));
    const c = this.el("mvCount"); c.classList.remove("blink"); void c.offsetWidth; c.classList.add("blink");
  },
  activate(id) {
    if (ed.id && ed.id !== id) flushEditor();
    this.active = id; this.min.delete(id);
    this.z = this.z.filter((x) => x !== id).concat(id);
    S.activeId = ed.id = id;
    this.render();
    loadEditor();
    renderList(); renderSidebar();
    setView("editor");
    lsSet("quaderno.last", id);
  },
  close(id, gone) {
    if (id === ed.id) flushEditor();
    if (!gone) discardIfEmpty(id);
    this.ids = this.ids.filter((x) => x !== id); this.min.delete(id); delete this.pos[id]; delete this.cols[id];
    const w = this.wins.get(id);
    if (w) { if (w.contains(this.edw)) $("#editorPane").insertBefore(this.edw, this.el("mvBar")); w.remove(); this.wins.delete(id); }
    if (!this.ids.length) { this.active = null; ed.id = null; this.stop(); return; }
    if (this.active === id) { const next = [...this.z].reverse().find((x) => this.ids.includes(x) && !this.min.has(x)) || this.ids[this.ids.length - 1]; this.active = null; ed.id = null; this.activate(next); }
    else this.render();
  },
  minimize(id) {
    this.min.add(id);
    if (this.active === id) {
      const next = [...this.z].reverse().find((x) => this.ids.includes(x) && !this.min.has(x));
      if (next) { this.activate(next); return; }
      flushEditor();
    }
    this.render();
  },
  setLayout(l) {
    if (l === "min") { flushEditor(); this.ids.forEach((x) => this.min.add(x)); this.render(); return; }
    if (l === "restore") { this.min.clear(); this.render(); return; }
    this.layout = l; this.min.clear(); if (l === "cascade") this.pos = {}; else this.cols = {};
    this.render();
  },
  /* Side by side: the columns; "cols" holds the widths chosen by dragging the border between two notes. */
  tileCols() {
    const shown = this.ids.filter((id) => !this.min.has(id)), known = Object.values(this.cols);
    if (known.length) { const avg = known.reduce((a, b) => a + b, 0) / known.length; shown.forEach((id) => { if (!this.cols[id]) this.cols[id] = avg; }); }
    this.el("mvArea").style.gridTemplateColumns = shown.map((id) => (known.length ? `minmax(${MV_COL}px, ${Math.round(this.cols[id])}fr)` : id === this.active ? "minmax(300px, 1.6fr)" : "minmax(240px, 1fr)")).join(" ") || "1fr";
  },
  /* Drag of a border or a corner (dir: letters of n, s, e, w). */
  resizeFrom(e, w, h) {
    const area = this.el("mvArea"), id = w.dataset.id, dir = h.dataset.edge, sx = e.clientX, sy = e.clientY;
    let move;
    if (this.layout === "tile") {
      const shown = this.ids.filter((x) => !this.min.has(x)), next = shown[shown.indexOf(id) + 1];
      if (!next) return;
      const measure = () => shown.forEach((x) => (this.cols[x] = this.wins.get(x).offsetWidth));
      measure(); this.tileCols(); measure();
      const a = this.cols[id], sum = a + this.cols[next];
      move = (ev) => {
        this.cols[id] = Math.max(MV_COL, Math.min(sum - MV_COL, a + ev.clientX - sx)); this.cols[next] = sum - this.cols[id];
        this.tileCols();
      };
    } else {
      const W = area.clientWidth, H = area.clientHeight, x0 = w.offsetLeft, y0 = w.offsetTop, w0 = w.offsetWidth, h0 = w.offsetHeight;
      const fit = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const p = this.pos[id] = { x: x0, y: y0, w: w0, h: h0 };
      move = (ev) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (dir.includes("e")) p.w = fit(w0 + dx, 280, Math.min(W - 8, Math.max(w0, W - x0)));
        if (dir.includes("w")) { p.w = fit(w0 - dx, 280, Math.min(W - 8, x0 + w0)); p.x = x0 + w0 - p.w; }
        if (dir.includes("s")) p.h = fit(h0 + dy, 200, Math.min(H - 8, Math.max(h0, H - y0)));
        if (dir.includes("n")) { p.h = fit(h0 - dy, 200, Math.min(H - 8, y0 + h0)); p.y = y0 + h0 - p.h; }
        Object.assign(w.style, { left: p.x + "px", top: p.y + "px", width: p.w + "px", height: p.h + "px" });
      };
    }
    try { h.setPointerCapture(e.pointerId); } catch (_) {}
    h.classList.add("drag");
    const end = () => { h.classList.remove("drag"); h.removeEventListener("pointermove", move); ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => h.removeEventListener(t, end)); };
    h.addEventListener("pointermove", move);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => h.addEventListener(t, end));
  },
  preview(w, n) {
    const body = w.querySelector(".mv-body");
    const key = (n.updatedAt || 0) + "|" + (n.paperColor || "") + "|" + (n.paper || "");
    if (this.stamps.get(n.id || w.dataset.id) === key && body.querySelector(".mv-prev")) return;
    this.stamps.set(w.dataset.id, key);
    body.innerHTML = `<div class="mv-prev ed-scroll paperbg"><div class="page"><h1 class="mv-ttl">${esc(n.title || _t("Senza titolo"))}</h1><div class="ed-body">${n.html || ""}</div></div></div>`;
    applyPaper(body.firstChild, n);
    hydrate(body, true);
  },
  /* Builds or updates the windows. */
  render() {
    if (!this.on) return;
    const live = (id) => { const n = S.items.get(id); return n && n.kind === "note" && (!n.trashed || S.filter.type === "trash"); };
    const lost = this.ids.filter((id) => !live(id));
    if (lost.length) { lost.forEach((id) => this.close(id, true)); if (!this.on) return; }
    const area = this.el("mvArea"), dock = this.el("mvDock");
    for (const [id, w] of this.wins) if (!this.ids.includes(id)) { if (w.contains(this.edw)) this.park(); w.remove(); this.wins.delete(id); this.stamps.delete(id); }
    const shown = this.ids.filter((id) => !this.min.has(id));
    this.ids.forEach((id, i) => {
      let w = this.wins.get(id);
      if (!w) {
        w = document.createElement("section");
        w.className = "mv-win"; w.dataset.id = id;
        w.innerHTML = `<header class="mv-head"><span class="mv-t"></span><button type="button" class="mv-b" data-mv="min" title="${_t("Riduci")}" aria-label="${_t("Riduci")}">–</button><button type="button" class="mv-b" data-mv="close" title="${_t("Chiudi questa finestra")}" aria-label="${_t("Chiudi questa finestra")}">×</button></header><div class="mv-body"></div>` + ["n", "s", "e", "w", "ne", "nw", "sw", "se"].map((d) => `<i class="mv-edge" data-edge="${d}"></i>`).join("");
        area.appendChild(w); this.wins.set(id, w);
      }
      const n = S.items.get(id), act = id === this.active;
      w.querySelector(".mv-t").textContent = (n.title || _t("Senza titolo"));
      w.classList.toggle("active", act);
      w.hidden = this.min.has(id); w.classList.toggle("last", id === shown[shown.length - 1]);
      w.style.order = i;
      w.setAttribute("aria-label", n.title || _t("Senza titolo"));
      const body = w.querySelector(".mv-body");
      if (act && !this.min.has(id)) { if (!body.contains(this.edw)) { body.innerHTML = ""; body.appendChild(this.edw); this.stamps.delete(id); } }
      else { if (body.contains(this.edw)) { $("#editorPane").insertBefore(this.edw, this.el("mvBar")); } this.preview(w, { ...n, id }); }
    });
    // layout
    area.classList.toggle("tile", this.layout === "tile"); area.classList.toggle("cascade", this.layout === "cascade");
    if (this.layout === "tile") {
      // side by side: one column per note, full height; the active one a little wider; scrolls sideways if they do not fit
      this.tileCols();
      this.wins.forEach((w) => { w.style.left = w.style.top = w.style.width = w.style.height = w.style.zIndex = ""; });
    } else {
      area.style.gridTemplateColumns = "";
      const W = area.clientWidth || 900, H = area.clientHeight || 600;
      shown.forEach((id, i) => {
        const p = this.pos[id] || (this.pos[id] = { x: 16 + i * 34, y: 12 + i * 34, w: Math.max(320, Math.round(W * 0.6)), h: Math.max(240, Math.round(H * 0.7)) });
        const w = this.wins.get(id);
        Object.assign(w.style, { left: p.x + "px", top: p.y + "px", width: p.w + "px", height: p.h + "px", zIndex: 1 + this.z.indexOf(id) });
      });
    }
    // bar and dock
    const cnt = this.el("mvCount");
    cnt.textContent = `${this.ids.length} ${_t("di")} ${MV_MAX}`;
    cnt.classList.toggle("full", this.full());
    cnt.title = this.full() ? _t("Limite raggiunto: chiudi una finestra per aprire un'altra nota.") : _t("Puoi aprire ancora") + " " + (MV_MAX - this.ids.length);
    this.el("mvBar").querySelectorAll("[data-lay]").forEach((b) => b.classList.toggle("on", b.dataset.lay === this.layout));
    const allMin = this.ids.every((x) => this.min.has(x));
    const mb = this.el("mvBar").querySelector('[data-lay="min"]');
    mb.textContent = allMin ? _t("Ripristina tutte") : _t("Riduci tutte"); mb.dataset.act = allMin ? "restore" : "min";
    const mins = this.ids.filter((x) => this.min.has(x));
    dock.hidden = !mins.length;
    dock.innerHTML = mins.map((id) => { const n = S.items.get(id); return `<button type="button" class="mv-chip" data-open="${esc(id)}" title="${_t("Riapri")}">${ic("i-notes", "ic sm")}<span>${esc((n && n.title) || _t("Senza titolo"))}</span></button>`; }).join("");
    area.classList.toggle("empty", !shown.length);
  },
};


function openNote(id) {
  if (MV.on) { if (id) MV.open(id); return; }
  if (ed.id && ed.id !== id) { flushEditor(); discardIfEmpty(ed.id); }
  S.activeId = id; ed.id = id;
  loadEditor();
  renderList(); renderSidebar();
  setView(id ? "editor" : "list");
  if (id) lsSet("quaderno.last", id);
}

function discardIfEmpty(id) {
  const n = S.items.get(id);
  if (!n || n.kind !== "note" || n.trashed || n.isTemplate) return;
  const p = parsed(id, n.html);
  if (!(n.title || "").trim() && !p.text && !p.atts.length && !(n.tags || []).length && !tasks().some((t) => t.noteId === id) && !events().some((e) => e.noteId === id)) Store.remove(id);
}

function loadEditor() {
  const n = ed.id && S.items.get(ed.id);
  $("#edEmpty").hidden = !!n; $("#edWrap").hidden = !n;
  if (!n) { ed.id = null; S.activeId = null; return; }
  edTitle.value = n.title || "";
  edBody.innerHTML = n.html || "";
  hydrate(edBody, false); refreshToc();
  ed.stamp = n.updatedAt || 0; ed.dirty = false;
  $("#edScroll").scrollTop = 0;
  renderEditorMeta();
}

function renderEditorMeta() {
  const n = ed.id && S.items.get(ed.id);
  if (!n) { $("#edEmpty").hidden = false; $("#edWrap").hidden = true; return; }
  const locked = S.readOnly || !!n.trashed;
  const sel = $("#edNotebook");
  const nbOpts = notebooks().map((nb) => `<option value="nb:${esc(nb.id)}">${esc(nb.name || _t("Senza nome"))}</option>`).join("");
  const spOpts = sharedOn() ? spaces().map((s) => `<option value="sp:${esc(s.id)}">${esc(s.name || _t("Senza nome"))}</option>`).join("") : "";
  sel.innerHTML = (spOpts ? `<optgroup label="Taccuini">${nbOpts}</optgroup><optgroup label="Spazi condivisi">${spOpts}</optgroup>` : nbOpts) + (hasContainer(n) ? "" : `<option value="">${_t("Nessun taccuino")}</option>`);
  sel.value = hasContainer(n) ? (n.spaceId ? "sp:" + n.spaceId : "nb:" + n.notebookId) : "";
  sel.disabled = locked;
  const star = $("#btnStar");
  star.classList.toggle("is-on", !!n.pinned);
  star.setAttribute("aria-pressed", n.pinned ? "true" : "false");
  star.title = n.pinned ? _t("Togli dalle scorciatoie") : _t("Aggiungi alle scorciatoie");
  star.setAttribute("aria-label", star.title);
  star.disabled = locked;
  const hb = $("#btnHome");
  hb.classList.toggle("is-on", !!n.home);
  hb.setAttribute("aria-pressed", n.home ? "true" : "false");
  hb.title = n.home ? _t("In evidenza nella Home: tocca per togliere") : _t("Metti in evidenza nella Home");
  hb.setAttribute("aria-label", hb.title);
  hb.disabled = locked;
  paintPostitBtn();
  const mvb = $("#btnMulti");
  mvb.hidden = isNarrow(); mvb.classList.toggle("is-on", MV.on); mvb.setAttribute("aria-pressed", MV.on ? "true" : "false");
  mvb.title = MV.on ? _t("Esci dalla vista multipla") : _t("Vista multipla: più note insieme, fino a 5");
  $("#btnTrash").hidden = !!n.trashed; $("#btnTrash").disabled = S.readOnly;
  $("#trashBanner").hidden = !n.trashed;
  $("#btnRestore").disabled = S.readOnly; $("#btnPurge").disabled = S.readOnly;
  edTitle.readOnly = locked;
  edBody.contentEditable = locked ? "false" : "true";
  $("#toolbar").setAttribute("aria-disabled", locked ? "true" : "false");
  applyPaper($("#edScroll"), n);
  $("#btnPaper").disabled = locked;
  $("#tagInput").hidden = locked;
  $("#tagChips").innerHTML = (n.tags || []).map((t, i) => `<span class="tag-chip">${esc(t)}${locked ? "" : `<button type="button" data-rmtag="${i}" aria-label="${_t("Rimuovi tag")} ${esc(t)}">×</button>`}</span>`).join("");
  const lt = tasks().filter((t) => t.noteId === ed.id).sort(byDue), le = events().filter((e) => e.noteId === ed.id).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  const bell = $("#btnBell"), hasRem = !!(n.reminder && !n.reminderDone);
  bell.classList.toggle("is-on", hasRem); bell.disabled = locked;
  bell.title = hasRem ? _t("Promemoria: ") + fWhen.format(new Date(n.reminder)) : _t("Imposta un promemoria");
  bell.setAttribute("aria-label", bell.title);
  const remChip = n.reminder ? `<span class="lk rem${hasRem && n.reminder < Date.now() ? " late" : ""}${n.reminderDone ? " done" : ""}">${ic("i-bell", "ic sm")}<button class="t" type="button" data-rem="${esc(ed.id)}" title="${_t("Modifica promemoria")}">${esc(remText(n))}</button>${locked ? "" : `<button class="x" type="button" data-rem-done="${esc(ed.id)}">${n.reminderDone ? _t("Riattiva") : _t("Fatto")}</button>`}</span>` : "";
  const refs = liveNotes().filter((x) => x.id !== ed.id && parsed(x.id, x.html).links.includes(ed.id)).sort(byUpdated);
  $("#edBack").innerHTML = refs.length ? `<span>${ic("i-notelink", "ic sm")} ${_t("Collegata da:")}</span>` + refs.map((x) => `<span class="lk"><button class="t" type="button" data-note="${esc(x.id)}">${esc(x.title || _t("Senza titolo"))}</button></span>`).join("") : "";
  // the linked tasks are part of the note: whole rows with tick, title, due date and sub-tasks, not a link
  const open = lt.filter((t) => !t.done).length;
  const taskBox = lt.length ? `<section class="note-tasks" aria-label="${_t("Attività di questa nota")}"><header>${ic("i-task", "ic sm")}<b>${_t("Attività")}</b><span>${open ? open + " " + _t("da fare") : _t("tutte fatte")}</span></header>${lt.map((t) => taskRow(t, true, true)).join("")}</section>` : "";
  $("#edLinks").innerHTML = taskBox + remChip
    + le.map((e) => `<span class="lk">${ic("i-cal", "ic sm")}<button class="t" type="button" data-ev="${esc(e.id)}" title="${_t("Modifica evento")}">${esc(dueLabel(e.date))}${e.time ? " " + esc(e.time) : ""} · ${esc(e.title || _t("Evento"))}</button></span>`).join("");
  updateFoot(n);
}

function updateFoot(n) {
  const text = (edBody.innerText || "").trim();
  const words = text ? text.split(/\s+/).length : 0;
  const bits = [`<span>${words} ${words === 1 ? _t("parola") : _t("parole")}</span>`, `<span>${_t("Creata")} ${esc(relDate(n.createdAt))}</span>`, `<span>${_t("Modificata")} ${esc(relDate(n.updatedAt))}</span>`];
  if (n._shared && n.createdBy) bits.push(`<span>${_t("Scritta da")} ${esc(personName(n.createdBy))}</span>`);
  if (n.isTemplate) bits.push(`<span class="badge">${_t("Modello")}</span>`);
  $("#edFoot").innerHTML = bits.join("");
}

function syncEditorFromRemote() {
  const n = ed.id && S.items.get(ed.id);
  if (!n) { if (ed.id) { ed.id = null; S.activeId = null; loadEditor(); } return; }
  const focused = edBody.contains(document.activeElement) || document.activeElement === edTitle;
  if (!ed.dirty && !focused && (n.updatedAt || 0) > ed.stamp) loadEditor();
  else renderEditorMeta();
}

function scheduleSave() {
  if (!ed.id || S.readOnly) return;
  ed.dirty = true; updateSync();
  clearTimeout(ed.timer);
  ed.timer = setTimeout(flushEditor, 650);
}

function cleanBodyHtml() {
  // blob: addresses of OneDrive images are only for this page: never store them in the note.
  let h = edBody.innerHTML;
  if (h.includes("data-od")) { const c = edBody.cloneNode(true); c.querySelectorAll("img[data-od]").forEach((i) => i.removeAttribute("src")); h = c.innerHTML; }
  return /^(\s|<br\s*\/?>|<p>(\s|<br\s*\/?>)*<\/p>)*$/i.test(h) ? "" : h;
}

function flushEditor() {
  clearTimeout(ed.timer);
  if (!ed.dirty || !ed.id) return;
  const n = S.items.get(ed.id);
  ed.dirty = false;
  if (!n) return;
  const next = { ...n, tags: [...(n.tags || [])], title: edTitle.value.trim(), html: cleanBodyHtml(), updatedAt: Date.now() };
  if (next.spaceId) next.updatedBy = S.me;
  if (JSON.stringify(next).length > MAX_DOC) { toast(_t("Questa nota è troppo lunga per essere salvata. Dividila in più note.")); ed.dirty = true; updateSync(); return; }
  ed.stamp = next.updatedAt;
  Store.put(ed.id, next);
  renderList(); renderSidebar(); updateFoot(next); updateSync();
}

function patchNote(id, patch, touch) {
  if (id === ed.id) flushEditor();
  const n = S.items.get(id);
  if (!n) return;
  const next = { ...n, tags: [...(n.tags || [])], ...patch };
  if (touch) next.updatedAt = Date.now();
  if (id === ed.id && touch) ed.stamp = next.updatedAt;
  Store.put(id, next);
  renderAll();
}

function moveNote(id, val) {
  if (!val) return;
  if (id === ed.id) flushEditor();
  const cur = S.items.get(id);
  if (!cur) return;
  const next = { ...cur, tags: [...(cur.tags || [])] };
  if (val.startsWith("sp:")) { next.spaceId = val.slice(3); delete next.notebookId; if (!next.createdBy) next.createdBy = S.me; }
  else { next.notebookId = val.slice(3); delete next.spaceId; }
  Store.put(id, next);
  renderAll();
  toast(_t("Nota spostata in “") + containerName(next) + "”");
}

function newNote(extra = {}) {
  if (S.readOnly) return null;
  flushEditor();
  if (!LIST_TYPES.has(S.filter.type) || S.filter.type === "trash" || S.filter.type === "shared") S.filter = { type: "all" };
  const f = S.filter, now = Date.now(), id = newId("n");
  const data = { kind: "note", title: "", html: "", ...containerForNew(), tags: f.type === "tag" ? [f.tag] : [], pinned: f.type === "starred", trashed: false, isTemplate: f.type === "templates", createdAt: now, updatedAt: now, ...extra };
  if (data.isTemplate && f.type !== "templates") S.filter = { type: "templates" };
  if (!data.isTemplate && f.type === "templates") S.filter = { type: "all" };
  Store.put(id, data);
  S.query = ""; $("#search").value = "";
  closeDrawer();
  showView();
  MV.replace = true; openNote(id); MV.replace = false;
  if (!data.title) edTitle.focus(); else { edBody.focus(); restoreRange(null); }
  return id;
}

function duplicateNote() {
  const n = S.items.get(ed.id);
  if (!n || S.readOnly) return;
  flushEditor();
  const src = S.items.get(ed.id), now = Date.now(), id = newId("n");
  const copy = { ...src, title: (src.title || _t("Senza titolo")) + " (copia)", tags: [...(src.tags || [])], pinned: false, home: null, reminder: null, reminderDone: false, createdAt: now, updatedAt: now };
  if (copy.spaceId) copy.createdBy = S.me;
  Store.put(id, copy);
  showView(); MV.replace = true; openNote(id); MV.replace = false;
  toast(_t("Nota duplicata"));
}

/* ---------- templates ---------- */
const BUILTIN_TPL = [
  { title: _t("Verbale di riunione"), html: _t("<h2>Partecipanti</h2><ul><li><br></li></ul><h2>Ordine del giorno</h2><ol><li><br></li></ol><h2>Decisioni</h2><p><br></p><h2>Prossimi passi</h2><ul data-type=\"checklist\"><li data-checked=\"false\"><br></li></ul>"), noteTitle: () => _t("Riunione del ") + fFull.format(new Date()) },
  { title: _t("Diario"), html: _t("<h2>Come mi sento</h2><p><br></p><h2>Cosa è successo oggi</h2><p><br></p><h2>Per cosa sono grato</h2><ul><li><br></li></ul>"), noteTitle: () => cap(fLong.format(new Date())) },
  { title: _t("Lista di cose da fare"), html: "<ul data-type=\"checklist\"><li data-checked=\"false\"><br></li></ul>", noteTitle: () => _t("Da fare") },
  { title: _t("Piano di progetto"), html: "<h2>Obiettivo</h2><p><br></p><h2>Tappe</h2><ol><li><br></li></ol><h2>Rischi</h2><ul><li><br></li></ul><h2>Risorse</h2><p><br></p>", noteTitle: () => "" },
  { title: _t("Ricetta"), html: _t("<h2>Ingredienti</h2><ul data-type=\"checklist\"><li data-checked=\"false\"><br></li></ul><h2>Preparazione</h2><ol><li><br></li></ol><h2>Note</h2><p><br></p>"), noteTitle: () => "" },
  { title: _t("Resoconto settimanale"), html: _t("<h2>Fatto questa settimana</h2><ul><li><br></li></ul><h2>Ostacoli</h2><ul><li><br></li></ul><h2>Piano per la prossima</h2><ul data-type=\"checklist\"><li data-checked=\"false\"><br></li></ul>"), noteTitle: () => _t("Settimana del ") + fFull.format(new Date()) },
  { title: "WALLET", wallet: true, html: _t("<p>Le tue password, un sito per riga, come in un gestore delle password. Ogni password è <b>cifrata</b> con la parola chiave del Wallet: toccala per vederla, copiarla o cambiarla. Per aggiungerne una, tocca una casella vuota della colonna <b>Password</b>; per una riga nuova premi Tab nell'ultima cella.</p><table><tbody><tr><th>Sito</th><th>Nome utente</th><th>Password</th><th>Note</th></tr><tr><td><br></td><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>"), noteTitle: () => "WALLET" },
  { title: "WIFI", html: _t("<p>Le tue reti Wi-Fi, una per riga. Tocca la casella <b>Password</b> per aggiungere la password, che viene <b>cifrata</b> con la parola chiave del Wallet. Tocca la casella <b>Tipo</b> per scegliere la protezione della rete. Per una riga nuova premi Tab nell'ultima cella.</p><table><tbody><tr><th>Nome della rete (SSID)</th><th>Password</th><th>Tipo</th><th>Note</th></tr><tr><td><br></td><td><br></td><td>WPA2</td><td><br></td></tr><tr><td><br></td><td><br></td><td>WPA2</td><td><br></td></tr><tr><td><br></td><td><br></td><td>WPA2</td><td><br></td></tr></tbody></table><p><br></p>"), noteTitle: () => "WIFI" },
  { title: "CREDIT CARD", html: _t("<p>Una carta di credito o di debito. Tocca le caselle <b>Numero della carta</b>, <b>CVV</b> e <b>PIN</b> per riempirle: vengono <b>cifrate</b> con la parola chiave del Wallet. Le altre si scrivono normalmente e non sono cifrate. Per un'altra carta crea una nuova nota.</p><table><tbody><tr><th>Numero della carta</th><td><br></td></tr><tr><th>CVV</th><td><br></td></tr><tr><th>PIN</th><td><br></td></tr><tr><th>Titolare</th><td><br></td></tr><tr><th>Scadenza</th><td><br></td></tr><tr><th>Note</th><td><br></td></tr></tbody></table><p><br></p>"), noteTitle: () => "CREDIT CARD" },
  { title: "CRYPTO WALLET", html: _t("<p>Un portafoglio di criptovalute. Tocca le caselle <b>Chiave privata</b> e <b>Seed</b> per riempirle: vengono <b>cifrate</b> con la parola chiave del Wallet. Le altre si scrivono normalmente e non sono cifrate.</p><table><tbody><tr><th>Token</th><td><br></td></tr><tr><th>Chiave pubblica</th><td><br></td></tr><tr><th>Chiave privata</th><td><br></td></tr><tr><th>Seed</th><td><br></td></tr><tr><th>Note</th><td><br></td></tr></tbody></table><p><br></p>"), noteTitle: () => "CRYPTO WALLET" },
  { title: "SOCIAL", html: _t("<p>I tuoi profili social, uno per riga. Tocca la casella <b>Password</b> per aggiungere la password, che viene <b>cifrata</b> con la parola chiave del Wallet. Per una riga nuova premi Tab nell'ultima cella.</p><table><tbody><tr><th>Social</th><th>Nome utente</th><th>Email o telefono</th><th>Password</th><th>Note</th></tr><tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>"), noteTitle: () => "SOCIAL" },
  { title: "BANK", html: _t("<p>Un conto in banca. Tocca la casella <b>Password</b> per riempirla: viene <b>cifrata</b> con la parola chiave del Wallet. Le altre si scrivono normalmente e non sono cifrate. Per un'altra banca crea una nuova nota.</p><h3>Accesso online</h3><table><tbody><tr><th>Banca</th><td><br></td></tr><tr><th>Sito web</th><td><br></td></tr><tr><th>Nome utente</th><td><br></td></tr><tr><th>Password</th><td><br></td></tr></tbody></table><h3>Conto</h3><table><tbody><tr><th>Intestatario</th><td><br></td></tr><tr><th>BIC</th><td><br></td></tr><tr><th>IBAN</th><td><br></td></tr><tr><th>Note</th><td><br></td></tr></tbody></table><p><br></p>"), noteTitle: () => "BANK" },
];
async function newFromTemplate(preset) {
  if (S.readOnly) return;
  const mine = notes().filter((n) => n.isTemplate && !n.trashed).sort((a, b) => (a.title || "").localeCompare(b.title || "", "it"));
  let v = preset;
  if (!v) {
    const r = await dialog({
      title: _t("Nuova nota da modello"),
      fields: [{ name: "tpl", label: _t("Modello"), type: "select", value: mine[0] ? "u:" + mine[0].id : "b:0",
        options: [...(mine.length ? [{ group: _t("I miei modelli"), options: mine.map((n) => ({ value: "u:" + n.id, label: n.title || _t("Senza titolo") })) }] : []),
          { group: _t("Modelli pronti"), options: BUILTIN_TPL.map((t, i) => ({ value: "b:" + i, label: t.title })) }] }],
      ok: _t("Crea nota"),
    });
    if (!r) return;
    v = r.values.tpl;
  }
  let title = "", html = "", tags = [], look = {};
  if (v.startsWith("u:")) { const t = S.items.get(v.slice(2)); if (!t) return; title = t.title || ""; html = t.html || ""; tags = [...(t.tags || [])]; look = { paper: paperStyle(t), paperColor: paperColor(t) }; }
  else { const t = BUILTIN_TPL[+v.slice(2)]; if (!t) return; title = t.noteTitle(); html = t.html; }
  if (S.filter.type === "templates") S.filter = { type: "all" };
  newNote({ title, html, ...(tags.length ? { tags } : {}), ...look, isTemplate: false });
}

/* ---------- tasks & events ---------- */
const byDue = (a, b) => ((a.due || "9999") < (b.due || "9999") ? -1 : (a.due || "9999") > (b.due || "9999") ? 1 : (a.createdAt || 0) - (b.createdAt || 0));
function noteOptions() {
  return [{ value: "", label: _t("Nessuna") }, ...liveNotes().sort((a, b) => (a.title || "").localeCompare(b.title || "", "it")).slice(0, 400).map((n) => ({ value: n.id, label: (n.title || _t("Senza titolo")).slice(0, 70) }))];
}
function addTask({ title, due = "", noteId = "" }) {
  if (S.readOnly || !title) return;
  const now = Date.now();
  Store.put(newId("t"), { kind: "task", title: title.slice(0, 300), due, noteId, done: false, createdAt: now, updatedAt: now });
  renderAll();
}
function toggleTask(id) {
  const t = S.items.get(id);
  if (!t || S.readOnly) return;
  const done = !t.done, subs = subsOf(t);
  // Completing a task completes its sub-tasks too; reopening it leaves them as they are.
  Store.put(id, { ...t, done, doneAt: done ? Date.now() : null, ...(done && subs.length ? { subs: subs.map((s) => ({ ...s, done: true })) } : {}), updatedAt: Date.now() });
  renderAll(true);
}
/* ---------- sub-tasks: they live inside their task, t.subs = [{ id, title, done }] ---------- */
const SUB_MAX = 50;
const subsOf = (t) => (t && Array.isArray(t.subs) ? t.subs.filter((s) => s && s.id) : []);
const subCount = (t) => { const s = subsOf(t); return s.length ? s.filter((x) => x.done).length + "/" + s.length : ""; };
function putSubs(id, subs, fromSub) {
  const t = S.items.get(id);
  if (!t || S.readOnly) return false;
  let done = !!t.done, msg = "";
  if (fromSub && subs.length && subs.every((s) => s.done) && !done) { done = true; msg = _t("Tutte le sottoattività sono fatte: attività completata"); }
  else if (done && subs.some((s) => !s.done)) done = false;
  Store.put(id, { ...t, subs, done, doneAt: done ? t.doneAt || Date.now() : null, updatedAt: Date.now() });
  renderAll(true);
  if (msg) toast(msg);
  return !!msg;
}
function toggleSub(id, sid) {
  const t = S.items.get(id);
  if (!t) return;
  putSubs(id, subsOf(t).map((s) => (s.id === sid ? { ...s, done: !s.done } : s)), true);
}
async function addSub(id) {
  const t = S.items.get(id);
  if (!t || S.readOnly) return;
  if (subsOf(t).length >= SUB_MAX) { toast(_t("Un'attività può avere al massimo ") + SUB_MAX + _t(" sottoattività.")); return; }
  const title = await ask({ title: _t("Nuova sottoattività"), text: _t("Fa parte di: ") + (t.title || _t("Senza titolo")), input: "", ok: _t("Aggiungi") });
  if (!title || !title.trim()) return;
  const cur = S.items.get(id) || t;
  putSubs(id, [...subsOf(cur), { id: newId("s"), title: title.trim().slice(0, 300), done: false }]);
  toast(_t("Sottoattività aggiunta"));
}
async function editSub(id, sid) {
  const t = S.items.get(id), s = subsOf(t).find((x) => x.id === sid);
  if (!t || !s) return;
  if (S.readOnly) { toast(_t("Sola lettura: non puoi modificare le attività.")); return; }
  const r = await dialog({ title: _t("Sottoattività"), text: _t("Fa parte di: ") + (t.title || _t("Senza titolo")), fields: [{ name: "title", label: _t("Titolo"), value: s.title }, { name: "done", label: _t("Fatta"), type: "checkbox", value: !!s.done }], ok: _t("Salva"), extra: [{ label: _t("Elimina"), value: "del", danger: true }] });
  if (!r) return;
  const cur = subsOf(S.items.get(id));
  if (r.action === "del") { if (!putSubs(id, cur.filter((x) => x.id !== sid), true)) toast(_t("Sottoattività eliminata")); return; }
  putSubs(id, cur.map((x) => (x.id === sid ? { ...x, title: r.values.title.trim().slice(0, 300) || x.title, done: r.values.done } : x)), r.values.done !== !!s.done);
}
async function newTaskDialog(noteId = "", due = "") {
  if (S.readOnly) return;
  const r = await dialog({ title: _t("Nuova attività"), fields: [{ name: "title", label: _t("Cosa devi fare?"), value: "" }, { name: "due", label: _t("Scadenza"), type: "date", value: due }, { name: "noteId", label: _t("Nota collegata"), type: "select", value: noteId, options: noteOptions() }], ok: _t("Aggiungi") });
  if (!r) return;
  const title = r.values.title.trim();
  if (!title) { toast(_t("Scrivi il titolo dell'attività.")); return; }
  addTask({ title, due: r.values.due, noteId: r.values.noteId });
  toast(_t("Attività aggiunta"));
}
/* Links tasks that already exist to a note. A task has one linked note: one linked elsewhere moves here. */
async function importTasks(noteId) {
  const n = S.items.get(noteId);
  if (!n || S.readOnly || n.trashed) return;
  const list = tasks().filter((t) => !t.done && t.noteId !== noteId).sort(byDue).slice(0, 200);
  if (!list.length) { toast(_t("Non ci sono attività da fare da importare.")); return; }
  const r = await dialog({
    title: _t("Importa attività esistente"),
    text: _t("Scegli le attività da collegare a questa nota. Un'attività già collegata a un'altra nota passa a questa."),
    fields: list.map((t, i) => {
      const o = t.noteId && S.items.get(t.noteId);
      return { name: "t" + i, type: "checkbox", value: false, label: (t.title || _t("Senza titolo")) + (t.due ? " · " + dueLabel(t.due) : "") + (o && o.kind === "note" ? " · " + _t("ora in") + " “" + (o.title || _t("Senza titolo")) + "”" : "") };
    }),
    ok: _t("Importa"),
  });
  if (!r) return;
  const sel = list.filter((t, i) => r.values["t" + i] && S.items.get(t.id));
  if (!sel.length) { toast(_t("Nessuna attività scelta.")); return; }
  sel.forEach((t) => Store.put(t.id, { ...S.items.get(t.id), noteId, updatedAt: Date.now() }));
  renderAll(true);
  toast(sel.length === 1 ? _t("1 attività importata nella nota") : sel.length + _t(" attività importate nella nota"));
}
async function editTask(id) {
  const t = S.items.get(id);
  if (!t) return;
  if (S.readOnly) { toast(_t("Sola lettura: non puoi modificare le attività.")); return; }
  const subs = subsOf(t);
  const subFields = subs.map((s) => ({ name: "s_" + s.id, label: _t("Sottoattività: ") + s.title, type: "checkbox", value: !!s.done }));
  const r = await dialog({ title: _t("Attività"), fields: [{ name: "title", label: _t("Titolo"), value: t.title }, { name: "due", label: _t("Scadenza"), type: "date", value: t.due || "" }, { name: "noteId", label: _t("Nota collegata"), type: "select", value: S.items.get(t.noteId) ? t.noteId : "", options: noteOptions() }, { name: "done", label: _t("Completata"), type: "checkbox", value: !!t.done }, ...subFields], ok: _t("Salva"), extra: [{ label: _t("Aggiungi sottoattività…"), value: "sub" }, { label: _t("Elimina"), value: "del", danger: true }] });
  if (!r) return;
  if (r.action === "del") { Store.remove(id); renderAll(true); toast(subs.length ? _t("Attività eliminata, con le sue sottoattività") : _t("Attività eliminata")); return; }
  const v = r.values;
  let newSubs = subs.map((s) => ({ ...s, done: !!v["s_" + s.id] }));
  if (v.done && !t.done) newSubs = newSubs.map((s) => ({ ...s, done: true }));
  Store.put(id, { ...t, title: v.title.trim() || t.title, due: v.due, noteId: v.noteId, done: v.done, doneAt: v.done ? t.doneAt || Date.now() : null, ...(subs.length ? { subs: newSubs } : {}), updatedAt: Date.now() });
  renderAll(true);
  if (r.action === "sub") addSub(id);
}
/* ---------- Microsoft To Do: two-way sync of the tasks ----------
   prefs.todo = { on, lists: [To Do list ids], target: list for new Quaderno tasks, names: {id: name} }.
   A synced task carries t.todo = { l: list, id: To Do task, m: its lastModifiedDateTime, s: snapshot of the task
   as last synced }. Comparing m and the snapshot tells which side changed; if both did, the newer change wins.
   Sub-tasks are the To Do "steps" (checklist items): each sub keeps the step id in rid.
   A task brought from To Do gets an id made from the To Do id, so two devices syncing at once make the same task.
   Deleting a synced task in Quaderno leaves a note in prefs.todoGone, so the next sync deletes it in To Do too. */
const TODO = {
  busy: false, last: 0, err: "", errMsg: "", timer: 0, applying: false,
  get cfg() { return P().todo || {}; },
  get on() { return !!this.cfg.on && Cloud.Auth.configured && Cloud.TodoAuth.connected && !S.readOnly; },
  soon(ms = 4000) { if (!this.on) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(), ms); },
  snap: (t) => JSON.stringify([t.title || "", !!t.done, t.due || "", subsOf(t).map((x) => [x.title || "", !!x.done])]),
  localId: (rid) => { let h = 2166136261; for (const ch of String(rid)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } let h2 = 5381; for (const ch of String(rid)) h2 = ((h2 * 33) ^ ch.charCodeAt(0)) >>> 0; return "ttd" + h.toString(36) + h2.toString(36); },
  dueIn(d) {
    if (!d || !d.dateTime) return "";
    const z = String(d.timeZone || "UTC");
    if (/^(utc|gmt|etc\/utc)$/i.test(z)) { const x = new Date(d.dateTime.replace(/\.\d+$/, "") + "Z"); return isNaN(x) ? "" : ymd(x); }
    return d.dateTime.slice(0, 10);
  },
  dueOut: (due) => (due ? { dateTime: due + "T12:00:00", timeZone: "UTC" } : null),
  /* The To Do task as Quaderno fields (sub ids kept when the step is already known). */
  fromRemote(r, old) {
    const prev = new Map(subsOf(old).filter((x) => x.rid).map((x) => [x.rid, x]));
    const subs = (r.checklistItems || []).map((ci) => ({ id: (prev.get(ci.id) || {}).id || newId("s"), rid: ci.id, title: (ci.displayName || "").slice(0, 300), done: !!ci.isChecked }));
    const done = r.status === "completed";
    return { title: (r.title || "").slice(0, 300) || _t("Senza titolo"), done, doneAt: done ? (old && old.doneAt) || Date.parse(r.completedDateTime && r.completedDateTime.dateTime ? r.completedDateTime.dateTime + "Z" : "") || Date.now() : null, due: this.dueIn(r.dueDateTime), subs };
  },
  /* Sends a Quaderno task to To Do (new when id is empty) with its steps; returns the To Do task as it is now.
     If To Do stops answering half way, partial is true: the link is kept (so the task is never created twice)
     and the next sync sends the rest. */
  async push(t, list, id, rem) {
    const body = { title: t.title || _t("Senza titolo"), status: t.done ? "completed" : "notStarted", dueDateTime: this.dueOut(t.due) };
    let cur = rem;
    if (!id) { if (!body.dueDateTime) delete body.dueDateTime; cur = await Cloud.Todo.create(list, body); id = cur.id; rem = null; }
    const subs = subsOf(t).map((x) => ({ ...x }));
    try {
      if (rem) cur = (await Cloud.Todo.update(list, id, body)) || cur;
      const have = new Map(((rem && rem.checklistItems) || []).map((ci) => [ci.id, ci]));
      for (const x of subs) {
        const ci = x.rid && have.get(x.rid);
        if (ci) { have.delete(x.rid); if ((ci.displayName || "") !== x.title || !!ci.isChecked !== !!x.done) await Cloud.Todo.updStep(list, id, x.rid, { displayName: x.title, isChecked: !!x.done }); }
        else { delete x.rid; x.rid = (await Cloud.Todo.addStep(list, id, { displayName: x.title, isChecked: !!x.done })).id; }
      }
      for (const rid of have.keys()) { try { await Cloud.Todo.delStep(list, id, rid); } catch (e) { if (e.code !== "not_found") throw e; } }
      return { r: await Cloud.Todo.task(list, id), subs, partial: false };
    } catch (e) {
      if (e && e.code === "reauth") throw e;
      return { r: { ...(cur || {}), id }, subs, partial: true, error: e };
    }
  },
  /* The link to store after a push: a partial push is marked dirty, so Quaderno's version is sent again next time. */
  link(list, p, next) { return { l: list, id: p.r.id, m: p.r.lastModifiedDateTime || "", s: this.snap(next), ...(p.partial ? { dirty: true } : {}) }; },
  put(id, data) { this.applying = true; try { Store.put(id, data); } finally { this.applying = false; } },
  drop(id) { this.applying = true; try { Store.remove(id); } finally { this.applying = false; } },
  async sync(manual) {
    if (!this.on || this.busy || !S.ready) return;
    if (!navigator.onLine) { if (manual) toast(_t("Sei offline: To Do si sincronizza quando torni in linea.")); return; }
    this.busy = true; this.err = ""; this.errMsg = "";
    let changed = 0;
    try {
      const cfg = this.cfg, lists = (cfg.lists || []).slice(), target = lists.includes(cfg.target) ? cfg.target : lists[0];
      if (!lists.length) return;
      // 1. tasks deleted in Quaderno
      const gone = P().todoGone || [];
      for (const g of gone) { try { await Cloud.Todo.remove(g.l, g.id); } catch (e) { if (e.code !== "not_found") throw e; } }
      if (gone.length) setPrefs({ todoGone: [] });
      // 2. what is in To Do now
      const remote = new Map(), okLists = [];
      for (const l of lists) {
        try { for (const r of await Cloud.Todo.tasks(l)) remote.set(r.id, { l, r }); okLists.push(l); }
        catch (e) { if (e.code !== "not_found") throw e; }   // a list deleted in To Do
      }
      if (okLists.length !== lists.length) setPrefs({ todo: { ...cfg, lists: okLists, target: okLists.includes(cfg.target) ? cfg.target : okLists[0] } });
      // 3. tasks already linked
      const seen = new Set();
      for (const t0 of tasks().filter((x) => x.todo && x.todo.id)) {
        const t = S.items.get(t0.id) ? { ...S.items.get(t0.id), id: t0.id } : t0;
        if (!okLists.includes(t.todo.l)) { this.drop(t.id); changed++; continue; }
        seen.add(t.todo.id);
        const rem = remote.get(t.todo.id), localChanged = !!t.todo.dirty || this.snap(t) !== t.todo.s;
        if (!rem) {
          if (!localChanged) { this.drop(t.id); changed++; continue; }
          const p = await this.push(t, t.todo.l, "", null);
          const next = { ...t, subs: p.subs }; delete next.id;
          next.todo = this.link(t.todo.l, p, next);
          this.put(t.id, next); changed++;
          if (p.partial) throw p.error;
          continue;
        }
        const remoteChanged = rem.r.lastModifiedDateTime !== t.todo.m;
        if (remoteChanged && !t.todo.dirty && (!localChanged || Date.parse(rem.r.lastModifiedDateTime) >= (t.updatedAt || 0))) {
          const f = this.fromRemote(rem.r, t), next = { ...t, ...f, updatedAt: Date.now() };
          next.todo = { l: rem.l, id: rem.r.id, m: rem.r.lastModifiedDateTime, s: this.snap(next) };
          delete next.id; this.put(t.id, next); changed++;
        } else if (localChanged) {
          const p = await this.push(t, rem.l, rem.r.id, rem.r);
          const next = { ...t, subs: p.subs }; delete next.id;
          next.todo = this.link(rem.l, p, next);
          this.put(t.id, next); changed++;
          if (p.partial) throw p.error;
        }
      }
      // 4. new in To Do
      for (const [rid, { l, r }] of remote) {
        if (seen.has(rid)) continue;
        const id = this.localId(rid), old = S.items.get(id);
        const f = this.fromRemote(r, old), now = Date.now();
        const next = { kind: "task", noteId: "", createdAt: Date.parse(r.createdDateTime || "") || now, ...(old || {}), ...f, updatedAt: now };
        next.todo = { l, id: rid, m: r.lastModifiedDateTime, s: this.snap(next) };
        this.put(id, next); changed++;
      }
      // 5. new in Quaderno (open tasks only)
      if (target) for (const t0 of tasks().filter((x) => !x.todo && !x.done)) {
        const t = { ...S.items.get(t0.id), id: t0.id };
        const p = await this.push(t, target, "", null);
        const next = { ...t, subs: p.subs }; delete next.id;
        next.todo = this.link(target, p, next);
        this.put(t0.id, next); changed++;
        if (p.partial) throw p.error;
      }
      this.last = Date.now();
      if (manual) toast(_t("To Do sincronizzato") + (changed ? `: ${changed === 1 ? _t("1 attività aggiornata") : changed + _t(" attività aggiornate")}` : _t(": già tutto uguale")));
    } catch (e) {
      this.err = (e && e.code) || "todo_error";
      this.errMsg = todoErr(e, true);
      if (manual || this.err === "todo_consent") toast(todoErr(e));
    } finally {
      this.busy = false;
      if (changed || manual) renderAll(true); else if (S.filter.type === "tasks") renderPage();
    }
  },
};
/* The error in plain words; detail: also Microsoft's own code and message (shown in the To Do menu). */
function todoErr(e, detail) {
  const c = e && e.code;
  let t;
  if (c === "offline") t = _t("Sei offline: To Do si sincronizza quando torni in linea.");
  else if (c === "todo_consent") t = _t("Microsoft non dà a Quaderno il permesso per To Do.");
  else if (c === "reauth") t = _t("Serve di nuovo l'accesso a Microsoft: tocca lo stato del salvataggio in basso a sinistra.");
  else t = _t("To Do ha rifiutato la richiesta") + (e && e.status ? " (errore " + e.status + ")" : "") + ".";
  if (!detail) return t + (c === "todo_consent" ? _t(" Apri menu del tuo nome › Microsoft To Do… per i dettagli.") : "");
  const bits = [e && e.gcode, e && e.gmsg, e && e.url].filter(Boolean);
  return t + (bits.length ? _t("\n\nRisposta di Microsoft: ") + bits.join(" · ") : "") + _t("\n\nOra: ") + fWhen.format(new Date());
}
async function todoConnect() {
  if (!Cloud.Auth.configured) { toast(_t("Per sincronizzare con Microsoft To Do serve il codice dell'app Microsoft in config.js (vedi LEGGIMI).")); return; }
  let lists;
  try { toast(_t("Leggo le liste di To Do…")); lists = await Cloud.Todo.lists(); $("#toast").hidden = true; }
  catch (e) {
    if (e && e.code === "todo_consent") {
      const again = Cloud.TodoAuth.connected || Date.now() - (+lsGet("quaderno.todoAsked") || 0) < 15 * 60000;
      if (again) { TODO.err = e.code; TODO.errMsg = todoErr(e, true); }
      const ok = await ask({ title: _t("Accesso a Microsoft To Do"), text: (again ? _t("Microsoft non ha ancora dato a Quaderno l'accesso alle attività. Riproviamo mostrando la pagina del permesso.\n\n") + TODO.errMsg + "\n\n" : "")
        + _t("Si apre la pagina di Microsoft: accedi con l'account dove usi To Do e accetta il permesso per le attività. Finito, torni qui e scegli le liste."), ok: _t("Continua") });
      if (!ok) return;
      flushEditor(); lsSet("quaderno.todoPending", "1"); lsSet("quaderno.todoAsked", String(Date.now()));
      Cloud.TodoAuth.signIn({ hint: ((Cloud.TodoAuth.account || Cloud.Auth.account) || {}).username || "", consent: again });
      return;
    }
    TODO.err = (e && e.code) || "todo_error"; TODO.errMsg = todoErr(e, true);
    dialog({ title: _t("Microsoft To Do"), text: _t("Non riesco a leggere le liste di To Do.\n\n") + TODO.errMsg, ok: _t("Chiudi"), cancel: null });
    return;
  }
  const usable = lists.filter((l) => l.kind !== "flaggedEmails");
  if (!usable.length) { toast(_t("Non trovo liste in Microsoft To Do.")); return; }
  const cfg = TODO.cfg, main = usable.find((l) => l.kind === "defaultList") || usable[0];
  const cur = new Set(cfg.on && cfg.lists ? cfg.lists : [main.id]);
  const fields = usable.map((l, i) => ({ name: "l" + i, label: l.name + (l.kind === "defaultList" ? _t(" (lista principale)") : "") + (l.shared ? _t(" · condivisa") : ""), type: "checkbox", value: cur.has(l.id) }));
  fields.push({ name: "target", label: _t("Le attività nuove di Quaderno vanno nella lista"), type: "select", value: cfg.target && usable.some((l) => l.id === cfg.target) ? cfg.target : main.id, options: usable.map((l) => ({ value: l.id, label: l.name })) });
  const r = await dialog({ title: _t("Microsoft To Do"), text: _t("Scegli le liste di To Do da sincronizzare con le Attività di Quaderno. Funziona nei due sensi: titolo, scadenza, fatta o da fare e sottoattività (in To Do si chiamano «passaggi»). Le attività aperte di Quaderno vanno nella lista scelta qui sotto."), fields, ok: TODO.on ? _t("Salva") : _t("Sincronizza") });
  if (!r) return;
  const sel = usable.filter((l, i) => r.values["l" + i]).map((l) => l.id);
  let target = r.values.target;
  if (!sel.length) { toast(_t("Scegli almeno una lista.")); return; }
  if (!sel.includes(target)) sel.push(target);
  setPrefs({ todo: { on: true, lists: sel, target, names: Object.fromEntries(usable.map((l) => [l.id, l.name])) } });
  toast(_t("Sincronizzo con Microsoft To Do…"));
  TODO.sync(true);
}
/* Turns the sync off on every device. Works even when this device was never connected to To Do.
   The tasks stay in To Do; in Quaderno the user chooses to keep them or to remove the ones that came from To Do. */
async function todoDisconnect() {
  const fromTodo = tasks().filter((t) => t.todo && /^ttd/.test(t.id)).length;
  const r = await dialog({
    title: _t("Togliere la sincronizzazione con To Do?"),
    text: _t("Quaderno e Microsoft To Do non si aggiorneranno più tra loro, su tutti i dispositivi. In To Do non viene cancellato niente.")
      + (fromTodo ? `${_t("\n\nIn Quaderno")} ${fromTodo === 1 ? _t("c'è 1 attività arrivata da To Do: puoi tenerla o toglierla") : _t("ci sono ") + fromTodo + _t(" attività arrivate da To Do: puoi tenerle o toglierle")} ${_t("da Quaderno.")}` : ""),
    ok: fromTodo ? _t("Togli e tieni le attività") : _t("Togli la sincronizzazione"), danger: true,
    extra: fromTodo ? [{ label: _t("Togli e cancella da Quaderno quelle di To Do"), value: "drop", danger: true }] : [],
  });
  if (!r) return;
  clearTimeout(TODO.timer);
  TODO.applying = true;
  let dropped = 0;
  try {
    tasks().filter((t) => t.todo).forEach((t) => {
      if (r.action === "drop" && /^ttd/.test(t.id)) { Store.remove(t.id); dropped++; return; }
      const x = { ...S.items.get(t.id) }; delete x.todo; Store.put(t.id, x);
    });
  } finally { TODO.applying = false; }
  setPrefs({ todo: { ...TODO.cfg, on: false }, todoGone: [] });
  Cloud.TodoAuth.signOut();
  TODO.err = ""; TODO.errMsg = ""; TODO.last = 0;
  lsSet("quaderno.todoPending", ""); lsSet("quaderno.todoAsked", "");
  renderAll(true);
  toast(_t("Sincronizzazione con To Do tolta") + (dropped ? `: ${dropped === 1 ? _t("1 attività tolta") : dropped + _t(" attività tolte")} ${_t("da Quaderno")}` : ""));
}
function todoMenu(anchor) {
  // Sync turned on (maybe on another device) but not connected here: offer to connect or to turn it off.
  if (!TODO.on && TODO.cfg.on) {
    openMenu(anchor, [
      { head: _t("Microsoft To Do: attivo, ma non collegato su questo dispositivo") },
      { label: _t("Collega To Do su questo dispositivo…"), icon: "i-task", action: todoConnect },
      TODO.errMsg && { label: _t("Dettagli dell'ultimo errore…"), icon: "i-info", action: () => dialog({ title: _t("Microsoft To Do: ultimo errore"), text: TODO.errMsg, ok: _t("Chiudi"), cancel: null }) },
      "-",
      { label: _t("Togli la sincronizzazione con To Do…"), icon: "i-trash", danger: true, action: todoDisconnect },
    ]);
    return;
  }
  if (!TODO.on) { todoConnect(); return; }
  const st = TODO.busy ? _t("sincronizzo…") : TODO.err ? _t("ultimo tentativo non riuscito") : TODO.last ? _t("aggiornato ") + relDate(TODO.last) : _t("collegato");
  const names = TODO.cfg.names || {};
  openMenu(anchor, [
    { head: _t("Microsoft To Do: ") + st + ((Cloud.TodoAuth.account || {}).username ? " · " + Cloud.TodoAuth.account.username : "") },
    { head: _t("Liste: ") + (TODO.cfg.lists || []).map((l) => names[l] || _t("lista")).join(", ") },
    { label: _t("Sincronizza ora"), icon: "i-refresh", action: () => TODO.sync(true) },
    { label: _t("Scegli le liste…"), icon: "i-task", action: todoConnect },
    TODO.errMsg && { label: _t("Dettagli dell'ultimo errore…"), icon: "i-info", action: () => dialog({ title: _t("Microsoft To Do: ultimo errore"), text: TODO.errMsg, ok: _t("Chiudi"), cancel: null }) },
    "-",
    { label: _t("Togli la sincronizzazione con To Do…"), icon: "i-trash", danger: true, action: todoDisconnect },
  ]);
}
/* Every change to a task wakes the sync; deleting a synced task remembers to delete it in To Do as well. */
{
  const put0 = Store.put.bind(Store), rm0 = Store.remove.bind(Store);
  Store.put = (id, data) => { put0(id, data); if (!TODO.applying && data && data.kind === "task") TODO.soon(); };
  Store.remove = (id) => {
    const t = S.items.get(id);
    rm0(id);
    if (!TODO.applying && t && t.kind === "task" && t.todo && t.todo.id && TODO.on) { setPrefs({ todoGone: [...(P().todoGone || []), { l: t.todo.l, id: t.todo.id }].slice(-500) }); TODO.soon(); }
  };
}
setInterval(() => TODO.sync(), 5 * 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) TODO.soon(1500); });
addEventListener("online", () => TODO.soon(1500));

/* ---------- Outlook notes: brought into Quaderno by themselves, one way (Outlook is only read) ----------
   prefs.onote = { on, nb: notebook of the imported notes }. An imported note carries note.onote = { id, m: Outlook's
   last change, h: fingerprint of title and text as imported }. While the fingerprint matches, a change made in Outlook
   updates the note; once the user has edited it in Quaderno, it is theirs and is never overwritten.
   The id is made from the Outlook id, so two devices bring the same note only once. A note deleted for good in
   Quaderno is remembered in prefs.onoteGone and does not come back. */
const ONOTE = {
  busy: false, last: 0, err: "", errMsg: "", timer: 0,
  get cfg() { return P().onote || {}; },
  get on() { return !!this.cfg.on && Cloud.Auth.configured && Cloud.NotesAuth.connected && !S.readOnly; },
  soon(ms, manual) { if (!this.on) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(manual), ms); },
  hash: (x) => TODO.localId(x).slice(3),
  localId(rid) { return "onn" + this.hash(rid); },
  print(n) { return this.hash((n.title || "") + "\n" + (n.html || "")); },
  /* An Outlook note as title and text. The first line is the title: it is not repeated in the text. */
  read(r) {
    const b = r.body || {}, raw = String(b.content || "");
    const html = /html/i.test(b.contentType || "") ? raw : raw.split(/\r?\n/).map((l) => `<p>${esc(l) || "<br>"}</p>`).join("");
    const box = document.createElement("div");
    box.innerHTML = sanitize(html);
    const line = (x) => String(x || "").replace(/\s+/g, " ").trim();
    const text = line(box.textContent);
    if (!text && !line(r.subject)) return null;
    let title = line(r.subject);
    if (!title) { const el = [...box.children].find((x) => line(x.textContent)); title = line(el ? el.textContent : text); }
    const first = [...box.children].find((x) => line(x.textContent));
    if (first && line(first.textContent) === title && text.length > title.length && !first.previousSibling) first.remove();
    else if (text === title) box.textContent = "";
    return { title: title.slice(0, 200), html: box.innerHTML.trim() };
  },
  notebook() {
    const c = this.cfg;
    if (c.nb) return S.items.get(c.nb) ? c.nb : defaultNotebook();   // deleted by the user: the usual notebook
    if (!S.items.get("bonote")) Store.put("bonote", { kind: "notebook", name: _t("Note di Outlook"), createdAt: Date.now() });
    setPrefs({ onote: { ...c, nb: "bonote" } });
    return "bonote";
  },
  async sync(manual) {
    if (!this.on || this.busy || !S.ready) return;
    if (!navigator.onLine) { if (manual) toast(_t("Sei offline: le Note di Outlook si aggiornano quando torni in linea.")); return; }
    // first the notes already in OneDrive (another device may have brought them), then Outlook
    if (Store.mode === "cloud" && !Store.lastSync) { this.soon(4000, manual); return; }
    this.busy = true;
    let added = 0, changed = 0;
    try {
      const list = await Cloud.OutNotes.list(), gone = new Set(P().onoteGone || []);
      for (const r of list) {
        const id = this.localId(r.id), old = S.items.get(id), m = r.lastModifiedDateTime || "";
        if (gone.has(id)) continue;
        if (old && (!old.onote || old.onote.m === m || old.trashed || id === ed.id || this.print(old) !== old.onote.h)) continue;
        const f = this.read(r);
        if (!f) continue;
        const at = Date.parse(m) || Date.now(), onote = { id: r.id, m, h: this.print(f) };
        if (old) { Store.put(id, { ...old, ...f, onote, updatedAt: at }); changed++; continue; }
        Store.put(id, { kind: "note", ...f, notebookId: this.notebook(), tags: [], pinned: false, trashed: false, isTemplate: false, paperColor: "yellow", createdAt: Date.parse(r.createdDateTime || "") || at, updatedAt: at, onote });
        added++;
      }
      this.last = Date.now(); this.err = ""; this.errMsg = "";
      if (added || changed || manual) toast(!added && !changed ? (list.length ? _t("Note di Outlook: già tutto aggiornato") : _t("Nella cartella Note di Outlook non c'è nessuna nota.")) : _t("Note di Outlook: ") + [added && added + (added === 1 ? _t(" nuova") : _t(" nuove")), changed && changed + (changed === 1 ? _t(" aggiornata") : _t(" aggiornate"))].filter(Boolean).join(", "));
    } catch (e) {
      const first = !this.err;
      this.err = (e && e.code) || "onote_error"; this.errMsg = onoteErr(e);
      if (manual) dialog({ title: _t("Note di Outlook"), text: this.errMsg, ok: _t("Chiudi"), cancel: null });
      else if (first && this.err === "onote_consent") toast(_t("Le Note di Outlook chiedono un nuovo accesso: menu del tuo nome › Note di Outlook…"));
    } finally {
      this.busy = false;
      if (added || changed) renderAll(true);
    }
  },
};
function onoteErr(e) {
  const c = e && e.code;
  const t = c === "offline" ? _t("Sei offline: le Note di Outlook si aggiornano quando torni in linea.")
    : c === "onote_consent" ? _t("Microsoft non dà a Quaderno il permesso di leggere le Note di Outlook.")
    : c === "onote_nofolder" ? _t("In questo account non trovo la cartella Note di Outlook.")
    : _t("Outlook ha rifiutato la richiesta") + (e && e.status ? " (" + e.status + ")" : "") + ".";
  const bits = [e && e.gcode, e && e.gmsg].filter(Boolean);
  return t + (bits.length ? _t("\n\nRisposta di Microsoft: ") + bits.join(" · ") : "");
}
async function onoteConnect() {
  const again = ONOTE.err === "onote_consent" || Cloud.NotesAuth.connected;
  if (!(await ask({ title: _t("Collegare le Note di Outlook?"), text: _t("Le note della sezione Note di Outlook (i foglietti gialli) arrivano da sole in Quaderno, nel taccuino «Note di Outlook». In Outlook non cambia niente: Quaderno le legge soltanto.\n\nMicrosoft non ha un permesso solo per le Note: ti chiederà di lasciar leggere la posta. Quaderno legge solo la cartella Note, non i messaggi.\n\nSi apre la pagina di Microsoft: accedi con l'account dove hai le note e accetta."), ok: _t("Continua") }))) return;
  flushEditor(); lsSet("quaderno.onotePending", "1");
  Cloud.NotesAuth.signIn({ hint: ((Cloud.NotesAuth.account || Cloud.Auth.account) || {}).username || "", consent: again });
}
async function onoteDisconnect() {
  if (!(await ask({ title: _t("Scollegare le Note di Outlook?"), text: _t("Le note nuove di Outlook non arriveranno più in Quaderno, su tutti i dispositivi. Quelle già arrivate restano."), ok: _t("Scollega"), danger: true }))) return;
  clearTimeout(ONOTE.timer);
  setPrefs({ onote: { ...ONOTE.cfg, on: false } });
  Cloud.NotesAuth.signOut();
  ONOTE.err = ""; ONOTE.errMsg = ""; ONOTE.last = 0;
  toast(_t("Note di Outlook scollegate"));
}
function onoteMenu(anchor) {
  if (!ONOTE.on && !ONOTE.cfg.on) { if (!S.readOnly) onoteConnect(); return; }
  const st = !ONOTE.on ? _t("attive, ma non collegate su questo dispositivo") : ONOTE.busy ? _t("sincronizzo…") : ONOTE.err ? _t("ultimo tentativo non riuscito") : ONOTE.last ? _t("aggiornato ") + relDate(ONOTE.last) : _t("collegato");
  openMenu(anchor, [
    { head: _t("Note di Outlook: ") + st },
    ONOTE.on && { label: _t("Aggiorna ora"), icon: "i-refresh", action: () => ONOTE.sync(true) },
    (!ONOTE.on || ONOTE.err === "onote_consent") && { label: _t("Collega su questo dispositivo…"), icon: "i-postit", action: onoteConnect },
    S.items.get(ONOTE.cfg.nb) && { label: _t("Apri il taccuino"), icon: "i-book", action: () => setFilter({ type: "notebook", id: ONOTE.cfg.nb }) },
    ONOTE.errMsg && { label: _t("Dettagli dell'ultimo errore…"), icon: "i-info", action: () => dialog({ title: _t("Note di Outlook"), text: ONOTE.errMsg, ok: _t("Chiudi"), cancel: null }) },
    "-",
    { label: _t("Scollega le Note di Outlook…"), icon: "i-trash", danger: true, action: onoteDisconnect },
  ]);
}
{
  const rm1 = Store.remove.bind(Store);
  Store.remove = (id) => {
    const n = S.items.get(id);
    rm1(id);
    if (n && n.kind === "note" && n.onote && id === ONOTE.localId(n.onote.id)) setPrefs({ onoteGone: [...(P().onoteGone || []), id].slice(-2000) });
  };
}
setInterval(() => ONOTE.sync(), 5 * 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) ONOTE.soon(2000); });
addEventListener("online", () => ONOTE.soon(2000));

function addEvent({ title, date, time = "", noteId = "" }) {
  if (S.readOnly || !title || !date) return;
  const now = Date.now();
  Store.put(newId(_t("e")), { kind: "event", title: title.slice(0, 300), date, time, noteId, createdAt: now, updatedAt: now });
  renderAll(true);
}
async function newEvent(date = todayStr(), noteId = "", time = "") {
  if (S.readOnly) return;
  const r = await dialog({ title: _t("Nuovo evento"), fields: [{ name: "title", label: _t("Titolo"), value: "" }, { name: "date", label: _t("Giorno"), type: "date", value: date }, { name: "time", label: _t("Ora (facoltativa)"), type: "time", value: time }, { name: "noteId", label: _t("Nota collegata"), type: "select", value: noteId, options: noteOptions() }], ok: _t("Aggiungi") });
  if (!r) return;
  const v = r.values;
  if (!v.title.trim() || !v.date) { toast(_t("Servono titolo e giorno.")); return; }
  addEvent({ title: v.title.trim(), date: v.date, time: v.time, noteId: v.noteId });
  toast(_t("Evento aggiunto al calendario"));
}
async function editEvent(id) {
  const e = S.items.get(id);
  if (!e) return;
  if (S.readOnly) { toast(_t("Sola lettura: non puoi modificare gli eventi.")); return; }
  const linked = e.noteId && S.items.get(e.noteId);
  const r = await dialog({ title: _t("Evento"), fields: [{ name: "title", label: _t("Titolo"), value: e.title }, { name: "date", label: _t("Giorno"), type: "date", value: e.date }, { name: "time", label: _t("Ora (facoltativa)"), type: "time", value: e.time || "" }, { name: "noteId", label: _t("Nota collegata"), type: "select", value: linked ? e.noteId : "", options: noteOptions() }], ok: _t("Salva"), extra: [{ label: _t("Elimina"), value: "del", danger: true }, ...(linked ? [{ label: _t("Apri nota"), value: "open" }] : [])] });
  if (!r) return;
  if (r.action === "del") { Store.remove(id); renderAll(true); toast(_t("Evento eliminato")); return; }
  if (r.action === "open") { goNote(e.noteId); return; }
  const v = r.values;
  Store.put(id, { ...e, title: v.title.trim() || e.title, date: v.date || e.date, time: v.time, noteId: v.noteId, updatedAt: Date.now() });
  renderAll(true);
}
function agenda(from, days) {
  const to = addDays(from, days), out = [];
  events().forEach((e) => { if (e.date >= from && e.date < to) out.push({ k: "ev", id: e.id, date: e.date, time: e.time || "", title: e.title }); });
  tasks().forEach((t) => { if (t.due && !t.done && t.due >= from && t.due < to) out.push({ k: "task", id: t.id, date: t.due, time: "", title: t.title }); });
  activeReminders().forEach((n) => { const d = new Date(n.reminder), k = ymd(d); if (k >= from && k < to) out.push({ k: "rem", id: n.id, date: k, time: hm(d), title: n.title || _t("Senza titolo") }); });
  extCal(from, to).forEach((e) => out.push({ k: "ol", id: e.id, date: e.date < from ? from : e.date, time: e.allDay ? "" : e.time, title: e.title }));
  return out.sort((a, b) => (a.date + (a.time || "~")).localeCompare(b.date + (b.time || "~")));
}
function noteChecklists() {
  const out = [];
  for (const n of liveNotes().sort(byUpdated)) {
    if (!/data-type="checklist"/.test(n.html || "")) continue;
    const t = document.createElement("template"); t.innerHTML = n.html;
    const items = $$('ul[data-type="checklist"] > li', t.content).map((li, i) => ({ i, text: li.textContent.trim(), done: li.dataset.checked === "true" })).filter((x) => x.text);
    if (items.length) out.push({ id: n.id, title: n.title || _t("Senza titolo"), items });
    if (out.length >= 40) break;
  }
  return out;
}
function toggleChecklistItem(id, idx) {
  if (S.readOnly) return;
  if (id === ed.id) flushEditor();
  const n = S.items.get(id);
  if (!n) return;
  const t = document.createElement("template"); t.innerHTML = n.html || "";
  const li = $$('ul[data-type="checklist"] > li', t.content)[idx];
  if (!li) return;
  li.dataset.checked = li.dataset.checked === "true" ? "false" : "true";
  patchNote(id, { html: t.innerHTML }, true);
  if (id === ed.id) loadEditor();
}

/* ---------- reminders ---------- */
/* ---------- recurring reminders: n.reminderRepeat = { u: "d"|"w"|"m"|"y", n: every how many, from: first time } ---------- */
const REP_UNITS = { d: [_t("giorno"), _t("giorni")], w: [_t("settimana"), _t("settimane")], m: [_t("mese"), _t("mesi")], y: [_t("anno"), _t("anni")] };
const repOk = (r) => !!(r && REP_UNITS[r.u] && r.n >= 1 && r.n <= 999 && r.from > 0);
function repLabel(r) {
  if (!repOk(r)) return "";
  if (r.n === 1) return { d: _t("ogni giorno"), w: _t("ogni settimana"), m: _t("ogni mese"), y: _t("ogni anno") }[r.u];
  return _t("ogni ") + r.n + " " + REP_UNITS[r.u][1];
}
const remText = (n) => remLabel(n.reminder) + (repOk(n.reminderRepeat) ? " ↻ " + repLabel(n.reminderRepeat) : "");
/* The k-th repetition after the first time; months and years keep the same day, or the last day of a shorter month. */
function repAt(r, k) {
  const d = new Date(r.from), steps = k * r.n;
  if (r.u === "d" || r.u === "w") { const x = new Date(d); x.setDate(d.getDate() + steps * (r.u === "w" ? 7 : 1)); return x.getTime(); }
  const months = r.u === "m" ? steps : steps * 12, day = d.getDate();
  const x = new Date(d.getFullYear(), d.getMonth() + months, 1, d.getHours(), d.getMinutes());
  x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()));
  return x.getTime();
}
/* The first repetition later than `after`. */
function repNext(r, after) {
  let k = 1;
  const span = { d: 864e5, w: 6048e5, m: 2592e6, y: 31536e6 }[r.u] * r.n;
  if (after > r.from) k = Math.max(1, Math.floor((after - r.from) / span) - 1);
  for (let i = 0; i < 5000; i++, k++) { const t = repAt(r, k); if (t > after) return t; }
  return 0;
}
async function setReminder(id) {
  const n = S.items.get(id);
  if (!n || S.readOnly || n.trashed) return;
  const d = n.reminder ? new Date(n.reminder) : new Date(Date.now() + 3600000);
  if (!n.reminder) d.setMinutes(0, 0, 0);
  const cr = repOk(n.reminderRepeat) ? n.reminderRepeat : null;
  const preset = !cr ? "" : cr.n === 1 ? "1" + cr.u : "free";
  const p = dialog({
    title: _t("Promemoria"), text: _t("Quando vuoi che Quaderno ti ricordi questa nota? L'avviso compare qui nell'app, e la nota resta nella sezione Promemoria finché non la segni come fatta. Un promemoria periodico, quando arriva, si sposta da solo alla volta successiva."),
    fields: [{ name: "d", label: _t("Giorno"), type: "date", value: ymd(d) }, { name: "t", label: _t("Ora"), type: "time", value: hm(d) },
      { name: "rep", label: _t("Ripeti"), type: "select", value: preset, options: [{ value: "", label: _t("Una volta sola") }, { value: "1d", label: _t("Ogni giorno") }, { value: "1w", label: _t("Ogni settimana") }, { value: "1m", label: _t("Ogni mese") }, { value: "1y", label: _t("Ogni anno") }, { value: "free", label: _t("Libero: scegli ogni quanto…") }] },
      { name: "every", label: _t("Ogni"), type: "number", value: cr && cr.n > 1 ? cr.n : 2 },
      { name: "unit", label: _t("Unità"), type: "select", value: cr ? cr.u : "d", options: [{ value: "d", label: _t("giorni") }, { value: "w", label: _t("settimane") }, { value: "m", label: _t("mesi") }, { value: "y", label: _t("anni") }] }],
    ok: _t("Imposta"), extra: n.reminder ? [{ label: _t("Rimuovi"), value: "del", danger: true }] : [],
  });
  // "Ogni" and "Unità" only show for the free choice.
  const free = () => { const on = $("#mf2").value === "free"; ["#mf3", "#mf4"].forEach((s) => ($(s).closest("label").style.display = on ? "" : "none")); };
  $("#mf3").min = "1"; $("#mf3").max = "999"; $("#mf3").step = "1";
  $("#mf2").addEventListener("change", free); free();
  const r = await p;
  if (!r) return;
  if (r.action === "del") { patchNote(id, { reminder: null, reminderDone: false, reminderRepeat: null }, false); toast(_t("Promemoria rimosso")); return; }
  const [y, m, dd] = (r.values.d || "").split("-").map(Number), [hh, mm] = (r.values.t || "09:00").split(":").map(Number);
  const ts = y ? new Date(y, m - 1, dd, hh || 0, mm || 0).getTime() : 0;
  if (!ts) { toast(_t("Scegli un giorno per il promemoria.")); return; }
  let repeat = null;
  const v = r.values.rep;
  if (v === "free") {
    const every = Math.round(+r.values.every);
    if (!(every >= 1 && every <= 999)) { toast(_t("Scrivi ogni quanto ripetere: un numero da 1 a 999.")); return; }
    repeat = { u: REP_UNITS[r.values.unit] ? r.values.unit : "d", n: every, from: ts };
  } else if (v) repeat = { u: v.slice(1), n: 1, from: ts };
  let when = ts;
  if (repeat && when <= Date.now()) when = repNext(repeat, Date.now());
  notified.delete(id);
  patchNote(id, { reminder: when, reminderDone: false, reminderRepeat: repeat }, false);
  toast(_t("Promemoria impostato: ") + fWhen.format(new Date(when)) + (repeat ? _t(", poi ") + repLabel(repeat) : ""));
  if ("Notification" in window && Notification.permission === "default") setTimeout(askNotify, 1200);
}
function toggleReminderDone(id) {
  const n = S.items.get(id);
  if (!n || S.readOnly) return;
  // A recurring reminder never ends by itself: "Fatto" moves it to the next time.
  if (!n.reminderDone && repOk(n.reminderRepeat)) {
    const next = repNext(n.reminderRepeat, Math.max(Date.now(), n.reminder || 0));
    if (next) { notified.delete(id); patchNote(id, { reminder: next, reminderDone: false }, false); toast(_t("Fatto. Prossimo promemoria: ") + fWhen.format(new Date(next))); return; }
  }
  patchNote(id, { reminderDone: !n.reminderDone }, false);
  toast(n.reminderDone ? _t("Promemoria riattivato") : _t("Promemoria segnato come fatto"));
}
const notified = new Set();
function checkReminders() {
  if (!S.ready) return;
  const due = activeReminders().filter((n) => n.reminder <= Date.now() && !notified.has(n.id));
  due.forEach((n) => notified.add(n.id));
  if (!due.length) return;
  toast(_t("🔔 Promemoria: ") + due.map((n) => n.title || _t("Senza titolo")).join(", "));
  if (due.some((n) => Date.now() - n.reminder < 6 * 3600000)) playRingtone(curRingtone(), 2);
  due.filter((n) => Date.now() - n.reminder < 6 * 3600000).forEach((n) => notify("🔔 " + (n.title || _t("Promemoria")), _t("Promemoria di Quaderno · ") + remText(n), n.id));
  // Recurring reminders move on to their next time as soon as they have rung (every device computes the same time).
  if (!S.readOnly) due.filter((n) => repOk(n.reminderRepeat)).forEach((n) => {
    const next = repNext(n.reminderRepeat, Date.now());
    if (next) { const cur = S.items.get(n.id); Store.put(n.id, { ...cur, reminder: next, reminderDone: false }); notified.delete(n.id); }
  });
  renderSidebar();
  if (ed.id && due.some((n) => n.id === ed.id)) renderEditorMeta();
}

/* ---------- notebooks, stacks, tags, spaces ---------- */
async function addNotebook() {
  if (S.readOnly) return;
  const name = await ask({ title: _t("Nuovo taccuino"), input: "", ok: _t("Crea") });
  if (!name) return;
  const id = newId("b");
  Store.put(id, { kind: "notebook", name: name.slice(0, 80), createdAt: Date.now() });
  setFilter({ type: "notebook", id });
}
async function renameNotebook(id) {
  const nb = S.items.get(id);
  if (!nb) return;
  const name = await ask({ title: nb.kind === "space" ? _t("Rinomina spazio") : _t("Rinomina taccuino"), input: nb.name || "", ok: _t("Rinomina") });
  if (name) { Store.put(id, { ...nb, name: name.slice(0, 80) }); renderAll(); }
}
async function setStack(id) {
  const nb = S.items.get(id);
  if (!nb) return;
  const stacks = [...new Set(notebooks().map((n) => n.stack).filter(Boolean))];
  const name = await ask({ title: _t("Pila del taccuino"), text: _t("Le pile raggruppano più taccuini sotto lo stesso nome.") + (stacks.length ? _t(" Pile esistenti: ") + stacks.join(", ") + "." : "") + _t(" Lascia vuoto per togliere il taccuino dalla pila."), input: nb.stack || "", ok: _t("Salva") });
  if (name === null) return;
  Store.put(id, { ...nb, stack: name.slice(0, 60) });
  renderAll();
}
async function renameStack(st) {
  const name = await ask({ title: _t("Rinomina pila"), input: st, ok: _t("Rinomina") });
  if (!name || name === st) return;
  notebooks().filter((n) => n.stack === st).forEach((n) => Store.put(n.id, { ...S.items.get(n.id), stack: name.slice(0, 60) }));
  renderAll();
}
function dissolveStack(st) {
  notebooks().filter((n) => n.stack === st).forEach((n) => Store.put(n.id, { ...S.items.get(n.id), stack: "" }));
  renderAll(); toast(_t("Pila sciolta: i taccuini restano"));
}
function dropShortcut(t, id) { const cur = P().shortcuts || []; if (cur.some((s) => s.t === t && s.id === id)) setPrefs({ shortcuts: cur.filter((s) => !(s.t === t && s.id === id)) }); }
async function deleteNotebook(id) {
  const nb = S.items.get(id);
  if (!nb) return;
  const isSpace = nb.kind === "space";
  const inNb = notes().filter((n) => (isSpace ? n.spaceId === id : n.notebookId === id && !n.spaceId) && !n.trashed);
  const ok = await ask({ title: `${_t("Eliminare “")}${nb.name || _t("Senza nome")}”?`, text: (inNb.length ? `${inNb.length === 1 ? _t("La sua nota andrà") : _t("Le sue ") + inNb.length + _t(" note andranno")} ${_t("nel cestino, da cui potrai ancora recuperarle.")}` : (isSpace ? _t("Lo spazio è vuoto.") : _t("Il taccuino è vuoto."))) + (isSpace ? _t(" Lo spazio sparirà per tutte le persone che lo usano.") : ""), ok: isSpace ? _t("Elimina spazio") : _t("Elimina taccuino"), danger: true });
  if (!ok) return;
  flushEditor();
  inNb.forEach((n) => Store.put(n.id, { ...S.items.get(n.id), trashed: true, trashedAt: Date.now() }));
  Store.remove(id);
  dropShortcut(isSpace ? "space" : "notebook", id);
  if ((S.filter.type === "notebook" || S.filter.type === "space") && S.filter.id === id) setFilter({ type: "all" }); else renderAll();
  toast(isSpace ? _t("Spazio eliminato") : _t("Taccuino eliminato"));
}
async function addSpace() {
  if (S.readOnly || !sharedOn()) return;
  const name = await ask({ title: _t("Nuovo spazio"), text: _t("Uno spazio è un taccuino condiviso: le sue note sono visibili a tutte le persone con cui condividi Quaderno (menu Condividi in alto)."), input: "", ok: _t("Crea spazio") });
  if (!name) return;
  const id = newId("s");
  Store.put(id, { kind: "space", name: name.slice(0, 80), createdBy: S.me, createdAt: Date.now() });
  setFilter({ type: "space", id });
}
async function renameTag(old) {
  const name = await ask({ title: _t("Rinomina tag"), input: old, ok: _t("Rinomina") });
  const t = name && name.replace(/^#/, "").replace(/,/g, " ").trim().slice(0, 40);
  if (!t || t === old) return;
  flushEditor();
  notes().filter((n) => (n.tags || []).includes(old)).forEach((n) => {
    const cur = S.items.get(n.id);
    Store.put(n.id, { ...cur, tags: [...new Set((cur.tags || []).map((x) => (x === old ? t : x)))] });
  });
  const sc = P().shortcuts || [];
  if (sc.some((s) => s.t === "tag" && s.id === old)) setPrefs({ shortcuts: sc.map((s) => (s.t === "tag" && s.id === old ? { t: "tag", id: t } : s)) });
  if (S.filter.type === "tag" && S.filter.tag === old) S.filter = { type: "tag", tag: t };
  renderAll(); toast(_t("Tag rinominato"));
}
async function deleteTag(t) {
  const ns = notes().filter((n) => (n.tags || []).includes(t));
  const ok = await ask({ title: `${_t("Eliminare il tag “")}${t}”?`, text: `${_t("Verrà tolto da")} ${ns.length === 1 ? _t("1 nota") : ns.length + _t(" note")}${_t(". Le note restano.")}`, ok: _t("Elimina tag"), danger: true });
  if (!ok) return;
  flushEditor();
  ns.forEach((n) => { const cur = S.items.get(n.id); Store.put(n.id, { ...cur, tags: (cur.tags || []).filter((x) => x !== t) }); });
  dropShortcut("tag", t);
  if (S.filter.type === "tag" && S.filter.tag === t) setFilter({ type: "tags" }); else renderAll();
  toast(_t("Tag eliminato"));
}

/* the colour of a notebook's icon; at: where its menu was, so this one opens in the same place */
function notebookColorMenu(id, at) {
  const nb = S.items.get(id);
  if (!nb) return;
  const set = (v) => () => {
    const cur = S.items.get(id);
    if (!cur || S.readOnly) return;
    const next = { ...cur, updatedAt: Date.now() };
    if (v) next.color = v; else delete next.color;
    Store.put(id, next); renderAll();
  };
  openMenu(at, [
    { head: _t("Colore dell'icona") + ": " + (nb.name || _t("Senza nome")) },
    ...COLORS.map(([k, l]) => ({ label: l, swatch: k, k: nb.color === k.slice(2) ? "✓" : "", action: set(k.slice(2)) })),
    "-",
    { label: _t("Nessun colore"), icon: "i-clear", action: set("") },
  ]);
}
function notebookMenu(id) {
  // openMenu closes this menu before running an entry: its place is read when it is drawn
  const at = { get x() { return parseFloat($("#pop").style.left) || 8; }, get y() { return parseFloat($("#pop").style.top) || 8; } };
  const nb = S.items.get(id);
  if (!nb) return [];
  const isSpace = nb.kind === "space", t = isSpace ? "space" : "notebook";
  const go = { type: t, id };
  const ro = S.readOnly;
  return [
    { head: nb.name || _t("Senza nome") },
    { label: _t("Apri"), icon: isSpace ? "i-space" : "i-book", action: () => setFilter(go) },
    { label: _t("Nuova nota qui"), icon: "i-plus", disabled: ro, action: () => { S.filter = go; newNote(); } },
    "-",
    { label: isShortcut(t, id) ? _t("Togli dalle scorciatoie") : _t("Aggiungi alle scorciatoie"), icon: "i-star", disabled: ro, action: () => toggleShortcut(t, id) },
    !isSpace && { label: nb.stack ? _t("Cambia pila…") : _t("Aggiungi a una pila…"), icon: "i-stack", disabled: ro, action: () => setStack(id) },
    !isSpace && { label: _t("Colore dell'icona…"), icon: "i-palette", disabled: ro, action: () => notebookColorMenu(id, at) },
    { label: _t("Rinomina…"), icon: "i-edit", disabled: ro, action: () => renameNotebook(id) },
    "-",
    { label: isSpace ? _t("Elimina spazio…") : _t("Elimina taccuino…"), icon: "i-trash", danger: true, disabled: ro, action: () => deleteNotebook(id) },
  ];
}
function tagMenu(t) {
  const ro = S.readOnly;
  return [
    { head: "#" + t },
    { label: _t("Mostra le note"), icon: "i-tag", action: () => setFilter({ type: "tag", tag: t }) },
    { label: isShortcut("tag", t) ? _t("Togli dalle scorciatoie") : _t("Aggiungi alle scorciatoie"), icon: "i-star", disabled: ro, action: () => toggleShortcut("tag", t) },
    { label: _t("Rinomina…"), icon: "i-edit", disabled: ro, action: () => renameTag(t) },
    "-",
    { label: _t("Elimina tag…"), icon: "i-trash", danger: true, disabled: ro, action: () => deleteTag(t) },
  ];
}
function stackMenu(st) {
  const ro = S.readOnly;
  return [{ head: _t("Pila: ") + st }, { label: _t("Vedi i taccuini"), icon: "i-book", action: () => setFilter({ type: "notebooks" }) }, { label: _t("Rinomina pila…"), icon: "i-edit", disabled: ro, action: () => renameStack(st) }, { label: _t("Sciogli pila"), icon: "i-stack", disabled: ro, action: () => dissolveStack(st) }];
}
function sectionMenu(key) {
  return [{ head: SEC[key].label }, { label: _t("Apri"), icon: SEC[key].icon, action: () => setFilter(goFilter(key)) }, { label: _t("Nascondi dal menu"), icon: "i-hide", disabled: S.readOnly, action: () => hideSection(key) }, { label: _t("Personalizza menu…"), icon: "i-gear", disabled: S.readOnly, action: customizeMenu }];
}
function hideSection(key) {
  setPrefs({ hidden: [...new Set([...(P().hidden || []), key])] });
  renderAll();
  toast(`“${SEC[key].label}${_t("” nascosto.")}` + (P().showMore !== false ? _t(" Lo ritrovi in Altro.") : _t(" Puoi rimetterlo da Personalizza menu.")));
}
async function customizeMenu() {
  if (S.readOnly) return;
  const hidden = new Set(P().hidden || []);
  const fields = SECTIONS.filter((s) => !s.quick && (!s.cloud || sharedOn())).map((s) => ({ name: s.key, label: s.label, type: "checkbox", value: !hidden.has(s.key) }));
  fields.push({ name: "_more", label: _t("Mostra «Altro» con le voci nascoste"), type: "checkbox", value: P().showMore !== false });
  const r = await dialog({ title: _t("Personalizza il menu"), text: _t("Scegli quali voci mostrare nel menu a sinistra. Puoi anche fare clic destro su una voce per nasconderla."), fields, ok: _t("Salva") });
  if (!r) return;
  setPrefs({ hidden: SECTIONS.filter((s) => !s.quick && r.values[s.key] === false).map((s) => s.key), showMore: !!r.values._more });
  renderAll();
}
function openMoreMenu(anchor) {
  const hidden = (P().hidden || []).filter((k) => SEC[k] && (!SEC[k].cloud || sharedOn()));
  openMenu(anchor, [...hidden.map((k) => ({ label: SEC[k].label, icon: SEC[k].icon, action: () => setFilter(goFilter(k)) })), "-", { label: _t("Personalizza menu…"), icon: "i-gear", disabled: S.readOnly, action: customizeMenu }]);
}
function newMenu(anchor) {
  const ro = S.readOnly;
  openMenu(anchor, [
    { label: _t("Nota"), icon: "i-notes", k: _t("Alt+N"), disabled: ro, action: () => newNote() },
    { label: _t("Nota a mano (schizzo)…"), icon: "i-pen", k: _t("pennino o dito"), disabled: ro || !Store.assets, action: () => openSketch() },
    { label: _t("Nota vocale…"), icon: "i-mic", disabled: ro || !Store.assets, action: () => recordVoice("new") },
    { label: _t("Nota da modello…"), icon: "i-tpl", disabled: ro, action: () => newFromTemplate() },
    { label: _t("Attività…"), icon: "i-task", disabled: ro, action: () => newTaskDialog() },
    { label: _t("Evento…"), icon: "i-cal", disabled: ro, action: () => newEvent() },
    "-",
    { label: _t("Taccuino…"), icon: "i-book", disabled: ro, action: addNotebook },
    sharedOn() && { label: _t("Spazio condiviso…"), icon: "i-space", disabled: ro, action: addSpace },
    "-",
    { label: _t("Carica file…"), icon: "i-clip", disabled: ro || !Store.assets, action: () => $("#fileNew").click() },
  ]);
}
function acctMenu(anchor) {
  const rail = app.classList.contains("rail");
  const cloud = Store.mode === "cloud", acc = Cloud.Auth.account || {};
  Cloud.GAuth.preload();
  openMenu(anchor, [
    { head: cloud ? (acc.username || S.myName || _t("Il tuo account Microsoft")) : _t("Solo su questo dispositivo") },
    cloud && { label: _t("Sincronizza ora"), icon: "i-cloud", k: Store.lastSync ? relDate(Store.lastSync) : "", action: () => { Store.needAuth = false; Store.sync(); } },
    cloud && { label: _t("Apri la cartella in OneDrive"), icon: "i-book", action: openDriveFolder },
    Cloud.Auth.configured && { label: _t("Calendario Outlook…"), icon: "i-cal", k: calLinked() ? _t("collegato") : _t("scollegato"), action: calendarAccount },
    { label: _t("Google: Calendar e Drive…"), icon: "i-cal", k: GG.on ? _t("collegato") : Cloud.GAuth.configured ? _t("scollegato") : _t("da configurare"), action: googleAccount },
    Cloud.Auth.configured && { label: _t("Microsoft To Do…"), icon: "i-task", k: TODO.on ? (TODO.err ? _t("errore") : _t("collegato")) : TODO.cfg.on ? _t("da collegare qui") : _t("scollegato"), action: () => todoMenu(anchor) },
    Cloud.Auth.configured && { label: _t("Note di Outlook…"), icon: "i-postit", k: ONOTE.on ? (ONOTE.err ? _t("errore") : _t("collegato")) : ONOTE.cfg.on ? _t("da collegare qui") : _t("scollegato"), action: () => onoteMenu(anchor) },
    !cloud && { label: _t("Collega OneDrive…"), icon: "i-cloud", action: connectOneDrive },
    "-",
    { label: _t("Personalizza"), icon: "i-gear", k: _t("menu · colori · suoni ›"), disabled: S.readOnly, action: () => personalizeMenu(anchor) },
    !isDrawer() && { label: rail ? _t("Espandi il menu") : _t("Comprimi il menu"), icon: rail ? "i-expand" : "i-collapse", action: toggleRail },
    { label: _t("Aggiorna"), icon: "i-refresh", action: refreshApp },
    "Notification" in window && Notification.permission === "default" && { label: _t("Attiva le notifiche dei promemoria"), icon: "i-bell", action: askNotify },
    "-",
    { label: _t("Sicurezza"), icon: "i-lock", k: _t("PIN · Wallet · Password ›"), action: () => securityMenu(anchor) },
    { label: _t("Avanzate"), icon: "i-tools", k: _t("backup · import · export"), action: () => advancedMenu(anchor) },
    "-",
    cloud && { label: _t("Cambia profilo…"), icon: "i-refresh", action: switchProfile },
    { label: cloud ? _t("Esci (cancella la copia da questo dispositivo)") : _t("Cancella le note da questo dispositivo"), icon: "i-back", danger: !cloud, action: signOut },
  ]);
}
/* Everything that protects Quaderno, in one place: the PIN lock and the password Wallet. */
function securityMenu(anchor) {
  openMenu(anchor, [
    { head: _t("Sicurezza") },
    { label: PIN.on ? _t("Blocco con PIN…") : _t("Imposta un PIN…"), icon: "i-hide", k: PIN.on ? _t("attivo") : _t("spento"), disabled: S.readOnly, action: () => pinMenu(anchor) },
    { label: _t("Wallet delle password…"), icon: "i-lock", k: !WALLET.set ? _t("da creare") : WALLET.open ? _t("aperto") : _t("chiuso"), action: () => walletMenu(anchor) },
    { label: _t("Generatore di password…"), icon: "i-key", action: () => passwordGenerator() },
    "-",
    { label: _t("Torna al menu"), icon: "i-back", action: () => acctMenu(anchor) },
  ]);
}
function advancedMenu(anchor) {
  const cloud = Store.mode === "cloud", ro = S.readOnly;
  Cloud.GAuth.preload();
  openMenu(anchor, [
    { head: _t("Avanzate") },
    { label: _t("Backup e ripristino"), icon: "i-save", k: "›", action: () => backupMenu(anchor) },
    "-",
    { label: _t("Importa da Evernote…"), icon: "i-import", disabled: ro, action: startImport },
    { label: _t("Esporta tutte le note (.md)"), icon: "i-download", action: exportAll },
    cloud && "-",
    cloud && { label: P().readable === false ? _t("Attiva le copie leggibili (.html)") : _t("Disattiva le copie leggibili (.html)"), icon: "i-file", action: () => OD.toggle() },
    cloud && P().readable !== false && { label: _t("Rigenera tutte le copie leggibili"), icon: "i-redo", action: () => OD.syncAll() },
  ]);
}
/* Every way to save the whole Quaderno and to bring it back, in one place: on this device, then on Google Drive. */
function backupMenu(anchor) {
  const ro = S.readOnly, g = Cloud.GAuth.configured, od = Store.mode === "cloud";
  openMenu(anchor, [
    { head: _t("Backup e ripristino") },
    { head: _t("Su OneDrive (cartella App › Quaderno › Backup)") },
    { label: _t("Salva il backup su OneDrive"), icon: "i-cloud", k: od ? "" : _t("collega OneDrive"), disabled: !od, action: backupToOneDrive },
    { label: _t("Backup automatico…"), icon: "i-clock", k: od ? AutoBackup.label() : _t("collega OneDrive"), disabled: !od, action: () => AutoBackup.menu(anchor) },
    { label: _t("Ripristina da OneDrive…"), icon: "i-import", disabled: ro || !od, action: restoreFromOneDrive },
    "-",
    { head: _t("Su questo dispositivo (cartella Download)") },
    { label: _t("Scarica il backup sul dispositivo"), icon: "i-download", action: exportBackup },
    { label: _t("Ripristina da un file di backup…"), icon: "i-import", disabled: ro, action: () => $("#backupInput").click() },
    "-",
    { head: _t("Su Google Drive (cartella «Quaderno backup»)") },
    { label: _t("Salva il backup su Google Drive"), icon: "i-cloud", k: g ? "" : _t("da configurare"), action: backupToGoogle },
    { label: _t("Ripristina da Google Drive…"), icon: "i-import", disabled: ro, action: restoreFromGoogle },
    "-",
    { label: _t("Torna ad Avanzate"), icon: "i-back", action: () => advancedMenu(anchor) },
  ]);
}
function heroSub() {
  if (Store.mode !== "cloud") return S.myName ? S.myName + _t(" · solo su questo dispositivo") : _t("Solo su questo dispositivo");
  const a = Cloud.Auth.account || {}, name = a.name || S.myName || "";
  return name && a.username && name !== a.username ? name + " · " + a.username : name || a.username || "";
}
async function openDriveFolder() {
  try { const r = await Cloud.Drive.info(); if (r && r.webUrl) openUrl(r.webUrl); }
  catch (e) { toast(e && e.code === "offline" ? _t("Sei offline.") : _t("Non riesco ad aprire OneDrive adesso.")); }
}
async function askNotify() {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "default") { try { await Notification.requestPermission(); } catch (e) {} }
  if (Notification.permission === "granted") toast(_t("Notifiche attive: i promemoria arriveranno anche con Quaderno in secondo piano."));
  return Notification.permission === "granted";
}
async function notify(title, body, noteId) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const opts = { body, tag: "q-" + noteId, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { noteId } };
  try {
    const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
    if (reg) await reg.showNotification(title, opts);
    else { const n = new Notification(title, opts); n.onclick = () => { window.focus(); goNote(noteId); n.close(); }; }
  } catch (e) {}
}
function toggleRail() {
  if (isDrawer()) { closeDrawer(); return; }
  app.classList.toggle("rail");
  lsSet("quaderno.rail", app.classList.contains("rail") ? "1" : "0");
  renderAcct();
}
function noteMenu(anchor) {
  const n = S.items.get(ed.id);
  if (!n) return;
  const locked = S.readOnly || !!n.trashed;
  openMenu(anchor, [
    { label: n.isTemplate ? _t("Non usare più come modello") : _t("Salva come modello"), icon: "i-tpl", disabled: locked, action: () => { const was = n.isTemplate; patchNote(ed.id, { isTemplate: !was }, false); toast(was ? _t("La nota non è più un modello") : _t("Salvata tra i Modelli")); } },
    { label: _t("Duplica nota"), icon: "i-copy", disabled: locked, action: duplicateNote },
    { label: n.pinned ? _t("Togli dalle scorciatoie") : _t("Aggiungi alle scorciatoie"), icon: "i-star", disabled: locked, action: () => patchNote(ed.id, { pinned: !n.pinned }, false) },
    { label: n.home ? _t("Togli dall'evidenza in Home") : _t("Metti in evidenza nella Home"), icon: "i-home", disabled: locked, action: () => toggleHome(ed.id) },
    PostIt.avail ? { label: PostIt.ids.has(ed.id) ? _t("Togli dal desktop") : _t("Metti sul desktop"), icon: "i-paper", disabled: !!n.trashed, action: () => PostIt.toggle(ed.id) }
      : !WebPostIt.phone && { label: WebPostIt.has(ed.id) ? _t("Togli il post-it") : _t("Metti come post-it"), icon: "i-paper", disabled: !!n.trashed, action: () => WebPostIt.toggle(ed.id) },
    "-",
    { label: n.reminder && !n.reminderDone ? _t("Modifica promemoria…") : _t("Imposta promemoria…"), icon: "i-bell", disabled: locked, action: () => setReminder(ed.id) },
    Store.sample && { label: _t("Assistente…"), icon: "i-spark", disabled: locked, action: () => aiMenu($("#btnNoteMore")) },
    { label: _t("Aggiungi attività collegata…"), icon: "i-task", disabled: locked, action: () => newTaskDialog(ed.id) },
    { label: _t("Importa attività esistente…"), icon: "i-import", disabled: locked, action: () => importTasks(ed.id) },
    { label: _t("Aggiungi evento collegato…"), icon: "i-cal", disabled: locked, action: () => newEvent(todayStr(), ed.id) },
    { label: _t("Allega file…"), icon: "i-clip", disabled: locked || !Store.assets, action: () => $("#fileInput").click() },
    "-",
    { label: _t("Cronologia della nota…"), icon: "i-clock", action: () => noteHistory(ed.id) },
    { label: _t("Esporta in Markdown"), icon: "i-download", action: exportNote },
    { label: _t("Scarica come pagina .html"), icon: "i-download", action: saveToOneDrive },
    OD.on && { label: _t("Apri la copia leggibile in OneDrive"), icon: "i-cloud", action: () => OD.open(ed.id) },
  ], { alignRight: true });
}

/* ---------- post-it on the Windows desktop (only inside Quaderno.exe) ----------
   The page sends Quaderno.exe a simplified copy of the note (title and lines of text), which it shows as an
   always-on-top sticky note. "Apri" on the post-it reaches the page through GET /postit/open. */
function postitLines(html) {
  const t = document.createElement("template");
  t.innerHTML = String(html || "");
  const out = [];
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 300);
  const push = (k, x, extra) => {
    if (out.length >= 80) return;
    if (k === "p" && !x) { const last = out[out.length - 1]; if (out.length && !(last.k === "p" && last.x === "")) out.push({ k: "p", x: "" }); return; }
    out.push({ k, x, ...(extra || {}) });
  };
  const textOf = (el) => {
    const c = el.cloneNode(true);
    c.querySelectorAll("ul,ol,img,svg,script,style").forEach((e) => e.remove());
    c.querySelectorAll("br").forEach((b) => b.replaceWith(" "));
    c.querySelectorAll("td,th").forEach((e) => e.append(" "));
    return clean(c.textContent);
  };
  const BLOCK = "p,div,ul,ol,h1,h2,h3,h4,h5,h6,pre,table,blockquote,hr,figure,section";
  /* a paragraph: its lines (split at <br>); bold when all its text is bold */
  const para = (el) => {
    const c = el.cloneNode(true);
    c.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
    c.querySelectorAll("img,svg,script,style").forEach((e) => e.remove());
    const lines = c.textContent.split("\n");
    if (lines.length > 1) { lines.forEach((l) => push("p", clean(l))); return; }
    const x = clean(lines[0]);
    const strong = [...el.querySelectorAll("b,strong")].filter((b) => !b.parentElement.closest("b,strong")).map((b) => b.textContent).join(" ");
    push("p", x, x && clean(strong) === x ? { b: true } : null);
  };
  const walk = (parent) => {
    let run = null;                                       // text and inline elements outside any paragraph
    const flush = () => { if (run) { para(run); run = null; } };
    for (const node of [...parent.childNodes]) {
      const el = node.nodeType === 1 ? node : null;
      if (!el || !el.matches(BLOCK)) {
        if (node.nodeType !== 1 && node.nodeType !== 3) continue;
        if (!run) run = document.createElement("div");
        run.appendChild(node.cloneNode(true));
        continue;
      }
      flush();
      const tag = el.tagName;
      if (tag === "HR") push("p", "");
      else if (/^H[1-6]$/.test(tag)) push("h", textOf(el));
      else if (tag === "UL" || tag === "OL") {
        const check = el.getAttribute("data-type") === "checklist";
        for (const li of el.children) {
          if (li.tagName !== "LI") continue;
          if (check) push("todo", textOf(li), { done: li.getAttribute("data-checked") === "true" });
          else push("li", textOf(li));
          for (const sub of li.children) if (sub.tagName === "UL" || sub.tagName === "OL") walk({ childNodes: [sub] });
        }
      } else if (tag === "PRE") el.textContent.split("\n").forEach((l) => push("p", clean(l)));
      else if (tag === "TABLE") el.querySelectorAll("tr").forEach((tr) => push("p", textOf(tr)));
      else if (el.querySelector(BLOCK)) walk(el);
      else para(el);
    }
    flush();
  };
  walk(t.content);
  while (out.length && out[out.length - 1].k === "p" && !out[out.length - 1].x) out.pop();
  return out;
}

const PostIt = {
  avail: location.origin === "http://localhost:47213",
  ids: new Set(), timers: new Map(), polling: false,
  async call(method, path, body, keepalive) {
    const headers = { "X-Quaderno": "1" };
    if (body) headers["Content-Type"] = "application/json";
    const r = await fetch("/postit" + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store", keepalive: !!keepalive });
    if (!r.ok) throw Object.assign(new Error("postit " + r.status), { status: r.status });
    return r.status === 204 ? null : r.json();
  },
  /* re-send of a post-it already on the desktop: Quaderno.exe answers 404 if it was closed meanwhile (✕) */
  update(id, keepalive) {
    return this.call("POST", "", { ...this.payload(id), update: true }, keepalive).catch((e) => { if (e.status === 404) this.ids.delete(id); });
  },
  /* the notes leave this device (sign out, account change, notes erased): every post-it goes */
  async clearAll() {
    if (!this.avail) { WebPostIt.clearAll(); return; }
    let ids = [...this.ids];
    try { const j = await this.call("GET", "/list"); ids = (j && j.ids) || ids; } catch (e) {}
    await Promise.all(ids.map((id) => this.call("DELETE", "/" + encodeURIComponent(id), null, true).catch(() => {})));
    this.ids = new Set();
  },
  /* at start: a post-it whose note is gone or trashed is removed, the others get the latest text */
  reconcile() {
    if (!this.avail) { WebPostIt.render(); return; }
    for (const id of [...this.ids]) {
      const n = S.items.get(id);
      if (!n || n.kind !== "note" || n.trashed) this.drop(id); else this.update(id);
    }
  },
  /* the page is closing: what is still waiting goes now */
  flush() {
    for (const [id, t] of this.timers) { clearTimeout(t); this.update(id, true); }
    this.timers.clear();
  },
  payload(id) {
    const n = S.items.get(id) || {};
    return { id, title: String(n.title || _t("Senza titolo")).slice(0, 300), label: _t("Apri").slice(0, 40), lines: postitLines(n.html) };
  },
  async refresh() {
    if (!this.avail) return;
    try { const j = await this.call("GET", "/list"); this.ids = new Set((j && j.ids) || []); }
    catch (e) { if (e.status === 404 || e.status === 501) this.avail = false; }   // the web version served on the exe's address (for a test), not Quaderno.exe
  },
  async toggle(id) {
    if (!this.avail) return;
    try {
      if (this.ids.has(id)) { await this.call("DELETE", "/" + encodeURIComponent(id)); this.ids.delete(id); toast(_t("Post-it tolto dal desktop")); }
      else { flushEditor(); await this.call("POST", "", this.payload(id)); this.ids.add(id); toast(_t("Nota messa sul desktop")); }
    } catch (e) { toast(_t("Non riesco a parlare con Quaderno.exe: chiudilo e riaprilo.")); }
    paintPostitBtn();
  },
  /* a note on the desktop was saved here or arrived from another device: send it again, a moment later */
  onPut(id, data) {
    if (!this.avail) { WebPostIt.onPut(id, data); return; }
    if ( !this.ids.has(id) || !data || data.kind !== "note") return;
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => {
      this.timers.delete(id);
      const n = S.items.get(id);
      if (!n || n.trashed) this.drop(id);
      else this.update(id);
    }, 1500));
  },
  onRemove(id) { if (!this.avail) WebPostIt.onRemove(id); else if (this.ids.has(id)) this.drop(id); },
  drop(id) { this.ids.delete(id); clearTimeout(this.timers.get(id)); this.call("DELETE", "/" + encodeURIComponent(id)).catch(() => {}); },
  /* "Apri" on a post-it: Quaderno.exe keeps the note's id until the page asks for it */
  async poll() {
    if (this.polling || !S.ready) return;
    this.polling = true;
    try { const j = await this.call("GET", "/open"); if (j && j.id) goNote(j.id); } catch (e) {} finally { this.polling = false; }
  },
  start() {
    if (!this.avail) { WebPostIt.start(); return; }
    this.refresh().then(() => {
      if (!this.avail) { WebPostIt.start(); return; }
      if (S.ready) this.reconcile(); else this.later = true;
    });
    addEventListener("focus", () => this.refresh());
    addEventListener("pagehide", () => this.flush());
    setInterval(() => this.poll(), 2000);
  },
};
window.QuadernoPostIt = { lines: postitLines, get avail() { return PostIt.avail; } };
/* ---------- post-it in the web version (browser on PC, phone) ----------
   Quaderno.exe draws post-its on the Windows desktop; a web page cannot. So, outside the exe:
   - on a PC: yellow post-its float over Quaderno (drag by the top bar, resize from the corner, shrink to the title),
     and one at a time can go "in primo piano" — a small Picture-in-Picture window that stays above every window
     (Edge and Chrome), while Quaderno stays open;
   - on a phone: no post-its at all (the user's choice, 2026-12-13): the button and the menu item are hidden.
   The list, positions and sizes stay on this device (localStorage "quaderno.postits"), like the exe's post-its. */
/* the post-it colours, the same as in Quaderno.exe: key, name, paper, top bar */
const PI_COLORS = [["yellow", _t("Giallo"), "#fff4a3", "#fce77d"], ["pink", _t("Rosa"), "#ffd3de", "#f8b4c6"], ["green", _t("Verde"), "#d4f2c0", "#b7e39c"], ["blue", _t("Azzurro"), "#cde8ff", "#a9d4fa"], ["orange", _t("Arancione"), "#ffddb0", "#fbc685"], ["purple", _t("Lilla"), "#e6d9ff", "#d0bcf8"], ["white", _t("Bianco"), "#fafaf7", "#e8e8e2"]];
const piColor = (k) => PI_COLORS.find((c) => c[0] === k) || PI_COLORS[0];
/* the yellow post-it button next to Home: one click puts the note on the desktop (exe) or makes it a post-it (web) */
function paintPostitBtn() {
  const b = $("#btnPostit"), n = ed.id && S.items.get(ed.id);
  if (!b || !n) return;
  const on = PostIt.avail ? PostIt.ids.has(ed.id) : WebPostIt.has(ed.id);
  b.classList.toggle("is-on", on);
  b.setAttribute("aria-pressed", on ? "true" : "false");
  b.title = PostIt.avail ? (on ? _t("Togli dal desktop") : _t("Metti sul desktop")) : (on ? _t("Togli il post-it") : _t("Metti come post-it"));
  b.setAttribute("aria-label", b.title);
  b.disabled = !!n.trashed;
  b.hidden = !PostIt.avail && WebPostIt.phone;            // no post-its on a phone
}
const WebPostIt = {
  KEY: "quaderno.postits",
  st: { ids: [], pos: {} }, timers: new Map(), pip: null, pipId: null, started: false, z: 1,
  load() { try { const j = JSON.parse(lsGet(this.KEY) || "null"); if (j && Array.isArray(j.ids)) this.st = { ids: j.ids.filter((x) => typeof x === "string").slice(0, 30), pos: j.pos && typeof j.pos === "object" ? j.pos : {} }; } catch (e) {} },
  save() { lsSet(this.KEY, JSON.stringify(this.st)); },
  has(id) { return this.st.ids.includes(id); },
  get phone() { return isNarrow() || matchMedia("(pointer: coarse) and (max-height: 500px)").matches; },
  get pipOk() { return "documentPictureInPicture" in window && !this.phone; },
  note(id) { const n = S.items.get(id); return n && n.kind === "note" && !n.trashed ? n : null; },
  /* the note's text as the exe's post-it shows it: title, paragraphs, lists, check boxes */
  linesHtml(n) {
    return postitLines(n.html).map((l) => {
      if (l.k === "h") return `<p class="pi-h">${esc(l.x)}</p>`;
      if (l.k === "li") return `<p class="pi-li">${esc(l.x)}</p>`;
      if (l.k === "todo") return `<p class="pi-todo${l.done ? " done" : ""}"><span aria-hidden="true">${l.done ? "☑" : "☐"}</span> ${esc(l.x)}</p>`;
      return l.x ? `<p${l.b ? ' class="pi-b"' : ""}>${esc(l.x)}</p>` : '<p class="pi-gap"></p>';
    }).join("") || `<p class="pi-empty">${esc(_t("Nota vuota"))}</p>`;
  },
  start() {
    if (this.started) return;
    this.started = true;
    this.load();
    const layer = document.createElement("div");
    layer.id = "postitLayer"; layer.className = "pi-layer";
    document.body.appendChild(layer);
    layer.addEventListener("click", (e) => this.click(e));
    layer.addEventListener("pointerdown", (e) => this.drag(e));
    const ctx = (e) => { const el = e.target.closest("[data-pi]"); if (!el) return; e.preventDefault(); this.colorMenu(el.dataset.pi, { x: e.clientX, y: e.clientY }); };
    layer.addEventListener("contextmenu", ctx);
    this.ro = new ResizeObserver((ents) => {
      for (const en of ents) {
        const el = en.target, id = el.dataset.pi, p = this.st.pos[id];
        if (!p || p.min || el.hidden) continue;
        const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
        if (w && h && (w !== p.w || h !== p.h)) { p.w = w; p.h = h; clearTimeout(this.rsT); this.rsT = setTimeout(() => this.save(), 300); }
      }
    });
    let mode = this.phone;
    addEventListener("resize", () => { if (this.phone !== mode) { mode = this.phone; this.render(); } else this.clampAll(); });
    if (S.ready) this.render(); else PostIt.later = true;
  },
  toggle(id) {
    if (this.phone) return;                                // no post-its on a phone
    if (this.has(id)) { this.remove(id); toast(_t("Post-it tolto")); return; }
    if (this.st.ids.length >= 30) { toast(_t("Puoi tenere al massimo 30 post-it.")); return; }
    flushEditor();
    this.st.ids.push(id);
    if (!this.st.pos[id]) {
      const k = this.st.ids.length - 1, w = 260, h = 280;
      this.st.pos[id] = { x: Math.max(8, innerWidth - w - 28 - (k % 6) * 26), y: 70 + (k % 6) * 30, w, h };
    }
    this.save(); this.render();
    toast(_t("Post-it aggiunto: lo trovi sopra le note. Trascinalo dove vuoi."));
  },
  remove(id) {
    this.st.ids = this.st.ids.filter((x) => x !== id);
    delete this.st.pos[id];
    if (this.pipId === id) this.closePip();
    this.save(); this.render();
  },
  clearAll() { this.st = { ids: [], pos: {} }; this.save(); this.closePip(); if (this.started) this.render(); },
  onPut(id, data) {
    if (!this.has(id)) return;
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => { this.timers.delete(id); if (!this.note(id)) this.remove(id); else this.render(id); }, 600));
  },
  onRemove(id) { if (this.has(id)) this.remove(id); },
  /* everything, or just one post-it after its note changed */
  render(only) {
    if (!this.started) return;
    paintPostitBtn();
    const gone = this.st.ids.filter((id) => S.ready && !this.note(id));
    if (gone.length) { gone.forEach((id) => { delete this.st.pos[id]; }); this.st.ids = this.st.ids.filter((id) => !gone.includes(id)); this.save(); }
    const layer = $("#postitLayer");
    if (this.phone) {                                      // a phone shows no post-its; they come back on a PC-sized screen
      [...layer.children].forEach((el) => this.ro.unobserve(el));
      layer.innerHTML = "";
      if (this.pip) this.closePip();
      return;
    }
    const ids = only ? [only] : this.st.ids;
    if (!only) [...layer.children].forEach((el) => { if (!this.has(el.dataset.pi)) { this.ro.unobserve(el); el.remove(); } });
    for (const id of ids) {
      const n = this.note(id); if (!n) continue;
      let el = layer.querySelector(`[data-pi="${CSS.escape(id)}"]`);
      if (!el) {
        el = document.createElement("section");
        el.className = "pi"; el.dataset.pi = id; el.setAttribute("aria-label", _t("Post-it"));
        el.innerHTML = `<header class="pi-top" title="${esc(_t("Trascina per spostare"))}"><b class="pi-title"></b>`
          + (this.pipOk ? `<button type="button" data-pip="${esc(id)}" title="${esc(_t("Tieni in primo piano su tutte le finestre"))}" aria-label="${esc(_t("Tieni in primo piano su tutte le finestre"))}"><svg class="ic"><use href="#i-windows"/></svg></button>` : "")
          + `<button type="button" data-pim="${esc(id)}" class="pi-minb"></button>`
          + `<button type="button" data-pix="${esc(id)}" title="${esc(_t("Togli il post-it"))}" aria-label="${esc(_t("Togli il post-it"))}">✕</button></header>`
          + `<div class="pi-body"></div><footer class="pi-foot"><button type="button" class="pi-go" data-pio="${esc(id)}">${esc(_t("Apri"))}</button></footer><div class="pi-curl" title="${esc(_t("Trascina per cambiare la misura"))}"></div>`;
        layer.appendChild(el);
        this.ro.observe(el);
      }
      const p = this.st.pos[id] || (this.st.pos[id] = { x: 40, y: 80, w: 260, h: 280 });
      el.querySelector(".pi-title").textContent = n.title || _t("Senza titolo");
      el.querySelector(".pi-body").innerHTML = this.linesHtml(n);
      el.classList.toggle("min", !!p.min);
      const col = piColor(p.c); el.style.setProperty("--pi-paper", col[2]); el.style.setProperty("--pi-bar", col[3]);
      const mb = el.querySelector(".pi-minb"), ml = p.min ? _t("Allarga") : _t("Riduci");
      mb.textContent = p.min ? "▢" : "–"; mb.title = ml; mb.setAttribute("aria-label", ml);
      el.hidden = this.pipId === id;
      el.style.left = p.x + "px"; el.style.top = p.y + "px";
      el.style.width = p.w + "px"; el.style.height = p.min ? "" : p.h + "px";
      this.clamp(el, p);
      if (this.pipId === id) this.fillPip();
    }
  },
  /* on: the post-it goes in the always-on-top window (one at a time); off: back over the notes */
  setOnTop(id, on) {
    if (on) { this.openPip(id); return; }
    if (this.pipId === id) { this.closePip(); this.render(); }
  },
  setColor(id, k) { const p = this.st.pos[id]; if (p) { p.c = k; this.save(); this.render(); } },
  /* right click: the colours, always on top or not, then open / remove */
  colorMenu(id, at) {
    const p = this.st.pos[id] || (this.st.pos[id] = { x: 40, y: 80, w: 260, h: 280 });
    const cur = piColor(p.c)[0];
    openMenu(at, [
      { head: _t("Colore del post-it") },
      ...PI_COLORS.map(([k, label]) => ({ label: label, swatch: "pc-" + k, k: k === cur ? "✓" : "", action: () => this.setColor(id, k) })),
      "-",
      { label: _t("Sempre in primo piano"), icon: "i-windows", k: this.pipId === id ? "✓" : "", action: () => this.setOnTop(id, this.pipId !== id) },
      "-",
      { label: _t("Apri la nota"), icon: "i-fwd", action: () => goNote(id) },
      { label: _t("Togli il post-it"), icon: "i-trash", action: () => { this.remove(id); toast(_t("Post-it tolto")); } },
    ]);
  },
  clamp(el, p) {
    const w = el.offsetWidth || p.w, h = el.offsetHeight || 40;
    const x = Math.max(4 - w + 90, Math.min(p.x, innerWidth - 90)), y = Math.max(4, Math.min(p.y, innerHeight - 36));
    if (x !== p.x || y !== p.y) { p.x = x; p.y = y; el.style.left = x + "px"; el.style.top = y + "px"; }
  },
  clampAll() { $$("#postitLayer .pi").forEach((el) => { const p = this.st.pos[el.dataset.pi]; if (p) this.clamp(el, p); }); },
  click(e) {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.pio) { goNote(d.pio); return; }
    if (d.pix) { this.remove(d.pix); toast(_t("Post-it tolto")); return; }
    if (d.pim) { const p = this.st.pos[d.pim]; if (p) { p.min = !p.min; this.save(); this.render(d.pim); } return; }
    if (d.pip) this.openPip(d.pip);
  },
  /* drag by the top bar; the post-it comes to the front */
  drag(e) {
    const el = e.target.closest(".pi");
    if (el) el.style.zIndex = ++this.z;               // bring it to the front (moving the node would swallow the click)
    const curl = e.target.closest(".pi-curl");
    if (curl && e.button === 0) { this.resize(e, el, curl); return; }
    const top = e.target.closest(".pi-top");
    if (!top || e.target.closest("button") || e.button !== 0) return;
    const id = el.dataset.pi, p = this.st.pos[id];
    if (!p) return;
    e.preventDefault();
    const sx = e.clientX - p.x, sy = e.clientY - p.y;
    top.setPointerCapture(e.pointerId);
    el.classList.add("moving");
    const mv = (ev) => { p.x = Math.round(ev.clientX - sx); p.y = Math.round(ev.clientY - sy); el.style.left = p.x + "px"; el.style.top = p.y + "px"; };
    const up = () => { top.removeEventListener("pointermove", mv); top.removeEventListener("pointerup", up); top.removeEventListener("pointercancel", up); el.classList.remove("moving"); this.clamp(el, p); this.save(); };
    top.addEventListener("pointermove", mv); top.addEventListener("pointerup", up); top.addEventListener("pointercancel", up);
  },
  /* drag the curled corner: the size (limits in the CSS) is kept by the ResizeObserver in start() */
  resize(e, el, curl) {
    e.preventDefault();
    const dw = el.offsetWidth - e.clientX, dh = el.offsetHeight - e.clientY;
    curl.setPointerCapture(e.pointerId);
    const mv = (ev) => { el.style.width = Math.max(180, ev.clientX + dw) + "px"; el.style.height = Math.max(120, ev.clientY + dh) + "px"; };
    const up = () => { curl.removeEventListener("pointermove", mv); curl.removeEventListener("pointerup", up); curl.removeEventListener("pointercancel", up); };
    curl.addEventListener("pointermove", mv); curl.addEventListener("pointerup", up); curl.addEventListener("pointercancel", up);
  },
  /* one post-it at a time in a small window that stays above every window (Document Picture-in-Picture) */
  async openPip(id) {
    if (!this.pipOk) { toast(_t("Il tuo browser non ha la finestra in primo piano: usa Edge o Chrome sul PC.")); return; }
    const p = this.st.pos[id] || { w: 260, h: 280 };
    try {
      if (this.pip) this.closePip();
      const w = await documentPictureInPicture.requestWindow({ width: Math.max(220, p.w), height: Math.max(200, p.h) });
      this.pip = w; this.pipId = id;
      const doc = w.document;
      doc.title = _t("Post-it");
      const st = doc.createElement("style");
      st.textContent = PIP_CSS;
      doc.head.appendChild(st);
      doc.body.innerHTML = `<main class="pp"><header><b class="pp-title"></b><button type="button" class="pp-x" title="${esc(_t("Rimetti sopra le note"))}" aria-label="${esc(_t("Rimetti sopra le note"))}">✕</button></header><div class="pp-body"></div><footer><button type="button" class="pp-go">${esc(_t("Apri"))}</button></footer></main>`;
      doc.querySelector(".pp-x").onclick = () => w.close();
      doc.querySelector(".pp-go").onclick = () => { try { window.focus(); } catch (e) {} goNote(this.pipId); };
      doc.addEventListener("contextmenu", (e) => { e.preventDefault(); this.pipMenu(e.clientX, e.clientY); });
      doc.addEventListener("click", (e) => { const m = doc.querySelector(".pp-menu"); if (m && !m.contains(e.target)) m.remove(); });
      doc.addEventListener("keydown", (e) => { const m = doc.querySelector(".pp-menu"); if (m && e.key === "Escape") m.remove(); });
      w.addEventListener("pagehide", () => { if (this.pip === w) { this.pip = null; this.pipId = null; this.render(); } });
      this.fillPip();
      this.render();
    } catch (e) { toast(_t("Non riesco ad aprire la finestra in primo piano.")); }
  },
  fillPip() {
    if (!this.pip) return;
    const n = this.note(this.pipId), doc = this.pip.document;
    if (!n) { this.closePip(); return; }
    doc.querySelector(".pp-title").textContent = n.title || _t("Senza titolo");
    const col = piColor((this.st.pos[this.pipId] || {}).c);
    doc.documentElement.style.setProperty("--pi-paper", col[2]); doc.documentElement.style.setProperty("--pi-bar", col[3]);
    doc.querySelector(".pp-body").innerHTML = this.linesHtml(n);
  },
  /* the same menu inside the always-on-top window, which is a page of its own */
  pipMenu(x, y) {
    const w = this.pip, id = this.pipId;
    if (!w) return;
    const doc = w.document, cur = piColor((this.st.pos[id] || {}).c)[0];
    const old = doc.querySelector(".pp-menu"); if (old) old.remove();
    const m = doc.createElement("div");
    m.className = "pp-menu";
    m.innerHTML = `<div class="pp-cols">${PI_COLORS.map(([k, label, paper, bar]) => `<button type="button" data-c="${k}" class="${k === cur ? "on" : ""}" title="${esc(label)}" aria-label="${esc(label)}" style="background:${paper};border-color:${bar}"></button>`).join("")}</div>`
      + `<button type="button" data-a="top">✓ ${esc(_t("Sempre in primo piano"))}</button><button type="button" data-a="del">${esc(_t("Togli il post-it"))}</button>`;
    doc.body.appendChild(m);
    m.style.left = Math.max(4, Math.min(x, w.innerWidth - m.offsetWidth - 4)) + "px";
    m.style.top = Math.max(4, Math.min(y, w.innerHeight - m.offsetHeight - 4)) + "px";
    m.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      m.remove();
      if (b.dataset.c) this.setColor(id, b.dataset.c);
      else if (b.dataset.a === "top") this.setOnTop(id, false);
      else this.remove(id);
    };
  },
  closePip() { const w = this.pip; this.pip = null; this.pipId = null; if (w) try { w.close(); } catch (e) {} },
};
const PIP_CSS = `html,body{margin:0;height:100%;background:var(--pi-paper,#fff4a3);color:#3b3520;font:14px/1.4 "Segoe UI",system-ui,sans-serif}
.pp{display:flex;flex-direction:column;height:100%}
.pp header{display:flex;align-items:center;gap:6px;padding:8px 8px 6px 12px;background:var(--pi-bar,#fce77d);border-bottom:1px solid rgba(0,0,0,.08)}
.pp-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14.5px}
.pp button{border:0;background:none;color:inherit;font:inherit;cursor:pointer;border-radius:6px}
.pp-x{width:26px;height:26px}.pp-x:hover{background:rgba(0,0,0,.08)}
.pp-body{flex:1;overflow:auto;padding:8px 12px}
.pp-body p{margin:0 0 3px}.pi-h{font-weight:700;font-size:15px;margin-top:4px!important}.pi-b{font-weight:700}
.pi-li::before{content:"•  "}.pi-todo.done{color:#8a8160;text-decoration:line-through}.pi-gap{height:8px}.pi-empty{color:#8a8160;font-style:italic}
.pp footer{padding:6px 10px 10px;text-align:right}
.pp-go{background:#3b3520!important;color:#fffbe6!important;padding:5px 14px;font-weight:600}
.pp-menu{position:fixed;z-index:9;background:#fff;color:#2a2412;border:1px solid #cfc9b4;border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.28);padding:5px;display:flex;flex-direction:column}
.pp-menu>button{border:0;background:none;color:inherit;font:inherit;border-radius:5px;cursor:pointer;text-align:left;padding:6px 10px;font-size:13px}.pp-menu>button:hover{background:#f0eee6}
.pp-cols{display:flex;gap:4px;padding:5px}.pp-cols button{border-radius:5px;cursor:pointer;width:20px;height:20px;padding:0;border:2px solid}.pp-cols button.on{outline:2px solid #3b3520;outline-offset:1px}`;


/* ---------- search palette ---------- */
const pal = { items: [], sel: 0 };
function openPalette(q = "") {
  closeMenu(); closeDrawer();
  $("#palette").hidden = false;
  const inp = $("#palInput");
  inp.value = q;
  renderPalette();
  setTimeout(() => inp.focus(), 0);
}
function closePalette() { $("#palette").hidden = true; }
function renderPalette() {
  const q = $("#palInput").value.trim(), terms = norm(q).split(/\s+/).filter(Boolean);
  const match = (s) => terms.every((t) => norm(s).includes(t));
  const res = [];
  const add = (h, it) => res.push({ ...it, h: res.some((r) => r.group === h) ? null : h, group: h });
  if (q) add(_t("Cerca"), { icon: "i-search", title: `${_t("Cerca “")}${q}${_t("” in tutte le note")}`, sub: _t("Mostra i risultati nell'elenco delle note"), run: () => { flushEditor(); S.filter = { type: "all" }; S.query = q; $("#search").value = q; showView(); const v = visibleNotes(); if (!isNarrow() && v[0]) openNote(v[0].id); else setView("list"); } });
  const pq = parseQuery(q);
  const ns = notes().filter((n) => !n.trashed && matchQuery(n, pq)).sort(byUpdated).slice(0, terms.length ? 25 : 8);
  ns.forEach((n) => add(terms.length ? _t("Note") : _t("Note recenti"), { icon: n.isTemplate ? "i-tpl" : "i-notes", title: n.title || _t("Senza titolo"), sub: [containerName(n), parsed(n.id, n.html).text.slice(0, 90)].filter(Boolean).join(" · "), run: () => goNote(n.id) }));
  if (terms.length) {
    notebooks().filter((nb) => match(nb.name || "")).slice(0, 5).forEach((nb) => add(_t("Taccuini"), { icon: "i-book", title: nb.name, run: () => setFilter({ type: "notebook", id: nb.id }) }));
    spaces().filter((s) => match(s.name || "")).slice(0, 5).forEach((s) => add(_t("Spazi"), { icon: "i-space", title: s.name, run: () => setFilter({ type: "space", id: s.id }) }));
    [...allTags().keys()].filter(match).slice(0, 6).forEach((t) => add(_t("Tag"), { icon: "i-tag", title: t, run: () => setFilter({ type: "tag", tag: t }) }));
    tasks().filter((t) => match(t.title || "")).slice(0, 6).forEach((t) => add(_t("Attività"), { icon: "i-task", title: t.title, sub: t.due ? _t("Scadenza: ") + dueLabel(t.due) : "", run: () => editTask(t.id) }));
    events().filter((e) => match(e.title || "")).slice(0, 6).forEach((e) => add(_t("Eventi"), { icon: "i-cal", title: e.title, sub: dueLabel(e.date) + (e.time ? " " + e.time : ""), run: () => editEvent(e.id) }));
  } else {
    SECTIONS.filter((s) => !s.cloud || sharedOn()).forEach((s) => add(_t("Vai a"), { icon: s.icon, title: s.label, run: () => setFilter(goFilter(s.key)) }));
  }
  pal.items = res; pal.sel = 0;
  $("#palList").innerHTML = res.length ? res.map((r, i) => (r.h ? `<div class="pal-h">${esc(r.h)}</div>` : "") + `<button type="button" class="pal-item${i === 0 ? " sel" : ""}" role="option" aria-selected="${i === 0}" data-i="${i}">${ic(r.icon)}<span class="tx"><b>${esc(r.title)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span></button>`).join("") : `<div class="empty-s" style="padding:14px">${_t("Nessun risultato.")}</div>`;
}
function palSelect(i) {
  const items = $$(".pal-item", $("#palList"));
  if (!items.length) return;
  pal.sel = (i + items.length) % items.length;
  items.forEach((b, k) => { b.classList.toggle("sel", k === pal.sel); b.setAttribute("aria-selected", k === pal.sel); });
  items[pal.sel].scrollIntoView({ block: "nearest" });
}
function palRun(i) { const it = pal.items[i]; closePalette(); if (it) it.run(); }

/* ---------- pages ---------- */
function pgHead(title, acts = "", eyebrow = "") {
  return `<div class="pg-head"><button class="icon-btn menu-btn" type="button" data-pg="menu" aria-label="${_t("Apri il menu")}">${ic("i-menu")}</button><div class="ttl">${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ""}<h1>${esc(title)}</h1></div>${acts ? `<div class="acts">${acts}</div>` : ""}</div>`;
}
function miniCard(n) {
  const p = parsed(n.id, n.html), pa = paperAttrs(n);
  return `<button class="mini${pa.cls}"${pa.attr} type="button" data-note="${esc(n.id)}"><b>${esc(n.title || _t("Senza titolo"))}</b><span>${esc(p.text.slice(0, 160)) || emptySnip(p)}</span><small>${esc(relDate(n.updatedAt))}${containerName(n) ? " · " + esc(containerName(n)) : ""}</small></button>`;
}
/* full: the Attività page, with the sub-tasks listed under the task and a + to add one. Elsewhere only the "2/3" count. */
function taskRow(t, full, inNote) {
  const n = !inNote && t.noteId && S.items.get(t.noteId), ro = S.readOnly, subs = subsOf(t), cnt = subCount(t);
  const row = `<div class="row-i${t.done ? " done" : ""}${full && subs.length ? " has-subs" : ""}"><button class="chk${t.done ? " on" : ""}" type="button" data-task-toggle="${esc(t.id)}" aria-pressed="${!!t.done}" aria-label="${t.done ? _t("Segna da fare") : _t("Segna come fatta")}: ${esc(t.title)}"${ro ? " disabled" : ""}></button><button class="grow" type="button" data-task-edit="${esc(t.id)}" title="${_t("Modifica")}">${esc(t.title || _t("Senza titolo"))}</button>${cnt ? `<span class="sub-n" title="${_t("Sottoattività fatte")}">${cnt}</span>` : ""}${full && !ro && !t.done ? `<button class="link-btn sub-add" type="button" data-sub-add="${esc(t.id)}" title="${_t("Aggiungi una sottoattività")}" aria-label="${_t("Aggiungi una sottoattività a:")} ${esc(t.title)}">${ic("i-plus", "ic sm")}</button>` : ""}${n && n.kind === "note" ? `<button class="link-btn" type="button" data-note="${esc(t.noteId)}" title="${_t("Apri “")}${esc(n.title || _t("Senza titolo"))}”">${ic("i-notes", "ic sm")}</button>` : ""}${t.due ? `<span class="due${dueClass(t.due, t.done)}">${esc(dueLabel(t.due))}</span>` : ""}${inNote && !ro ? `<button class="link-btn nt-x" type="button" data-task-unlink="${esc(t.id)}" title="${_t("Togli dalla nota (l'attività resta)")}" aria-label="${_t("Togli dalla nota:")} ${esc(t.title)}">×</button>` : ""}</div>`;
  if (!full || !subs.length) return row;
  return row + `<div class="subs" role="group" aria-label="${_t("Sottoattività di")} ${esc(t.title)}">${subs.map((s) => `<div class="row-i sub${s.done ? " done" : ""}"><button class="chk${s.done ? " on" : ""}" type="button" data-sub-toggle="${esc(t.id)}|${esc(s.id)}" aria-pressed="${!!s.done}" aria-label="${s.done ? _t("Segna da fare") : _t("Segna come fatta")}: ${esc(s.title)}"${ro ? " disabled" : ""}></button><button class="grow" type="button" data-sub-edit="${esc(t.id)}|${esc(s.id)}" title="${_t("Modifica")}">${esc(s.title || _t("Senza titolo"))}</button></div>`).join("")}</div>`;
}
function agendaRow(x) {
  const attr = x.k === "ev" ? `data-ev="${esc(x.id)}"` : x.k === "ol" ? `data-ol="${esc(x.id)}"` : x.k === "rem" ? `data-note="${esc(x.id)}"` : `data-task-edit="${esc(x.id)}"`;
  return `<div class="row-i"><span class="due${x.date === todayStr() ? " today" : ""}">${esc(dueLabel(x.date))}${x.time ? " " + esc(x.time) : ""}</span>${ic(x.k === "ev" || x.k === "ol" ? "i-cal" : x.k === "rem" ? "i-bell" : "i-task", x.k === "ol" ? "ic sm ol-ic" : "ic sm")}<button class="grow" type="button" ${attr}${x.k === "ol" ? _t(' title="Dal calendario Outlook"') : ""}>${esc(x.title || _t("Senza titolo"))}</button></div>`;
}

function pageHome() {
  const hr = new Date().getHours();
  const greet = (hr < 13 ? _t("Buongiorno") : hr < 18 ? _t("Buon pomeriggio") : _t("Buonasera")) + (S.myName ? ", " + S.myName.split(" ")[0] : "");
  const ro = S.readOnly;
  const custom = Array.isArray(P().homeNotes), box = P().homeBox;
  const homeNotes = homeIds().map((id) => ({ id, ...S.items.get(id) }));
  const boxStyle = box && (box.h || box.w) ? ` style="${box.h ? "height:" + Math.round(box.h) + "px;" : ""}${box.w ? "width:" + Math.round(box.w) + "px" : ""}"` : "";
  const hActs = (ro ? "" : `<button class="link-btn" type="button" data-pg="home-add">${ic("i-plus", "ic sm")}${_t("Aggiungi")}</button>`)
    + (!ro && custom ? `<button class="link-btn" type="button" data-pg="home-reset" title="${_t("Torna a mostrare le note modificate più di recente")}">${_t("Più recenti")}</button>` : "")
    + (!ro && box ? `<button class="link-btn" type="button" data-pg="home-autosize" title="${_t("Torna alla misura automatica")}">${_t("Misura automatica")}</button>` : "")
    + `<button class="link-btn" type="button" data-go="all">${_t("Vedi tutte")}</button>`;
  const notesW = `<section class="w wide" data-wbox="notes"><header><h2>${custom || featuredIds().length ? _t("Note in Home") : _t("Note recenti")}</h2><span class="acts-h">${hActs}</span></header><div class="mini-box mini-notes${box ? " sized" : ""}" id="miniBox"${boxStyle}>${ro ? "" : `<div class="mini new nw"><button class="nw-main" type="button" data-pg="new-note">${ic("i-plus")}${_t("Nuova nota")}</button><span class="nw-q"><button class="qn-pen" type="button" data-pg="new-sketch" title="${_t("Nuova nota a mano: pennino o dito")}">${ic("i-pen")}${_t("Schizzo")}</button><button class="qn-mic" type="button" data-pg="new-voice" title="${_t("Nuova nota vocale")}">${ic("i-mic")}${_t("Vocale")}</button></span></div>`}${agCovers(homeNotes).map((n, i, a) => tileCard(n, ro, a.cv[i])).join("")}</div>${!homeNotes.length ? `<div class="empty-s">${custom ? _t("Hai tolto tutte le note dalla Home: usa Aggiungi per rimetterne.") : _t("Ancora nessuna nota.")}</div>` : ""}${ro ? "" : `<p class="pg-note">${_t("Trascina ⠿ per spostare un riquadro, × per toglierlo dalla Home (la nota resta). Per cambiare la misura del riquadro trascinane l'angolo in basso a destra.")}</p>`}</section>`;
  const open = tasks().filter((x) => !x.done).sort(byDue).slice(0, 7);
  const tasksW = `<section class="w" data-wbox="tasks"><header>${boxGrip("tasks", _t("Attività"))}<h2>${_t("Attività")}</h2><button class="link-btn" type="button" data-go="tasks">${_t("Apri")}</button></header>${ro ? "" : `<form class="add-row" data-form="quick-task"><input class="field" name="t" type="text" placeholder="${_t("Aggiungi un'attività e premi Invio")}" autocomplete="off" aria-label="${_t("Nuova attività")}"></form>`}<div class="rows">${open.length ? open.map((x) => taskRow(x)).join("") : `<div class="empty-s">${_t("Nessuna attività da fare.")}</div>`}</div></section>`;
  extEnsure(todayStr(), addDays(todayStr(), 14));
  const up = agenda(todayStr(), 14).slice(0, 7);
  const calW = `<section class="w" data-wbox="cal"><header>${boxGrip("cal", _t("Prossimi 14 giorni"))}<h2>${_t("Prossimi 14 giorni")}</h2><button class="link-btn" type="button" data-go="calendar">${_t("Calendario")}</button></header><div class="rows">${up.length ? up.map(agendaRow).join("") : `<div class="empty-s">${_t("Niente in programma.")}${ro ? "" : ` <button class="link-btn" type="button" data-pg="new-event">${_t("Aggiungi un evento")}</button>`}</div>`}</div></section>`;
  const rems = activeReminders().slice(0, 7);
  const remW = rems.length ? `<section class="w" data-wbox="rem"><header>${boxGrip("rem", _t("Promemoria"))}<h2>${_t("Promemoria")}</h2><button class="link-btn" type="button" data-go="reminders">${_t("Tutti")}</button></header><div class="rows">${rems.map((n) => `<div class="row-i"><span class="due${n.reminder < Date.now() ? " late" : ymd(new Date(n.reminder)) === todayStr() ? " today" : ""}">${esc(remText(n))}</span><button class="grow" type="button" data-note="${esc(n.id)}">${esc(n.title || _t("Senza titolo"))}</button>${ro ? "" : `<button class="link-btn" type="button" data-rem-done="${esc(n.id)}">${_t("Fatto")}</button>`}</div>`).join("")}</div></section>` : "";
  const padW = `<section class="w pad" data-wbox="pad"><header>${boxGrip("pad", _t("Blocco appunti"))}<h2>${_t("Blocco appunti")}</h2>${ro ? "" : `<button class="link-btn" type="button" data-pg="scratch-note">${_t("Trasforma in nota")}</button>`}</header><textarea class="scratch" id="scratch" placeholder="${_t("Annota qualcosa al volo…")}" aria-label="${_t("Blocco appunti")}"${ro ? " readonly" : ""}>${esc(P().scratch || "")}</textarea></section>`;
  return HERO.html(greet, cap(fLong.format(new Date())), heroSub(), WX.html()) + `<div class="widgets">${homeOrder().map((k) => ({ notes: notesW, tasks: tasksW, rem: remW, cal: calW, pad: padW })[k]).join("")}</div>`;
}
/* The boxes of the Home can be moved by their handle; the order is kept in prefs.homeOrder. The notes box has no handle,
   but the others can go above or below it. */
const HOME_BOXES = ["notes", "tasks", "rem", "cal", "pad"];
function homeOrder() {
  const o = Array.isArray(P().homeOrder) ? [...new Set(P().homeOrder)].filter((k) => HOME_BOXES.includes(k)) : [];
  return [...o, ...HOME_BOXES.filter((k) => !o.includes(k))];
}
function saveHomeOrder(shown) { // boxes not on screen now (Promemoria when empty) stay after the box they followed
  const old = homeOrder(), next = [...shown];
  old.forEach((k, i) => { if (!next.includes(k)) next.splice(i ? next.indexOf(old[i - 1]) + 1 : 0, 0, k); });
  setPrefs({ homeOrder: next });
  renderPage(true);
}
const boxGrip = (k, name) => S.readOnly ? "" : `<button class="w-grip" type="button" data-wgrip="${k}" aria-label="${_t("Sposta il riquadro")} ${esc(name)}${_t(": trascina o usa le frecce")}" title="${_t("Trascina per spostare il riquadro")}">⠿</button>`;

/* ---------- Home banner: a random nature photo (a drawn landscape while it loads, or if photos can't be reached) ---------- */
const HERO_IDS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 28, 29, 33, 46, 54, 62, 93, 95, 107, 110, 112, 127, 128, 147, 162, 165, 166, 176, 177, 179];
const HERO = {
  id: 0, ok: false, seed: 1, src: "",
  next() {
    const prev = this.id;
    do this.id = HERO_IDS[Math.floor(Math.random() * HERO_IDS.length)]; while (this.id === prev);
    this.seed = 1 + Math.floor(Math.random() * 1e9); this.ok = false; this.src = "";
    const id = this.id, narrow = innerWidth < 700;
    const u = `https://picsum.photos/id/${id}/${narrow ? 1000 : 1800}/${narrow ? 560 : 520}`;
    const im = new Image();
    im.onload = () => {
      if (this.id !== id) return;
      this.ok = true; this.src = u;
      const el = $("#heroImg");
      if (el) { el.style.backgroundImage = `url("${u}")`; el.classList.add("on"); }
    };
    im.src = u;
  },
  html(title, eyebrow, sub, acts) {
    if (!this.id) this.next();
    const img = this.ok ? ` style="background-image:url(&quot;${esc(this.src)}&quot;)"` : "";
    return `<div class="hero"><div class="hero-art" aria-hidden="true">${landscapeSvg(this.seed)}</div><div class="hero-img${this.ok ? " on" : ""}" id="heroImg"${img}></div><div class="hero-shade"></div>`
      + `<div class="hero-in"><div class="hero-top"><button class="icon-btn menu-btn" type="button" data-pg="menu" aria-label="${_t("Apri il menu")}">${ic("i-menu")}</button><div class="acts">${acts}</div></div>`
      + `<div class="hero-bot"><div class="ttl"><div class="eyebrow">${esc(eyebrow)}<time class="hero-clock" id="heroClock">${hm(new Date())}</time></div><h1>${esc(title)}</h1>${sub ? `<div class="hero-sub">${esc(sub)}</div>` : ""}</div>`
      + `<button class="hero-btn" type="button" data-pg="hero-next" title="${_t("Cambia immagine")}" aria-label="${_t("Cambia immagine")}">${ic("i-image", "ic sm")}</button></div></div></div>`;
  },
};
/* Mountains, hills and sky in the colours of the time of day: always available, also offline. */
function landscapeSvg(seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const hr = new Date().getHours(), night = hr >= 20 || hr < 6, warm = !night && (hr < 9 || hr >= 17);
  const sky = night ? ["#0d1b3a", "#34507f", "#f3eed2"] : warm ? ["#ee8a5e", "#fdd6a0", "#fff4c8"] : ["#4f97e3", "#d2e9ff", "#fff8d8"];
  const sets = [["#8fa9c8", "#5f83aa", "#3f6187", "#27445f"], ["#a3bf9f", "#6f9a72", "#4b7a52", "#2f5638"], ["#bcaecd", "#8b7fae", "#62598a", "#3d3866"], ["#a9c7cb", "#77a3a8", "#4f7f86", "#2f5a60"]];
  const cols = sets[Math.floor(rnd() * sets.length)], W = 1200, H = 320;
  let hills = "";
  cols.forEach((c, i) => {
    const base = 150 + i * 42, amp = 74 - i * 13, n = 6 + i * 3;
    let d = `M0 ${H}L0 ${base - Math.round(rnd() * amp * .6)}`;
    for (let k = 1; k <= n; k++) d += `L${Math.round((W * k) / n)} ${Math.round(base - rnd() * amp + amp * .3)}`;
    hills += `<path d="${d}L${W} ${H}Z" fill="${c}"/>`;
  });
  const cx = Math.round(180 + rnd() * 840), cy = Math.round(62 + rnd() * 40);
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="heroSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#heroSky)"/><circle cx="${cx}" cy="${cy}" r="${night ? 20 : 32}" fill="${sky[2]}" opacity=".92"/>${hills}</svg>`;
}

/* ---------- Home: Google News headlines scrolling at the bottom ----------
   Google News has no CORS, so the public feed goes through rss2json (it only receives the feed address). */
const NEWS_FEED = L10N.lang === "en" ? "https://news.google.com/rss?hl=en-GB&gl=GB&ceid=GB:en" : "https://news.google.com/rss?hl=it&gl=IT&ceid=IT:it";
const NEWS_SITE = L10N.lang === "en" ? "https://news.google.com/?hl=en-GB&gl=GB&ceid=GB:en" : "https://news.google.com/?hl=it&gl=IT&ceid=IT:it";
const reduceMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
const NEWS = {
  items: [], at: 0, tried: 0, busy: false, err: false, x: 0, raf: 0, last: 0, paused: false,
  init() { try { const c = JSON.parse(lsGet("quaderno.news") || "null"); if (c && Array.isArray(c.items)) { this.items = c.items; this.at = c.at || 0; } } catch (e) {} },
  async refresh(force) {
    const now = Date.now();
    if (this.busy || (!force && (now - this.at < 15 * 60000 || now - this.tried < 5 * 60000))) return;
    this.busy = true; this.tried = now;
    try {
      const r = await fetch("https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(NEWS_FEED));
      const j = await r.json();
      if (!j || j.status !== "ok" || !Array.isArray(j.items)) throw new Error("feed");
      const items = j.items.map((it) => {
        const t = String(it.title || ""), i = t.lastIndexOf(" - ");
        return { t: (i > 0 ? t.slice(0, i) : t).trim(), s: i > 0 ? t.slice(i + 3).trim() : "", u: String(it.link || "") };
      }).filter((x) => x.t && /^https:\/\//.test(x.u)).slice(0, 25);
      if (items.length) { this.items = items; this.at = Date.now(); this.err = false; lsSet("quaderno.news", JSON.stringify({ items, at: this.at })); }
    } catch (e) { this.err = true; }
    this.busy = false;
    this.paint();
  },
  inner() {
    if (!this.items.length) return `<span class="nb-msg">${this.err ? _t("Notizie non raggiungibili in questo momento.") : _t("Carico le notizie…")} <button class="link-btn" type="button" data-url="${esc(NEWS_SITE)}">${_t("Apri Google News")}</button></span>`;
    const sep = '<span class="nb-sep" aria-hidden="true">•</span>';
    const list = (dup) => this.items.map((n) => `<button type="button" class="nb-i" data-url="${esc(n.u)}"${dup ? ' tabindex="-1"' : ""} title="${esc(n.s ? _t("Apri la notizia su ") + n.s : _t("Apri la notizia"))}">${esc(n.t)}${n.s ? `<small>${esc(n.s)}</small>` : ""}</button>`).join(sep) + sep;
    return list(false) + (reduceMotion() ? "" : `<span class="nb-dup" aria-hidden="true">${list(true)}</span>`);
  },
  html() { return `<div class="newsbar" id="newsBar" role="region" aria-label="${_t("Notizie da Google News")}"><button class="nb-tag" type="button" data-url="${esc(NEWS_SITE)}" title="${_t("Apri Google News")}">${ic("i-news", "ic sm")}<span>${_t("Notizie")}</span></button><div class="nb-view"><div class="nb-track" id="nbTrack">${this.inner()}</div></div></div>`; },
  paint() { const tr = $("#nbTrack"); if (!tr) return; tr.innerHTML = this.inner(); this.x = 0; this.start(); },
  start() {
    const bar = $("#newsBar"), tr = $("#nbTrack");
    if (!bar || !tr) return;
    const hold = (v) => () => { this.paused = v; };
    bar.onpointerenter = (e) => { if (e.pointerType === "mouse") this.paused = true; };
    bar.onpointerleave = hold(false); bar.onfocusin = hold(true); bar.onfocusout = hold(false);
    tr.style.transform = `translateX(${this.x}px)`;
    if (!this.raf && this.items.length && !reduceMotion()) { this.last = 0; this.raf = requestAnimationFrame((t) => this.tick(t)); }
  },
  tick(ts) {
    const tr = $("#nbTrack"), dup = tr && tr.querySelector(".nb-dup");
    if (!dup) { this.raf = 0; return; }            // Home closed: stop until it opens again
    const dt = this.last ? Math.min(80, ts - this.last) : 0;
    this.last = ts;
    if (!this.paused) {
      this.x -= dt * 0.055;
      const w = dup.offsetLeft;
      if (w > 0 && -this.x >= w) this.x += w;
      tr.style.transform = `translateX(${this.x.toFixed(1)}px)`;
    }
    this.raf = requestAnimationFrame((t) => this.tick(t));
  },
};
NEWS.init();

function pageTasks() {
  const list = tasks(), t0 = todayStr(), ro = S.readOnly;
  const open = list.filter((x) => !x.done).sort(byDue), done = list.filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const groups = [[_t("In ritardo"), open.filter((x) => x.due && x.due < t0)], [_t("Oggi"), open.filter((x) => x.due === t0)], [_t("Prossime"), open.filter((x) => x.due && x.due > t0)], [_t("Senza scadenza"), open.filter((x) => !x.due)]];
  let h = pgHead(_t("Attività"), "", open.length === 1 ? _t("1 da fare") : open.length + _t(" da fare"));
  if (TODO.on) h += `<p class="pg-note">${ic("i-task", "ic sm")} ${_t("Sincronizzate con")} <b>${_t("Microsoft To Do")}</b> (${esc((TODO.cfg.lists || []).map((l) => (TODO.cfg.names || {})[l] || _t("lista")).join(", "))}) · ${TODO.busy ? _t("sincronizzo…") : TODO.err ? _t("l'ultimo tentativo non è riuscito") : TODO.last ? _t("aggiornate ") + esc(relDate(TODO.last)) : _t("in attesa")} <button class="link-btn" type="button" data-pg="todo-sync">${_t("Sincronizza ora")}</button> <button class="link-btn" type="button" data-pg="todo-off">${_t("Togli la sincronizzazione")}</button></p>`;
  else if (TODO.cfg.on && !ro) h += `<p class="pg-note">${ic("i-task", "ic sm")} ${_t("La sincronizzazione con")} <b>${_t("Microsoft To Do")}</b> ${_t("è attiva, ma su questo dispositivo To Do non è collegato.")} <button class="link-btn" type="button" data-pg="todo-connect">${_t("Collega qui")}</button> <button class="link-btn" type="button" data-pg="todo-off">${_t("Togli la sincronizzazione")}</button></p>`;
  else if (Cloud.Auth.configured && !ro) h += `<p class="pg-note">${_t("Usi Microsoft To Do?")} <button class="link-btn" type="button" data-pg="todo-connect">${_t("Sincronizza le attività con To Do…")}</button></p>`;
  if (!ro) h += `<form class="add-row" data-form="task"><input class="field" name="t" type="text" placeholder="${_t("Nuova attività…")}" autocomplete="off" aria-label="${_t("Titolo della nuova attività")}"><input class="field" name="d" type="date" aria-label="${_t("Scadenza")}"><select class="field" name="n" aria-label="${_t("Nota collegata")}">${noteOptions().map((o) => `<option value="${esc(o.value)}">${o.value ? esc(o.label) : _t("Nessuna nota")}</option>`).join("")}</select><button class="btn primary" type="submit">${_t("Aggiungi")}</button></form>`;
  h += `<section class="w">`;
  groups.forEach(([lbl, arr]) => { if (arr.length) h += `<div class="grp-h">${esc(lbl)} <span class="n">${arr.length}</span></div><div class="rows">${arr.map((x) => taskRow(x, true)).join("")}</div>`; });
  if (!open.length) h += `<div class="empty-s">${_t("Niente da fare.")}${ro ? "" : _t(" Aggiungi un'attività qui sopra, oppure collegala a una nota dal menu ⋯ della nota.")}</div>`;
  if (done.length) { const op = isOpen("done"); h += `<button class="grp-h" type="button" data-toggle="done" aria-expanded="${op}">${ic("i-caret", "ic sm")} ${_t("Completate")} <span class="n">${done.length}</span></button>${op ? `<div class="rows">${done.slice(0, 150).map((x) => taskRow(x, true)).join("")}</div>` : ""}`; }
  h += `</section>`;
  const cl = noteChecklists();
  if (cl.length) {
    h += `<section class="w"><header><h2>${_t("Dalle liste di controllo nelle note")}</h2></header>`;
    cl.forEach((g) => {
      h += `<div class="grp-h">${ic("i-notes", "ic sm")}<button class="link-btn" type="button" data-note="${esc(g.id)}">${esc(g.title)}</button></div><div class="rows">${g.items.map((it) => `<div class="row-i${it.done ? " done" : ""}"><button class="chk${it.done ? " on" : ""}" type="button" data-cl="${esc(g.id)}|${it.i}" aria-pressed="${it.done}" aria-label="${it.done ? _t("Segna da fare") : _t("Segna come fatta")}: ${esc(it.text)}"${ro ? " disabled" : ""}></button><span class="grow">${esc(it.text)}</span></div>`).join("")}</div>`;
    });
    h += `</section>`;
  }
  return h;
}

/* ---------- calendar ----------
   Laid out like a desktop calendar: on the left a small month and the list of calendars (Quaderno's own and the
   linked Outlook / Google ones), each with its colour and an eye to hide it; on the right the chosen view:
   Giorno and Settimana (a grid of hours), Mese, Programma. Linking, sign-in and refresh of the linked
   calendars are the same as before (the same data-pg actions). */
const CAL_Q = { ev: "#2f9e5b", task: "#8a52d6", rem: "#d69e2e" };
const CAL_VIEWS = [["day", _t("Giorno")], ["week", _t("Settimana")], ["month", _t("Mese")], ["agenda", _t("Programma")]];
const CX_H = 48;                                        // pixels for one hour in the Giorno / Settimana grid
const DOW = () => [_t("lun"), _t("mar"), _t("mer"), _t("gio"), _t("ven"), _t("sab"), _t("dom")];
const calHidden = () => new Set(Array.isArray(P().calHide) ? P().calHide : []);
const mins = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : null; };
const weekStart = (k) => { const d = parseYmd(k); return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7)); };
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}
function calState() {
  if (!S.cal || !S.cal.sel) { const d = new Date(); S.cal = { y: d.getFullYear(), m: d.getMonth(), sel: todayStr(), view: lsGet("quaderno.calview") || "month", st: null }; }
  if (!CAL_VIEWS.some((v) => v[0] === S.cal.view)) S.cal.view = "month";
  return S.cal;
}
/* what to show between from (included) and to (excluded), by day; hidden calendars are left out */
function calItems(from, to) {
  const hid = calHidden(), byDay = new Map();
  const push = (k, x) => { if (k < from || k >= to) return; if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); };
  if (!hid.has("q:ev")) events().forEach((e) => e.date && push(e.date, { k: "ev", id: e.id, time: e.time || "", title: e.title || _t("Evento"), color: CAL_Q.ev, cal: _t("Eventi") }));
  if (!hid.has("q:task")) tasks().forEach((t) => t.due && push(t.due, { k: "task", id: t.id, time: "", title: t.title || _t("Attività"), done: t.done, color: CAL_Q.task, cal: _t("Attività") }));
  if (!hid.has("q:rem")) activeReminders().forEach((n) => { const d = new Date(n.reminder); push(ymd(d), { k: "rem", id: n.id, time: hm(d), title: n.title || _t("Senza titolo"), color: CAL_Q.rem, cal: _t("Promemoria") }); });
  extEnsure(from, to);
  const ext = (list, pre, sel, shift) => list.forEach((e) => {
    const c = sel && (sel.find((s) => s.id === e.calId) || sel.find((s) => s.name === e.cal));
    if (hid.has(pre + (c ? c.id : "default"))) return;
    const color = OL_HEX.test(e.color || "") ? e.color : OL_COLORS[shift % OL_COLORS.length], last = e.endDate || e.date;
    for (let k = e.date < from ? from : e.date, n = 0; k <= last && k < to && n < 42; k = addDays(k, 1), n++)
      push(k, { k: "ol", id: e.id, time: e.allDay || k !== e.date ? "" : e.time || "", end: !e.allDay && last === k && k === e.date ? e.endTime || "" : "", title: e.title || "", color, cal: e.cal || "" });
  });
  ext(OL.inRange(from, to), "ol:", calSel(), 0);
  ext(GG.inRange(from, to), "g:", gSel(), 3);
  byDay.forEach((l) => l.sort((a, b) => (a.time || "").localeCompare(b.time || "")));
  return byDay;
}
const calAttr = (x) => x.k === "ev" ? `data-ev="${esc(x.id)}"` : x.k === "ol" ? `data-ol="${esc(x.id)}"` : x.k === "rem" ? `data-note="${esc(x.id)}"` : `data-task-edit="${esc(x.id)}"`;
const calTip = (x) => esc((x.cal ? x.cal + " · " : "") + (x.time ? x.time + (x.end ? "–" + x.end : "") + " " : "") + x.title);
const calMark = (x) => (x.k === "task" ? "☐ " : x.k === "rem" ? "🔔 " : "");
function calChip(x) {
  return `<button class="cx-ev${x.time ? "" : " ad"}${x.done ? " done" : ""}" type="button" ${calAttr(x)} style="--c:${x.color}" title="${calTip(x)}">${x.time ? `<i></i><b>${esc(x.time)}</b> ` : ""}${calMark(x)}${esc(x.title)}</button>`;
}
function calMini(c) {
  const first = new Date(c.y, c.m, 1), start = ymd(new Date(c.y, c.m, 1 - (first.getDay() + 6) % 7)), t0 = todayStr();
  const wk = c.view === "week" ? weekStart(c.sel) : "", one = c.view === "day";
  let h = `<div class="cx-mini"><div class="cx-mini-h"><b>${esc(cap(fMonth.format(first)))}</b><button class="icon-btn" type="button" data-cal="mprev" aria-label="${_t("Mese precedente")}">${ic("i-back")}</button><button class="icon-btn" type="button" data-cal="mnext" aria-label="${_t("Mese successivo")}">${ic("i-fwd")}</button></div><div class="cx-mini-g">${DOW().map((d) => `<span class="wd">${d}</span>`).join("")}`;
  for (let i = 0; i < 42; i++) {
    const k = addDays(start, i), d = parseYmd(k), cls = [d.getMonth() !== c.m && "out", k === t0 && "today", ((one && k === c.sel) || (wk && k >= wk && k < addDays(wk, 7))) && "sel"].filter(Boolean).join(" ");
    h += `<button type="button"${cls ? ` class="${cls}"` : ""} data-cal-pick="${k}" aria-label="${esc(fLong.format(d))}">${d.getDate()}</button>`;
  }
  return h + `</div></div>`;
}
function calStatus(src, p) {
  const when = src.at ? _t("Aggiornato ") + relDate(src.at) : _t("In caricamento…");
  const extra = src.state === "offline" ? _t(" (sei offline: mostro l'ultima copia)") : src.state === "error" ? _t(" (l'ultimo aggiornamento non è riuscito)") : "";
  const failed = src.failed && src.failed.length ? ` ${_t("Non riesco a leggere:")} ${esc(src.failed.join(", "))}.` : "";
  return `<p class="cx-st">${esc(when)}${extra}.${failed}</p><div class="cx-acts"><button class="link-btn" type="button" data-pg="${p}-refresh">${ic("i-refresh", "ic sm")}${_t("Aggiorna")}</button><button class="link-btn" type="button" data-pg="${p}-cals">${_t("Scegli i calendari…")}</button><button class="link-btn" type="button" data-pg="${p}-account">${_t("Account…")}</button></div>`;
}
function calList() {
  const hid = calHidden(), link = [];
  const row = (key, color, name) => `<button class="cx-cal${hid.has(key) ? " off" : ""}" type="button" data-cal-hide="${esc(key)}" aria-pressed="${!hid.has(key)}" title="${hid.has(key) ? _t("Mostra nel calendario") : _t("Nascondi dal calendario")}"><i style="--c:${color}"></i><span>${esc(name)}</span>${ic("i-hide", "ic sm")}</button>`;
  let h = `<div class="cx-cals"><h3>${_t("Calendario Quaderno")}</h3>${row("q:ev", CAL_Q.ev, _t("Eventi"))}${row("q:task", CAL_Q.task, _t("Attività"))}${row("q:rem", CAL_Q.rem, _t("Promemoria"))}`;
  if (Cloud.Auth.configured) {
    if (!calLinked()) link.push(`<button class="link-btn" type="button" data-pg="ol-account">${ic("i-plus", "ic sm")}${_t("Outlook (account Microsoft)")}</button>`);
    else {
      const who = calWho() || _t("Outlook"), sel = calSel();
      h += `<h3 title="${esc(who)}">${esc(who)}</h3>` + (sel ? sel.map((c, i) => row("ol:" + c.id, OL_HEX.test(c.color || "") ? c.color : OL_COLORS[i % OL_COLORS.length], c.name)).join("") : row("ol:default", OL_COLORS[0], _t("Calendario")));
      h += OL.state === "consent" || OL.state === "reauth"
        ? `<p class="cx-st">${_t("Serve un nuovo accesso a Microsoft per leggere il calendario.")}</p><button class="btn primary cx-btn" type="button" data-pg="ol-connect">${ic("i-cal", "ic sm")}${_t("Collega il calendario")}</button>`
        : calStatus(OL, "ol");
    }
  }
  if (Cloud.GAuth.configured) {
    if (!GG.on) link.push(`<button class="link-btn" type="button" data-pg="g-account">${ic("i-plus", "ic sm")}${_t("Google Calendar")}</button>`);
    else {
      const who = (Cloud.GAuth.account || {}).username || _t("Google Calendar"), sel = gSel();
      h += `<h3 title="${esc(who)}">${esc(who)}</h3>` + (sel ? sel.map((c, i) => row("g:" + c.id, OL_HEX.test(c.color || "") ? c.color : OL_COLORS[(i + 3) % OL_COLORS.length], c.name || _t("Google"))).join("") : row("g:default", OL_COLORS[3], _t("Google Calendar")));
      h += GG.state === "reauth" || GG.state === "consent"
        ? `<p class="cx-st">${_t("Google chiede di rinnovare l'accesso (succede circa ogni ora).")}</p><button class="btn primary cx-btn" type="button" data-pg="g-connect">${ic("i-cal", "ic sm")}${_t("Aggiorna Google Calendar")}</button>`
        : calStatus(GG, "g");
    }
  }
  if (link.length) h += `<h3>${_t("Collega calendario")}</h3><div class="cx-link">${link.join("")}</div>`;
  return h + `</div>`;
}
function calMonth(c) {
  const first = new Date(c.y, c.m, 1), start = ymd(new Date(c.y, c.m, 1 - (first.getDay() + 6) % 7)), t0 = todayStr(), by = calItems(start, addDays(start, 42));
  let h = `<div class="cx-month"><div class="cx-wk-h"></div>${DOW().map((d) => `<div class="cx-dow">${d}</div>`).join("")}`;
  for (let w = 0; w < 6; w++) {
    h += `<div class="cx-wk"><span>${_t("Settimana")}</span>${isoWeek(parseYmd(addDays(start, w * 7)))}</div>`;
    for (let i = 0; i < 7; i++) {
      const k = addDays(start, w * 7 + i), d = parseYmd(k), items = by.get(k) || [];
      h += `<div class="cx-day${d.getMonth() !== c.m ? " out" : ""}${k === t0 ? " today" : ""}" data-day="${k}" tabindex="0" role="button" aria-label="${esc(fLong.format(d))}${items.length ? ", " + items.length + (items.length === 1 ? _t(" elemento") : _t(" elementi")) : ""}${S.readOnly ? "" : _t(". Premi per aggiungere un evento")}"><span class="num">${d.getDate()}</span>${items.slice(0, 3).map(calChip).join("")}${items.length > 3 ? `<button class="cx-more" type="button" data-cal-pick="${k}" data-cal-to="day">+ ${items.length - 3} ${_t("altri")}</button>` : ""}</div>`;
    }
  }
  return h + `</div>`;
}
function calGrid(c, n) {
  const from = n === 1 ? c.sel : weekStart(c.sel), by = calItems(from, addDays(from, n)), t0 = todayStr();
  const days = Array.from({ length: n }, (_, i) => addDays(from, i)), now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const head = `<div class="cx-g-h"><div></div>${days.map((k) => { const d = parseYmd(k); return `<button class="cx-g-d${k === t0 ? " today" : ""}" type="button" data-cal-pick="${k}" data-cal-to="day"><span>${DOW()[(d.getDay() + 6) % 7]}</span> <b>${d.getDate()}</b></button>`; }).join("")}</div>`;
  const all = `<div class="cx-g-all"><div class="cx-gut">${_t("tutto il giorno")}</div>${days.map((k) => `<div class="cx-g-ac" data-day="${k}">${(by.get(k) || []).filter((x) => !x.time).map(calChip).join("")}</div>`).join("")}</div>`;
  const cols = days.map((k) => {
    const list = (by.get(k) || []).filter((x) => x.time).map((x) => { const s = mins(x.time), e0 = mins(x.end); return { x, s, e: Math.min(1440, e0 != null && e0 > s ? e0 : s + (x.k === "rem" ? 30 : 60)) }; });
    const lanes = [];
    list.forEach((it) => { let l = lanes.findIndex((e) => e <= it.s); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = it.e; it.l = l; });
    const nl = Math.max(1, lanes.length);
    return `<div class="cx-g-col${k === t0 ? " today" : ""}" data-day="${k}">${list.map(({ x, s, e, l }) => `<button class="cx-blk${x.done ? " done" : ""}" type="button" ${calAttr(x)} style="--c:${x.color};top:${s / 60 * CX_H}px;height:${Math.max(20, (e - s) / 60 * CX_H - 2)}px;left:${l / nl * 100}%;width:calc(${100 / nl}% - 4px)" title="${calTip(x)}"><b>${calMark(x)}${esc(x.title)}</b><small>${esc(x.time)}${x.end ? "–" + esc(x.end) : ""}</small></button>`).join("")}${k === t0 ? `<div class="cx-now" style="top:${nowMin / 60 * CX_H}px"></div>` : ""}</div>`;
  }).join("");
  const hours = Array.from({ length: 24 }, (_, h) => `<div class="cx-hr"><span>${h ? String(h).padStart(2, "0") + ":00" : ""}</span></div>`).join("");
  return `<div class="cx-grid" style="--n:${n}">${head}${all}<div class="cx-scroll"><div class="cx-g-body" style="height:${24 * CX_H}px"><div class="cx-hours">${hours}</div><div></div>${cols}</div></div></div>`;
}
function calAgenda(c) {
  const from = ymd(new Date(c.y, c.m, 1)), by = calItems(from, ymd(new Date(c.y, c.m + 1, 1))), t0 = todayStr(), keys = [...by.keys()].sort();
  if (!keys.length) return `<div class="empty-s">${_t("Nessun evento o attività con scadenza in questo mese.")}</div>`;
  return `<div class="cx-agenda">${keys.map((k) => `<div class="cx-ag-d${k === t0 ? " today" : ""}"><button class="cx-ag-n" type="button" data-cal-pick="${k}" data-cal-to="day"><b>${parseYmd(k).getDate()}</b><span>${esc(cap(fLong.format(parseYmd(k))))}</span></button><div class="cx-ag-l">${by.get(k).map((x) => `<button class="cx-ag-i${x.done ? " done" : ""}" type="button" ${calAttr(x)} style="--c:${x.color}"><i></i><span class="t">${x.time ? esc(x.time) + (x.end ? "–" + esc(x.end) : "") : _t("tutto il giorno")}</span><span class="grow">${calMark(x)}${esc(x.title)}</span><small>${esc(x.cal)}</small></button>`).join("")}</div></div>`).join("")}</div>`;
}
function pageCalendar() {
  const c = calState();
  const ttl = c.view === "day" ? cap(fLong.format(parseYmd(c.sel))) : cap(fMonth.format(c.view === "week" ? parseYmd(weekStart(c.sel)) : new Date(c.y, c.m, 1)));
  const acts = `<div class="cal-nav">${S.readOnly ? "" : `<button class="btn" type="button" data-pg="new-event">${ic("i-cal", "ic sm cx-ic-ev")}${_t("Nuovo evento")}</button>`}<button class="btn cx-view" type="button" data-cal-views aria-haspopup="menu">${esc(CAL_VIEWS.find((v) => v[0] === c.view)[1])}${ic("i-caret", "ic sm")}</button></div>`;
  const body = c.view === "month" ? calMonth(c) : c.view === "agenda" ? calAgenda(c) : calGrid(c, c.view === "day" ? 1 : 7);
  setTimeout(calScroll, 0);
  return pgHead(_t("Calendario"), acts) + `<div class="cx"><aside class="cx-side">${calMini(c)}${calList()}</aside><div class="cx-main"><div class="cx-bar"><h2>${esc(ttl)}</h2><button class="btn" type="button" data-cal="today">${_t("Oggi")}</button><button class="icon-btn" type="button" data-cal="prev" aria-label="${_t("Indietro")}">${ic("i-back")}</button><button class="icon-btn" type="button" data-cal="next" aria-label="${_t("Avanti")}">${ic("i-fwd")}</button></div>${body}</div></div>`;
}
/* the hours grid opens at 7:00 (or an hour before now), then keeps where the user scrolled to */
function calScroll() {
  const g = document.querySelector(".cx-scroll"), c = S.cal;
  if (!g || g.dataset.on || !c) return;
  g.dataset.on = "1";
  g.scrollTop = c.st != null ? c.st : Math.min(Math.max(7, new Date().getHours() - 1), 16) * CX_H;
  g.addEventListener("scroll", () => { c.st = g.scrollTop; }, { passive: true });
}
function calNav(a) {
  const c = calState(), setSel = (k) => { c.sel = k; const d = parseYmd(k); c.y = d.getFullYear(); c.m = d.getMonth(); };
  if (a === "today") setSel(todayStr());
  else if (a === "mprev" || a === "mnext") { const n = new Date(c.y, c.m + (a === "mnext" ? 1 : -1), 1); c.y = n.getFullYear(); c.m = n.getMonth(); }
  else {
    const s = a === "next" ? 1 : -1;
    if (c.view === "week") setSel(addDays(c.sel, 7 * s));
    else if (c.view === "day") setSel(addDays(c.sel, s));
    else { const n = new Date(c.y, c.m + s, 1); c.y = n.getFullYear(); c.m = n.getMonth(); c.sel = ymd(n); }
  }
  renderPage(true);
}
function calAction(b) {
  const d = b.dataset, c = calState();
  if (d.cal) { calNav(d.cal); return true; }
  if (d.calPick) { c.sel = d.calPick; const x = parseYmd(d.calPick); c.y = x.getFullYear(); c.m = x.getMonth(); if (d.calTo) { c.view = d.calTo; lsSet("quaderno.calview", c.view); } renderPage(true); return true; }
  if (b.hasAttribute("data-cal-views")) {
    openMenu(b, CAL_VIEWS.map(([v, l]) => ({ label: l, k: c.view === v ? "✓" : "", action: () => { c.view = v; lsSet("quaderno.calview", v); renderPage(true); } })), { alignRight: true });
    return true;
  }
  if (d.calHide) {
    const h = calHidden();
    if (h.has(d.calHide)) h.delete(d.calHide); else h.add(d.calHide);
    setPrefs({ calHide: [...h] }); renderPage(true); return true;
  }
  return false;
}

function pageFiles() {
  const list = [];
  liveNotes().sort(byUpdated).forEach((n) => parsed(n.id, n.html).atts.forEach((a) => list.push({ ...a, noteId: n.id, noteTitle: n.title || _t("Senza titolo"), updatedAt: n.updatedAt })));
  const k = S.filesKind, shown = list.filter((a) => k === "all" || a.kind === k);
  const seg = `<div class="seg" role="group" aria-label="${_t("Tipo di file")}">${[["all", _t("Tutti")], ["img", _t("Immagini")], ["doc", _t("Documenti")]].map(([v, l]) => `<button type="button" data-fk="${v}" class="${k === v ? "on" : ""}" aria-pressed="${k === v}">${l}</button>`).join("")}</div>`;
  const up = !S.readOnly && Store.assets ? `<button class="btn primary" type="button" data-pg="upload">${ic("i-plus", "ic sm")}${_t("Carica file")}</button>` : "";
  const cards = shown.map((a) => `<button class="file" type="button" data-note="${esc(a.noteId)}" title="${_t("Apri la nota “")}${esc(a.noteTitle)}”"><span class="pv">${a.kind === "img" && (a.od || /^https:/.test(a.src)) ? imgTag(a.od ? "od:" + a.od : a.src) : `<span class="ext">${esc(extOf(a.name))}</span>`}</span><span class="meta"><b>${esc(a.name)}</b><small>${esc(a.noteTitle)}${a.size ? " · " + esc(fmtSize(a.size)) : ""}</small></span></button>`).join("");
  return pgHead(_t("File (sezione)"), seg + up, list.length === 1 ? _t("1 allegato") : list.length + _t(" allegati")) + (shown.length ? `<div class="files">${cards}</div>` : `<p class="pg-note">${list.length ? _t("Nessun file di questo tipo.") : _t("Nessun file. Allega immagini e documenti alle note con 📎 nella barra degli strumenti, oppure usa Carica file.")}</p>`);
}

/* Taccuini page, laid out like a desktop notes app: search, sort and a table in a rounded box; the arrow of a
   notebook shows its latest notes in place, the arrow of a stack its notebooks. */
const NB_SORTS = [["name", _t("Titolo (A-Z)")], ["-name", _t("Titolo (Z-A)")], ["updated", _t("Aggiornati di recente")], ["created", _t("Creati di recente")]];
const nbOpen = new Set();                                 // rows opened with their arrow, until Quaderno is closed
function pageNotebooks() {
  const nbs = notebooks(), live = liveNotes(), ro = S.readOnly, sort = NB_SORTS.some((s) => s[0] === lsGet("quaderno.nbsort")) ? lsGet("quaderno.nbsort") : "name";
  const inNb = (id) => live.filter((n) => n.notebookId === id && !n.spaceId);
  const info = new Map(nbs.map((nb) => { const ns = inNb(nb.id); return [nb.id, { ns, last: ns.reduce((m, n) => Math.max(m, n.updatedAt || 0), nb.updatedAt || 0) }]; }));
  const cmp = (x, y) => sort === "updated" ? info.get(y.id).last - info.get(x.id).last : sort === "created" ? (y.createdAt || 0) - (x.createdAt || 0)
    : (sort === "-name" ? -1 : 1) * (x.name || "").localeCompare(y.name || "", "it", { sensitivity: "base" });
  const day = (t) => t ? esc(relDate(t)) : "–";
  const chev = (key, open, label) => `<button class="nbx-x${open ? " on" : ""}" type="button" data-nb-x="${esc(key)}" aria-expanded="${open}" aria-label="${esc(label)}">${ic("i-caret", "ic sm")}</button>`;
  const row = (nb, inStack) => {
    const { ns, last } = info.get(nb.id), open = nbOpen.has(nb.id), nm = nb.name || _t("Senza nome");
    let h = `<tr class="nbx-nb${inStack ? " in-st" : ""}" data-q="${esc(nm.toLowerCase())}"${inStack ? ` data-st="${esc(inStack)}"` : ""}><td><div class="nbx-t">${chev(nb.id, open, (open ? _t("Nascondi le note di ") : _t("Mostra le note di ")) + nm)}<button class="nm" type="button" data-nb="${esc(nb.id)}">${ic("i-book", "ic sm" + nbTint(nb))}<span>${esc(nm)}</span></button><span class="nbx-n">${ns.length}</span>${isShortcut("notebook", nb.id) ? ic("i-star", "ic sm star") : ""}</div></td><td class="num hide-s">${day(nb.createdAt)}</td><td class="num">${day(last)}</td><td class="act"><button class="icon-btn" type="button" data-menu-nb="${esc(nb.id)}" aria-haspopup="menu" aria-label="${_t("Azioni per")} ${esc(nm)}">${ic("i-more")}</button></td></tr>`;
    if (open && (!inStack || nbOpen.has("st:" + inStack))) {
      const top = ns.slice().sort(byUpdated).slice(0, 8);
      h += top.map((n) => `<tr class="nbx-note"><td colspan="2"><button class="nm" type="button" data-note="${esc(n.id)}">${ic("i-notes", "ic sm")}<span>${esc(n.title || _t("Senza titolo"))}</span></button></td><td class="num">${day(n.updatedAt)}</td><td></td></tr>`).join("")
        + (ns.length > top.length ? `<tr class="nbx-note"><td colspan="4"><button class="link-btn" type="button" data-nb="${esc(nb.id)}">${_t("Mostra tutte le note")} (${ns.length})</button></td></tr>` : "")
        + (!ns.length ? `<tr class="nbx-note"><td colspan="4"><span class="nbx-empty">${_t("Nessuna nota in questo taccuino.")}</span></td></tr>` : "");
    }
    return h;
  };
  const stacks = [...new Set(nbs.map((n) => n.stack).filter(Boolean))].sort((x, y) => (sort === "-name" ? -1 : 1) * x.localeCompare(y, "it"));
  let rows = "";
  stacks.forEach((st) => {
    const list = nbs.filter((n) => n.stack === st).sort(cmp), open = nbOpen.has("st:" + st), last = list.reduce((m, n) => Math.max(m, info.get(n.id).last), 0);
    rows += `<tr class="nbx-st" data-q="${esc(st.toLowerCase())}" data-stk="${esc(st)}"><td><div class="nbx-t">${chev("st:" + st, open, (open ? _t("Chiudi la pila ") : _t("Apri la pila ")) + st)}<button class="nm" type="button" data-nb-x="st:${esc(st)}">${ic("i-stack", "ic sm")}<span>${esc(st)}</span></button><span class="nbx-n">${list.length} ${list.length === 1 ? _t("taccuino") : _t("taccuini")}</span></div></td><td class="num hide-s">–</td><td class="num">${day(last)}</td><td class="act"><button class="icon-btn" type="button" data-menu-stack="${esc(st)}" aria-haspopup="menu" aria-label="${_t("Azioni per la pila")} ${esc(st)}">${ic("i-more")}</button></td></tr>`;
    rows += list.map((nb) => row(nb, st)).join("").replace(/<tr class="nbx-nb in-st"/g, `<tr${open ? "" : " hidden"} class="nbx-nb in-st"`);
  });
  rows += nbs.filter((n) => !n.stack).sort(cmp).map((nb) => row(nb, "")).join("");
  const sortLbl = NB_SORTS.find((s) => s[0] === sort)[1];
  const acts = `<div class="nbx-acts">${ro ? "" : `<button class="btn nbx-new" type="button" data-pg="new-nb">${ic("i-book", "ic sm")}${_t("Nuovo taccuino")}</button>`}<button class="icon-btn" type="button" data-nb-sorts aria-haspopup="menu" title="${_t("Ordina:")} ${esc(sortLbl)}" aria-label="${_t("Ordina:")} ${esc(sortLbl)}">${ic("i-ol")}</button><label class="nbx-find">${ic("i-search", "ic sm")}<input id="nbFind" type="search" placeholder="${_t("Trova taccuini…")}" autocomplete="off" aria-label="${_t("Trova taccuini")}"></label></div>`;
  const arrow = sort === "name" ? " ↑" : sort === "-name" ? " ↓" : "";
  return pgHead(_t("Taccuini"), acts, nbs.length === 1 ? _t("1 taccuino") : nbs.length + _t(" taccuini")) + (nbs.length
    ? `<div class="nbx"><table class="tbl nbx-tbl"><thead><tr><th><button class="nbx-sort" type="button" data-nb-sort="name">${_t("Titolo")}${arrow}</button></th><th class="hide-s">${_t("Creato")}</th><th>${_t("Aggiornato")}</th><th><span hidden>${_t("Azioni")}</span></th></tr></thead><tbody>${rows}</tbody></table><p class="nbx-none" hidden>${_t("Nessun taccuino con questo nome.")}</p></div><p class="pg-note">${_t("Per raggruppare più taccuini in una pila, apri ⋯ › Aggiungi a una pila.")}</p>`
    : `<p class="pg-note">${_t("Nessun taccuino.")}</p>`);
}
function nbAction(b) {
  const d = b.dataset;
  if (d.nbX) { const k = d.nbX; if (nbOpen.has(k)) nbOpen.delete(k); else nbOpen.add(k); renderPage(true); return true; }
  if (d.nbSort) { lsSet("quaderno.nbsort", lsGet("quaderno.nbsort") === "name" || !lsGet("quaderno.nbsort") ? "-name" : "name"); renderPage(true); return true; }
  if (b.hasAttribute("data-nb-sorts")) {
    const cur = lsGet("quaderno.nbsort") || "name";
    openMenu(b, [{ head: _t("Ordina i taccuini") }, ...NB_SORTS.map(([v, l]) => ({ label: l, k: cur === v ? "✓" : "", action: () => { lsSet("quaderno.nbsort", v); renderPage(true); } }))], { alignRight: true });
    return true;
  }
  return false;
}
/* Trova taccuini: filters the rows while typing (notebooks inside a closed stack are shown when they match) */
function nbFilter(q) {
  q = q.trim().toLowerCase();
  const rows = [...document.querySelectorAll(".nbx-tbl tbody tr")];
  let any = false;
  rows.forEach((tr) => {
    if (tr.classList.contains("nbx-note")) { tr.hidden = !!q; return; }
    if (tr.classList.contains("nbx-st")) return;
    const show = q ? tr.dataset.q.includes(q) : !(tr.dataset.st && !nbOpen.has("st:" + tr.dataset.st));
    tr.hidden = !show; if (show) any = true;
  });
  rows.filter((tr) => tr.classList.contains("nbx-st")).forEach((tr) => {
    const kids = rows.filter((x) => x.dataset.st === tr.dataset.stk && !x.hidden);
    tr.hidden = !!q && !kids.length && !tr.dataset.q.includes(q); if (!tr.hidden) any = true;
  });
  const none = document.querySelector(".nbx-none"); if (none) none.hidden = any;
}

function pageTags() {
  const m = allTags(), tags = [...m.keys()].sort((a, b) => a.localeCompare(b, "it"));
  const rows = tags.map((t) => `<tr><td><button class="nm" type="button" data-tag="${esc(t)}">${ic("i-tag", "ic sm")}<span>${esc(t)}</span>${isShortcut("tag", t) ? ic("i-star", "ic sm star") : ""}</button></td><td class="num">${m.get(t)}</td><td class="act"><button class="icon-btn" type="button" data-menu-tag="${esc(t)}" aria-haspopup="menu" aria-label="${_t("Azioni per il tag")} ${esc(t)}">${ic("i-more")}</button></td></tr>`).join("");
  return pgHead(_t("Tag"), "", tags.length === 1 ? _t("1 tag") : tags.length + _t(" tag")) + (tags.length ? `<table class="tbl"><thead><tr><th>${_t("Tag")}</th><th>${_t("Note")}</th><th><span hidden>${_t("Azioni")}</span></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="pg-note">${_t("Nessun tag. Aggiungili dalla riga dei tag sotto il titolo di una nota.")}</p>`);
}

function pageSpaces() {
  const sps = spaces(), live = liveNotes(), ro = S.readOnly;
  const rows = sps.map((s) => { const ns = live.filter((n) => n.spaceId === s.id); return `<tr><td><button class="nm" type="button" data-space="${esc(s.id)}">${ic("i-space", "ic sm")}<span>${esc(s.name || _t("Senza nome"))}</span></button></td><td class="num">${ns.length}</td><td class="num hide-s">${s.createdBy ? _t("di ") + esc(personName(s.createdBy)) : ""}</td><td class="act"><button class="icon-btn" type="button" data-menu-space="${esc(s.id)}" aria-haspopup="menu" aria-label="${_t("Azioni per")} ${esc(s.name || "spazio")}">${ic("i-more")}</button></td></tr>`; }).join("");
  resolveNames(sps.map((s) => s.createdBy));
  const acts = ro ? "" : `<button class="btn primary" type="button" data-pg="new-space">${ic("i-plus", "ic sm")}${_t("Nuovo spazio")}</button>`;
  return pgHead(_t("Spazi"), acts, _t("Taccuini condivisi")) + `<p class="pg-note">${_t("Gli spazi sono visibili a tutte le persone con cui condividi Quaderno (menu Condividi). Chi ha accesso come collaboratore può anche scrivere. I tuoi taccuini personali restano privati.")}</p>` + (sps.length ? `<table class="tbl"><thead><tr><th>${_t("Spazio")}</th><th>${_t("Note")}</th><th class="hide-s">${_t("Creato")}</th><th><span hidden>${_t("Azioni")}</span></th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="pg-note">${_t("Nessuno spazio.")}</p>`);
}

function renderPage(force) {
  if (!S.ready || !app.classList.contains("paged") || drag) return;
  const a = document.activeElement;
  if (!force && pagePane.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { S.pageStale = true; return; }
  S.pageStale = false;
  const t = S.filter.type;
  if ((t === "spaces") && !sharedOn()) { S.filter = { type: "all" }; showView(); return; }
  const top = pagePane.scrollTop;
  let refocus = null; // keep keyboard focus on the same control across a re-render
  if (a && a !== pagePane && pagePane.contains(a) && a.dataset) {
    const k = ["grip", "wgrip", "untile", "note", "pg", "go", "taskToggle", "taskEdit", "subToggle", "subEdit", "subAdd", "ev", "cal", "fk"].find((x) => a.dataset[x]);
    if (k) refocus = `[data-${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}="${CSS.escape(a.dataset[k])}"]`;
  }
  const h = t === "home" ? pageHome() : t === "tasks" ? pageTasks() : t === "calendar" ? pageCalendar() : t === "files" ? pageFiles() : t === "notebooks" ? pageNotebooks() : t === "tags" ? pageTags() : pageSpaces();
  pagePane.innerHTML = `<div class="pg">${h}</div>` + (t === "home" ? NEWS.html() : "");
  applyHomeBg();
  if (t === "home") { WX.refresh(); NEWS.start(); NEWS.refresh(); }
  hydrate(pagePane, true);
  pagePane.scrollTop = top;
  if (refocus) { const el = $(refocus, pagePane); if (el) el.focus({ preventScroll: true }); }
  if (t === "home") watchHomeBox();
}

/* ---------- Home: note tiles chosen by the user (prefs.homeNotes), resizable box (prefs.homeBox) ---------- */
/* A note "in evidenza" (note.home = when it was chosen) always sits at the top of the Home, newest first,
   whatever the rest of the Home shows (recent notes or the user's own list). */
function featuredIds() { return liveNotes().filter((n) => n.home).sort((a, b) => (b.home || 0) - (a.home || 0)).map((n) => n.id); }
function homeIds() {
  const live = liveNotes(), ok = new Set(live.map((n) => n.id)), p = P().homeNotes, feat = featuredIds(), fs = new Set(feat);
  const rest = Array.isArray(p) ? p.filter((id) => ok.has(id)) : live.sort(byUpdated).slice(0, 8).map((n) => n.id);
  return [...feat, ...rest.filter((id) => !fs.has(id))];
}
function setHome(ids) { const fs = new Set(featuredIds()); setPrefs({ homeNotes: [...new Set(ids)].filter((id) => !fs.has(id)).slice(0, 80) }); renderPage(true); }
function toggleHome(id) {
  const n = S.items.get(id);
  if (!n || S.readOnly || n.trashed) return;
  patchNote(id, { home: n.home ? null : Date.now() }, false);
  toast(n.home ? _t("Tolta dall'evidenza: la nota resta in Note.") : _t("Nota in evidenza: la trovi in cima alla Home."));
}
/* Home tiles look like small planners: each note keeps the same cover colour, chosen from its id. */
const AG_COVERS = ["#2f6b4f", "#24476b", "#8a2f3c", "#b07d2a", "#5b3a6e", "#a0522d", "#3f4a5a", "#9c4a6b"];
const agHash = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % AG_COVERS.length; };
/* Each note keeps its colour; when two planners side by side would match, the second takes the next colour. */
function agCovers(list) {
  const cv = [];
  list.forEach((n, i) => { let k = agHash(n.id); for (let t = 0; t < AG_COVERS.length && (AG_COVERS[k] === cv[i - 1] || AG_COVERS[k] === cv[i - 2]); t++) k = (k + 1) % AG_COVERS.length; cv.push(AG_COVERS[k]); });
  list.cv = cv;
  return list;
}
function tileCard(n, ro, cover) {
  const t = esc(n.title || _t("Senza titolo"));
  return `<div class="tile ag${n.home ? " feat" : ""}" data-tile="${esc(n.id)}" style="--cv:${cover || AG_COVERS[agHash(n.id)]}">${n.home ? `<span class="feat-b" aria-hidden="true">${ic("i-home", "ic sm")}${_t("In evidenza")}</span>` : ""}${miniCard(n)}${ro ? "" : `<button class="tile-grip" type="button" data-grip="${esc(n.id)}" aria-label="${_t("Sposta “")}${t}${_t("”: trascina o usa le frecce")}" title="${_t("Trascina per spostare")}">⠿</button><button class="tile-x" type="button" data-untile="${esc(n.id)}" aria-label="${_t("Togli “")}${t}${_t("” dalla Home")}" title="${_t("Togli dalla Home")}">×</button>`}</div>`;
}
async function homeAdd() {
  const cur = new Set(homeIds());
  const opts = liveNotes().filter((n) => !cur.has(n.id)).sort(byUpdated).slice(0, 400).map((n) => ({ value: n.id, label: (n.title || _t("Senza titolo")).slice(0, 70) + (containerName(n) ? " — " + containerName(n).slice(0, 30) : "") }));
  if (!opts.length) { toast(_t("Tutte le note sono già nella Home.")); return; }
  const r = await dialog({ title: _t("Aggiungi una nota alla Home"), fields: [{ name: "id", label: _t("Nota"), type: "select", value: opts[0].value, options: opts }], ok: _t("Aggiungi") });
  if (r) setHome([...homeIds(), r.values.id]);
}
let boxObs = null, boxTimer = null;
function watchHomeBox() {
  if (boxObs) { boxObs.disconnect(); boxObs = null; }
  const el = $("#miniBox", pagePane);
  if (!el || S.readOnly || typeof ResizeObserver !== "function") return;
  boxObs = new ResizeObserver(() => {
    if (!el.style.height && !el.style.width) return; // only a size the user set by dragging the corner
    clearTimeout(boxTimer);
    boxTimer = setTimeout(() => {
      const w = Math.round(parseFloat(el.style.width) || 0), h = Math.round(parseFloat(el.style.height) || 0), cur = P().homeBox || {};
      if ((cur.w || 0) === w && (cur.h || 0) === h) return;
      setPrefs({ homeBox: { w, h } });
      el.classList.add("sized");
    }, 600);
  });
  boxObs.observe(el);
}

/* ---------- page background ---------- */
const PAPER_COLORS = [["", _t("Bianco")], ["yellow", _t("Giallo")], ["green", _t("Verde")], ["blue", _t("Azzurro")], ["pink", _t("Rosa")], ["purple", _t("Lilla")], ["orange", _t("Pesca")], ["gray", _t("Grigio")]];
const PAPER_STYLES = [["", _t("Liscio")], ["grid", _t("Quadretti")], ["grid-small", _t("Quadretti piccoli")], ["lines", _t("Righe larghe")], ["lines-tight", _t("Righe strette")]];
const PAPER_HEX = { yellow: "#fff7d1", green: "#e6f5e8", blue: "#e5effb", pink: "#fde8ee", purple: "#efe9fb", orange: "#fdeedc", gray: "#eef0f3" };
const paperColor = (n) => (n && PAPER_HEX[n.paperColor] ? n.paperColor : "");
const paperStyle = (n) => (n && PAPER_STYLES.some((s) => s[0] && s[0] === n.paper) ? n.paper : "");
function applyPaper(el, n) {
  [...el.classList].forEach((c) => { if (c.startsWith("pp-")) el.classList.remove(c); });
  const c = paperColor(n), s = paperStyle(n);
  if (c) el.classList.add("pp-" + c);
  if (s) el.dataset.paper = s; else delete el.dataset.paper;
}
function paperAttrs(n) {
  const c = paperColor(n), s = paperStyle(n);
  return c || s ? { cls: " paperbg" + (c ? " pp-" + c : ""), attr: s ? ` data-paper="${s}"` : "" } : { cls: "", attr: "" };
}
function paperCss(n) {
  const c = paperColor(n), s = paperStyle(n), line = "rgba(47,84,212,.17)";
  if (!c && !s) return "";
  let css = "background-color:" + (c ? PAPER_HEX[c] : "#fff") + ";";
  if (s === "grid" || s === "grid-small") { const g = s === "grid" ? 24 : 12; css += `background-image:linear-gradient(${line} 1px,transparent 1px),linear-gradient(90deg,${line} 1px,transparent 1px);background-size:${g}px ${g}px;`; }
  else if (s) css += `background-image:linear-gradient(transparent calc(100% - 1px),${line} 0);background-size:100% ${s === "lines" ? 36 : 22}px;`;
  return `html{${css}color-scheme:light}body{background:transparent!important;color:#1a1f29!important}`;
}
function paperMenu(anchor) {
  const n = S.items.get(ed.id);
  if (!n || S.readOnly || n.trashed) return;
  closeMenu();
  const pop = $("#pop");
  const draw = () => {
    const cur = S.items.get(ed.id) || n, c = paperColor(cur), s = paperStyle(cur);
    pop.innerHTML = `<div class="hd">${_t("Colore della pagina")}</div><div class="pp-row">${PAPER_COLORS.map(([k, l]) => `<button type="button" class="pp-sw paperbg${k ? " pp-" + k : ""}" data-pc="${k}" aria-pressed="${c === k}" title="${l}" aria-label="${l}"></button>`).join("")}</div>`
      + `<div class="hd">${_t("Stile della pagina")}</div><div class="pp-row">${PAPER_STYLES.map(([k, l]) => `<button type="button" class="pp-st" data-ps="${k}" aria-pressed="${s === k}"><span class="pv paperbg${c ? " pp-" + c : ""}"${k ? ` data-paper="${k}"` : ""}></span>${l}</button>`).join("")}</div>`;
  };
  draw();
  pop.classList.add("paper-pop");
  placePop(anchor, { alignRight: true });
  pop.onclick = (e) => {
    const b = e.target.closest("[data-pc],[data-ps]");
    if (!b || !ed.id) return;
    const isColor = b.dataset.pc !== undefined, val = isColor ? b.dataset.pc : b.dataset.ps;
    patchNote(ed.id, isColor ? { paperColor: val } : { paper: val }, true);
    draw();
    const f = pop.querySelector(isColor ? `[data-pc="${val}"]` : `[data-ps="${val}"]`);
    if (f) f.focus();
  };
  pop.onkeydown = (e) => {
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(); anchor.focus(); return; }
    if (/^Arrow/.test(e.key)) {
      const bs = $$("button", pop), k = bs.indexOf(document.activeElement);
      e.preventDefault();
      bs[(k + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1) + bs.length) % bs.length].focus();
    }
  };
  const first = pop.querySelector('[aria-pressed="true"]') || pop.querySelector("button");
  if (first) first.focus();
  armOutside();
}

/* ---------- app colours (prefs.palette) and Home background (prefs.homeBg) ---------- */
const PALETTES = {
  "": { name: _t("Classico"),
    light: { accent: "#2f54d4", "accent-soft": "#e7ecfc", "accent-fg": "#ffffff", side: "#1a2130", "side-fg": "#d8dde7", "side-muted": "#8b94a7", "side-hover": "#252e40", "side-active": "#2e3a55", bg: "#f4f6f9" } },
  foresta: { name: _t("Foresta"),
    light: { accent: "#2f7d4f", "accent-soft": "#e2f2e8", "accent-fg": "#ffffff", side: "#17261d", "side-fg": "#d6e4da", "side-muted": "#8aa394", "side-hover": "#22362a", "side-active": "#2b4636", bg: "#f2f6f3", hb: "rgba(47,125,79,.09)", hbs: "rgba(47,125,79,.26)" },
    dark: { accent: "#6fcf97", "accent-soft": "#1a2e22", "accent-fg": "#0c140f", side: "#0d1510", "side-fg": "#cfe0d4", "side-muted": "#7c9786", "side-hover": "#16221a", "side-active": "#1e3024", bg: "#111712", hb: "rgba(111,207,151,.09)", hbs: "rgba(111,207,151,.26)" } },
  tramonto: { name: _t("Tramonto"),
    light: { accent: "#c2410c", "accent-soft": "#fdebe1", "accent-fg": "#ffffff", side: "#2a1a14", "side-fg": "#efdcd3", "side-muted": "#b08f80", "side-hover": "#3a251c", "side-active": "#4a2f23", bg: "#f8f4f1", hb: "rgba(194,65,12,.08)", hbs: "rgba(194,65,12,.24)" },
    dark: { accent: "#fb923c", "accent-soft": "#3a2216", "accent-fg": "#1a0e08", side: "#170e0a", "side-fg": "#ead7cd", "side-muted": "#a08476", "side-hover": "#221510", "side-active": "#2e1c14", bg: "#17120f", hb: "rgba(251,146,60,.09)", hbs: "rgba(251,146,60,.26)" } },
  lavanda: { name: _t("Lavanda"),
    light: { accent: "#7c3aed", "accent-soft": "#efe7fd", "accent-fg": "#ffffff", side: "#221a33", "side-fg": "#e0d8f0", "side-muted": "#9d90b8", "side-hover": "#2e2444", "side-active": "#3b2f57", bg: "#f6f4fa", hb: "rgba(124,58,237,.08)", hbs: "rgba(124,58,237,.24)" },
    dark: { accent: "#b794f6", "accent-soft": "#2a2141", "accent-fg": "#120c1f", side: "#120e1c", "side-fg": "#dcd3ee", "side-muted": "#8f82ab", "side-hover": "#1b1529", "side-active": "#251d38", bg: "#14111b", hb: "rgba(183,148,246,.09)", hbs: "rgba(183,148,246,.26)" } },
  mare: { name: _t("Mare"),
    light: { accent: "#0e7490", "accent-soft": "#dff1f6", "accent-fg": "#ffffff", side: "#102a33", "side-fg": "#d3e8ee", "side-muted": "#86a9b4", "side-hover": "#183844", "side-active": "#1f4655", bg: "#f1f6f8", hb: "rgba(14,116,144,.08)", hbs: "rgba(14,116,144,.24)" },
    dark: { accent: "#5ec8de", "accent-soft": "#13303a", "accent-fg": "#06161b", side: "#0a1a20", "side-fg": "#cfe5eb", "side-muted": "#7fa2ad", "side-hover": "#11252d", "side-active": "#183240", bg: "#0f1619", hb: "rgba(94,200,222,.09)", hbs: "rgba(94,200,222,.26)" } },
  rosa: { name: _t("Rosa antico"),
    light: { accent: "#be185d", "accent-soft": "#fce7f0", "accent-fg": "#ffffff", side: "#262626", "side-fg": "#e5e5e5", "side-muted": "#a3a3a3", "side-hover": "#333333", "side-active": "#404040", bg: "#f5f5f4", hb: "rgba(190,24,93,.07)", hbs: "rgba(190,24,93,.22)" },
    dark: { accent: "#f472b6", "accent-soft": "#3a1c2b", "accent-fg": "#1a0a12", side: "#111111", "side-fg": "#e2e2e2", "side-muted": "#8f8f8f", "side-hover": "#1c1c1c", "side-active": "#262626", bg: "#141414", hb: "rgba(244,114,182,.09)", hbs: "rgba(244,114,182,.26)" } },
};
const HOME_BGS = [["", _t("Nessuno")], ["sughero-chiaro", _t("Sughero chiaro")], ["acquerello", _t("Acquerello")], ["maiolica", _t("Maiolica")], ["terrazzo", _t("Terrazzo")], ["tartan", _t("Tartan")], ["marmo", _t("Venature")],
  ["notte-oro", _t("Notte e oro")], ["bosco-lime", _t("Bosco e lime")], ["petrolio-corallo", _t("Petrolio e corallo")], ["bianco-nero", _t("Bianco e nero")], ["viola-arancio", _t("Viola e arancio")], ["blu-giallo", _t("Blu e giallo")]];
const curPalette = () => (PALETTES[P().palette] ? P().palette : "");
const curHomeBg = () => (HOME_BGS.some((b) => b[0] === P().homeBg) ? P().homeBg : "");
/* Palette CSS is generated once: a palette overrides the base colours, in light and in dark mode. */
function injectPalettes() {
  const decl = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(";");
  const st = document.createElement("style");
  st.textContent = Object.entries(PALETTES).filter(([k]) => k).map(([k, p]) =>
    `:root[data-palette="${k}"]{${decl(p.light)}}@media (prefers-color-scheme: dark){:root[data-palette="${k}"]:not([data-theme="light"]){${decl(p.dark)}}}:root[data-palette="${k}"][data-theme="dark"]{${decl(p.dark)}}`).join("\n");
  document.head.appendChild(st);
}
function applyPalette(k) {
  if (k) document.documentElement.dataset.palette = k; else delete document.documentElement.dataset.palette;
}
function applyLook() {
  const k = curPalette();
  if ((document.documentElement.dataset.palette || "") !== k) applyPalette(k);
  if (S.ready && lsGet("quaderno.palette") !== k) lsSet("quaderno.palette", k);
}
/* A small panel of visual choices that stays open while the user tries them. */
function choicePop(anchor, { title, items, current, preview, onPick, note }) {
  closeMenu();
  const pop = $("#pop");
  const draw = () => {
    const cur = current();
    pop.innerHTML = `<div class="hd">${esc(title)}</div><div class="pp-row">${items.map(([k, l]) => `<button type="button" class="pp-st" data-k="${esc(k)}" aria-pressed="${cur === k}">${preview(k)}${esc(l)}</button>`).join("")}</div>${note ? `<div class="hd" style="font-weight:400;white-space:normal;line-height:1.4">${esc(note)}</div>` : ""}`;
  };
  draw();
  pop.classList.add("paper-pop");
  placePop(anchor, {});
  pop.onclick = (e) => {
    const b = e.target.closest("[data-k]");
    if (!b) return;
    const k = b.dataset.k;
    onPick(k);
    draw();
    const f = pop.querySelector(`[data-k="${CSS.escape(k)}"]`);
    if (f) f.focus();
  };
  pop.onkeydown = (e) => {
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(); if (anchor instanceof Element) anchor.focus(); return; }
    if (/^Arrow/.test(e.key)) {
      const bs = $$("button", pop), k = bs.indexOf(document.activeElement);
      e.preventDefault();
      bs[(k + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1) + bs.length) % bs.length].focus();
    }
  };
  const first = pop.querySelector('[aria-pressed="true"]') || pop.querySelector("button");
  if (first) first.focus();
  armOutside();
}
function paletteMenu(anchor) {
  choicePop(anchor, {
    title: _t("Colori dell'app"),
    items: Object.entries(PALETTES).map(([k, p]) => [k, p.name]),
    current: curPalette,
    preview: (k) => { const c = PALETTES[k].light; return `<span class="pv pal-pv"><i style="background:${c.side}"></i><i style="background:${c.accent}"></i><i style="background:${c["accent-soft"]}"></i><i style="background:${c.bg}"></i></span>`; },
    onPick: (k) => { setPrefs({ palette: k }); applyLook(); renderAll(); },
    note: _t("Valgono anche in modalità scura. Il pulsante Condividi resta blu."),
  });
}
function homeBgMenu(anchor) {
  if (S.filter.type !== "home") setFilter({ type: "home" });
  choicePop(anchor, {
    title: _t("Sfondo della Home"),
    items: HOME_BGS,
    current: curHomeBg,
    preview: (k) => `<span class="pv hbg"${k ? ` data-hbg="${k}"` : ""}></span>`,
    onPick: (k) => { setPrefs({ homeBg: k }); applyHomeBg(); },
  });
}
function applyHomeBg() {
  const k = S.filter.type === "home" ? curHomeBg() : "";
  if (k) pagePane.dataset.hbg = k; else delete pagePane.dataset.hbg;
}
/* ---------- Personalizza: the menu, the colours of the app and of the Home, the reminder sound ---------- */
function personalizeMenu(anchor) {
  const snd = RINGTONES.find((r) => r[0] === curRingtone());
  openMenu(anchor, [
    { head: _t("Personalizza") },
    { label: _t("Voci del menu…"), icon: "i-gear", action: customizeMenu },
    { label: _t("Colori dell'app…"), icon: "i-swatch", k: (PALETTES[curPalette()] || {}).name || "", action: () => paletteMenu(anchor) },
    { label: _t("Colore e sfondo della Home…"), icon: "i-pattern", k: (HOME_BGS.find((b) => b[0] === curHomeBg()) || ["", _t("Nessuno")])[1], action: () => homeBgMenu(anchor) },
    { label: _t("Suoneria dei promemoria…"), icon: "i-bell", k: snd ? snd[1] : "", action: () => ringtoneMenu(anchor) },
    { label: "Lingua / Language", icon: "i-info", k: L10N.lang === "en" ? "English" : "Italiano", action: () => langMenu(anchor) },
    { label: isMuted() ? _t("Suono silenziato") : _t("Silenzia il suono…"), icon: isMuted() ? "i-vol-off" : "i-vol", k: isMuted() ? muteLabel() : "", action: () => muteMenu(anchor) },
    "-",
    { label: _t("Torna al menu"), icon: "i-back", action: () => acctMenu(anchor) },
  ]);
}

/* The language of the interface, per device. Changing it reloads Quaderno (notes are saved first). */
function langMenu(anchor) {
  const pick = (l) => { if (l === L10N.lang) return; flushEditor(); L10N.set(l); toast(l === "en" ? "Switching to English…" : "Passo all'italiano…"); setTimeout(() => location.reload(), 400); };
  openMenu(anchor, [
    { head: "Lingua / Language" },
    { label: "Italiano", icon: "i-info", k: L10N.lang === "it" ? "✓" : "", action: () => pick("it") },
    { label: "English", icon: "i-info", k: L10N.lang === "en" ? "✓" : "", action: () => pick("en") },
  ]);
}

/* ---------- reminder ringtones ----------
   Ten short classic-style tunes, all made here with the Web Audio API (no sound files, nothing copied from phone makers).
   prefs.ringtone holds the choice ("" = no sound). Browsers only allow sound after the first tap or key on the page:
   the audio is unlocked then, so a reminder that arrives later can ring. */
const RINGTONES = [
  ["campanella", _t("Campanella")], ["carillon", _t("Carillon")], ["marimba", _t("Marimba")], ["arpa", _t("Arpa")], ["gocce", _t("Gocce")],
  ["sveglia", _t("Sveglia classica")], ["cinguettio", _t("Cinguettio")], ["xilofono", _t("Xilofono")], ["dindon", _t("Din don")], ["digitale", _t("Digitale")],
  ["", _t("Nessun suono")],
];
const curRingtone = () => { const r = P().ringtone; return r === undefined ? "campanella" : RINGTONES.some((x) => x[0] === r) ? r : "campanella"; };
const SND = { ctx: null };
function sndCtx() {
  if (!SND.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; SND.ctx = new AC(); }
  if (SND.ctx.state === "suspended") SND.ctx.resume().catch(() => {});
  return SND.ctx;
}
const unlockSound = () => { sndCtx(); removeEventListener("pointerdown", unlockSound, true); removeEventListener("keydown", unlockSound, true); };
addEventListener("pointerdown", unlockSound, true);
addEventListener("keydown", unlockSound, true);
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);   // MIDI note number -> Hz
/* One note: a few partials with their own loudness, a quick attack and an exponential decay. */
function tone(ctx, out, { f, t, d = 0.6, type = "sine", g = 0.3, partials = [[1, 1]], glide = 0, a = 0.005 }) {
  partials.forEach(([mul, amp]) => {
    const o = ctx.createOscillator(), v = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f * mul, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f * mul * glide), t + d);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(g * amp, t + a);
    v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(v); v.connect(out); o.start(t); o.stop(t + d + 0.05);
  });
}
const BELL = [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]];
const MALLET = [[1, 1], [4, 0.25], [10, 0.08]];
const RING_PLAY = {
  campanella: (c, o, t) => [0, 0.32, 0.64].forEach((x, i) => tone(c, o, { f: NOTE([84, 81, 84][i]), t: t + x, d: 1.4, partials: BELL, g: 0.22 })),
  carillon: (c, o, t) => [76, 79, 83, 88, 83, 79, 76, 84].forEach((n, i) => tone(c, o, { f: NOTE(n), t: t + i * 0.17, d: 0.9, partials: [[1, 1], [3, 0.3], [6, 0.1]], g: 0.2 })),
  marimba: (c, o, t) => [[60, 0], [64, 0.13], [67, 0.26], [72, 0.39], [67, 0.65], [72, 0.78]].forEach(([n, x]) => tone(c, o, { f: NOTE(n), t: t + x, d: 0.45, partials: MALLET, g: 0.32 })),
  arpa: (c, o, t) => [60, 64, 67, 71, 74, 77, 81, 84].forEach((n, i) => tone(c, o, { f: NOTE(n), t: t + i * 0.07, d: 1.3, type: "triangle", partials: [[1, 1], [2, 0.2]], g: 0.18 })),
  gocce: (c, o, t) => [0, 0.22, 0.38, 0.7].forEach((x, i) => tone(c, o, { f: NOTE([79, 84, 81, 88][i]), t: t + x, d: 0.25, glide: 1.9, g: 0.3 })),
  sveglia: (c, o, t) => { for (let i = 0; i < 8; i++) tone(c, o, { f: i % 2 ? 1760 : 2093, t: t + i * 0.12, d: 0.1, type: "square", g: 0.07, a: 0.002 }); },
  cinguettio: (c, o, t) => [0, 0.1, 0.2, 0.55, 0.65].forEach((x) => tone(c, o, { f: 2600 + Math.random() * 600, t: t + x, d: 0.08, glide: 1.6, g: 0.16, a: 0.003 })),
  xilofono: (c, o, t) => [72, 74, 76, 79, 81, 84].forEach((n, i) => tone(c, o, { f: NOTE(n), t: t + i * 0.1, d: 0.35, partials: [[1, 1], [3.9, 0.35]], g: 0.28, a: 0.002 })),
  dindon: (c, o, t) => [[76, 0], [72, 0.55]].forEach(([n, x]) => tone(c, o, { f: NOTE(n), t: t + x, d: 1.6, partials: BELL, g: 0.26 })),
  digitale: (c, o, t) => [0, 0.14, 0.28, 0.7, 0.84, 0.98].forEach((x) => tone(c, o, { f: 1318, t: t + x, d: 0.1, type: "square", g: 0.06, a: 0.002 })),
};
/* ---------- silencing the reminder sound (this device only) ----------
   localStorage "quaderno.mute" = until when (milliseconds); a very large value means "until I turn it back on".
   A silenced reminder still appears, with its notification: only the sound stays off. */
const MUTE_KEY = "quaderno.mute", MUTE_EVER = 8e15;
const muteUntil = () => { const v = +lsGet(MUTE_KEY) || 0; return v > Date.now() ? v : 0; };
const isMuted = () => !!muteUntil();
function muteLabel() {
  const u = muteUntil();
  if (!u) return "";
  if (u >= MUTE_EVER) return _t("finché non lo riattivi");
  const d = new Date(u);
  return (ymd(d) === todayStr() ? _t("fino alle ") : _t("fino a ") + fWhen.format(d).replace(/,? \d{1,2}:\d{2}$/, "") + _t(" alle ")) + hm(d);
}
function setMute(until) {
  lsSet(MUTE_KEY, until ? String(until) : "");
  stopRingtone(); updateMuteBtn();
  toast(until ? _t("Suono dei promemoria silenziato ") + muteLabel() + ". Gli avvisi compaiono lo stesso." : _t("Suono dei promemoria riattivato"));
}
function updateMuteBtn() {
  const b = $("#btnMute");
  if (!b) return;
  const m = isMuted();
  b.classList.toggle("muted", m);
  b.innerHTML = ic(m ? "i-vol-off" : "i-vol");
  b.title = m ? _t("Suono dei promemoria silenziato ") + muteLabel() + _t(": tocca per riattivarlo o cambiare") : _t("Suono dei promemoria attivo: tocca per silenziarlo");
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", m ? "true" : "false");
}
function muteMenu(anchor) {
  const m = isMuted(), tomorrow8 = (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.getTime(); })();
  const snd = RINGTONES.find((r) => r[0] === curRingtone());
  openMenu(anchor, [
    { head: m ? _t("Suono silenziato ") + muteLabel() : _t("Suono dei promemoria: ") + (snd && snd[0] ? snd[1] : _t("nessuno")) },
    m && { label: _t("Riattiva il suono"), icon: "i-vol", action: () => setMute(0) },
    { label: _t("Silenzia per 1 ora"), icon: "i-vol-off", action: () => setMute(Date.now() + 3600000) },
    { label: _t("Silenzia per 8 ore"), icon: "i-vol-off", action: () => setMute(Date.now() + 8 * 3600000) },
    { label: _t("Silenzia fino a domani alle 8:00"), icon: "i-vol-off", action: () => setMute(tomorrow8) },
    { label: _t("Silenzia finché non lo riattivo"), icon: "i-vol-off", action: () => setMute(MUTE_EVER) },
    "-",
    { label: _t("Scegli la suoneria…"), icon: "i-bell", action: () => ringtoneMenu(anchor) },
  ]);
}
/* Stops a ringtone that is playing now. */
function stopRingtone() {
  if (SND.out) { try { SND.out.gain.cancelScheduledValues(0); SND.out.gain.value = 0; SND.out.disconnect(); } catch (e) {} SND.out = null; }
}
/* Plays a ringtone `times` times, with a short pause in between; a reminder stays quiet while the sound is silenced
   (preview: the user is choosing a ringtone, so it plays anyway). */
function playRingtone(key = curRingtone(), times = 1, preview = false) {
  if (!preview && isMuted()) return;
  const play = RING_PLAY[key];
  const ctx = play && sndCtx();
  if (!ctx) return;
  stopRingtone();
  const out = ctx.createGain(); out.gain.value = 0.9; out.connect(ctx.destination);
  SND.out = out;
  for (let i = 0; i < times; i++) play(ctx, out, ctx.currentTime + 0.05 + i * 2.2);
}
function ringtoneMenu(anchor) {
  choicePop(anchor, {
    title: _t("Suoneria dei promemoria"),
    items: RINGTONES,
    current: curRingtone,
    preview: (k) => `<span class="pv snd-pv" aria-hidden="true">${k ? "♪" : "—"}</span>`,
    onPick: (k) => { setPrefs({ ringtone: k }); if (k) playRingtone(k, 1, true); },
    note: _t("Tocca un suono per sentirlo. Suona quando scade un promemoria, con Quaderno aperto. Per silenziarlo usa l'altoparlante accanto a Promemoria."),
  });
}

/* ---------- Info: version, release date, developer ----------
   The version is the ?v= tag of app.js in index.html (bumped at every release), so it never needs a second edit. */
const APP = (() => {
  const s = document.querySelector('script[src*="app.js"]'), m = s && /[?&]v=(\d{4})(\d{2})(\d{2})([a-z]*)/.exec(s.getAttribute("src"));
  if (!m) return { version: "", date: "" };
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return { version: `${m[1]}.${m[2]}.${m[3]}${m[4]}`, date: new Intl.DateTimeFormat(L10N.locale, { day: "numeric", month: "long", year: "numeric" }).format(d) };
})();
const APP_DEV = "Nicodemo Lozan";
function showInfo() {
  dialog({ title: _t("Informazioni su Quaderno"), text: [APP.version ? _t("Versione: ") + APP.version : "", APP.date ? _t("Data di rilascio: ") + APP.date : "", _t("Sviluppatore: ") + APP_DEV].filter(Boolean).join("\n"), ok: _t("Chiudi"), cancel: null });
}
async function refreshApp() {
  const b = $("#btnRefresh");
  b.classList.add("spin"); b.disabled = true;
  flushEditor();
  const t0 = Date.now();
  await sleep(300); // let the last edit start saving
  while (Store.inflight && Store.inflight.size && Date.now() - t0 < 6000) await sleep(150); // wait only for saves already under way
  location.reload();
}

/* ---------- weather (Open-Meteo: free, no account; it only receives the chosen city's coordinates) ---------- */
const WX_CODES = { 0: ["☀️", _t("Sereno")], 1: ["🌤️", _t("Poco nuvoloso")], 2: ["⛅", _t("Parzialmente nuvoloso")], 3: ["☁️", _t("Nuvoloso")], 45: ["🌫️", _t("Nebbia")], 48: ["🌫️", _t("Nebbia con brina")], 51: ["🌦️", _t("Pioviggine debole")], 53: ["🌦️", _t("Pioviggine")], 55: ["🌦️", _t("Pioviggine intensa")], 56: ["🌧️", _t("Pioviggine gelata")], 57: ["🌧️", _t("Pioviggine gelata")], 61: ["🌧️", _t("Pioggia debole")], 63: ["🌧️", _t("Pioggia")], 65: ["🌧️", _t("Pioggia forte")], 66: ["🌧️", _t("Pioggia gelata")], 67: ["🌧️", _t("Pioggia gelata forte")], 71: ["🌨️", _t("Neve debole")], 73: ["🌨️", _t("Neve")], 75: ["❄️", _t("Neve forte")], 77: ["🌨️", _t("Nevischio")], 80: ["🌦️", _t("Rovesci deboli")], 81: ["🌦️", _t("Rovesci")], 82: ["⛈️", _t("Rovesci forti")], 85: ["🌨️", _t("Rovesci di neve")], 86: ["🌨️", _t("Forti rovesci di neve")], 95: ["⛈️", _t("Temporale")], 96: ["⛈️", _t("Temporale con grandine")], 99: ["⛈️", _t("Temporale con grandine")] };
const fWeekday = new Intl.DateTimeFormat(L10N.locale, { weekday: "long" });
function wxInfo(code, day = true) { const w = WX_CODES[code] || ["🌡️", "—"]; return [!day && code <= 1 ? "🌙" : w[0], w[1]]; }
const WX = {
  data: null, at: 0, key: "", busy: false, err: "", tried: 0,
  place() { const w = P().weather; return w && typeof w.lat === "number" && typeof w.lon === "number" ? w : null; },
  keyOf(p) { return p.lat.toFixed(3) + "," + p.lon.toFixed(3); },
  load() { try { const c = JSON.parse(lsGet("quaderno.wx") || "null"); if (c && c.data) { this.data = c.data; this.at = c.at || 0; this.key = c.key || ""; } } catch (e) {} },
  async refresh(force) {
    const p = this.place();
    if (!p || this.busy) return;
    const key = this.keyOf(p);
    if (!force && this.key === key && this.data && Date.now() - this.at < 30 * 60000) return;
    if (!force && Date.now() - this.tried < 60000) return;
    this.busy = true; this.tried = Date.now();
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`);
      if (!r.ok) throw new Error("http " + r.status);
      const j = await r.json();
      if (!j || !j.current || !j.daily) throw new Error("dati");
      this.data = j; this.at = Date.now(); this.key = key; this.err = "";
      lsSet("quaderno.wx", JSON.stringify({ data: j, at: this.at, key }));
    } catch (e) { this.err = navigator.onLine === false ? "offline" : "error"; }
    this.busy = false;
    if (S.ready && S.filter.type === "home") renderPage();
  },
  html() {
    const p = this.place();
    if (!p) return `<button class="wx" type="button" data-pg="wx-set" title="${_t("Scegli la città per il meteo")}"><span class="wx-e" aria-hidden="true">🌤️</span><span class="wx-c"><b>${_t("Meteo")}</b><small>${_t("Scegli la città")}</small></span></button>`;
    const d = this.key === this.keyOf(p) ? this.data : null;
    if (!d) return `<button class="wx" type="button" data-pg="wx-menu" title="${_t("Meteo di")} ${esc(p.name)}"><span class="wx-e" aria-hidden="true">🌡️</span><span class="wx-c"><b>${esc(p.name)}</b><small>${this.err ? _t("Meteo non raggiungibile") : _t("Carico il meteo…")}</small></span></button>`;
    const [e, label] = wxInfo(d.current.weather_code, d.current.is_day !== 0);
    const max = Math.round(d.daily.temperature_2m_max[0]), min = Math.round(d.daily.temperature_2m_min[0]);
    return `<button class="wx" type="button" data-pg="wx-menu" aria-haspopup="menu" title="${esc(label)} a ${esc(p.name)} ${_t("· aggiornato")} ${esc(relDate(this.at))}"><span class="wx-e" aria-hidden="true">${e}</span><span class="wx-t">${Math.round(d.current.temperature_2m)}°</span><span class="wx-c"><b>${esc(p.name)}</b><small>${esc(label)} · ${max}° / ${min}°</small></span></button>`;
  },
};
async function chooseCity() {
  if (S.readOnly) return;
  const q = await ask({ title: _t("Città per il meteo"), text: _t("Scrivi il nome della città, per esempio Milano. Il meteo arriva da Open-Meteo, un servizio gratuito che riceve solo la città scelta."), input: (WX.place() || {}).name || "", ok: _t("Cerca") });
  if (!q) return;
  let res;
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=${L10N.lang}&format=json`);
    res = ((await r.json()) || {}).results || [];
  } catch (e) { toast(navigator.onLine === false ? _t("Sei offline: riprova quando c'è connessione.") : _t("Il servizio meteo non è raggiungibile da qui.")); return; }
  if (!res.length) { toast(`${_t("Nessuna città trovata per “")}${q}”.`); return; }
  let pick = res[0];
  if (res.length > 1) {
    const r = await dialog({ title: _t("Quale città?"), fields: [{ name: "i", label: _t("Città"), type: "select", value: "0", options: res.map((c, i) => ({ value: String(i), label: [c.name, c.admin1, c.country].filter(Boolean).join(", ") })) }], ok: _t("Scegli") });
    if (!r) return;
    pick = res[+r.values.i];
  }
  setPrefs({ weather: { name: String(pick.name).slice(0, 60), lat: +pick.latitude, lon: +pick.longitude, region: [pick.admin1, pick.country].filter(Boolean).join(", ").slice(0, 80) } });
  WX.data = null; WX.err = ""; WX.tried = 0;
  renderPage(true);
  WX.refresh(true);
}
function wxMenu(anchor) {
  closeMenu();
  const pop = $("#pop"), p = WX.place() || {}, d = WX.key && p.lat !== undefined && WX.key === WX.keyOf(p) ? WX.data : null;
  const rows = d ? d.daily.time.map((t, i) => {
    const [e, l] = wxInfo(d.daily.weather_code[i]);
    return `<div class="wx-row"><span>${i === 0 ? _t("Oggi") : i === 1 ? _t("Domani") : cap(fWeekday.format(parseYmd(t)))}</span><span class="wx-e" aria-hidden="true">${e}</span><span class="wx-l">${esc(l)}</span><b>${Math.round(d.daily.temperature_2m_max[i])}°</b><small>${Math.round(d.daily.temperature_2m_min[i])}°</small></div>`;
  }).join("") : `<div class="hd" style="font-weight:400">${WX.err === "offline" ? _t("Sei offline: le previsioni arrivano appena torna la connessione.") : WX.err ? _t("Il servizio meteo non è raggiungibile da qui.") : _t("Carico le previsioni…")}</div>`;
  pop.innerHTML = `<div class="hd">${esc(p.name || _t("Meteo"))}${p.region ? " — " + esc(p.region) : ""}</div>${rows}<hr>`
    + `<button type="button" data-w="refresh">${ic("i-refresh")}<span>${_t("Aggiorna il meteo")}</span></button>`
    + (S.readOnly ? "" : `<button type="button" data-w="city">${ic("i-edit")}<span>${_t("Cambia città…")}</span></button>`)
    + `<div class="hd" style="font-weight:400">${_t("Dati Open-Meteo")}${WX.at && d ? _t(" · aggiornati ") + esc(relDate(WX.at)) : ""}</div>`;
  pop.classList.add("paper-pop");
  placePop(anchor, { alignRight: true });
  pop.onclick = (e) => { const b = e.target.closest("[data-w]"); if (!b) return; closeMenu(); if (b.dataset.w === "city") chooseCity(); else { WX.err = ""; WX.refresh(true); toast(_t("Aggiorno il meteo…")); } };
  pop.onkeydown = (e) => { if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); closeMenu(); anchor.focus(); } };
  const f = pop.querySelector("button"); if (f) f.focus();
  armOutside();
}

/* ---------- Outlook calendar (read-only) ----------
   Appointments come from the Microsoft account with the separate Calendars.Read permission
   (Cloud.Cal), are kept on the device for offline use (meta "outlook") and are never written back. */
const CALMODE_KEY = "quaderno.calmode";   // on this device: "" = the OneDrive account, "other" = another account, "off"
const calMode = () => { const m = lsGet(CALMODE_KEY) || ""; return m === "other" || m === "off" ? m : ""; };
const calWhich = () => (calMode() === "other" ? "other" : "main");
const calLinked = () => { const m = calMode(); return m === "other" ? true : m === "off" ? false : Store.mode === "cloud" && P().outlook !== false; };
function calWho() { const a = calWhich() === "other" ? Cloud.CalAuth.account : Store.mode === "cloud" ? Cloud.Auth.account : null; return a ? a.username || a.name || "" : ""; }
const calKey = () => calWhich() + ":" + ((calWhich() === "other" ? (Cloud.CalAuth.account || {}).id : S.me) || "");
/* Which calendars of the account to show (prefs.olCals[calKey], synced): none saved = only the main calendar. */
const OL_HEX = /^#[0-9a-f]{6}$/i;
const OL_COLORS = ["#2b7de9", "#d4453a", "#2f9e5b", "#c97a12", "#8a52d6", "#0f9aa8", "#c2417f", "#6b7a8f"];
function calSel() { const m = P().olCals, v = m && m[calKey()]; return Array.isArray(v) && v.length ? v : null; }
const calSig = () => { const s = calSel(); return s ? s.map((c) => c.id).join(",") : ""; };
const OL = {
  events: [], from: "", to: "", at: 0, state: "", busy: false, tried: 0, loaded: false, failed: [], sig: "",
  get on() { return Cloud.Auth.configured && calLinked(); },
  async ensure(from, to, force) {
    if (!this.on) return;
    if (!this.loaded) {
      this.loaded = true;
      try { const c = await idb.get("meta", "outlook"); if (c && Array.isArray(c.events) && c.account === calKey() && (c.sig || "") === calSig()) { this.events = c.events; this.from = c.from; this.to = c.to; this.at = c.at || 0; this.sig = c.sig || ""; } } catch (e) {}
    }
    if (this.sig !== calSig()) { this.from = this.to = ""; this.at = 0; }
    const covered = this.from && this.from <= from && this.to >= to;
    if (this.busy) return;
    if (!force && covered && this.state === "ok" && Date.now() - this.at < 10 * 60000) return;
    if (!force && Date.now() - this.tried < 60000) return;
    const t0 = todayStr();
    const wf = [from, addDays(t0, -31)].sort()[0], wt = [to, addDays(t0, 92)].sort()[1];
    this.busy = true; this.tried = Date.now();
    try {
      const sel = calSel(), sig = calSig();
      if (!sel) { this.events = await Cloud.Cal.view(wf, wt, calWhich()); this.failed = []; }
      else {
        // Each chosen calendar on its own; one that cannot be read (for example a calendar someone shared) is skipped.
        const seen = new Map(), failed = [];
        let lastErr = null;
        await pool(sel, 3, async (c, i) => {
          try {
            const color = OL_HEX.test(c.color || "") ? c.color : OL_COLORS[i % OL_COLORS.length];
            for (const ev of await Cloud.Cal.view(wf, wt, calWhich(), c.id)) if (!seen.has(ev.id)) seen.set(ev.id, { ...ev, cal: c.name, calId: c.id, color });
          } catch (e) {
            if (e && (e.code === "offline" || e.code === "reauth")) throw e;
            lastErr = e; failed.push(c.name);
          }
        });
        if (failed.length === sel.length && lastErr) throw lastErr;
        this.events = [...seen.values()].sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
        this.failed = failed;
      }
      this.from = wf; this.to = wt; this.at = Date.now(); this.state = "ok"; this.sig = sig;
      idb.set("meta", "outlook", { events: this.events, from: wf, to: wt, at: this.at, account: calKey(), sig }).catch(() => {});
    } catch (e) {
      const c = e && e.code;
      this.state = c === "cal_consent" ? "consent" : c === "offline" ? "offline" : c === "reauth" ? "reauth" : "error";
      if (this.state === "reauth" && calWhich() === "other") trySilentCal();
    }
    this.busy = false;
    if (S.ready && app.classList.contains("paged") && (S.filter.type === "home" || S.filter.type === "calendar")) renderPage();
  },
  reset() { this.events = []; this.from = ""; this.to = ""; this.at = 0; this.state = ""; this.tried = 0; this.loaded = true; this.failed = []; this.sig = ""; idb.del("meta", "outlook").catch(() => {}); },
  /* Appointments touching the days [from, to). */
  inRange(from, to) { return this.on ? this.events.filter((e) => e.date < to && (e.endDate || e.date) >= from) : []; },
};
function olNote() {
  if (!Cloud.Auth.configured) return "";
  const who = calWho(), acc = `<button class="link-btn" type="button" data-pg="ol-account">${_t("Account…")}</button>`;
  if (!calLinked()) return `<p class="pg-note">${_t("Nessun calendario di Outlook collegato.")} <button class="link-btn" type="button" data-pg="ol-account">${_t("Collega un account Microsoft…")}</button></p>`;
  if (OL.state === "consent" || OL.state === "reauth") return `<p class="pg-note">${_t("Per vedere qui gli appuntamenti di")} <b>${esc(who || _t("Outlook"))}</b> ${_t("serve un nuovo accesso a Microsoft: Quaderno chiede solo di")} <b>${_t("leggere")}</b> ${_t("il calendario.")} <button class="btn primary" type="button" data-pg="ol-connect">${ic("i-cal", "ic sm")}${_t("Collega il calendario")}</button> ${acc}</p>`;
  const when = OL.at ? "aggiornato " + relDate(OL.at) : _t("in caricamento…");
  const sel = calSel();
  const cals = sel ? ` ${_t("Calendari:")} ${sel.map((c, i) => `<span class="ol-cal"><i style="background:${OL_HEX.test(c.color || "") ? c.color : OL_COLORS[i % OL_COLORS.length]}"></i>${esc(c.name)}</span>`).join(" ")}.` : "";
  const failed = OL.failed && OL.failed.length ? ` ${_t("Non riesco a leggere:")} ${esc(OL.failed.join(", "))}.` : "";
  return `<p class="pg-note"><span class="ol-dot"></span> ${_t("Calendario Outlook di")} <b>${esc(who || _t("account Microsoft"))}</b>${_t(", in sola lettura,")} ${esc(when)}${OL.state === "offline" ? _t(" (sei offline: mostro l'ultima copia)") : OL.state === "error" ? _t(" (l'ultimo aggiornamento non è riuscito)") : ""}.${cals}${failed} <button class="link-btn" type="button" data-pg="ol-cals">${_t("Scegli i calendari…")}</button> <button class="link-btn" type="button" data-pg="ol-refresh">${_t("Aggiorna")}</button> ${acc}</p>`;
}
/* Pick which calendars of the linked account appear in Quaderno: also imported, subscribed or hidden ones. */
async function pickCalendars() {
  if (!OL.on) { calendarAccount(); return; }
  toast(_t("Leggo l'elenco dei tuoi calendari…"));
  let list;
  try { list = await Cloud.Cal.calendars(calWhich()); }
  catch (e) {
    const c = e && e.code;
    toast(c === "offline" ? _t("Sei offline: non riesco a leggere l'elenco dei calendari.") : c === "cal_consent" || c === "reauth" ? _t("Serve un nuovo accesso a Microsoft: premi «Collega il calendario» nella pagina Calendario.") : _t("Non riesco a leggere l'elenco dei calendari adesso: riprova tra poco."));
    return;
  }
  $("#toast").hidden = true;
  if (!list.length) { toast(_t("Non trovo calendari in questo account.")); return; }
  list.sort((a, b) => (b.main - a.main) || a.group.localeCompare(b.group, "it") || a.name.localeCompare(b.name, "it"));
  const cur = calSel(), who = (calWho() || "").toLowerCase();
  const fields = list.map((c, i) => ({
    name: "c" + i, type: "checkbox", value: cur ? cur.some((x) => x.id === c.id) : c.main,
    label: c.name + (c.main ? " (principale)" : "") + (c.group && !/^(i miei calendari|my calendars|calendari)$/i.test(c.group) ? " · " + c.group : "") + (c.owner && who && c.owner.toLowerCase() !== who ? _t(" · di ") + c.owner : ""),
  }));
  const r = await dialog({
    title: _t("Calendari da mostrare"),
    text: `${_t("Questi sono tutti i calendari dell'account")} ${calWho() || _t("Microsoft")}${_t(", compresi quelli importati, gli abbonamenti e quelli nascosti in Outlook. Spunta quelli da vedere nel Calendario e nella Home di Quaderno: li legge soltanto, non li modifica.")}`,
    fields, ok: _t("Mostra questi"),
  });
  if (!r) return;
  const chosen = list.filter((c, i) => r.values["c" + i]);
  if (!chosen.length) { toast(_t("Scegli almeno un calendario. Per non vedere più Outlook usa Account… › Scollega.")); return; }
  const map = { ...(P().olCals || {}) };
  if (chosen.length === 1 && chosen[0].main) delete map[calKey()];
  else map[calKey()] = chosen.map((c, i) => ({ id: c.id, name: c.name, color: c.color || OL_COLORS[i % OL_COLORS.length], main: c.main }));
  setPrefs({ olCals: map });
  OL.tried = 0; OL.at = 0;
  renderAll();
  OL.ensure(todayStr(), addDays(todayStr(), 14), true);
  toast(chosen.length === 1 ? _t("Mostro il calendario «") + chosen[0].name + "»" : `${_t("Mostro")} ${chosen.length} ${_t("calendari di Outlook")}`);
}
/* ---------- Google Calendar (read-only, optional) ----------
   Shown next to Outlook. Which calendars: prefs.gCals[account] (synced); none saved = the main Google calendar.
   Whether it is shown at all is per device ("quaderno.gcal"), like the sign-in to Google. */
const GCAL_KEY = "quaderno.gcal";
const gKey = () => "g:" + ((Cloud.GAuth.account || {}).username || "").toLowerCase();
function gSel() { const m = P().gCals, v = m && m[gKey()]; return Array.isArray(v) && v.length ? v : null; }
const gSig = () => { const s = gSel(); return s ? s.map((c) => c.id).join(",") : ""; };
const GG = {
  events: [], from: "", to: "", at: 0, state: "", busy: false, tried: 0, loaded: false, failed: [], sig: "",
  get on() { return Cloud.GAuth.configured && lsGet(GCAL_KEY) === "on"; },
  async ensure(from, to, force) {
    if (!this.on) return;
    if (!this.loaded) {
      this.loaded = true;
      try { const c = await idb.get("meta", "gcal"); if (c && Array.isArray(c.events) && c.account === gKey() && (c.sig || "") === gSig()) Object.assign(this, { events: c.events, from: c.from, to: c.to, at: c.at || 0, sig: c.sig || "" }); } catch (e) {}
    }
    if (this.sig !== gSig()) { this.from = this.to = ""; this.at = 0; }
    const covered = this.from && this.from <= from && this.to >= to;
    if (this.busy) return;
    if (!force && covered && this.state === "ok" && Date.now() - this.at < 10 * 60000) return;
    if (!force && Date.now() - this.tried < 60000) return;
    const t0 = todayStr(), wf = [from, addDays(t0, -31)].sort()[0], wt = [to, addDays(t0, 92)].sort()[1];
    this.busy = true; this.tried = Date.now();
    try {
      const sel = gSel() || [{ id: "primary", name: _t("Google"), color: "#1a73e8", main: true }], sig = gSig(), seen = new Map(), failed = [];
      let lastErr = null;
      await pool(sel, 3, async (c, i) => {
        try {
          const color = OL_HEX.test(c.color || "") ? c.color : OL_COLORS[(i + 3) % OL_COLORS.length];
          for (const ev of await Cloud.GCal.view(wf, wt, c.id)) if (!seen.has(ev.id)) seen.set(ev.id, { ...ev, cal: c.name || _t("Google"), calId: c.id, color });
        } catch (e) {
          if (e && (e.code === "offline" || e.code === "g_reauth")) throw e;
          lastErr = e; failed.push(c.name || _t("Google"));
        }
      });
      if (failed.length === sel.length && lastErr) throw lastErr;
      this.events = [...seen.values()].sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
      this.failed = failed; this.from = wf; this.to = wt; this.at = Date.now(); this.state = "ok"; this.sig = sig;
      idb.set("meta", "gcal", { events: this.events, from: wf, to: wt, at: this.at, account: gKey(), sig }).catch(() => {});
    } catch (e) {
      const c = e && e.code;
      this.state = c === "offline" ? "offline" : c === "g_reauth" ? "reauth" : c === "g_denied" ? "consent" : "error";
    }
    this.busy = false;
    if (S.ready && app.classList.contains("paged") && (S.filter.type === "home" || S.filter.type === "calendar")) renderPage();
  },
  reset() { this.events = []; this.from = ""; this.to = ""; this.at = 0; this.state = ""; this.tried = 0; this.loaded = true; this.failed = []; this.sig = ""; idb.del("meta", "gcal").catch(() => {}); },
  inRange(from, to) { return this.on ? this.events.filter((e) => e.date < to && (e.endDate || e.date) >= from) : []; },
};
/* Appointments from Outlook and Google together. */
const extCal = (from, to) => [...OL.inRange(from, to), ...GG.inRange(from, to)];
function extEnsure(from, to, force) { OL.ensure(from, to, force); GG.ensure(from, to, force); }
function ggNote() {
  if (!GG.on) return Cloud.GAuth.configured ? `<p class="pg-note">${_t("Usi anche Google Calendar?")} <button class="link-btn" type="button" data-pg="g-account">${_t("Collega Google Calendar…")}</button></p>` : "";
  const who = (Cloud.GAuth.account || {}).username || _t("account Google"), acc = `<button class="link-btn" type="button" data-pg="g-account">${_t("Account…")}</button>`;
  if (GG.state === "reauth" || GG.state === "consent") return `<p class="pg-note"><span class="ol-dot g"></span> ${_t("Google Calendar di")} <b>${esc(who)}</b>${_t(": Google chiede di rinnovare l'accesso (succede circa ogni ora)")}${GG.at ? _t("; intanto vedi la copia di ") + esc(relDate(GG.at)) : ""}. <button class="btn primary" type="button" data-pg="g-connect">${ic("i-cal", "ic sm")}${_t("Aggiorna Google Calendar")}</button> ${acc}</p>`;
  const sel = gSel();
  const cals = sel ? ` ${_t("Calendari:")} ${sel.map((c, i) => `<span class="ol-cal"><i style="background:${OL_HEX.test(c.color || "") ? c.color : OL_COLORS[(i + 3) % OL_COLORS.length]}"></i>${esc(c.name)}</span>`).join(" ")}.` : "";
  const failed = GG.failed.length ? ` ${_t("Non riesco a leggere:")} ${esc(GG.failed.join(", "))}.` : "";
  const when = GG.at ? "aggiornato " + relDate(GG.at) : _t("in caricamento…");
  return `<p class="pg-note"><span class="ol-dot g"></span> ${_t("Google Calendar di")} <b>${esc(who)}</b>${_t(", in sola lettura,")} ${esc(when)}${GG.state === "offline" ? _t(" (sei offline: mostro l'ultima copia)") : GG.state === "error" ? _t(" (l'ultimo aggiornamento non è riuscito)") : ""}.${cals}${failed} <button class="link-btn" type="button" data-pg="g-cals">${_t("Scegli i calendari…")}</button> <button class="link-btn" type="button" data-pg="g-refresh">${_t("Aggiorna")}</button> ${acc}</p>`;
}
/* From a click: get (or renew) the Google token for the calendar, then show it. */
async function gConnect() {
  try { await (PIN.grace(), Cloud.GAuth.token(Cloud.G_SCOPES.cal, true)); } catch (e) { gErr(e); return false; }
  const first = !GG.on;
  lsSet(GCAL_KEY, "on");
  if (first) GG.reset(); else { GG.state = ""; GG.tried = 0; }
  renderAll();
  GG.ensure(todayStr(), addDays(todayStr(), 14), true);
  toast(first ? _t("Google Calendar collegato: ") + ((Cloud.GAuth.account || {}).username || _t("account Google")) : _t("Aggiorno Google Calendar…"));
  return true;
}
async function gPickCalendars() {
  if (!Cloud.GAuth.valid(Cloud.G_SCOPES.cal)) { if (!(await gConnect())) return; }
  toast(_t("Leggo l'elenco dei tuoi calendari Google…"));
  let list;
  try { list = await Cloud.GCal.calendars(); } catch (e) { gErr(e, _t("Non riesco a leggere l'elenco dei calendari Google")); return; }
  $("#toast").hidden = true;
  if (!list.length) { toast(_t("Non trovo calendari in questo account Google.")); return; }
  list.sort((a, b) => (b.main - a.main) || (a.hidden - b.hidden) || a.name.localeCompare(b.name, "it"));
  const cur = gSel();
  const fields = list.map((c, i) => ({ name: "c" + i, type: "checkbox", value: cur ? cur.some((x) => x.id === c.id) : c.main, label: c.name + (c.main ? " (principale)" : "") + (c.hidden ? _t(" · nascosto in Google") : "") }));
  const r = await dialog({
    title: _t("Calendari Google da mostrare"),
    text: `${_t("Questi sono tutti i calendari dell'account")} ${(Cloud.GAuth.account || {}).username || _t("Google")}${_t(", compresi quelli importati, gli abbonamenti (festività, compleanni) e quelli nascosti. Spunta quelli da vedere in Quaderno: li legge soltanto.")}`,
    fields, ok: _t("Mostra questi"),
  });
  if (!r) return;
  const chosen = list.filter((c, i) => r.values["c" + i]);
  if (!chosen.length) { toast(_t("Scegli almeno un calendario. Per non vedere più Google Calendar usa Account… › Nascondi.")); return; }
  const map = { ...(P().gCals || {}) };
  if (chosen.length === 1 && chosen[0].main) delete map[gKey()];
  else map[gKey()] = chosen.map((c, i) => ({ id: c.id, name: c.name, color: c.color || OL_COLORS[(i + 3) % OL_COLORS.length], main: c.main }));
  setPrefs({ gCals: map });
  GG.tried = 0; GG.at = 0;
  renderAll();
  GG.ensure(todayStr(), addDays(todayStr(), 14), true);
  toast(chosen.length === 1 ? _t("Mostro il calendario Google «") + chosen[0].name + "»" : `${_t("Mostro")} ${chosen.length} ${_t("calendari Google")}`);
}
async function googleAccount() {
  if (!Cloud.GAuth.configured) {
    await dialog({ title: _t("Google Calendar e Google Drive"), text: _t("Per collegare Google serve prima un «ID client» di Google: è gratuito e si crea una volta sola.\n\nI passaggi sono nel file LEGGIMI.md, sezione «Google». L'ID va scritto in config.js; poi ricarica config.js su GitHub e ricostruisci Quaderno.exe."), ok: "OK", cancel: _t("Chiudi") });
    return;
  }
  Cloud.GAuth.preload();
  const who = (Cloud.GAuth.account || {}).username, on = GG.on, extra = [];
  if (on) extra.push({ label: _t("Scegli i calendari…"), value: "cals" });
  if (on) extra.push({ label: _t("Nascondi il calendario"), value: "off" });
  if (who) extra.push({ label: _t("Scollega Google"), value: "signout", danger: true });
  const r = await dialog({
    title: _t("Google: Calendar e Drive"),
    text: (who ? `${_t("Collegato a:")} ${who}.` : _t("Nessun account Google collegato su questo dispositivo.")) + _t("\n\n• Google Calendar: gli appuntamenti compaiono nel Calendario e nella Home, in sola lettura, accanto a quelli di Outlook.\n• Google Drive: nel menu Avanzate puoi salvare lì il backup completo e ripristinarlo.\n\nGoogle chiede di rinnovare l'accesso circa ogni ora: basta un clic su «Aggiorna Google Calendar»."),
    ok: on ? _t("Aggiorna il calendario") : _t("Mostra Google Calendar"), cancel: _t("Chiudi"), extra,
  });
  if (!r) return;
  if (r.action === "cals") return gPickCalendars();
  if (r.action === "off") { lsSet(GCAL_KEY, ""); GG.reset(); renderAll(); toast(_t("Google Calendar nascosto su questo dispositivo.")); return; }
  if (r.action === "signout") { Cloud.GAuth.signOut(); lsSet(GCAL_KEY, ""); GG.reset(); renderAll(); toast(_t("Google scollegato da questo dispositivo.")); return; }
  gConnect();
}
/* Connect, switch or disconnect the calendar account (one at a time, on this device). */
async function calendarAccount() {
  const m = calMode(), cloud = Store.mode === "cloud", linked = calLinked(), who = calWho();
  const state = !linked ? _t("Nessun calendario collegato su questo dispositivo.")
    : m === "other" ? `${_t("Collegato a:")} ${who || _t("un account Microsoft")}.`
    : `${_t("Collegato a:")} ${who || _t("il tuo account")} ${_t("(lo stesso account di OneDrive).")}`;
  const extra = [];
  if (linked) extra.push({ label: _t("Scollega"), value: "off", danger: true });
  if (linked) extra.push({ label: _t("Scegli i calendari…"), value: "cals" });
  if (cloud && (m === "other" || !linked)) extra.push({ label: _t("Usa l'account di OneDrive"), value: "main" });
  const r = await dialog({
    title: _t("Calendario di Outlook"),
    text: state + _t("\n\nPuoi collegare il calendario di qualsiasi account Microsoft (personale, di lavoro o di scuola), anche diverso da quello delle note. Quaderno legge soltanto gli appuntamenti: non li modifica."),
    ok: linked ? _t("Collega un altro account…") : _t("Collega un account…"), cancel: _t("Chiudi"), extra,
  });
  if (!r) return;
  if (r.action === "cals") { pickCalendars(); return; }
  if (r.action === "off") {
    lsSet(CALMODE_KEY, "off"); Cloud.CalAuth.signOut(); OL.reset(); renderAll();
    toast(_t("Calendario scollegato: gli appuntamenti di Outlook non compaiono più su questo dispositivo."));
  } else if (r.action === "main") {
    lsSet(CALMODE_KEY, ""); Cloud.CalAuth.signOut(); if (P().outlook === false) setPrefs({ outlook: true });
    OL.reset(); renderAll(); OL.ensure(todayStr(), addDays(todayStr(), 14), true);
    toast(_t("Calendario collegato all'account di OneDrive"));
  } else connectCalendar("");
}
async function connectCalendar(hint) {
  flushEditor();
  toast(_t("Ti porto alla pagina di Microsoft: scegli l'account del calendario…"));
  try { await Cloud.CalAuth.signIn({ hint }); } catch (e) { toast(_t("Non riesco ad aprire la pagina di Microsoft adesso.")); }
}
function onCalRedirect(red) {
  if (red.ok) {
    lsSet(CALMODE_KEY, "other");
    try { sessionStorage.removeItem("quaderno.calsilent"); } catch (e) {}
    OL.reset();
    if (!red.silent) setTimeout(() => toast(_t("Calendario collegato: ") + ((Cloud.CalAuth.account || {}).username || _t("account Microsoft"))), 900);
  } else if (!red.silent) setTimeout(() => toast(_t("Collegamento del calendario non riuscito: ") + String(red.description || red.error || "").split("\n")[0].slice(0, 160)), 900);
}
/* Microsoft asks for a new sign-in about once a day: try it quietly, once per session, when nothing is being edited. */
function trySilentCal() {
  let tried = true;
  try { tried = sessionStorage.getItem("quaderno.calsilent") === "1"; sessionStorage.setItem("quaderno.calsilent", "1"); } catch (e) {}
  const acc = Cloud.CalAuth.account || {};
  if (tried || !acc.username || ed.dirty || !$("#modal").hidden || document.hidden) return;
  flushEditor();
  Cloud.CalAuth.signIn({ silent: true, hint: acc.username }).catch(() => {});
}
async function showOutlookEvent(id) {
  const e = OL.events.find((x) => x.id === id) || GG.events.find((x) => x.id === id);
  if (!e) return;
  const multi = e.endDate && e.endDate !== e.date;
  const when = e.allDay ? (multi ? `${_t("Dal")} ${dueLabel(e.date)} ${_t("al")} ${dueLabel(e.endDate)}${_t(", tutto il giorno")}` : `${cap(dueLabel(e.date))}${_t(", tutto il giorno")}`)
    : multi ? `${_t("Dal")} ${dueLabel(e.date)} ${e.time} ${_t("al")} ${dueLabel(e.endDate)} ${e.endTime}` : `${cap(dueLabel(e.date))}, ${e.time}–${e.endTime}`;
  const r = await dialog({ title: e.title, text: when + (e.location ? "\n" + e.location : "") + _t("\n\nDal calendario ") + (e.src === "google" ? _t("Google") : _t("Outlook")) + (e.cal ? " «" + e.cal + "»" : "") + _t(": in Quaderno si può solo vedere."), ok: e.link ? (e.src === "google" ? _t("Apri in Google Calendar") : _t("Apri in Outlook")) : "OK", cancel: _t("Chiudi") });
  if (r && e.link) openUrl(e.link);
}
async function connectOutlook() {
  flushEditor();
  toast(_t("Ti porto alla pagina di Microsoft per il permesso…"));
  try { await Cloud.Auth.signIn({ hint: (Cloud.Auth.account || {}).username || "" }); } catch (e) { toast(_t("Non riesco ad aprire la pagina di Microsoft adesso.")); }
}

const MIC_ELSEWHERE = _t("Il microfono non è disponibile qui. Serve un browser recente (Edge, Chrome, Safari) e la pagina aperta in modo sicuro.");
/* The recording is saved like any other attachment: on this device and in OneDrive (files/…). */
async function uploadVoice(file, dur) {
  const r = await Store.assets.upload(file);
  return voiceChip({ od: r.path }, file.name, r.sizeBytes || file.size, dur);
}
/* ---------- voice notes ----------
   A recording is an ordinary attachment marked as voice: <a class="att voice" data-dur="seconds">.
   In the editor a click plays it in a small player bar; nothing is added to the note while it plays. */
const VOICE_MAX = 15 * 60;
const fmtDur = (s) => { s = Math.max(0, Math.round(+s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
function voiceMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {} }
  return "";
}
function micError(e) {
  const n = e && e.name;
  if (n === "NotAllowedError") return _t("Il permesso di usare il microfono è stato negato. Puoi concederlo dalle impostazioni del browser (il lucchetto accanto all'indirizzo) e riprovare.");
  if (n === "NotFoundError" || n === "OverconstrainedError") return _t("Non trovo nessun microfono collegato.");
  if (n === "NotReadableError") return _t("Il microfono è già usato da un altro programma.");
  return MIC_ELSEWHERE;
}
function voiceChip(src, name, size, dur) {
  const where = src.od ? `data-od="${esc(src.od)}"` : `href="${esc(src.href)}" data-asset="${esc(src.asset)}" target="_blank" rel="noopener"`;
  return `<a class="att voice" ${where} data-name="${esc(name)}" data-size="${+size || 0}" data-dur="${Math.round(dur)}" contenteditable="false">${_t("Nota vocale ·")} ${fmtDur(dur)}</a>`;
}
async function recordVoice(target) {
  if (S.readOnly) return;
  if (!Store.assets) { toast(_t("Le note vocali si salvano come allegati: sono disponibili quando le note sono salvate nel tuo account.")); return; }
  if (target === "note") { const n = ed.id && S.items.get(ed.id); if (!n || n.trashed) { toast(_t("Apri prima una nota.")); return; } }
  const mime = voiceMime();
  if (mime === null || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast(MIC_ELSEWHERE); return; }
  closeMenu(); flushEditor();
  const noteId = ed.id, range = target === "note" ? saveRange() : null;
  const box = document.createElement("div");
  box.className = "rec"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", _t("Nota vocale"));
  document.body.appendChild(box);
  let stream = null, rec = null, chunks = [], t0 = 0, timer = null, raf = 0, ctx = null, blob = null, dur = 0, url = "", busy = false;
  const cleanup = () => {
    clearInterval(timer); cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    if (ctx) ctx.close().catch(() => {});
    ctx = null;
  };
  const close = () => {
    if (rec && rec.state !== "inactive") { rec.onstop = null; try { rec.stop(); } catch (e) {} }
    cleanup(); if (url) URL.revokeObjectURL(url);
    box.remove(); document.removeEventListener("keydown", onKey, true);
  };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (rec && rec.state === "recording") stop(); else if (!busy) close(); } };
  document.addEventListener("keydown", onKey, true);
  const where = target === "note" ? _t("Verrà inserita nella nota aperta.") : _t("Verrà creata una nuova nota con la registrazione.");
  const draw = (state) => {
    if (state === "ready") box.innerHTML = `<div class="rec-box"><h2>${_t("Nota vocale")}</h2><div class="rec-time">0:00</div><div class="rec-level"><i></i></div><button class="rec-btn" type="button" data-r="start" aria-label="${_t("Inizia a registrare")}"><span class="dot"></span></button><p class="rec-hint">${_t("Premi il pulsante rosso per registrare.")} ${where}</p><button class="btn" type="button" data-r="cancel">${_t("Annulla")}</button></div>`;
    else if (state === "rec") box.innerHTML = `<div class="rec-box"><h2>${_t("Sto registrando…")}</h2><div class="rec-time">0:00</div><div class="rec-level"><i></i></div><button class="rec-btn" type="button" data-r="stop" aria-label="${_t("Ferma la registrazione")}"><span class="sq"></span></button><p class="rec-hint">${_t("Premi il quadrato per fermare. Massimo")} ${VOICE_MAX / 60} ${_t("minuti.")}</p><button class="btn" type="button" data-r="cancel">${_t("Annulla")}</button></div>`;
    else box.innerHTML = `<div class="rec-box"><h2>${_t("Nota vocale ·")} ${fmtDur(dur)}</h2><audio controls src="${url}"></audio><div class="row"><button class="btn" type="button" data-r="again">${_t("Registra di nuovo")}</button><button class="btn primary" type="button" data-r="save">${target === "note" ? _t("Inserisci nella nota") : _t("Crea la nota")}</button></div><button class="link-btn" type="button" data-r="cancel">${_t("Annulla")}</button></div>`;
    const f = $(state === "done" ? '[data-r="save"]' : ".rec-btn", box);
    if (f) f.focus();
  };
  const start = async () => {
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { close(); toast(micError(e)); return; }
    chunks = []; blob = null;
    if (url) { URL.revokeObjectURL(url); url = ""; }
    try { rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 }) : new MediaRecorder(stream); }
    catch (e) { try { rec = new MediaRecorder(stream); } catch (er) { close(); toast(MIC_ELSEWHERE); return; } }
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    rec.onstop = () => {
      dur = (Date.now() - t0) / 1000;
      blob = new Blob(chunks, { type: (rec.mimeType || mime || "audio/webm").split(";")[0] });
      cleanup();
      if (!blob.size) { close(); toast(_t("La registrazione è vuota: riprova.")); return; }
      url = URL.createObjectURL(blob);
      draw("done");
    };
    rec.start(1000); t0 = Date.now();
    draw("rec"); box.classList.add("on");
    timer = setInterval(() => { const s = (Date.now() - t0) / 1000, el = $(".rec-time", box); if (el) el.textContent = fmtDur(s); if (s >= VOICE_MAX) stop(); }, 250);
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      const an = ctx.createAnalyser(); an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => { an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128)); const bar = $(".rec-level i", box); if (bar) bar.style.width = Math.min(100, (peak / 64) * 100) + "%"; raf = requestAnimationFrame(tick); };
      tick();
    } catch (e) {}
  };
  const stop = () => { box.classList.remove("on"); if (rec && rec.state !== "inactive") rec.stop(); };
  const save = async () => {
    if (!blob || busy) return;
    busy = true;
    const type = blob.type || "audio/webm", ext = /mp4|m4a|aac/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm";
    const now = new Date(), name = `${_t("Nota vocale")} ${ymd(now)} ${hm(now).replace(":", ".")}.${ext}`;
    const okBtn = $('[data-r="save"]', box);
    if (okBtn) { okBtn.disabled = true; okBtn.textContent = _t("Salvo…"); }
    let snip;
    try { snip = await uploadVoice(new File([blob], name, { type }), dur); }
    catch (e) {
      busy = false;
      toast(e && e.code === "quota_exceeded" ? _t("Spazio esaurito: non riesco a salvare la nota vocale.") : _t("Non riesco a salvare la nota vocale: riprova."));
      if (okBtn) { okBtn.disabled = false; okBtn.textContent = _t("Riprova"); }
      return;
    }
    close();
    if (target === "note") {
      if (ed.id !== noteId) goNote(noteId);
      if (range && edBody.contains(range.commonAncestorContainer)) restoreRange(range); else restoreRange(null);
      exec("insertHTML", snip + "&nbsp;");
      scheduleSave();
      toast(_t("Nota vocale inserita"));
    } else {
      newNote({ title: _t("Nota vocale del ") + fFull.format(now) + ", " + hm(now), html: `<p>${snip}</p><p><br></p>` });
      toast(_t("Nota vocale creata"));
    }
  };
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-r]");
    if (!b) { if (e.target === box && !(rec && rec.state === "recording") && !busy) close(); return; }
    const r = b.dataset.r;
    if (r === "start" || r === "again") start();
    else if (r === "stop") stop();
    else if (r === "save") save();
    else if (r === "cancel" && !busy) close();
  });
  draw("ready");
}

/* ---------- handwriting and sketches ----------
   A sketch is an ordinary image (PNG in files/), shown in the note as <img data-od="…" alt="Schizzo">.
   The PNG also carries the strokes as JSON in a text chunk, so it can be opened and changed again later;
   backup, sync, export and the readable copies treat it like any other image.
   Drawing coordinates are page units: the page is SK_W units wide on every screen. */
const SK_W = 1000, SK_KEY = "quaderno-sketch", SK_MAXH = 6000, SK_FONT = '"Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
const SK_INK = [["#1a1f29", _t("Nero")], ["#1f4fd1", _t("Blu")], ["#d43a3a", _t("Rosso")], ["#2f8a4f", _t("Verde")], ["#e07b1a", _t("Arancione")], ["#7b4bd1", _t("Viola")], ["#8a5a2b", _t("Marrone")], ["#8b93a3", _t("Grigio")]];
const SK_HL = [["#ffd84a", _t("Giallo")], ["#8ee36e", _t("Verde")], ["#ff9ccb", _t("Rosa")], ["#7fd4ff", _t("Azzurro")], ["#ffb066", _t("Arancione")], ["#c9a8ff", _t("Lilla")]];
const SK_SIZES = [[1, _t("molto sottile")], [2, _t("sottile")], [4, _t("medio")], [7, _t("spesso")], [12, _t("molto spesso")]];
const SK_PAPERS = [["plain", _t("Foglio bianco")], ["lines", _t("A righe")], ["grid", _t("A quadretti")], ["dots", _t("A puntini")]];
const SK_FREE = new Set(["pen", "fountain", "calli", "pencil", "marker", "hl", "eraser"]);
const SK_HEX = /^#[0-9a-f]{6}$/i;
const skNum = (v) => typeof v === "number" && isFinite(v);
const skPrefs = () => { try { return JSON.parse(localStorage.getItem("quaderno.sketch") || "{}") || {}; } catch (e) { return {}; } };
/* JSON with every non-ASCII character escaped, so it fits a PNG tEXt chunk (Latin-1). */
const skJson = (d) => JSON.stringify(d).replace(/[\u007f-￿]/g, (ch) => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));

const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function pngChunks(u8) {
  const out = [], dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < 20 || dv.getUint32(0) !== 0x89504e47) return out;
  for (let p = 8; p + 12 <= u8.length;) {
    const len = dv.getUint32(p), type = String.fromCharCode(...u8.subarray(p + 4, p + 8));
    out.push({ type, p, len });
    if (type === "IEND") break;
    p += 12 + len;
  }
  return out;
}
function pngAddText(buf, key, text) {
  const src = new Uint8Array(buf), end = pngChunks(src).find((c) => c.type === "IEND");
  if (!end) return src;
  const body = new TextEncoder().encode(key + "\0" + text);
  const ch = new Uint8Array(12 + body.length), dv = new DataView(ch.buffer);
  dv.setUint32(0, body.length); ch.set([116, 69, 88, 116], 4); ch.set(body, 8);
  dv.setUint32(8 + body.length, crc32(ch.subarray(4, 8 + body.length)));
  const out = new Uint8Array(src.length + ch.length);
  out.set(src.subarray(0, end.p)); out.set(ch, end.p); out.set(src.subarray(end.p), end.p + ch.length);
  return out;
}
async function skRead(blob) {
  try {
    const u8 = new Uint8Array(await blob.arrayBuffer()), dec = new TextDecoder();
    for (const ch of pngChunks(u8)) {
      if (ch.type !== "tEXt") continue;
      const d = u8.subarray(ch.p + 8, ch.p + 8 + ch.len), z = d.indexOf(0);
      if (z < 0 || dec.decode(d.subarray(0, z)) !== SK_KEY) continue;
      const data = JSON.parse(dec.decode(d.subarray(z + 1)));
      if (data && Array.isArray(data.items)) return data;
    }
  } catch (e) {}
  return null;
}
/* Any item may also carry g (its group) and e (what was rubbed out of it before it was moved). */
function skClean(it) {
  const o = skClean1(it), p3 = (p) => Array.isArray(p) && p.length >= 3 && p.length % 3 === 0 && p.every(skNum);
  if (o && typeof it.g === "string") o.g = it.g.slice(0, 20);
  if (o && Array.isArray(it.e)) { const e = it.e.filter((x) => x && skNum(x.s) && p3(x.p)).map((x) => ({ s: x.s, p: x.p })); if (e.length) o.e = e; }
  return o;
}
function skClean1(it) {
  if (!it || !/^(pen|fountain|calli|pencil|marker|hl|eraser|line|arrow|rect|round|ellipse|poly|fill|text)$/.test(it.t) || !skNum(it.s)) return null;
  const c = SK_HEX.test(it.c) ? it.c : SK_INK[0][0];
  if (SK_FREE.has(it.t)) return Array.isArray(it.p) && it.p.length >= 3 && it.p.length % 3 === 0 && it.p.every(skNum) ? { t: it.t, c, s: it.s, p: it.p } : null;
  if (it.t === "fill") {
    const q = Array.isArray(it.q) ? it.q.filter((l) => Array.isArray(l) && l.length >= 6 && l.length % 2 === 0 && l.every(skNum)) : [];
    return q.length ? { t: "fill", c, s: it.s, q } : null;
  }
  if (it.t === "text") return skNum(it.x) && skNum(it.y) && typeof it.txt === "string" ? { t: "text", c, s: it.s, x: it.x, y: it.y, txt: it.txt.slice(0, 5000) } : null;
  if (it.t === "poly") return Array.isArray(it.v) && it.v.length >= 6 && it.v.length % 2 === 0 && it.v.every(skNum) ? { t: "poly", c, s: it.s, v: it.v } : null;
  return Array.isArray(it.a) && it.a.length === 4 && it.a.every(skNum) ? { t: it.t, c, s: it.s, a: it.a } : null;
}

/* Drawing. k = canvas pixels per page unit. */
function skPaper(c, bg, k, w, h) {
  c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h);
  const lw = Math.max(1, k);
  if (bg === "lines") {
    c.strokeStyle = "rgba(47, 84, 212, .2)"; c.lineWidth = lw; c.beginPath();
    for (let y = 96; y * k < h; y += 36) { c.moveTo(0, y * k); c.lineTo(w, y * k); }
    c.stroke();
    c.strokeStyle = "rgba(212, 58, 58, .3)"; c.beginPath(); c.moveTo(72 * k, 0); c.lineTo(72 * k, h); c.stroke();
  } else if (bg === "grid") {
    c.strokeStyle = "rgba(47, 84, 212, .14)"; c.lineWidth = lw; c.beginPath();
    for (let x = 25; x * k < w; x += 25) { c.moveTo(x * k, 0); c.lineTo(x * k, h); }
    for (let y = 25; y * k < h; y += 25) { c.moveTo(0, y * k); c.lineTo(w, y * k); }
    c.stroke();
  } else if (bg === "dots") {
    c.fillStyle = "rgba(26, 31, 41, .3)";
    const r = Math.max(1, 1.6 * k);
    for (let y = 25; y * k < h; y += 25) for (let x = 25; x * k < w; x += 25) { c.beginPath(); c.arc(x * k, y * k, r, 0, 7); c.fill(); }
  }
}
/* ---------- ink ----------
   Every pen stroke is filled as one shape: round dabs on each point plus the trapezoids that join them (for the
   calligraphy pen, the area swept by a slanted nib). All pieces wind the same way and are filled once, so the edge
   is clean and translucent inks never darken where pieces overlap. Before that, points are smoothed (a light
   "streamline") and filled in along Catmull-Rom curves, so fast strokes stay round instead of turning into corners.
   Width follows the pen pressure; with mouse or finger (no pressure) the line thins a little when it moves fast. */
const SK_STYLE = {
  pen: { w: 1, smooth: 0.3, pres: [0.55, 0.75], speed: 0.22, taper: 0 },
  fountain: { w: 1.25, smooth: 0.42, pres: [0.28, 1.35], speed: 0.55, taper: 7 },
  calli: { w: 2.6, smooth: 0.38, pres: [0.75, 0.5], speed: 0, taper: 0, nib: -Math.PI / 4 },
  pencil: { w: 1.1, smooth: 0.22, pres: [0.55, 0.7], speed: 0.1, taper: 3, grain: true },
  marker: { w: 2.4, smooth: 0.35, pres: [0.9, 0.2], speed: 0, taper: 0 },
  hl: { w: 5.5, smooth: 0.5, pres: [1, 0], speed: 0, taper: 0, alpha: 0.4 },
};
/* Page points [x, y, pressure, ...] -> smoothed, densified canvas points [[x, y, p, speed], ...] */
function skPrep(p, k, smooth) {
  const n = p.length / 3, raw = [];
  let sx = p[0] * k, sy = p[1] * k;
  for (let i = 0; i < n; i++) {
    const x = p[i * 3] * k, y = p[i * 3 + 1] * k;
    if (i === 0) { raw.push([x, y, p[2]]); continue; }
    if (i === n - 1) { sx += (x - sx) * 0.75; sy += (y - sy) * 0.75; }
    else { sx += (x - sx) * (1 - smooth); sy += (y - sy) * (1 - smooth); }
    raw.push([sx, sy, p[i * 3 + 2]]);
  }
  const out = [], step = Math.max(1.2, k * 1.2);
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = raw[i + 1];
    const sp = i ? Math.hypot(a[0] - raw[i - 1][0], a[1] - raw[i - 1][1]) / k : 0;
    out.push([a[0], a[1], a[2], sp]);
    if (!b) break;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= step) continue;
    const p0 = raw[i - 1] || a, p3 = raw[i + 2] || b, m = Math.ceil(d / step);
    for (let j = 1; j < m; j++) {
      const t = j / m, t2 = t * t, t3 = t2 * t;
      const cr = (q0, q1, q2, q3) => 0.5 * (2 * q1 + (q2 - q0) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t2 + (3 * q1 - q0 - 3 * q2 + q3) * t3);
      out.push([cr(p0[0], a[0], b[0], p3[0]), cr(p0[1], a[1], b[1], p3[1]), a[2] + (b[2] - a[2]) * t, sp]);
    }
  }
  return out;
}
const SK_GRAIN = new Map();
/* A small tile of graphite grain in the given colour, used as the fill of the pencil. */
function skGrain(c, color) {
  if (SK_GRAIN.has(color)) return c.createPattern(SK_GRAIN.get(color), "repeat");
  const g = document.createElement("canvas"); g.width = g.height = 48;
  const gc = g.getContext("2d"), im = gc.createImageData(48, 48);
  const r = parseInt(color.slice(1, 3), 16), gr = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < im.data.length; i += 4) { im.data[i] = r; im.data[i + 1] = gr; im.data[i + 2] = b; im.data[i + 3] = Math.round(255 * (0.45 + 0.55 * Math.pow(rnd(), 0.55))); }
  gc.putImageData(im, 0, 0);
  SK_GRAIN.set(color, g);
  return c.createPattern(g, "repeat");
}
function skInk(c, it, k) {
  const sty = SK_STYLE[it.t] || SK_STYLE.pen, base = it.s * k * sty.w;
  const pts = skPrep(it.p, k, sty.smooth), n = pts.length;
  const noPressure = it.p.every((v, i) => i % 3 !== 2 || v === 0.5);
  // width at each point
  const w = pts.map(([, , pr, sp]) => {
    let f = sty.pres[0] + sty.pres[1] * pr;
    if (noPressure && sty.speed) f *= 1 - sty.speed * Math.min(1, sp / 14);
    return base * f;
  });
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i < n - 1; i++) w[i] = (w[i - 1] + 2 * w[i] + w[i + 1]) / 4;
  if (sty.taper && n > sty.taper * 3) for (let i = 0; i < sty.taper; i++) { const f = 0.35 + 0.65 * (i / sty.taper); w[i] *= f; w[n - 1 - i] *= f; }
  const path = new Path2D();
  if (sty.nib !== undefined) {
    // calligraphy: the slanted nib sweeps a band between each pair of points; a thin dab keeps the hairlines visible
    const ux = Math.cos(sty.nib), uy = Math.sin(sty.nib);
    for (let i = 0; i < n; i++) { const r = Math.max(0.6, w[i] * 0.09); path.moveTo(pts[i][0] + r, pts[i][1]); path.arc(pts[i][0], pts[i][1], r, 0, Math.PI * 2); }
    for (let i = 0; i < n - 1; i++) {
      const a = pts[i], b = pts[i + 1], h1 = w[i] / 2, h2 = w[i + 1] / 2;
      let q = [[a[0] - ux * h1, a[1] - uy * h1], [b[0] - ux * h2, b[1] - uy * h2], [b[0] + ux * h2, b[1] + uy * h2], [a[0] + ux * h1, a[1] + uy * h1]];
      let area = 0;
      for (let j = 0; j < 4; j++) { const p1 = q[j], p2 = q[(j + 1) % 4]; area += p1[0] * p2[1] - p2[0] * p1[1]; }
      if (area < 0) q = q.reverse();
      path.moveTo(q[0][0], q[0][1]); for (let j = 1; j < 4; j++) path.lineTo(q[j][0], q[j][1]); path.closePath();
    }
  } else {
    for (let i = 0; i < n; i++) { const r = w[i] / 2; path.moveTo(pts[i][0] + r, pts[i][1]); path.arc(pts[i][0], pts[i][1], r, 0, Math.PI * 2); }
    for (let i = 0; i < n - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
      if (d < 0.01) continue;
      const nx = -dy / d, ny = dx / d, r1 = w[i] / 2, r2 = w[i + 1] / 2;
      path.moveTo(a[0] - nx * r1, a[1] - ny * r1); path.lineTo(b[0] - nx * r2, b[1] - ny * r2);
      path.lineTo(b[0] + nx * r2, b[1] + ny * r2); path.lineTo(a[0] + nx * r1, a[1] + ny * r1); path.closePath();
    }
  }
  if (sty.alpha) c.globalAlpha = sty.alpha;
  if (sty.grain) { c.globalAlpha = 0.96; c.fillStyle = skGrain(c, SK_HEX.test(it.c) ? it.c : SK_INK[0][0]); }
  c.fill(path);
}
function skLine(c, p, w, k, smooth) {
  const n = p.length / 3;
  if (n < 2) { c.beginPath(); c.arc(p[0] * k, p[1] * k, w / 2, 0, 7); c.fill(); return; }
  c.lineWidth = w; c.beginPath(); c.moveTo(p[0] * k, p[1] * k);
  for (let i = 1; i < n; i++) {
    const x = p[i * 3] * k, y = p[i * 3 + 1] * k;
    if (smooth && i < n - 1) c.quadraticCurveTo(x, y, (x + p[i * 3 + 3] * k) / 2, (y + p[i * 3 + 4] * k) / 2);
    else c.lineTo(x, y);
  }
  c.stroke();
}
function skShape(c, it, k) {
  if (it.t === "poly") { c.lineWidth = it.s * k; c.beginPath(); for (let i = 0; i < it.v.length; i += 2) c.lineTo(it.v[i] * k, it.v[i + 1] * k); c.closePath(); c.stroke(); return; }
  const [x0, y0, x1, y1] = it.a.map((v) => v * k), w = it.s * k;
  c.lineWidth = w; c.beginPath();
  if (it.t === "rect") c.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  else if (it.t === "round") {
    const l = Math.min(x0, x1), t = Math.min(y0, y1), rw = Math.abs(x1 - x0), rh = Math.abs(y1 - y0), q = Math.min(rw, rh) * 0.2;
    c.moveTo(l + q, t); c.arcTo(l + rw, t, l + rw, t + rh, q); c.arcTo(l + rw, t + rh, l, t + rh, q); c.arcTo(l, t + rh, l, t, q); c.arcTo(l, t, l + rw, t, q); c.closePath();
  } else if (it.t === "ellipse") c.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
  else {
    c.moveTo(x0, y0); c.lineTo(x1, y1);
    if (it.t === "arrow") {
      const a = Math.atan2(y1 - y0, x1 - x0), L = Math.max(16 * k, w * 4);
      c.moveTo(x1 - L * Math.cos(a - 0.45), y1 - L * Math.sin(a - 0.45)); c.lineTo(x1, y1); c.lineTo(x1 - L * Math.cos(a + 0.45), y1 - L * Math.sin(a + 0.45));
    }
  }
  c.stroke();
}
function skItem(c, it, k) {
  if (it.e && it.e.length) {
    // rubbed out before it was moved: drawn on its own first, so the rubbing touches nothing else
    const b = skBounds(skPts(it), skHalf(it) + 24), x = Math.floor(b[0] * k), y = Math.floor(b[1] * k), t = document.createElement("canvas");
    t.width = Math.min(8000, Math.max(1, Math.ceil(b[2] * k) - x)); t.height = Math.min(8000, Math.max(1, Math.ceil(b[3] * k) - y));
    const tc = t.getContext("2d"); tc.translate(-x, -y);
    skItem(tc, { ...it, e: null }, k); it.e.forEach((e) => skItem(tc, { t: "eraser", s: e.s, p: e.p }, k));
    c.drawImage(t, x, y); return;
  }
  c.save();
  c.lineCap = "round"; c.lineJoin = "round";
  c.strokeStyle = c.fillStyle = it.c || SK_INK[0][0];
  const t = it.t;
  if (t === "eraser") { c.globalCompositeOperation = "destination-out"; c.strokeStyle = c.fillStyle = "#000"; skLine(c, it.p, it.s * k * 5.5, k, false); }
  else if (SK_STYLE[t]) skInk(c, it, k);
  else if (t === "fill") skFillDraw(c, it, k);
  else if (t === "text") {
    c.font = `${it.s * k}px ${SK_FONT}`; c.textBaseline = "top";
    String(it.txt).split("\n").forEach((ln, i) => c.fillText(ln, it.x * k, (it.y + (i + 0.125) * it.s * 1.25) * k));
  } else skShape(c, it, k);
  c.restore();
}
/* ---------- fill: it.q = outlines of the coloured area, [x, y, x, y, …] in page units (holes included) ----------
   Fills are painted on their own layer under the ink, so lines and writing always stay on top; the eraser works on both. */
function skFillDraw(c, it, k) {
  const path = new Path2D();
  for (const l of it.q) { path.moveTo(l[0] * k, l[1] * k); for (let i = 2; i < l.length; i += 2) path.lineTo(l[i] * k, l[i + 1] * k); path.closePath(); }
  c.fill(path, "evenodd");
  c.lineWidth = 1.2 * k; c.stroke(path);      // slips a little under the line, so no white thread is left along it
}
const skHasFill = (items) => items.some((it) => it.t === "fill");
/* Draws the items on the two layers: fills (fc, may be null) and everything else (c). */
function skLayers(c, fc, items, k) {
  for (const it of items) {
    if (it.t === "fill") { if (fc) skItem(fc, it, k); continue; }
    skItem(c, it, k);
    if (fc && it.t === "eraser") skItem(fc, it, k);
  }
}
/* Outlines of a mask (1 = inside) as closed loops of grid corners, simplified. */
function skOutline(m, w, h, x0, y0, x1, y1, eps) {
  const next = new Map(), W = w + 1, add = (a, b) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!inside(x, y)) continue;
    const a = y * W + x, b = a + 1, d = a + W, e = d + 1;
    if (!inside(x, y - 1)) add(a, b);
    if (!inside(x + 1, y)) add(b, e);
    if (!inside(x, y + 1)) add(e, d);
    if (!inside(x - 1, y)) add(d, a);
  }
  const loops = [];
  for (const start of [...next.keys()]) {
    while (next.has(start)) {
      const loop = [];
      let cur = start;
      for (;;) {
        const l = next.get(cur);
        if (!l) break;
        const n = l.pop();
        if (!l.length) next.delete(cur);
        loop.push([cur % W, Math.floor(cur / W)]);
        cur = n;
        if (cur === start) break;
      }
      let area = 0;
      for (let i = 0; i < loop.length; i++) { const p = loop[i], q = loop[(i + 1) % loop.length]; area += p[0] * q[1] - q[0] * p[1]; }
      if (Math.abs(area) / 2 < 6) continue;      // specks
      const s = skSimplify(loop, eps);
      if (s.length >= 3) loops.push(s);
    }
  }
  return loops;
}
/* Ramer-Douglas-Peucker on a closed loop. */
function skSimplify(p, eps) {
  const n = p.length;
  if (n < 4) return p;
  let far = 0, fd = -1;
  for (let i = 1; i < n; i++) { const d = (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n + 1); keep[0] = keep[far] = keep[n] = 1;
  const at = (i) => p[i % n], stack = [[0, far], [far, n]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = at(a), [bx, by] = at(b), dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) { const [x, y] = at(i), d = Math.abs((x - ax) * dy - (y - ay) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
/* The closed area around the point (x, y): a fill item, or "line" (tapped on a line) or "open" (not closed).
   Text and other fills are no border; the highlighter is one only if nothing else closes the shape.
   Hand-drawn shapes rarely close exactly: gaps up to about 12 units are treated as closed. */
function skFillAt(items, x, y, H, color, size) {
  const k = Math.min(2, Math.sqrt(7e6 / (SK_W * H))), w = Math.round(SK_W * k), h = Math.round(H * k);
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const c = cv.getContext("2d", { willReadFrequently: true });
  const sx = Math.min(w - 1, Math.max(0, Math.floor(x * k))), sy = Math.min(h - 1, Math.max(0, Math.floor(y * k))), start = sy * w + sx, N = w * h;
  const barrier = (withHl) => {
    c.clearRect(0, 0, w, h);
    items.forEach((it) => { if (it.t !== "fill" && it.t !== "text" && (withHl || it.t !== "hl")) skItem(c, it, k); });
    const d = c.getImageData(0, 0, w, h).data, b = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (d[i * 4 + 3] > 40) b[i] = 1;
    return b;
  };
  /* Thickens the lines by r pixels (a square brush: rows, then columns). */
  const thicken = (b, r) => {
    const t = new Uint8Array(N), o = new Uint8Array(N);
    for (let yy = 0; yy < h; yy++) { let last = -1e9; const row = yy * w; for (let i = 0; i < w + r; i++) { if (i < w && b[row + i]) last = i; const j = i - r; if (j >= 0 && last >= j - r) t[row + j] = 1; } }
    for (let xx = 0; xx < w; xx++) { let last = -1e9; for (let i = 0; i < h + r; i++) { if (i < h && t[i * w + xx]) last = i; const j = i - r; if (j >= 0 && last >= j - r) o[j * w + xx] = 1; } }
    return o;
  };
  const stack = new Int32Array(N);
  /* Flood from the point; null if it reaches the edge of the sheet. */
  const flood = (b) => {
    if (b[start]) return null;
    const m = new Uint8Array(N);
    let sp = 0; stack[sp++] = start; m[start] = 1;
    while (sp) {
      const i = stack[--sp], xx = i % w;
      if (xx === 0 || xx === w - 1 || i < w || i >= N - w) return null;
      for (const j of [i - 1, i + 1, i - w, i + w]) if (!m[j] && !b[j]) { m[j] = 1; stack[sp++] = j; }
    }
    return m;
  };
  /* Gives back to the area the r pixels taken by the thickened lines, without crossing the real ones. */
  const regrow = (m, b, r) => {
    let front = [];
    for (let i = 0; i < N; i++) if (m[i] && (!m[i - 1] || !m[i + 1] || !m[i - w] || !m[i + w])) front.push(i);
    for (let s = 0; s < r; s++) {
      const nf = [];
      for (const i of front) {
        const xx = i % w, yy = (i - xx) / w;
        if (xx < 1 || yy < 1 || xx > w - 2 || yy > h - 2) continue;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const j = i + dy * w + dx;
          if (m[j] || b[j] || (dx && dy && (b[i + dx] || b[i + dy * w]))) continue;
          m[j] = 1; nf.push(j);
        }
      }
      front = nf;
    }
    return m;
  };
  let b = barrier(false);
  if (b[start]) return "line";
  let m = flood(b);
  const hl = !m && items.some((it) => it.t === "hl") ? barrier(true) : null;
  if (hl && !hl[start]) { m = flood(hl); if (m) b = hl; }
  for (const u of [2, 4, 6]) {
    if (m) break;
    const r = Math.max(1, Math.round(u * k)), t = flood(thicken(b, r));
    if (t) m = regrow(t, b, r);
  }
  if (!m) return "open";
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < N; i++) if (m[i]) { const xx = i % w, yy = (i - xx) / w; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
  let q = [];
  for (let eps = 0.8; eps < 20; eps *= 2) { q = skOutline(m, w, h, x0, y0, x1, y1, eps); if (q.reduce((n, l) => n + l.length, 0) < 6000) break; }
  q = q.map((l) => l.flatMap(([px, py]) => [Math.round((px / k) * 10) / 10, Math.round((py / k) * 10) / 10]));
  return q.length ? { t: "fill", c: color, s: size, q } : "open";
}
function skBottom(items) {
  let b = 0;
  for (const it of items) {
    if (it.t === "eraser") continue;
    if (it.q) it.q.forEach((l) => { for (let i = 1; i < l.length; i += 2) b = Math.max(b, l[i]); });
    else if (it.p) for (let i = 1; i < it.p.length; i += 3) b = Math.max(b, it.p[i] + it.s * 3);
    else if (it.a) b = Math.max(b, Math.max(it.a[1], it.a[3]) + it.s);
    else if (it.v) for (let i = 1; i < it.v.length; i += 2) b = Math.max(b, it.v[i] + it.s);
    else if (it.t === "text") b = Math.max(b, it.y + String(it.txt).split("\n").length * it.s * 1.25);
  }
  return b;
}
async function skExport(st) {
  const H = Math.min(st.H, Math.max(500, Math.ceil(skBottom(st.items) + 70)));
  const ek = Math.min(2, Math.sqrt(16e6 / (SK_W * H))), w = Math.round(SK_W * ek), h = Math.round(H * ek);
  const out = document.createElement("canvas"), ink = document.createElement("canvas");
  out.width = ink.width = w; out.height = ink.height = h;
  const oc = out.getContext("2d"), c = ink.getContext("2d");
  skPaper(oc, st.bg, ek, w, h);
  let fills = null;
  if (skHasFill(st.items)) { fills = document.createElement("canvas"); fills.width = w; fills.height = h; }
  skLayers(c, fills && fills.getContext("2d"), st.items, ek);
  if (fills) oc.drawImage(fills, 0, 0);
  oc.drawImage(ink, 0, 0);
  const png = await new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"));
  const json = skJson({ v: 1, h: H, bg: st.bg, items: st.items });
  return new Blob([pngAddText(await png.arrayBuffer(), SK_KEY, json)], { type: "image/png" });
}

/* ---------- geometry of the sheet: picking up, moving, turning, clean shapes ---------- */
const SK_MC = document.createElement("canvas").getContext("2d");
function skTextBox(it) {
  SK_MC.font = `${it.s}px ${SK_FONT}`;
  const ls = String(it.txt).split("\n");
  return [it.x, it.y, Math.max(8, ...ls.map((l) => SK_MC.measureText(l).width)), ls.length * it.s * 1.25];
}
const skHalf = (it) => (it.t === "eraser" ? it.s * 2.75 : it.t === "fill" || it.t === "text" ? 0 : (it.s * (SK_STYLE[it.t] ? SK_STYLE[it.t].w : 1)) / 2);
const SK_PTS = new WeakMap();
/* Points along the item, never more than 6 units apart (items never change once made, so this is kept). */
function skPts(it) {
  if (SK_PTS.has(it)) return SK_PTS.get(it);
  const out = [];
  const seg = (x0, y0, x1, y1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 6)); for (let j = 0; j <= n; j++) out.push([x0 + ((x1 - x0) * j) / n, y0 + ((y1 - y0) * j) / n]); };
  const loop = (l) => { for (let i = 0; i < l.length; i += 2) { const j = (i + 2) % l.length; seg(l[i], l[i + 1], l[j], l[j + 1]); } };
  if (it.p) { if (it.p.length === 3) out.push([it.p[0], it.p[1]]); for (let i = 3; i < it.p.length; i += 3) seg(it.p[i - 3], it.p[i - 2], it.p[i], it.p[i + 1]); }
  else if (it.q) it.q.forEach(loop);
  else if (it.v) loop(it.v);
  else if (it.t === "text") { const [x, y, w, h] = skTextBox(it); loop([x, y, x + w, y, x + w, y + h, x, y + h]); }
  else {
    const [x0, y0, x1, y1] = it.a;
    if (it.t === "ellipse") {
      const rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2, n = Math.max(16, Math.ceil((rx + ry) / 2));
      for (let i = 0; i < n; i++) out.push([(x0 + x1) / 2 + rx * Math.cos((i / n) * 6.2832), (y0 + y1) / 2 + ry * Math.sin((i / n) * 6.2832)]);
    } else if (it.t === "rect" || it.t === "round") loop([x0, y0, x1, y0, x1, y1, x0, y1]);
    else seg(x0, y0, x1, y1);
  }
  SK_PTS.set(it, out);
  return out;
}
function skBounds(pts, pad = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}
const skMeet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
/* Rubbings that touch items[i]: the ones it carries and the eraser strokes made after it. */
function skRubs(items, i) {
  const it = items[i], box = skBounds(skPts(it), skHalf(it)), out = (it.e || []).map((e) => ({ t: "eraser", s: e.s, p: e.p }));
  for (let j = i + 1; j < items.length; j++) if (items[j].t === "eraser" && skMeet(box, skBounds(skPts(items[j]), skHalf(items[j])))) out.push(items[j]);
  return out;
}
/* The points of items[i] that are still visible after the rubbing out. */
function skVis(items, i) {
  let pts = skPts(items[i]);
  for (const e of skRubs(items, i)) { const ep = skPts(e), r2 = (e.s * 2.75) ** 2; pts = pts.filter(([x, y]) => !ep.some(([a, b]) => (a - x) ** 2 + (b - y) ** 2 < r2)); }
  return pts;
}
function skInPoly(l, x, y) {
  let c = false;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < ((l[j][0] - l[i][0]) * (y - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) c = !c;
  return c;
}
const skPairs = (l) => { const o = []; for (let i = 0; i < l.length; i += 2) o.push([l[i], l[i + 1]]); return o; };
/* The item under the point: ink first, then the coloured fills below it. */
function skHit(items, x, y, tol) {
  for (const fills of [false, true]) for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.t === "eraser" || (it.t === "fill") !== fills) continue;
    const r = tol + skHalf(it), b = skBounds(skPts(it), r);
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
    const vis = skVis(items, i);
    if (!vis.length) continue;
    if (it.t === "text") return i;
    if (fills && it.q.reduce((c, l) => c !== skInPoly(skPairs(l), x, y), false)) return i;
    if (vis.some(([a, c]) => (a - x) ** 2 + (c - y) ** 2 <= r * r)) return i;
  }
  return -1;
}
/* A copy of the item with every point moved by f; sc is the change of size, used by text and rubbings. */
function skMap(it, f, sc = 1) {
  const r1 = (v) => Math.round(v * 10) / 10, o = { ...it };
  const pts3 = (p) => { const q = p.slice(); for (let i = 0; i < p.length; i += 3) { const [x, y] = f(p[i], p[i + 1]); q[i] = r1(x); q[i + 1] = r1(y); } return q; };
  const pts2 = (l) => { const q = l.slice(); for (let i = 0; i < l.length; i += 2) { const [x, y] = f(l[i], l[i + 1]); q[i] = r1(x); q[i + 1] = r1(y); } return q; };
  if (it.p) o.p = pts3(it.p);
  if (it.a) o.a = pts2(it.a);
  if (it.v) o.v = pts2(it.v);
  if (it.q) o.q = it.q.map(pts2);
  if (it.t === "text") { const [x, y, w, h] = skTextBox(it), [cx, cy] = f(x + w / 2, y + h / 2); o.s = Math.max(6, r1(it.s * sc)); o.x = r1(cx - (w * sc) / 2); o.y = r1(cy - (h * sc) / 2); }
  if (it.e) o.e = it.e.map((e) => ({ s: Math.round(e.s * sc * 100) / 100 || e.s, p: pts3(e.p) }));
  return o;
}
/* The shape drawn by dragging from one corner to the other. */
function skMake(kind, c, s, x0, y0, x1, y1) {
  if (kind === "square" || kind === "circle") { const d = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + (x1 < x0 ? -d : d); y1 = y0 + (y1 < y0 ? -d : d); kind = kind === "square" ? "rect" : "ellipse"; }
  if (/^(line|arrow|rect|round|ellipse)$/.test(kind)) return { t: kind, c, s, a: [x0, y0, x1, y1] };
  const l = Math.min(x0, x1), t = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), r1 = (v) => Math.round(v * 10) / 10;
  let v;
  if (kind === "diamond") v = [l + w / 2, t, l + w, t + h / 2, l + w / 2, t + h, l, t + h / 2];
  else if (kind === "triangle") v = [l + w / 2, t, l + w, t + h, l, t + h];
  else {
    // star: five points, stretched to fill the box
    const p = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.4 : 1, a = -Math.PI / 2 + (i * Math.PI) / 5; return [r * Math.cos(a), r * Math.sin(a)]; }), b = skBounds(p);
    v = p.flatMap(([a, c2]) => [l + ((a - b[0]) / (b[2] - b[0])) * w, t + ((c2 - b[1]) / (b[3] - b[1])) * h]);
  }
  return { t: "poly", c, s, v: v.map(r1) };
}
/* Automatic shapes: a hand-drawn line, rectangle, ellipse or triangle -> [kind, points]; null when it is not clearly one.
   Small marks are left alone, so handwriting stays as written. */
function skRecognise(p) {
  const pts = []; for (let i = 0; i < p.length; i += 3) pts.push([p[i], p[i + 1]]);
  if (pts.length < 5) return null;
  const b = skBounds(pts), w = b[2] - b[0], h = b[3] - b[1], diag = Math.hypot(w, h), first = pts[0], last = pts[pts.length - 1];
  let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const gap = Math.hypot(last[0] - first[0], last[1] - first[1]);
  const off = ([x, y], [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)); return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
  if (gap > 90 && gap / len > 0.95 && pts.every((q) => off(q, first, last) < gap * 0.045)) return ["line", [...first, ...last]];
  if (diag < 100 || gap > diag * 0.2 || len < diag * 1.8 || len > diag * 3.4) return null;
  const dense = skPts({ t: "poly", v: pts.flat() }), mean = (fn) => dense.reduce((s, q) => s + fn(q), 0) / dense.length;
  if (Math.min(w, h) > 30) {
    const edge = ([x, y]) => Math.min(x - b[0], b[2] - x, y - b[1], b[3] - y);
    const corners = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
    if (mean(edge) < diag * 0.03 && corners.every(([cx, cy]) => dense.some(([x, y]) => Math.hypot(x - cx, y - cy) < diag * 0.09))) return ["rect", b];
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, rad = ([x, y]) => Math.abs(Math.hypot((x - cx) / (w / 2), (y - cy) / (h / 2)) - 1);
    if (mean(rad) < 0.07 && dense.every((q) => rad(q) < 0.22)) return ["ellipse", b];
  }
  let s = skSimplify(pts, diag * 0.07);
  const flat = (a, c, d) => { const u = Math.atan2(c[1] - a[1], c[0] - a[0]), v = Math.atan2(d[1] - c[1], d[0] - c[0]); let x = Math.abs(u - v); if (x > Math.PI) x = 2 * Math.PI - x; return x < 0.42; };
  for (let i = 0; s.length > 3 && i < s.length;) { if (flat(s[(i - 1 + s.length) % s.length], s[i], s[(i + 1) % s.length]) || Math.hypot(s[i][0] - s[(i + 1) % s.length][0], s[i][1] - s[(i + 1) % s.length][1]) < diag * 0.2) { s = s.filter((_, j) => j !== i); i = 0; } else i++; }
  if (s.length === 3 && mean((q) => Math.min(off(q, s[0], s[1]), off(q, s[1], s[2]), off(q, s[2], s[0]))) < diag * 0.03) return ["poly", s.flat()];
  return null;
}

/* ---------- the rack of pens ----------
   Layout of the bar after the Draw tab of NoteCraft (github.com/AlienTechSoftware/notecraft); code and drawings are our own. */
const SK_KINDS = [["pen", _t("Penna a sfera")], ["fountain", _t("Stilografica")], ["calli", _t("Penna calligrafica")], ["pencil", _t("Matita")], ["marker", _t("Pennarello")], ["hl", _t("Evidenziatore")]];
const SK_PALETTE = ["#1a1f29", "#5a5a5a", "#8b93a3", "#bdbdbd", "#e4e4e4", "#ffffff", "#8c1212", "#d43a3a", "#e07b1a", "#f29d12", "#ffd84a", "#faf08a", "#0d4c27", "#2f8a4f", "#3fb550", "#8ee36e", "#198f8f", "#66d9d9",
  "#102a6b", "#1f4fd1", "#3b8df0", "#7fd4ff", "#4a2a8f", "#7b4bd1", "#6b1b4a", "#b02b7a", "#e85aa8", "#ff9ccb", "#8a5a2b", "#c9a8ff"];
const SK_NEW = { pen: ["#1a1f29", 2], fountain: ["#102a6b", 2], calli: ["#1a1f29", 4], pencil: ["#5a5a5a", 2], marker: ["#d43a3a", 4], hl: ["#ffd84a", 4] };
const skNib = (t) => ({ t, c: SK_NEW[t][0], s: SK_NEW[t][1] });
const skFresh = () => [["pen", "#1a1f29"], ["pen", "#d43a3a"], ["pen", "#1f4fd1"], ["pen", "#2f8a4f"]].map(([t, c]) => ({ t, c, s: 2 })).concat(["pencil", "fountain", "calli", "marker"].map(skNib), skNib("hl"), { t: "hl", c: "#8ee36e", s: 4 });
function skRack(l) {
  const ok = (Array.isArray(l) ? l : []).filter((n) => n && SK_NEW[n.t] && SK_HEX.test(n.c) && SK_SIZES.some((s) => s[0] === n.s)).slice(0, 24).map((n) => ({ t: n.t, c: n.c, s: n.s }));
  return ok.length ? ok : skFresh();
}
/* A pen standing in the rack, tip up, with a sample of its stroke below. */
function skPenArt(n) {
  const c = n.c, body = 'fill="var(--sk-body)" stroke="var(--sk-edge)"', d = {
    pen: `<path d="M9 17h10v23H9z" ${body}/><path d="M9 17l3.4-9h3.2L19 17z" ${body}/><path d="M12.4 8 14 3l1.6 5z" fill="${c}" stroke="var(--sk-edge)" stroke-width=".6"/><path d="M9 24h10v4H9z" fill="${c}"/>`,
    fountain: `<path d="M9 20h10v20H9z" ${body}/><path d="M10 20c-.6-6 1.8-12 4-17 2.2 5 4.6 11 4 17z" fill="${c}" stroke="var(--sk-edge)"/><path d="M14 5v9" stroke="#fff" stroke-width=".9"/><circle cx="14" cy="14.6" r="1.2" fill="#fff"/>`,
    calli: `<path d="M9 19h10v21H9z" ${body}/><path d="M10.5 19V9l7-5v15z" fill="${c}" stroke="var(--sk-edge)"/><path d="M9 25h10v2.5H9z" fill="${c}"/>`,
    pencil: `<path d="M9 16h10v24H9z" fill="#f0b63c" stroke="#a9741a"/><path d="M12.4 16v24M15.6 16v24" stroke="#a9741a" stroke-width=".7"/><path d="M9 16l5-13 5 13z" fill="#f3dcb6" stroke="#a9741a"/><path d="M12.2 7.7 14 3l1.8 4.7z" fill="${c}"/>`,
    marker: `<path d="M8 19h12v21H8z" fill="${c}" stroke="var(--sk-edge)"/><path d="M10 19v-6h8v6z" ${body}/><path d="M11.5 13V7.5L16.5 5v8z" fill="${c}" stroke="var(--sk-edge)" stroke-width=".6"/>`,
    hl: `<path d="M7.5 20h13v20h-13z" fill="${c}" stroke="var(--sk-edge)"/><path d="M9.5 20l1-7h7l1 7z" ${body}/><path d="M10.5 13V7l7-3v9z" fill="${c}" stroke="var(--sk-edge)" stroke-width=".6"/>`,
  }[n.t];
  return `<svg class="sk-art" viewBox="0 0 28 40" aria-hidden="true">${d}</svg><i class="sk-smp" style="background:${c};height:${Math.max(1.5, Math.min(8, n.s * (n.t === "hl" ? 1.6 : 0.8))).toFixed(1)}px${n.t === "hl" ? ";opacity:.6" : ""}"></i>`;
}

/* The drawing sheet: target "new" creates a note, "note" inserts into the open note; img edits an existing sketch.
   st.tool is "draw" (the pen st.nib of the rack), "eraser", "pick", "lasso", "text", "fill", "pan", "space", "laser" or "shape:<kind>". */
async function openSketch({ target = "new", img = null } = {}) {
  if (S.readOnly || document.querySelector(".sk")) return;
  if (!Store.assets) { toast(_t("Le note a mano si salvano come immagini: sono disponibili quando le note sono salvate nel tuo account.")); return; }
  if (target !== "new") { const n = ed.id && S.items.get(ed.id); if (!n || n.trashed) { toast(_t("Apri prima una nota.")); return; } }
  closeMenu(); closeDrawer();
  let data = null;
  const oldPath = img ? img.dataset.od : "";
  if (img) {
    toast(_t("Apro lo schizzo…"));
    let b = null;
    try { b = await Files.blob(oldPath); } catch (e) {}
    data = b && (await skRead(b));
    if (!data) { toast(b ? _t("Questa immagine non contiene un disegno modificabile.") : _t("Non trovo lo schizzo: forse non è ancora arrivato da un altro dispositivo.")); return; }
    $("#toast").hidden = true;
  }
  flushEditor();
  const noteId = ed.id, range = target === "note" && !img ? saveRange() : null;
  const pf = skPrefs(), rack = skRack(pf.rack);
  const st = {
    tool: "draw", rack, nib: Number.isInteger(pf.nib) && rack[pf.nib] ? pf.nib : 0,
    fill: SK_HEX.test(pf.fill) ? pf.fill : SK_HL[0][0], txtS: [18, 24, 32, 44, 60].includes(pf.txtS) ? pf.txtS : 32,
    rub: ["stroke", 2, 4, 9].includes(pf.rub) ? pf.rub : 4, sens: skNum(pf.sens) ? Math.min(100, Math.max(0, pf.sens)) : 50, auto: !!pf.auto,
    bg: data ? (SK_PAPERS.some((p) => p[0] === data.bg) ? data.bg : "plain") : SK_PAPERS.some((p) => p[0] === pf.bg) ? pf.bg : "lines",
    finger: pf.finger === "scroll" ? "scroll" : "draw", fingerSet: !!pf.fingerSet,
    items: data ? data.items.map(skClean).filter(Boolean) : [],
    H: data && skNum(data.h) ? Math.min(SK_MAXH, data.h) : 0,
    undo: [], redo: [], cur: null, from: null, sel: [], op: null, eye: false, ruler: null, guide: null, laser: null, play: null, dirty: false, busy: false,
  };
  const nib = () => st.rack[st.nib];
  /* Shapes and typed text use the pen in hand; with a highlighter, the first real pen of the rack. */
  const inkNib = () => (nib().t !== "hl" ? nib() : st.rack.find((n) => n.t !== "hl") || nib());
  const box = document.createElement("div");
  box.className = "sk"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", _t("Nota a mano"));
  const saveLbl = img ? _t("Salva") : target === "note" ? _t("Inserisci nella nota") : _t("Crea la nota");
  /* One big button: icon over label. o: t = tool, k = command, why = not available here (greyed, says why), more = opens a menu. */
  const big = (icon, label, tip, o) => `<button type="button" class="sk-b${o.why ? " off" : ""}${label.split(" ").length > 2 ? " sk-w" : ""}"${o.t ? ` data-t="${o.t}" aria-pressed="false"` : ""}${o.k ? ` data-k="${o.k}"` : ""}${o.why ? ` data-why="${esc(o.why)}" aria-disabled="true"` : ""}${o.held ? ` data-held="${o.held}" hidden` : ""}${o.more ? ' aria-haspopup="menu"' : ""} title="${esc(o.why ? tip + ". " + o.why : tip)}">${ic(icon)}<span>${label}${o.more ? '&nbsp;<em class="sk-v"></em>' : ""}</span></button>`;
  const grp = (name, html, cls = "") => `<div class="sk-grp ${cls}" role="group" aria-label="${name}"><div class="sk-row">${html}</div><small>${name}</small></div>`;
  const shp = (k, icon, label) => `<button type="button" class="sk-sh" data-t="shape:${k}" aria-pressed="false" title="${label}" aria-label="${label}">${ic(icon)}</button>`;
  box.innerHTML = `<div class="sk-top"><button class="btn" type="button" data-k="close">${_t("Annulla")}</button><b class="sk-ttl">${img ? _t("Modifica lo schizzo") : _t("Nota a mano")}</b><span class="grow"></span>`
    + `<button class="icon-btn sk-ph" type="button" data-k="undo" title="${_t("Annulla l'ultimo tratto (Ctrl+Z)")}" aria-label="${_t("Annulla l'ultimo tratto")}">${ic("i-undo")}</button>`
    + `<button class="icon-btn sk-ph" type="button" data-k="redo" title="${_t("Ripeti (Ctrl+Y)")}" aria-label="${_t("Ripeti")}">${ic("i-redo")}</button>`
    + `<button class="btn primary" type="button" data-k="save">${saveLbl}</button></div>`
    + `<div class="sk-rib"><button type="button" class="sk-arr l" data-go="-1" tabindex="-1" aria-label="${_t("Strumenti precedenti")}" hidden>${ic("i-back")}</button><div class="sk-tools" role="toolbar" aria-label="${_t("Strumenti di disegno")}">`
    + grp(_t("Annulla e ripeti"), big("i-undo", _t("Annulla tratto"), _t("Annulla l'ultimo tratto (Ctrl+Z)"), { k: "undo" }) + big("i-redo", _t("Ripeti tratto"), _t("Ripeti (Ctrl+Y)"), { k: "redo" }))
    + grp(_t("Selezione"), big("i-k-pick", _t("Seleziona"), _t("Tocca un tratto per prenderlo: poi spostalo, ingrandiscilo o eliminalo"), { t: "pick" })
      + big("i-k-lasso", _t("Selezione lazo"), _t("Disegna un giro intorno ai tratti per prenderli"), { t: "lasso" })
      + big("i-k-turn", _t("Ruota"), _t("Ruota o rifletti la selezione"), { k: "turn", more: 1, held: "sel" })
      + big("i-link", _t("Raggruppa"), _t("Unisce i tratti presi: si spostano insieme"), { k: "group", held: "grp" })
      + big("i-k-ungroup", _t("Separa"), _t("Scioglie il gruppo"), { k: "ungroup", held: "ung" })
      + big("i-trash", _t("Elimina"), _t("Elimina la selezione (Canc)"), { k: "del", held: "sel" })
      + big("i-text", _t("Testo"), _t("Testo scritto a tastiera: tocca il foglio dove vuoi scrivere"), { t: "text" }))
    + grp(_t("Strumenti di disegno"), `<span class="sk-rack"></span>`
      + big("i-plus", _t("Aggiungi"), _t("Aggiunge un'altra penna alla fila"), { k: "add", more: 1 })
      + big("i-k-case", _t("Astuccio"), _t("Astuccio mobile sopra la pagina"), { why: _t("Non serve qui: le tue penne sono già tutte nella fila.") })
      + `<div class="sk-press"><span class="sk-pl"></span><div class="sk-wedge"><i></i><input type="range" min="0" max="100" step="5" value="${st.sens}" aria-label="${_t("Sensibilità alla pressione")}"></div><b></b></div>`)
    + grp(_t("Modalità input"), big("i-hand", _t("Mano panoramica"), _t("Trascina per scorrere il foglio"), { t: "pan" }) + big("i-k-touch", _t("Disegna con il tocco"), "", { k: "finger" }))
    + grp(_t("Stencil"), big("i-k-ruler", _t("Righello"), _t("Righello: scrivi lungo il bordo per tirare una linea dritta. Trascinalo per spostarlo, usa il pallino o i tasti [ e ] per girarlo"), { k: "ruler" }))
    + grp(_t("Modifica"), big("i-k-here", _t("Disegna qui"), _t("Mette un foglio da disegno nella pagina"), { why: _t("Sei già sul foglio da disegno.") })
      + big("i-image", _t("Salva immagine"), _t("Scarica il disegno come immagine PNG"), { k: "png" })
      + big("i-k-space", _t("Inserisci spazio"), _t("Trascina in giù per fare spazio: sposta tutto quello che sta sotto"), { t: "space" })
      + big("i-paper", _t("Sfondo foglio"), _t("Tipo di foglio"), { k: "paper", more: 1 })
      + big("i-k-collect", _t("Raccogli tutto"), _t("Riunisce i riquadri sparsi sulla pagina"), { why: _t("Qui il foglio è uno solo e non ci sono riquadri da raccogliere.") })
      + big("i-grow", _t("Allunga il foglio"), _t("Allunga il foglio"), { k: "grow" }) + big("i-trash", _t("Cancella tutto"), _t("Cancella tutto il foglio"), { k: "clear" }))
    + grp(_t("Forme"), `<div class="sk-shapes">${shp("line", "i-line", _t("Linea"))}${shp("arrow", "i-arrow", _t("Freccia"))}${shp("rect", "i-rect", _t("Rettangolo"))}${shp("round", "i-k-round", _t("Rettangolo arrotondato"))}${shp("square", "i-k-square", _t("Quadrato"))}${shp("ellipse", "i-ellipse", _t("Ovale"))}${shp("circle", "i-k-circle", _t("Cerchio"))}${shp("diamond", "i-k-diamond", _t("Rombo"))}${shp("triangle", "i-k-tri", _t("Triangolo"))}${shp("star", "i-star", _t("Stella"))}</div>`
      + big("i-k-auto", _t("Forme automatiche"), _t("Raddrizza da sola linee, rettangoli, ovali e triangoli disegnati a mano"), { k: "auto" })
      + big("i-fill", _t("Riempimento"), _t("Riempimento: tocca dentro una forma chiusa per colorarla"), { t: "fill" }))
    + grp(_t("Testo"), big("i-k-totext", _t("Inchiostro in testo"), _t("Trasforma la scrittura a mano in testo"), { why: _t("Quaderno non riconosce ancora la scrittura a mano.") }))
    + grp(_t("Matematica"), big("i-k-math", _t("Inchiostro in formula"), _t("Trasforma una formula scritta a mano"), { why: _t("Quaderno non riconosce ancora la scrittura a mano.") }))
    + grp(_t("Riproduci"), big("i-k-replay", _t("Rivedi il disegno"), _t("Ridisegna i tratti uno dopo l'altro, nell'ordine in cui li hai fatti"), { k: "replay" }))
    + grp(_t("Modalità"), big("i-k-full", _t("Pagina intera"), _t("Nasconde tutto tranne il foglio"), { k: "full" }))
    + grp(_t("Aiuto"), big("i-info", _t("Guida disegno"), _t("Come si usano questi strumenti"), { k: "help" }))
    + `</div><button type="button" class="sk-arr r" data-go="1" tabindex="-1" aria-label="${_t("Altri strumenti")}" hidden>${ic("i-fwd")}</button></div>`
    + `<div class="sk-scroll"><div class="sk-page"><canvas class="sk-bg"></canvas><canvas class="sk-fills"></canvas><canvas class="sk-ink"></canvas><canvas class="sk-live" aria-label="${_t("Foglio da disegno")}"></canvas><div class="sk-sel" hidden><i></i><i></i><i></i><i></i></div></div></div>`
    + `<button type="button" class="btn sk-exit" data-k="full">${_t("Esci da Pagina intera")}</button>`;
  document.body.appendChild(box);
  const scroller = $(".sk-scroll", box), page = $(".sk-page", box), tools = $(".sk-tools", box), selEl = $(".sk-sel", box), [bgC, fillC, inkC, liveC] = $$("canvas", box);
  let px = 1, r = 1, raf = 0, rt = 0, pan = null, drawId = null, txt = null, tap = null, rulerEl = null;
  const K = () => px * r, ink = () => inkC.getContext("2d");
  /* The fill layer takes memory only when there are fills. */
  const fills = () => {
    const on = skHasFill(st.items), fw = on ? inkC.width : 1, fh = on ? inkC.height : 1;
    if (fillC.width !== fw || fillC.height !== fh) { fillC.width = fw; fillC.height = fh; }
    return on ? fillC.getContext("2d") : null;
  };
  const erase = (it) => { skItem(ink(), it, K()); const f = fills(); if (f) skItem(f, it, K()); };
  const touches = new Set();

  const drawBg = () => skPaper(bgC.getContext("2d"), st.bg, K(), bgC.width, bgC.height);
  const drawInk = (items = st.items) => { const c = ink(); c.clearRect(0, 0, inkC.width, inkC.height); const f = fills(); if (f) f.clearRect(0, 0, fillC.width, fillC.height); skLayers(c, f, items, K()); };
  const fillHere = (x, y) => {
    const it = skFillAt(st.items, x, y, st.H, st.fill, 1);
    if (it === "line") { toast(_t("Tocca dentro la forma, non sulla linea.")); return; }
    if (it === "open") { toast(_t("La forma non è chiusa: chiudi la linea e tocca di nuovo dentro.")); return; }
    commit(it); drawInk();
  };
  const moved = () => { const o = st.op; return o && o.items && o.f ? o.items.map((it) => skMap(it, o.f, o.sc || 1)) : []; };
  const drawLive = () => {
    const c = liveC.getContext("2d"), k = K(); c.clearRect(0, 0, liveC.width, liveC.height);
    if (st.laser) { const [x, y] = st.laser; c.fillStyle = "rgba(230, 30, 30, .3)"; c.beginPath(); c.arc(x * k, y * k, 12 * k, 0, 7); c.fill(); c.fillStyle = "#e61e1e"; c.beginPath(); c.arc(x * k, y * k, 5 * k, 0, 7); c.fill(); }
    if (st.op && st.op.items) skLayers(c, c, moved(), k);
    if (st.op && st.op.kind === "lasso") { c.setLineDash([6 * r, 5 * r]); c.lineWidth = 1.5 * r; c.strokeStyle = "#1f4fd1"; c.beginPath(); st.op.pts.forEach(([x, y], i) => (i ? c.lineTo(x * k, y * k) : c.moveTo(x * k, y * k))); c.stroke(); c.setLineDash([]); }
    if (st.op && st.op.kind === "space") { const y0 = st.op.y0 * k, y1 = y0 + (st.op.dy || 0) * k; c.fillStyle = "rgba(31, 79, 209, .1)"; c.fillRect(0, Math.min(y0, y1), liveC.width, Math.abs(y1 - y0)); c.strokeStyle = "#1f4fd1"; c.lineWidth = 2 * r; c.beginPath(); c.moveTo(0, y1); c.lineTo(liveC.width, y1); c.stroke(); }
    if (!st.cur || st.cur.t === "eraser") return;
    skItem(c, st.pred && st.pred.length && st.cur.p ? { ...st.cur, p: st.cur.p.concat(st.pred) } : st.cur, k);
  };
  const frame = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawLive(); drawSel(); }); };
  const layout = () => {
    stopPlay();
    const sw = scroller.clientWidth, cssW = Math.max(240, Math.min(sw - (sw > 700 ? 48 : 16), 1100));
    px = cssW / SK_W;
    st.H = Math.min(SK_MAXH, Math.max(st.H, 600, Math.ceil((scroller.clientHeight - 24) / px)));
    const cssH = st.H * px;
    r = Math.min(window.devicePixelRatio || 1, 2);
    while (cssW * cssH * r * r > 16e6 && r > 0.5) r *= 0.85;
    page.style.width = cssW + "px"; page.style.height = cssH + "px";
    for (const c of [bgC, inkC, liveC]) { c.width = Math.round(cssW * r); c.height = Math.round(cssH * r); }
    if (txt) { txt.style.left = txt.dataset.x * px + "px"; txt.style.top = txt.dataset.y * px + "px"; txt.style.fontSize = txt.dataset.s * px + "px"; }
    drawBg(); drawInk(); drawLive(); drawSel(); placeRuler(); setCursor(); arrows();
  };
  /* The pointer on the sheet is a dot as wide as the stroke, in its colour (an empty circle for the eraser). */
  const setCursor = () => {
    const t = st.tool, plain = st.eye ? "crosshair" : { text: "text", pick: "default", lasso: "crosshair", pan: "grab", space: "row-resize", laser: "crosshair" }[t];
    if (plain) { liveC.style.cursor = plain; return; }
    const er = t === "eraser", n = t === "draw" ? nib() : inkNib(), sty = t === "draw" ? SK_STYLE[n.t] : null;
    const w = er ? (st.rub === "stroke" ? 3 : st.rub) * 5.5 : t === "fill" ? 0 : n.s * (sty ? sty.w : 1);
    const d = t === "fill" ? 14 : Math.max(4, Math.min(28, w * px)), z = Math.ceil(d) + 4, c = z / 2;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${z}" height="${z}"><circle cx="${c}" cy="${c}" r="${d / 2}" fill="${er ? "rgba(255,255,255,.75)" : t === "fill" ? st.fill : n.c}"${t === "draw" && n.t === "hl" ? ' fill-opacity=".6"' : ""} stroke="${er ? "#555" : "#fff"}" stroke-width="1"/></svg>`;
    liveC.style.cursor = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round(c)} ${Math.round(c)}, default`;
  };
  const grow = (n) => { if (st.H >= SK_MAXH) { toast(_t("Il foglio è già alla misura massima.")); return false; } st.H = Math.min(SK_MAXH, st.H + n); layout(); return true; };
  const nibName = (n) => SK_KINDS.find((k) => k[0] === n.t)[1];
  const renderRack = () => {
    const on = (v) => (v ? " on" : ""), v = '<em class="sk-v"></em>', er = st.tool === "eraser";
    $(".sk-rack", box).innerHTML = `<button type="button" class="sk-pen${on(er)}" data-t="eraser" aria-pressed="${er}" title="${_t("Gomma")}${er ? ". " + _t("Tocca di nuovo per le opzioni") : ""}" aria-label="${_t("Gomma")}"><svg class="sk-art" viewBox="0 0 28 40" aria-hidden="true"><path d="M8 18h12v22H8z" fill="var(--sk-body)" stroke="var(--sk-edge)"/><path d="M8 18v-9a6 6 0 0 1 12 0v9z" fill="#f29ab0" stroke="#b95a74"/><path d="M8 18h12v4H8z" fill="#9aa3b2"/></svg><i class="sk-smp"></i>${v}</button>`
      + st.rack.map((n, i) => { const a = st.tool === "draw" && st.nib === i, l = nibName(n) + ", " + _t("Tratto") + " " + SK_SIZES.find((s) => s[0] === n.s)[1]; return `<button type="button" class="sk-pen${on(a)}" data-n="${i}" aria-pressed="${a}" title="${l}${i < 9 ? ` (Alt+${i + 1})` : ""}${a ? ". " + _t("Tocca di nuovo per le opzioni") : ""}" aria-label="${l}">${skPenArt(n)}${v}</button>`; }).join("");
  };
  const arrows = () => { const m = tools.scrollWidth - tools.clientWidth; $(".sk-arr.l", box).hidden = tools.scrollLeft < 4; $(".sk-arr.r", box).hidden = tools.scrollLeft > m - 4; };
  const sync = () => {
    const at = tools.contains(document.activeElement) ? document.activeElement.dataset.n : undefined;
    renderRack();
    if (at !== undefined && $(`[data-n="${at}"]`, box)) $(`[data-n="${at}"]`, box).focus({ preventScroll: true });
    $$(".sk-b[data-t], .sk-sh", box).forEach((b) => { const on = b.dataset.t === st.tool; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
    const lit = (k, on) => { const b = $(`.sk-b[data-k="${k}"]`, box); b.classList.toggle("on", !!on); b.setAttribute("aria-pressed", on ? "true" : "false"); return b; };
    const draws = st.finger !== "scroll";
    lit("ruler", st.ruler); lit("auto", st.auto); lit("replay", st.play);
    lit("finger", draws).title = draws ? _t("Disegnano il pennino e il dito (due dita scorrono il foglio). Tocca per far scrivere solo il pennino.") : _t("Solo pennino: il pennino scrive, il dito scorre il foglio. Tocca per far disegnare anche il dito.");
    $('.sk-b[data-t="fill"] .ic', box).style.color = st.fill;
    const g = st.sel.map((it) => it.g), held = { sel: st.sel.length > 0, grp: st.sel.length > 1 && (!g[0] || g.some((x) => x !== g[0])), ung: g.some(Boolean) };
    $$("[data-held]", box).forEach((b) => (b.hidden = !held[b.dataset.held]));
    // pressure: on once a pen has touched the sheet on this device
    $(".sk-press", box).classList.toggle("off", !st.fingerSet);
    $(".sk-pl", box).textContent = st.fingerSet ? _t("Pressione attiva") : _t("Pressione spenta");
    $(".sk-press", box).title = st.fingerSet ? _t("Sensibilità alla pressione: più alta, basta premere meno per un tratto largo") : _t("Si attiva quando usi un pennino che sente la pressione, come l'S Pen. Mouse e dito fanno un tratto regolare.");
    $(".sk-press input", box).disabled = !st.fingerSet;
    $(".sk-press b", box).textContent = st.fingerSet ? st.sens : "";
    $(".sk-wedge", box).style.setProperty("--v", st.sens + "%");
    $$('[data-k="undo"]', box).forEach((b) => (b.disabled = !st.undo.length));
    $$('[data-k="redo"]', box).forEach((b) => (b.disabled = !st.redo.length));
    ["clear", "png", "replay"].forEach((k) => ($(`[data-k="${k}"]`, box).disabled = !st.items.length));
    setCursor(); arrows();
    lsSet("quaderno.sketch", JSON.stringify({ rack: st.rack, nib: st.nib, fill: st.fill, txtS: st.txtS, rub: st.rub, sens: st.sens, auto: st.auto, bg: st.bg, finger: st.finger, fingerSet: st.fingerSet }));
  };
  const step = (items) => { st.undo.push(st.items); if (st.undo.length > 300) st.undo.shift(); st.items = items; st.redo = []; st.dirty = true; };
  const commit = (it) => { step([...st.items, it]); sync(); };
  const replace = (items, sel = []) => { step(items); st.sel = sel; drawInk(); drawLive(); drawSel(); sync(); if (skBottom(st.items) > st.H - 60 && st.H < SK_MAXH) grow(Math.max(400, skBottom(st.items) - st.H + 200)); };
  const back = (a, b) => { finishText(); stopPlay(); if (!a.length) return; b.push(st.items); st.items = a.pop(); st.sel = []; st.dirty = true; drawInk(); drawSel(); sync(); };
  const undo = () => back(st.undo, st.redo), redo = () => back(st.redo, st.undo);
  const setTool = (t) => { finishText(); stopPlay(); st.eye = false; st.tool = t; if (t !== "pick" && t !== "lasso") st.sel = []; drawSel(); sync(); };

  /* ----- selection ----- */
  const selBox = () => {
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    st.items.forEach((it, i) => { if (!st.sel.includes(it)) return; const v = skBounds(skVis(st.items, i), skHalf(it) + 4); b = [Math.min(b[0], v[0]), Math.min(b[1], v[1]), Math.max(b[2], v[2]), Math.max(b[3], v[3])]; });
    return b;
  };
  function drawSel() {
    let b = st.op && st.op.box ? st.op.box : st.sel.length ? selBox() : null;
    if (b && st.op && st.op.f && st.op.box) { const p = st.op.f(b[0], b[1]), q = st.op.f(b[2], b[3]); b = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; }
    selEl.hidden = !b || !isFinite(b[0]);
    if (!selEl.hidden) Object.assign(selEl.style, { left: b[0] * px + "px", top: b[1] * px + "px", width: (b[2] - b[0]) * px + "px", height: (b[3] - b[1]) * px + "px" });
  }
  const withGroup = (l) => { const g = new Set(l.map((it) => it.g).filter(Boolean)); return st.items.filter((it) => l.includes(it) || (it.g && g.has(it.g))); };
  /* The selected items on their own: what was rubbed out of them goes with them. */
  const lift = () => {
    const items = [];
    st.items.forEach((it, i) => { if (!st.sel.includes(it)) return; const e = skRubs(st.items, i).map((x) => ({ s: x.s, p: x.p })); items.push(e.length ? { ...it, e } : it); });
    return { base: st.items.filter((it) => !st.sel.includes(it)), items };
  };
  const turn = (how) => {
    const b = selBox(), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, { base, items } = lift();
    const f = { right: (x, y) => [cx - (y - cy), cy + (x - cx)], left: (x, y) => [cx + (y - cy), cy - (x - cx)], h: (x, y) => [2 * cx - x, y], v: (x, y) => [x, 2 * cy - y] }[how];
    const p = f(b[0], b[1]), q = f(b[2], b[3]), l = Math.min(p[0], q[0]), t = Math.min(p[1], q[1]), dx = Math.max(0, 6 - l) || Math.min(0, Math.max(6 - l, SK_W - 6 - Math.max(p[0], q[0]))), dy = Math.max(0, 6 - t);   // kept on the sheet
    const m = items.map((it) => skMap(it, (x, y) => { const [a, c] = f(x, y); return [a + dx, c + dy]; })); replace(base.concat(m), m);
  };
  const regroup = (g) => { const m = new Map(st.sel.map((it) => { const o = { ...it }; if (g) o.g = g; else delete o.g; return [it, o]; })); replace(st.items.map((it) => m.get(it) || it), [...m.values()]); };
  const delSel = () => { if (st.sel.length) replace(lift().base); };
  const startOp = (e, op) => { drawId = e.pointerId; st.op = op; };
  const pickDown = (e, x, y) => {
    if (st.sel.length) {
      const b = selBox(), t = 16 / px, c = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]], h = c.findIndex(([a, d]) => Math.hypot(a - x, d - y) < t);
      if (h >= 0) { startOp(e, { kind: "scale", x0: x, y0: y, box: b, at: c[h], o: c[(h + 2) % 4] }); return; }
      if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) { startOp(e, { kind: "move", x0: x, y0: y, box: b }); return; }
    }
    if (st.tool === "lasso") { st.sel = []; drawSel(); sync(); startOp(e, { kind: "lasso", pts: [[x, y]] }); return; }
    const i = skHit(st.items, x, y, 9 / px);
    st.sel = i < 0 ? [] : withGroup([st.items[i]]);
    drawSel(); sync();
    if (i >= 0) startOp(e, { kind: "move", x0: x, y0: y, box: selBox() });
  };
  const opMove = (x, y) => {
    const o = st.op;
    if (o.kind === "lasso") { const l = o.pts[o.pts.length - 1]; if (Math.hypot(x - l[0], y - l[1]) > 3) o.pts.push([x, y]); }
    else if (o.kind === "laser") st.laser = [x, y];
    else if (o.kind === "rub") rubAt(x, y);
    else if (o.kind === "space") {
      if (!o.items) { if (Math.abs(y - o.y0) < 4) return; o.items = st.items.filter((it) => skBounds(skPts(it))[1] >= o.y0); o.top = Math.min(st.H, ...o.items.map((it) => skBounds(skPts(it))[1])); drawInk(st.items.filter((it) => !o.items.includes(it))); }
      const dy = Math.max(-o.top, y - o.y0); o.dy = dy; o.f = (a, b) => [a, b + dy];
    } else {
      if (!o.items) { if (Math.hypot(x - o.x0, y - o.y0) < 4) return; Object.assign(o, lift()); drawInk(o.base); }
      const b = o.box;
      if (o.kind === "move") { const dx = Math.max(20 - b[2], Math.min(SK_W - 20 - b[0], x - o.x0)), dy = Math.max(20 - b[3], Math.min(st.H - 20 - b[1], y - o.y0)); o.f = (a, c) => [a + dx, c + dy]; }
      else {
        const [ox, oy] = o.o, w = o.at[0] - ox, h = o.at[1] - oy, sx = Math.max(24 / Math.abs(w), (w + x - o.x0) / w), sy = Math.max(24 / Math.abs(h), (h + y - o.y0) / h);
        o.sc = Math.min(sx, sy); o.f = (a, c) => [ox + (a - ox) * sx, oy + (c - oy) * sy];
      }
    }
    frame();
  };
  const opUp = (cancel) => {
    const o = st.op, m = cancel ? [] : moved(); st.op = null; drawId = null; st.laser = null;
    if (o.kind === "lasso") {
      if (!cancel && o.pts.length > 3) {
        const b = skBounds(o.pts);
        st.sel = withGroup(st.items.filter((it, i) => { if (it.t === "eraser" || !skMeet(b, skBounds(skPts(it)))) return false; const v = skVis(st.items, i); return v.length && v.filter(([x, y]) => skInPoly(o.pts, x, y)).length / v.length >= 0.65; }));
        if (!st.sel.length) toast(_t("Nel giro non c'è nessun tratto."));
      }
      drawLive(); drawSel(); sync(); return;
    }
    if (o.kind === "rub") { if (o.hit) { if (cancel) { st.items = st.undo.pop(); drawInk(); } sync(); } return; }
    if (o.kind === "space" && m.length) { const at = new Map(o.items.map((it, i) => [it, m[i]])); replace(st.items.map((it) => at.get(it) || it)); return; }
    if (m.length) { replace(o.base.concat(m), m); return; }
    if (o.items) drawInk();
    drawLive(); drawSel();
  };
  /* The eraser that takes away whole strokes. */
  const rubAt = (x, y) => {
    const i = skHit(st.items, x, y, 6 / px);
    if (i < 0) return;
    const items = st.items.filter((_, j) => j !== i);
    if (st.op.hit) st.items = items; else { step(items); st.op.hit = true; }
    drawInk();
  };

  /* ----- ruler: strokes that start beside a long edge follow it ----- */
  const RW = 640, RH = 76;
  function placeRuler() {
    if (!st.ruler) { if (rulerEl) rulerEl.remove(); rulerEl = null; return; }
    if (!rulerEl) {
      rulerEl = document.createElement("div"); rulerEl.className = "sk-ruler"; rulerEl.innerHTML = `<span></span><i title="${_t("Trascina per girare il righello")}"></i>`; page.appendChild(rulerEl);
      let g = null;
      rulerEl.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); try { rulerEl.setPointerCapture(e.pointerId); } catch (er) {} const [x, y] = pt(e); g = { id: e.pointerId, turn: e.target.tagName === "I", x, y, r: { ...st.ruler } }; });
      rulerEl.addEventListener("pointermove", (e) => {
        if (!g || g.id !== e.pointerId) return;
        const [x, y] = pt(e);
        if (g.turn) { let a = (Math.atan2(y - st.ruler.y, x - st.ruler.x) * 180) / Math.PI; const q = Math.round(a / 45) * 45; if (Math.abs(a - q) < 2.5) a = q; st.ruler.a = a; }
        else { st.ruler.x = Math.max(0, Math.min(SK_W, g.r.x + x - g.x)); st.ruler.y = Math.max(0, Math.min(st.H, g.r.y + y - g.y)); }
        placeRuler();
      });
      const end = () => (g = null); rulerEl.addEventListener("pointerup", end); rulerEl.addEventListener("pointercancel", end);
    }
    Object.assign(rulerEl.style, { width: RW * px + "px", height: RH * px + "px", left: (st.ruler.x - RW / 2) * px + "px", top: (st.ruler.y - RH / 2) * px + "px", transform: `rotate(${st.ruler.a}deg)` });
    rulerEl.style.setProperty("--tick", 10 * px + "px");
    $("span", rulerEl).textContent = ((Math.round(-st.ruler.a) % 180) + 180) % 180 + "°";
  }
  const guideFor = (x, y, half) => {
    if (!st.ruler) return null;
    const a = (st.ruler.a * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), { x: cx, y: cy } = st.ruler;
    const u = (x - cx) * ux + (y - cy) * uy, v = -(x - cx) * uy + (y - cy) * ux;
    if (Math.abs(u) > RW / 2 + 10 || Math.abs(v) > RH / 2 + 34) return null;
    const d = Math.sign(v || 1) * (RH / 2 + half + 1);
    return (x1, y1) => { const w = (x1 - cx) * ux + (y1 - cy) * uy; return [Math.round((cx + w * ux - d * uy) * 10) / 10, Math.round((cy + w * uy + d * ux) * 10) / 10]; };
  };

  /* ----- replay: the strokes drawn again in their order ----- */
  function stopPlay() { if (!st.play) return; cancelAnimationFrame(st.play.raf); st.play.bar.remove(); st.play = null; drawInk(); drawLive(); sync(); }
  const startPlay = () => {
    finishText(); st.sel = []; drawSel();
    const bar = document.createElement("div");
    bar.className = "sk-play"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", _t("Rivedi il disegno"));
    bar.innerHTML = `<button type="button" data-p="go"></button><button type="button" data-p="again">${ic("i-k-replay")}${_t("Da capo")}</button><button type="button" data-p="speed"></button><button type="button" data-p="end">${_t("Chiudi")}</button>`;
    box.appendChild(bar);
    const pl = (st.play = { bar, i: 0, q: 0, wait: 0, speed: 1, stop: false, last: 0, raf: 0 });
    const face = () => { $('[data-p="go"]', bar).textContent = pl.stop ? "▶ " + _t("Riprendi") : "⏸ " + _t("Pausa"); $('[data-p="speed"]', bar).textContent = String(pl.speed).replace(".", ",") + "×"; $('[data-p="speed"]', bar).title = _t("Velocità"); };
    const zero = () => { pl.i = pl.q = pl.wait = pl.last = 0; pl.stop = false; drawInk([]); drawLive(); face(); };
    const live = liveC.getContext("2d");
    const tick = (t) => {
      if (st.play !== pl) return;
      let ms = pl.last ? Math.min(60, t - pl.last) * pl.speed : 0; pl.last = t;
      while (!pl.stop && ms > 0 && pl.i < st.items.length) {
        const it = st.items[pl.i], n = it.p ? it.p.length / 3 : 0;
        if (it.p && pl.q < n - 1) { while (ms > 0 && pl.q < n - 1) { const a = pl.q * 3; ms -= Math.hypot(it.p[a + 3] - it.p[a], it.p[a + 4] - it.p[a + 1]) / 0.9; pl.q++; } if (pl.q < n - 1) break; }
        else if (!it.p && pl.wait < 260) { const d = Math.min(ms, 260 - pl.wait); pl.wait += d; ms -= d; if (pl.wait < 260) break; }
        skLayers(ink(), fills(), [it], K()); pl.i++; pl.q = 0; pl.wait = 0; ms -= 60;
      }
      live.clearRect(0, 0, liveC.width, liveC.height);
      const it = st.items[pl.i];
      if (it && it.p && it.t !== "eraser" && pl.q) skItem(live, { ...it, p: it.p.slice(0, (pl.q + 1) * 3) }, K());
      if (!it && !pl.stop) { pl.stop = true; face(); }
      pl.raf = requestAnimationFrame(tick);
    };
    bar.onclick = (e) => {
      const b = e.target.closest("[data-p]"); if (!b) return; e.stopPropagation();
      const p = b.dataset.p;
      if (p === "end") stopPlay();
      else if (p === "again") zero();
      else if (p === "speed") { pl.speed = { 0.5: 1, 1: 2, 2: 4, 4: 0.5 }[pl.speed]; face(); }
      else if (pl.i >= st.items.length) zero();
      else { pl.stop = !pl.stop; face(); }
    };
    zero(); sync(); pl.raf = requestAnimationFrame(tick);
  };

  /* text typed on the sheet */
  const fitText = () => { if (!txt) return; txt.style.width = "10px"; txt.style.height = "10px"; txt.style.width = Math.max(60, txt.scrollWidth + 6) + "px"; txt.style.height = txt.scrollHeight + "px"; };
  const startText = (x, y) => {
    txt = document.createElement("textarea");
    txt.className = "sk-txt"; txt.rows = 1; txt.wrap = "off"; txt.spellcheck = true;
    txt.setAttribute("aria-label", _t("Testo da aggiungere al foglio"));
    txt.dataset.x = x; txt.dataset.y = y; txt.dataset.s = st.txtS; txt.dataset.c = inkNib().c;
    Object.assign(txt.style, { left: x * px + "px", top: y * px + "px", fontSize: st.txtS * px + "px", color: inkNib().c, fontFamily: SK_FONT });
    page.appendChild(txt);
    txt.addEventListener("input", fitText);
    txt.addEventListener("blur", () => finishText());
    fitText();
    setTimeout(() => txt && txt.focus(), 0);
  };
  function finishText(cancel) {
    if (!txt) return;
    const t = txt; txt = null;
    const v = t.value.replace(/\s+$/, "");
    t.remove();
    if (cancel || !v.trim()) return;
    const it = { t: "text", c: t.dataset.c, s: +t.dataset.s, x: +t.dataset.x, y: +t.dataset.y, txt: v };
    skItem(ink(), it, K()); commit(it);
  }

  /* pen, finger and mouse */
  const pt = (e) => { const b = liveC.getBoundingClientRect(); return [Math.round(((e.clientX - b.left) / px) * 10) / 10, Math.round(((e.clientY - b.top) / px) * 10) / 10]; };
  const gpt = (e) => { const [x, y] = pt(e); return st.guide ? st.guide(x, y) : [x, y]; };
  const pres = (e) => (e.pointerType === "pen" && e.pressure > 0 ? Math.round(Math.pow(e.pressure, Math.pow(2, (50 - st.sens) / 25)) * 100) / 100 : 0.5);
  const dropStroke = () => { if (st.op) { opUp(true); return; } if (!st.cur) return; const wasEraser = st.cur.t === "eraser"; st.cur = null; drawId = null; drawLive(); if (wasEraser) drawInk(); };
  liveC.addEventListener("pointerdown", (e) => {
    closeMenu(); stopPlay();
    if (txt) { finishText(); if (st.tool === "text") return; }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.pointerType === "touch") touches.add(e.pointerId);
    if (st.tool === "pan" || (e.pointerType === "touch" && (touches.size > 1 || st.finger === "scroll"))) {
      tap = null;
      if (touches.size > 1) dropStroke();
      pan = { id: e.pointerId, x: e.clientX, y: e.clientY, top: scroller.scrollTop, left: scroller.scrollLeft };
      try { liveC.setPointerCapture(e.pointerId); } catch (er) {}
      e.preventDefault(); return;
    }
    if (e.pointerType === "pen" && !st.fingerSet) { st.fingerSet = true; if (st.finger !== "scroll") { st.finger = "scroll"; toast(_t("Pennino trovato: ora scrive solo il pennino e il dito scorre il foglio. Puoi cambiarlo con «Disegna con il tocco».")); } sync(); }
    if (st.cur || st.op) return;
    e.preventDefault();
    try { liveC.setPointerCapture(e.pointerId); } catch (er) {}
    const [x, y] = pt(e);
    if (st.eye) { const i = skHit(st.items, x, y, 9 / px); st.eye = false; if (i >= 0) { nib().c = st.items[i].c; toast(_t("Colore preso")); } else toast(_t("Qui non c'è inchiostro.")); sync(); return; }
    const tool = e.pointerType === "pen" && (e.buttons & 32) ? "eraser" : st.tool;
    if (tool === "text") { startText(x, y); return; }
    if (tool === "fill") { tap = { id: e.pointerId, x, y }; return; }
    if (tool === "pick" || tool === "lasso") { pickDown(e, x, y); return; }
    if (tool === "space") { startOp(e, { kind: "space", y0: y }); frame(); return; }
    if (tool === "laser") { startOp(e, { kind: "laser" }); st.laser = [x, y]; frame(); return; }
    if (tool === "eraser" && st.rub === "stroke") { startOp(e, { kind: "rub", hit: false }); rubAt(x, y); return; }
    drawId = e.pointerId; st.guide = null;
    if (tool === "eraser") { st.cur = { t: "eraser", c: SK_INK[0][0], s: st.rub, p: [x, y, 0.5] }; erase(st.cur); }
    else if (tool === "draw") { const n = nib(); st.guide = guideFor(x, y, (n.s * SK_STYLE[n.t].w) / 2); st.cur = { t: n.t, c: n.c, s: n.s, p: [...gpt(e), pres(e)] }; }
    else { st.from = [x, y]; const n = inkNib(); st.cur = skMake(tool.slice(6), n.c, n.s, x, y, x, y); }
    frame();
  });
  liveC.addEventListener("pointermove", (e) => {
    if (pan && e.pointerId === pan.id) { scroller.scrollTop = pan.top - (e.clientY - pan.y); scroller.scrollLeft = pan.left - (e.clientX - pan.x); e.preventDefault(); return; }
    if (e.pointerId !== drawId) return;
    if (st.op) { e.preventDefault(); opMove(...pt(e)); return; }
    if (!st.cur) return;
    e.preventDefault();
    if (st.cur.p) {
      const p = st.cur.p, evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
      for (const ev of evs.length ? evs : [e]) {
        const [x, y] = gpt(ev), lx = p[p.length - 3], ly = p[p.length - 2];
        if (Math.hypot(x - lx, y - ly) < 0.8) continue;
        p.push(x, y, pres(ev));
        if (st.cur.t === "eraser") erase({ t: "eraser", s: st.cur.s, p: [lx, ly, 0.5, x, y, 0.5] });
      }
      // where the pen is about to be: shown for a frame to cut the lag, replaced by the real points
      st.pred = [];
      if (st.cur.t !== "eraser" && e.getPredictedEvents) for (const pe of e.getPredictedEvents().slice(0, 2)) st.pred.push(...gpt(pe), pres(pe));
    } else { const n = inkNib(); st.cur = skMake(st.tool.slice(6), n.c, n.s, ...st.from, ...pt(e)); }
    frame();
  });
  const up = (e) => {
    touches.delete(e.pointerId);
    if (pan && e.pointerId === pan.id) { pan = null; return; }
    if (tap && e.pointerId === tap.id) {
      const t = tap, [x, y] = pt(e); tap = null;
      if (e.type !== "pointercancel" && Math.hypot(x - t.x, y - t.y) < 12) fillHere(t.x, t.y);
      return;
    }
    if (e.pointerId !== drawId) return;
    if (st.op) { opUp(e.type === "pointercancel"); return; }
    if (!st.cur) return;
    if (e.type === "pointercancel") { dropStroke(); return; }
    const it = st.cur; st.cur = null; drawId = null; st.pred = []; st.guide = null;
    if (!it.p) { const [x, y] = pt(e); if (Math.hypot(x - st.from[0], y - st.from[1]) < 3) { drawLive(); return; } }
    if (it.t !== "eraser") skItem(ink(), it, K());
    drawLive();
    commit(it);
    if (st.auto && it.p && it.t !== "eraser" && it.t !== "hl") {
      const s = skRecognise(it.p), o = s && { t: s[0], c: it.c, s: it.s };
      if (o) { o[s[0] === "poly" ? "v" : "a"] = s[1]; replace([...st.items.slice(0, -1), o]); }
    }
    if (it.t !== "eraser" && skBottom([it]) > st.H - 120 && st.H < SK_MAXH) grow(400);
  };
  liveC.addEventListener("pointerup", up);
  liveC.addEventListener("pointercancel", up);
  liveC.addEventListener("contextmenu", (e) => e.preventDefault());

  /* ----- menus ----- */
  const popup = (anchor, html, onclick) => {
    closeMenu();
    const pop = $("#pop"), done = (e) => { if (e.key !== "Escape") return; e.preventDefault(); e.stopPropagation(); closeMenu(); };
    pop.innerHTML = `<div class="skp">${html()}</div>`;
    placePop(anchor);
    const act = (d) => { if (onclick(d) === false) { closeMenu(); return; } if (!pop.hidden) $(".skp", pop).innerHTML = html(); };
    pop.onclick = (e) => { const b = e.target.closest("button"); if (b && !b.disabled) act(b.dataset); };
    pop.oninput = (e) => { if (e.target.closest(".skp") && SK_HEX.test(e.target.value)) onclick({ c: e.target.value }); };
    pop.onkeydown = done;
    armOutside();
  };
  const colours = (cur) => `<div class="hd">${_t("Colore")}</div><div class="skp-pal">${SK_PALETTE.map((c) => `<button type="button" data-c="${c}" class="${c === cur.toLowerCase() ? "on" : ""}" style="--c:${c}" title="${c}" aria-label="${_t("Colore")} ${c}"></button>`).join("")}</div><label class="skp-any"><input type="color" value="${cur}">${_t("Scegli un altro colore")}</label>`;
  const nibMenu = (i) => {
    const a = $(`[data-n="${i}"]`, box); if (!a) return;
    popup(a, () => {
      const n = st.rack[i];
      return `<div class="hd">${_t("Tipo di penna")}</div><div class="skp-kinds">${SK_KINDS.map(([k, l]) => `<button type="button" data-kind="${k}" class="${k === n.t ? "on" : ""}" title="${l}" aria-label="${l}">${skPenArt({ ...n, t: k })}</button>`).join("")}</div>`
        + `<div class="hd">${_t("Spessore")}</div><div class="skp-dots">${SK_SIZES.map(([s, l]) => `<button type="button" data-s="${s}" class="${s === n.s ? "on" : ""}" title="${l}" aria-label="${_t("Tratto")} ${l}"><i style="width:${Math.round(4 + s * 1.25)}px;height:${Math.round(4 + s * 1.25)}px"></i></button>`).join("")}</div>`
        + colours(n.c) + `<button type="button" data-do="eye">${ic("i-k-eye")}${_t("Contagocce: prendi un colore dal foglio")}</button><hr>`
        + `<div class="skp-mv"><button type="button" data-do="left"${i ? "" : " disabled"}>${ic("i-back")}${_t("Sposta a sinistra")}</button><button type="button" data-do="right"${i + 1 < st.rack.length ? "" : " disabled"}>${_t("Sposta a destra")}${ic("i-fwd")}</button></div>`
        + `<button type="button" data-do="del" class="danger"${st.rack.length > 1 ? "" : " disabled"}>${ic("i-trash")}${_t("Togli dalla fila")}</button>`;
    }, (d) => {
      const n = st.rack[i];
      if (d.kind) n.t = d.kind; else if (d.s) n.s = +d.s; else if (d.c) n.c = d.c;
      else if (d.do === "eye") { st.eye = true; sync(); toast(_t("Tocca un tratto sul foglio per prenderne il colore.")); return false; }
      else if (d.do === "del") { st.rack.splice(i, 1); st.nib = Math.min(st.nib, st.rack.length - 1); sync(); return false; }
      else { const j = i + (d.do === "left" ? -1 : 1); st.rack.splice(j, 0, st.rack.splice(i, 1)[0]); st.nib = i = j; }
      sync();
    });
  };
  const rubMenu = (a) => openMenu(a, [["stroke", _t("Tratto intero")], [2, _t("Gomma piccola")], [4, _t("Gomma media")], [9, _t("Gomma grande")]].map(([v, l]) => ({ label: l, icon: "i-eraser", k: v === st.rub ? "✓" : "", action: () => { st.rub = v; sync(); } })));
  const addMenu = (a) => openMenu(a, [
    ...SK_KINDS.map(([k, l]) => ({ label: l, icon: { pen: "i-pen", fountain: "i-fountain", calli: "i-calli", pencil: "i-pencil", marker: "i-marker", hl: "i-hl" }[k], disabled: st.rack.length >= 24, action: () => { st.rack.push(skNib(k)); st.nib = st.rack.length - 1; setTool("draw"); const b = $(`[data-n="${st.nib}"]`, box); b.scrollIntoView({ block: "nearest", inline: "nearest" }); nibMenu(st.nib); } })), "-",
    { label: _t("Puntatore laser"), icon: "i-k-laser", k: st.tool === "laser" ? "✓" : "", action: () => { setTool("laser"); toast(_t("Puntatore laser: indica sul foglio senza disegnare.")); } }, "-",
    { label: _t("Salva le penne per gli altri dispositivi"), icon: "i-save", action: () => { setPrefs({ skRack: st.rack.map((n) => ({ ...n })) }); toast(_t("Penne salvate: sugli altri dispositivi scegli «Carica le penne salvate».")); } },
    { label: _t("Carica le penne salvate"), icon: "i-download", disabled: !Array.isArray(P().skRack), action: () => { st.rack = skRack(P().skRack); st.nib = 0; setTool("draw"); toast(_t("Penne caricate")); } },
    { label: _t("Rimetti le penne iniziali"), icon: "i-refresh", action: () => { st.rack = skFresh(); st.nib = 0; setTool("draw"); } },
  ]);
  const help = () => {
    dialog({ title: _t("Guida disegno"), ok: _t("Ho capito"), cancel: null, text: _t("Penne: tocca una penna per usarla e toccala di nuovo per cambiarne tipo, spessore e colore. Alt+1…9 le sceglie dalla tastiera, Alt+0 passa al testo.\n\nSeleziona e lazo: prendi i tratti, trascinali per spostarli, tira un angolo per ingrandirli. Canc li elimina.\n\nRighello: inizia il tratto vicino al bordo lungo e la linea resta dritta.\n\nForme automatiche: raddrizza le forme disegnate a mano. Annulla rimette il tuo tratto.\n\nInserisci spazio: trascina in giù per spostare tutto quello che sta sotto.\n\nI pulsanti grigi non sono disponibili in Quaderno: toccali per sapere perché.") });
    $("#modalText").className = "sk-help";
  };
  const full = (on) => { box.classList.toggle("full", on); layout(); };

  /* buttons */
  const close = async () => {
    finishText();
    if (st.busy || !box.isConnected) return;
    if (st.dirty && (st.items.length || img)) {
      const r = await dialog({ title: _t("Esci senza salvare?"), text: img ? _t("Le modifiche allo schizzo andranno perse.") : _t("Il foglio non è ancora stato salvato."), ok: _t("Esci senza salvare"), danger: true, cancel: _t("Continua a disegnare") });
      if (!r) return;
    }
    destroy();
  };
  const destroy = () => { closeMenu(); if (st.play) cancelAnimationFrame(st.play.raf); st.play = null; cancelAnimationFrame(raf); clearTimeout(rt); box.remove(); document.removeEventListener("keydown", onKey, true); removeEventListener("resize", onResize); };
  const save = async () => {
    finishText();
    if (st.busy) return;
    if (!st.items.length) { toast(img ? _t("Il foglio è vuoto. Per togliere lo schizzo, cancellalo dalla nota.") : _t("Il foglio è vuoto: scrivi o disegna qualcosa.")); return; }
    if (img && !st.dirty) { destroy(); return; }
    st.busy = true;
    const btn = $('[data-k="save"]', box);
    btn.disabled = true; btn.textContent = _t("Salvo…");
    const now = new Date();
    let path;
    try {
      const blob = await skExport(st);
      path = (await Store.assets.upload(new File([blob], `Schizzo ${ymd(now)} ${hm(now).replace(":", ".")}.png`, { type: "image/png" }))).path;
    } catch (er) {
      st.busy = false; btn.disabled = false; btn.textContent = _t("Riprova");
      toast(er && er.code === "quota_exceeded" ? _t("Spazio esaurito: non riesco a salvare il foglio.") : _t("Non riesco a salvare il foglio: riprova."));
      return;
    }
    destroy();
    const snip = `<img data-od="${esc(path)}" alt="Schizzo">`;
    if (target === "new") { newNote({ title: _t("Nota a mano del ") + fFull.format(now) + ", " + hm(now), html: `<p>${snip}</p><p><br></p>` }); toast(_t("Nota a mano creata")); return; }
    if (ed.id !== noteId) goNote(noteId);
    if (ed.id !== noteId) { toast(_t("Ho salvato il disegno, ma non riesco a riaprire la nota.")); return; }
    const old = img && (img.isConnected && edBody.contains(img) ? img : [...edBody.querySelectorAll("img[data-od]")].find((x) => x.dataset.od === oldPath));
    if (old) { old.dataset.od = path; old.removeAttribute("src"); fillOd(old); toast(_t("Schizzo aggiornato")); }
    else {
      if (range && edBody.contains(range.commonAncestorContainer)) restoreRange(range); else restoreRange(null);
      exec("insertHTML", snip);
      hydrate(edBody, false);
      toast(img ? _t("Schizzo salvato in fondo alla nota") : _t("Nota a mano inserita"));
    }
    scheduleSave();
  };
  tools.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  tools.addEventListener("scroll", () => { arrows(); }, { passive: true });
  tools.addEventListener("wheel", (e) => { if (!e.deltaY || e.ctrlKey || tools.scrollWidth <= tools.clientWidth) return; e.preventDefault(); tools.scrollLeft += e.deltaY; }, { passive: false });
  tools.addEventListener("contextmenu", (e) => { const b = e.target.closest(".sk-pen"); if (!b) return; e.preventDefault(); if (b.dataset.n) { st.nib = +b.dataset.n; setTool("draw"); nibMenu(st.nib); } else rubMenu(b); });
  $(".sk-press input", box).addEventListener("input", (e) => { st.sens = +e.target.value; sync(); });
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (e.detail && tools.contains(document.activeElement)) box.focus({ preventScroll: true });   // mouse or touch: no keyboard ring left behind
    const d = b.dataset;
    if (d.go) { tools.scrollBy({ left: d.go * tools.clientWidth * 0.7, behavior: "smooth" }); return; }
    if (d.why) { toast(d.why); return; }
    if (d.n) { const i = +d.n; if (st.tool === "draw" && st.nib === i) nibMenu(i); else { st.nib = i; setTool("draw"); } return; }
    if (d.t) {
      if (d.t === st.tool) {
        if (d.t === "eraser") { rubMenu(b); return; }
        if (d.t === "fill") { popup(b, () => colours(st.fill), (x) => { if (x.c) st.fill = x.c; sync(); }); return; }
        if (d.t === "text") { openMenu(b, [[18, _t("Molto piccolo")], [24, _t("Piccolo")], [32, _t("Medio")], [44, _t("Grande")], [60, _t("Molto grande")]].map(([v, l]) => ({ label: l, icon: "i-text", k: v === st.txtS ? "✓" : "", action: () => { st.txtS = v; sync(); } }))); return; }
        if (d.t === "pan" || d.t === "space" || d.t.startsWith("shape:")) { setTool("draw"); return; }
      }
      setTool(d.t);
      if (d.t === "fill") toast(_t("Tocca dentro una forma chiusa. Tocca di nuovo Riempimento per cambiare colore."));
      return;
    }
    const k = d.k;
    if (k === "close") close();
    else if (k === "save") save();
    else if (k === "undo") undo();
    else if (k === "redo") redo();
    else if (k === "add") addMenu(b);
    else if (k === "turn") openMenu(b, [["right", _t("Ruota a destra di 90°")], ["left", _t("Ruota a sinistra di 90°")], ["h", _t("Rifletti in orizzontale")], ["v", _t("Rifletti in verticale")]].map(([v, l]) => ({ label: l, icon: "i-k-turn", action: () => turn(v) })));
    else if (k === "group") regroup("g" + Date.now().toString(36));
    else if (k === "ungroup") regroup("");
    else if (k === "del") delSel();
    else if (k === "ruler") { st.ruler = st.ruler ? null : { x: SK_W / 2, y: (scroller.scrollTop + scroller.clientHeight * 0.45) / px, a: 0 }; placeRuler(); sync(); }
    else if (k === "auto") { st.auto = !st.auto; sync(); toast(st.auto ? _t("Forme automatiche attive: le forme disegnate a mano diventano precise.") : _t("Forme automatiche spente")); }
    else if (k === "png") { finishText(); skExport(st).then((bl) => saveBlob(`Schizzo ${ymd(new Date())}.png`, bl)).catch(() => toast(_t("Non riesco a salvare il foglio: riprova."))); }
    else if (k === "replay") { if (st.play) stopPlay(); else startPlay(); }
    else if (k === "full") full(!box.classList.contains("full"));
    else if (k === "help") help();
    else if (k === "clear") { finishText(); if (!st.items.length) return; replace([]); toast(_t("Foglio pulito. Con la freccia Annulla lo recuperi.")); }
    else if (k === "grow") { finishText(); if (grow(600)) scroller.scrollTop += 480 * px; }
    else if (k === "finger") { st.finger = st.finger === "scroll" ? "draw" : "scroll"; sync(); toast(st.finger === "scroll" ? _t("Solo pennino: il dito scorre il foglio.") : _t("Ora disegna anche il dito. Per scorrere usa due dita.")); }
    else if (k === "paper") openMenu(b, SK_PAPERS.map(([v, l]) => ({ label: l, icon: "i-paper", k: v === st.bg ? "✓" : "", action: () => { st.bg = v; st.dirty = true; drawBg(); sync(); } })));
  });
  const onKey = (e) => {
    if (!$("#modal").hidden || !$("#pop").hidden) return;
    e.stopPropagation();
    if (txt && e.target === txt) { if (e.key === "Escape") { e.preventDefault(); finishText(true); } return; }
    const mod = e.ctrlKey || e.metaKey, key = (e.key || "").toLowerCase();
    if (e.key === "Escape") {
      e.preventDefault();
      if (st.play) stopPlay(); else if (st.op || st.cur) dropStroke(); else if (st.sel.length) { st.sel = []; drawSel(); sync(); } else if (box.classList.contains("full")) full(false); else close();
    }
    else if (mod && key === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (key === "y" || (key === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (mod && key === "s") { e.preventDefault(); save(); }
    else if (e.altKey && !mod && /^Digit\d$/.test(e.code || "")) { e.preventDefault(); const i = +e.code.slice(5) - 1; if (i < 0) setTool("text"); else if (st.rack[i]) { st.nib = i; setTool("draw"); } }
    else if ((e.key === "Delete" || e.key === "Backspace") && st.sel.length) { e.preventDefault(); delSel(); }
    else if (st.ruler && !mod && (e.code === "BracketLeft" || e.code === "BracketRight" || key === "[" || key === "]")) { e.preventDefault(); st.ruler.a += (e.code === "BracketLeft" || key === "[" ? -1 : 1) * (e.shiftKey ? 15 : 1); placeRuler(); }
  };
  const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { if (!st.cur && !st.op) layout(); }, 150); };
  document.addEventListener("keydown", onKey, true);
  addEventListener("resize", onResize);
  sync(); layout();
  box.tabIndex = -1; box.focus({ preventScroll: true });
}

/* Player bar for voice notes (the note itself is never changed while it plays). */
const VP = { audio: null, key: "", bar: null, dur: 0 };
const voiceKey = (el) => el.dataset.od || el.dataset.asset || el.getAttribute("href") || "";
async function voiceSrc(el) { return el.dataset.od && typeof Files !== "undefined" ? Files.url(el.dataset.od) : el.getAttribute("href"); }
function markVoice() {
  let st = $("#vpStyle");
  if (!st) { st = document.createElement("style"); st.id = "vpStyle"; document.head.appendChild(st); }
  const k = VP.audio && !VP.audio.paused ? CSS.escape(VP.key) : "";
  st.textContent = k ? `.ed-body a.att.voice[data-od="${k}"], .ed-body a.att.voice[data-asset="${k}"], .ed-body a.att.voice[href="${k}"] { box-shadow: 0 0 0 2px var(--accent); }` : "";
}
async function playVoice(el) {
  const key = voiceKey(el);
  if (VP.audio && VP.key === key) { if (VP.audio.paused) VP.audio.play().catch(() => {}); else VP.audio.pause(); return; }
  stopVoice();
  let src = null;
  try { src = await voiceSrc(el); } catch (e) {}
  if (!src) { toast(_t("Non riesco a caricare la nota vocale.")); return; }
  const a = new Audio(src);
  VP.audio = a; VP.key = key; VP.dur = +el.dataset.dur || 0;
  const bar = document.createElement("div");
  bar.className = "voice-bar"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", _t("Nota vocale"));
  bar.innerHTML = `<button type="button" data-v="toggle" aria-label="${_t("Pausa")}">⏸</button><span class="vb-n">🎤</span><input type="range" min="0" max="1000" value="0" aria-label="${_t("Posizione nella nota vocale")}"><span class="vb-t">0:00 / ${fmtDur(VP.dur)}</span><button type="button" class="vb-x" data-v="close" aria-label="${_t("Chiudi il lettore")}">✕</button>`;
  document.body.appendChild(bar);
  VP.bar = bar;
  const rng = $("input", bar), tt = $(".vb-t", bar), tb = $('[data-v="toggle"]', bar);
  const total = () => (isFinite(a.duration) && a.duration > 0 ? a.duration : VP.dur) || 0;
  a.ontimeupdate = () => { const T = total(); if (document.activeElement !== rng) rng.value = T ? Math.round((a.currentTime / T) * 1000) : 0; tt.textContent = fmtDur(a.currentTime) + " / " + fmtDur(T); };
  a.onplay = () => { tb.textContent = "⏸"; tb.setAttribute("aria-label", _t("Pausa")); markVoice(); };
  a.onpause = () => { tb.textContent = "▶"; tb.setAttribute("aria-label", _t("Riproduci")); markVoice(); };
  a.onended = () => { try { a.currentTime = 0; } catch (e) {} };
  a.onerror = () => { toast(_t("Non riesco a riprodurre la nota vocale su questo dispositivo.")); stopVoice(); };
  rng.oninput = () => { const T = total(); if (T) { try { a.currentTime = (rng.value / 1000) * T; } catch (e) {} } };
  bar.onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; if (b.dataset.v === "close") stopVoice(); else if (a.paused) a.play().catch(() => {}); else a.pause(); };
  a.play().catch(() => {});
}
function stopVoice() {
  if (VP.audio) { VP.audio.pause(); VP.audio.removeAttribute("src"); }
  VP.audio = null; VP.key = "";
  if (VP.bar) VP.bar.remove();
  VP.bar = null;
  markVoice();
}

/* ---------- share ---------- */
function plainText(html) {
  const t = document.createElement("template"); t.innerHTML = html || "";
  t.content.querySelectorAll("div.fcx").forEach((x) => { const d = flowParse(x.dataset.flow); x.textContent = d ? flowText(d) : ""; });
  t.content.querySelectorAll('ul[data-type="checklist"] > li').forEach((li) => li.prepend(li.dataset.checked === "true" ? "☑ " : "☐ "));
  t.content.querySelectorAll("ul:not([data-type]) > li").forEach((li) => li.prepend("• "));
  t.content.querySelectorAll("ol").forEach((ol) => [...ol.children].forEach((li, i) => li.prepend(i + 1 + ". ")));
  t.content.querySelectorAll("a.att").forEach((a) => a.prepend("📎 "));
  t.content.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
  t.content.querySelectorAll("td,th").forEach((e) => e.append("\t"));
  t.content.querySelectorAll("p,li,h1,h2,h3,div,blockquote,pre,tr,hr").forEach((e) => e.append("\n"));
  return (t.content.textContent || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
async function copyToClipboard(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch (e) { return false; }
}
/* Images (sketches included), voice notes and attached files of a note: shared together with the text. */
const MIME_EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav", "video/mp4": "mp4", "video/webm": "webm", "application/pdf": "pdf" };
function noteMedia(html) {
  const t = document.createElement("template"); t.innerHTML = html || "";
  return [...t.content.querySelectorAll('img[data-od], img[src^="data:image/"], img[src^="https:"], a.att[data-od], a.att[href^="https:"]')];
}
const hasImages = (html) => noteMedia(html).some((el) => el.tagName === "IMG");
async function noteFiles(n) {
  const out = [], seen = new Set();
  for (const el of noteMedia(n.html)) {
    const key = el.dataset.od || el.getAttribute("src") || el.getAttribute("href") || "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    let b = null;
    try { b = /^data:/.test(key) ? await (await fetch(key)).blob() : await fetchEl(el); } catch (e) {}
    if (!b) continue;
    const type = (b.type || "application/octet-stream").split(";")[0].trim().toLowerCase();
    let name = safeFile(el.dataset.name || (el.dataset.od ? el.dataset.od.replace(/^files\/[^-]*-/, "") : "") || (el.tagName === "IMG" ? el.getAttribute("alt") || _t("Immagine") : _t("Allegato")));
    const ext = MIME_EXT[type];
    const cur = extOf(name).toLowerCase();
    if (ext && cur !== ext && !(ext === "jpg" && cur === "jpeg")) name += "." + ext;
    for (let i = 2; seen.has("n:" + name.toLowerCase()); i++) name = name.replace(/( \(\d+\))?(\.[^.]*)?$/, ` (${i})$2`);
    seen.add("n:" + name.toLowerCase());
    out.push(new File([b], name, { type }));
  }
  return out;
}
const canShareFiles = (files) => { try { return !!navigator.canShare && navigator.canShare({ files }); } catch (e) { return false; } };
/* The system share panel, with the note's text and, where the device accepts them, its images and recordings. */
async function shareNative(n, title, text, body) {
  const media = noteMedia(n.html).length;
  let files = [];
  if (media) { toast(_t("Preparo immagini e audio da condividere…")); files = await noteFiles(n); }
  const ok = files.filter((f) => canShareFiles([f]));
  const data = { title, text: body || title };
  if (ok.length && canShareFiles(ok)) data.files = ok;
  const sent = (data.files || []).length, left = media - sent;
  if (media) $("#toast").hidden = true;
  const go = () => navigator.share(data);
  try {
    try { await go(); }
    catch (e) {
      // Preparing the files can take long enough for the browser to forget the click: ask for one more tap.
      if (!(e && e.name === "NotAllowedError" && sent)) throw e;
      const r = await dialog({ title: _t("Pronto da condividere"), text: `${_t("Il testo della nota e")} ${sent === 1 ? _t("1 file") : sent + _t(" file")} ${_t("tra immagini e audio.")}`, ok: _t("Condividi") });
      if (!r) return;
      await go();
    }
    if (left > 0) toast(`${left === 1 ? _t("1 immagine o audio non è passato") : left + _t(" tra immagini e audio non sono passati")} ${_t("dal pannello Condividi: per mandare tutto usa Scarica come pagina.")}`);
  } catch (e) {
    if (e && e.name === "AbortError") return;
    if (media) { await downloadNoteHtml(n); toast(_t("Il pannello Condividi non è disponibile qui: ho scaricato la nota come pagina, con immagini e audio. Allegala dove vuoi.")); }
    else toast((await copyToClipboard(text)) ? _t("Il pannello Condividi non è disponibile qui: ho copiato il testo, incollalo dove vuoi.") : _t("Il pannello Condividi non è disponibile qui."));
  }
}
/* Text and pictures together, so pasting into an email, Word or a chat keeps the images. */
async function copyRich(n, text) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard || !navigator.clipboard.write) return false;
  const body = await noteBody(n.html, async (el) => { if (el.tagName !== "IMG") return null; const b = await fetchEl(el); return b ? "data:" + (b.type || "image/png") + ";base64," + (await blobToB64(b)) : null; });
  const html = `<h1>${esc(n.title || _t("Senza titolo"))}</h1>${body}`;
  try { await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]); return true; }
  catch (e) { return false; }
}
async function shareNote(how) {
  flushEditor();
  const n = S.items.get(ed.id);
  if (!n) return;
  const title = n.title || _t("Nota senza titolo"), body = plainText(n.html), text = (n.title ? n.title + "\n\n" : "") + body;
  const media = noteMedia(n.html).length;
  if (how === "native") await shareNative(n, title, text, body);
  else if (how === "mail") {
    // An email link cannot carry attachments: with pictures or recordings, the share panel (which offers the mail apps) does it.
    if (media && typeof navigator.share === "function" && navigator.canShare) { toast(_t("Scegli la tua app di posta nel pannello: immagini e audio vanno come allegati.")); await shareNative(n, title, text, body); return; }
    const long = text.length > 1800;
    openUrl("mailto:?subject=" + encodeURIComponent(title) + "&body=" + encodeURIComponent(long ? text.slice(0, 1800) + "\n\n[…]" : text));
    if (media) { await downloadNoteHtml(n); toast(_t("L'email contiene il testo. Ho scaricato anche la nota come pagina, con immagini e audio: allegala all'email.")); }
    else if (long) toast(_t("La nota è lunga: nell'email c'è l'inizio. Per mandarla tutta, scaricala come pagina e allegala."));
  } else if (how === "copy") {
    if (hasImages(n.html) && (await copyRich(n, text))) { toast(_t("Testo e immagini copiati: incollali dove vuoi.") + (noteMedia(n.html).some((el) => el.tagName !== "IMG") ? (typeof navigator.share === "function" ? _t(" Allegati e audio non si possono copiare: usa Condividi con…") : _t(" Allegati e audio non si possono copiare: usa Scarica come pagina.")) : "")); return; }
    toast((await copyToClipboard(text)) ? _t("Testo della nota copiato") : _t("Non riesco a copiare qui: seleziona il testo e usa Ctrl+C."));
  } else if (how === "html") {
    if (await downloadNoteHtml(n)) toast(_t("Nota scaricata come pagina: puoi allegarla a un'email o a un messaggio."));
  } else if (how === "md") exportNote();
}
async function shareToSpace() {
  const n = S.items.get(ed.id);
  if (!n || S.readOnly || !sharedOn()) return;
  const sps = spaces().filter((s) => s.id !== n.spaceId);
  const r = await dialog({
    title: _t("Condividi in uno spazio"),
    text: _t("Le note di uno spazio sono visibili a tutte le persone con cui condividi Quaderno (menu Condividi di Claude, in alto). Chi ha accesso come collaboratore può anche modificarle."),
    fields: [{ name: "sp", label: _t("Spazio"), type: "select", value: sps[0] ? sps[0].id : "__new", options: [...sps.map((s) => ({ value: s.id, label: s.name || _t("Senza nome") })), { value: "__new", label: _t("Nuovo spazio…") }] }],
    ok: _t("Sposta nello spazio"),
  });
  if (!r) return;
  let sp = r.values.sp;
  if (sp === "__new") {
    const name = await ask({ title: _t("Nuovo spazio"), input: "", ok: _t("Crea spazio") });
    if (!name) return;
    sp = newId("s");
    Store.put(sp, { kind: "space", name: name.slice(0, 80), createdBy: S.me, createdAt: Date.now() });
  }
  moveNote(ed.id, "sp:" + sp);
}
/* Copying a selection that holds pictures: the browser's own copy carries addresses that only work inside
   Quaderno, so the copied HTML is then replaced with one holding the pictures themselves (data: URLs), which
   survive pasting into an email, Word or a chat. If that is not possible, the browser's copy stays. */
edBody.addEventListener("copy", () => {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount || !edBody.contains(sel.anchorNode)) return;
  const div = document.createElement("div");
  div.appendChild(sel.getRangeAt(0).cloneContents());
  if (!div.querySelector("img") || typeof ClipboardItem === "undefined" || !navigator.clipboard || !navigator.clipboard.write) return;
  const text = sel.toString();
  const html = noteBody(div.innerHTML, async (el) => {
    if (el.tagName !== "IMG") return null;
    const b = await fetchEl(el);
    return b ? "data:" + (b.type || "image/png") + ";base64," + (await blobToB64(b)) : null;
  }).then((h) => new Blob([h], { type: "text/html" }));
  try {
    navigator.clipboard.write([new ClipboardItem({ "text/html": html, "text/plain": new Blob([text], { type: "text/plain" }) })])
      .then(() => toast(_t("Copiato con le immagini: incollalo dove vuoi.")), () => {});
  } catch (e) {}
});
function shareMenu(anchor) {
  const n = S.items.get(ed.id);
  if (!n) return;
  const canSpace = sharedOn() && !n.trashed && !S.readOnly;
  const media = noteMedia(n.html).length > 0, imgs = hasImages(n.html);
  openMenu(anchor, [
    { head: _t("Condividi “") + (n.title || _t("Senza titolo")) + "”" },
    typeof navigator.share === "function" && { label: _t("Condividi con…"), icon: "i-share", k: media ? _t("con immagini e audio") : "", action: () => shareNote("native") },
    { label: _t("Invia per email"), icon: "i-mail", k: media ? _t("con allegati") : "", action: () => shareNote("mail") },
    { label: imgs ? _t("Copia testo e immagini") : _t("Copia il testo"), icon: "i-copy", action: () => shareNote("copy") },
    "-",
    { label: _t("Scarica come pagina (.html)"), icon: "i-download", k: media ? _t("tutto in un file") : "", action: () => shareNote("html") },
    { label: _t("Scarica in Markdown (.md)"), icon: "i-file", action: () => shareNote("md") },
    canSpace && "-",
    canSpace && { label: n.spaceId ? _t("Sposta in un altro spazio…") : _t("Condividi in uno spazio…"), icon: "i-space", action: shareToSpace },
  ], { alignRight: true });
}

/* ---------- shared click actions (pages, editor links, sidebar kids) ---------- */
function handleAction(b) {
  const d = b.dataset;
  if (d.taskToggle) { toggleTask(d.taskToggle); return true; }
  if (d.taskUnlink) { const t = S.items.get(d.taskUnlink); if (t && !S.readOnly) { Store.put(d.taskUnlink, { ...t, noteId: "", updatedAt: Date.now() }); renderAll(true); toast(_t("Tolta dalla nota: l'attività resta in Attività.")); } return true; }
  if (d.taskEdit) { editTask(d.taskEdit); return true; }
  if (d.subToggle) { const [id, sid] = d.subToggle.split("|"); toggleSub(id, sid); return true; }
  if (d.subEdit) { const [id, sid] = d.subEdit.split("|"); editSub(id, sid); return true; }
  if (d.subAdd) { addSub(d.subAdd); return true; }
  if (d.ev) { editEvent(d.ev); return true; }
  if (d.ol) { showOutlookEvent(d.ol); return true; }
  if (d.cl) { const [id, i] = d.cl.split("|"); toggleChecklistItem(id, +i); return true; }
  if (d.remDone) { toggleReminderDone(d.remDone); return true; }
  if (d.rem) { setReminder(d.rem); return true; }
  if (d.note) { goNote(d.note); return true; }
  if (d.nb) { setFilter({ type: "notebook", id: d.nb }); return true; }
  if (d.space) { setFilter({ type: "space", id: d.space }); return true; }
  if (d.tag) { setFilter({ type: "tag", tag: d.tag }); return true; }
  if (d.go) { setFilter(goFilter(d.go)); return true; }
  if (d.toggle) { toggleOpen(d.toggle); return true; }
  return false;
}

/* ---------- toolbar ---------- */
/* The most used tools stay in view; the others are grouped in three menus (Testo, Elenchi, Inserisci),
   so the bar fits on one row. Each group entry: [command, label, icon or "" , text shown when there is no icon]. */
const TOOLS = [
  ["undo", _t("Annulla (Ctrl+Z)"), "i-undo"], ["redo", _t("Ripeti (Ctrl+Y)"), "i-redo"], "|",
  ["sketch", _t("Scrittura a mano: pennino o dito"), "i-pen", "hot qn-pen"], ["voice", _t("Nota vocale: registra con il microfono"), "i-mic", "hot qn-mic"], "|",
  { grp: "text", label: _t("Testo: stile del paragrafo, barrato, rimuovi formattazione"), face: "T" },
  ["bold", _t("Grassetto (Ctrl+B)"), "B", "t-b"], ["italic", _t("Corsivo (Ctrl+I)"), "I", "t-i"], ["underline", _t("Sottolineato (Ctrl+U)"), "U", "t-u tb-wide"], ["color", _t("Colore del testo"), "i-palette", "t-color"], ["mark", _t("Evidenzia"), "i-hl", "tb-wide"], ["table", _t("Inserisci una tabella"), "i-table", "tb-wide"], ["borders", _t("Bordi delle celle"), "i-bd-box", "tb-wide"], ["flow", _t("Diagramma di flusso"), "i-flow", "tb-wide"], "|",
  { grp: "list", label: _t("Elenchi e rientri"), face: "i-ul" },
  { grp: "insert", label: _t("Inserisci: tabella, link, immagine, allegato…"), face: "i-plus" },
];
const TOOL_GROUPS = {
  text: [["p", _t("Testo normale"), "", "T"], ["h1", _t("Titolo"), "", "H1"], ["h2", _t("Sottotitolo"), "", "H2"], ["quote", _t("Citazione"), "i-quote"], ["code", _t("Blocco di codice"), "i-code"], "-",
    ["strike", _t("Barrato"), "", "S"], ["underline", _t("Sottolineato"), "", "U", "", "phone"], ["mark", _t("Evidenzia"), "i-hl", "", "", "phone"], ["clear", _t("Rimuovi formattazione"), "i-clear"]],
  list: [["ul", _t("Elenco puntato"), "i-ul"], ["ol", _t("Elenco numerato"), "i-ol"], ["check", _t("Lista di controllo"), "i-check", "", "Ctrl+Maiusc+C"], "-",
    ["outdent", _t("Riduci rientro"), "i-outdent", "", "Maiusc+Tab"], ["indent", _t("Aumenta rientro"), "i-indent", "", "Tab"]],
  insert: [["table", _t("Tabella"), "i-table", "", "", "phone"], ["borders", _t("Bordi delle celle"), "i-bd-box", "", "", "phone"], ["flow", _t("Diagramma di flusso"), "i-flow", "", "", "phone"], ["toc", _t("Sommario delle sezioni"), "i-ol"], ["link", _t("Link"), "i-link", "", "Ctrl+K"], ["notelink", _t("Collega un'altra nota"), "i-notelink"], ["hr", _t("Linea divisoria"), "i-hr"], ["secret", _t("Password cifrata (Wallet)"), "i-lock"], "-",
    ["image", _t("Immagine"), "i-image"], ["attach", _t("Allega file"), "i-clip"]],
};
const TB_ON = {};                                       // the state updateToolbarState() found, also for the commands inside the groups
$("#toolbar").innerHTML = TOOLS.map((t) => t === "|" ? '<span class="sep"></span>'
  : t.grp ? `<button type="button" class="tb-grp" data-grp="${t.grp}" title="${esc(t.label)}" aria-label="${esc(t.label)}" aria-haspopup="menu">${t.face.startsWith("i-") ? ic(t.face) : `<span class="tb-face">${t.face}</span>`}<span class="tb-chev" aria-hidden="true">▾</span></button>`
  : `<button type="button" data-cmd="${t[0]}" title="${t[1]}" aria-label="${t[1]}"${t[3] ? ` class="${t[3]}"` : ""}>${t[2].startsWith("i-") ? ic(t[2]) : t[2]}</button>`).join("");
/* a group's entries; on a phone the Testo menu also holds Sottolineato and Evidenzia, whose buttons are hidden there */
const groupTools = (g) => TOOL_GROUPS[g].filter((t) => t === "-" || t[5] !== "phone" || isNarrow());
/* a group's menu: the selection is kept, then the command runs as if its own button had been pressed */
function toolGroupMenu(btn) {
  const range = saveRange();
  const files = !!Store.assets, inLi = !!closestSel("li");
  openMenu(btn, groupTools(btn.dataset.grp).map((t) => t === "-" ? "-" : {
    label: (t[3] ? t[3] + "   " : "") + t[1], icon: t[2] || undefined, k: TB_ON[t[0]] ? "✓" : t[4] || "",
    disabled: ((t[0] === "image" || t[0] === "attach") && !files) || ((t[0] === "indent" || t[0] === "outdent") && !inLi),
    action: () => { restoreRange(range); runCmd(t[0], btn); },
  }));
}

function updateImageTool() {
  [["image", _t("Immagine")], ["attach", _t("Allega file")], ["sketch", _t("Scrittura a mano: pennino o dito")], ["voice", _t("Nota vocale: registra con il microfono")]].forEach(([c, l]) => {
    const b = document.querySelector(`[data-cmd="${c}"]`);
    if (b) { b.disabled = !Store.assets; b.title = Store.assets ? l : _t("Gli allegati sono disponibili quando le note sono salvate nel tuo account"); }
  });
}

function selInBody() {
  const s = getSelection();
  if (!s.rangeCount) return null;
  const r = s.getRangeAt(0);
  return edBody.contains(r.commonAncestorContainer) ? r : null;
}
function closestSel(selector) {
  const r = selInBody();
  if (!r) return null;
  let n = r.startContainer;
  if (n.nodeType === 3) n = n.parentNode;
  const el = n.closest ? n.closest(selector) : null;
  return el && edBody.contains(el) ? el : null;
}
function saveRange() { const r = selInBody(); return r ? r.cloneRange() : null; }
function restoreRange(r) {
  edBody.focus();
  const s = getSelection(); s.removeAllRanges();
  if (r) s.addRange(r);
  else { const nr = document.createRange(); nr.selectNodeContents(edBody); nr.collapse(false); s.addRange(nr); }
}
function exec(cmd, val) { document.execCommand(cmd, false, val); }
function toggleBlock(tag) {
  const b = closestSel("h1,h2,h3,blockquote,pre");
  exec("formatBlock", b && b.tagName === tag.toUpperCase() ? "p" : tag);
}

function placeCaret(el, atStart) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(!!atStart); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
const COLORS = [["c-red", _t("Rosso")], ["c-orange", _t("Arancione")], ["c-yellow", _t("Giallo")], ["c-green", _t("Verde")], ["c-teal", _t("Verde acqua")], ["c-blue", _t("Blu")], ["c-purple", _t("Viola")], ["c-pink", _t("Rosa")], ["c-brown", _t("Marrone")], ["c-gray", _t("Grigio")]];
const COLOR_RE = /^c-(red|orange|yellow|green|teal|blue|purple|pink|brown|gray)$/;
function colorMenu(btn) {
  const range = saveRange();
  const apply = (c) => {
    if (c) { lsSet("quaderno.lastcolor", c); }
    restoreRange(range);
    const old = closestSel('span[class^="c-"]');
    if (range && range.collapsed) { if (old) { if (c) old.className = c; else old.replaceWith(...old.childNodes); } else toast(_t("Seleziona prima del testo da colorare.")); scheduleSave(); return; }
    if (!range) { toast(_t("Seleziona prima del testo da colorare.")); return; }
    if (old && old.textContent === range.toString()) { if (c) old.className = c; else old.replaceWith(...old.childNodes); scheduleSave(); return; }
    // Wrap by hand: insertHTML would turn the class into an inline style.
    const r = selInBody() || range;
    const frag = r.extractContents();
    frag.querySelectorAll('span[class^="c-"]').forEach((s) => s.replaceWith(...s.childNodes));
    const node = c ? Object.assign(document.createElement("span"), { className: c }) : document.createDocumentFragment();
    node.appendChild(frag);
    const first = c ? node : node.firstChild, lastN = c ? node : node.lastChild;
    r.insertNode(node);
    edBody.querySelectorAll('span[class^="c-"]').forEach((s) => { if (!s.textContent) s.remove(); });
    if (first && lastN) { const nr = document.createRange(); nr.setStartBefore(first); nr.setEndAfter(lastN); const s = getSelection(); s.removeAllRanges(); s.addRange(nr); }
    scheduleSave();
  };
  openMenu(btn, [...COLORS.map(([c, l]) => ({ label: l, swatch: c, action: () => apply(c) })), "-", { label: _t("Colore predefinito"), icon: "i-clear", action: () => apply("") }]);
}
/* ---------- summary (table of contents) ----------
   A block listing the note's titles (H1, H2, H3), rebuilt whenever the note changes. A tap on an entry scrolls
   to that title; a tap on "Sommario" opens its menu: list style (numbers, dots or toggles), background and text colour. */
const TOC_STYLES = [["num", _t("Numeri"), "i-ol"], ["dot", _t("Punti"), "i-ul"], ["tog", _t("Interruttori"), "i-caret"]];
const TOC_COL = /^(red|orange|yellow|green|teal|blue|purple|pink|brown|gray)$/;
const tocHeads = (root) => [...root.querySelectorAll("h1,h2,h3")].filter((h) => !h.closest(".toc") && h.textContent.trim());
function tocInner(root, style) {
  const hs = tocHeads(root), head = `<p class="toc-h">${_t("Sommario")}</p>`;
  if (!hs.length) return head + `<p class="toc-empty">${_t("Scrivi dei titoli nella nota (T ▾ › Titolo o Sottotitolo): compariranno qui.")}</p>`;
  const top = { kids: [] }, stack = [{ lv: 0, node: top }];
  hs.forEach((h) => {
    const lv = +h.tagName[1];
    while (stack.length > 1 && stack[stack.length - 1].lv >= lv) stack.pop();
    const node = { text: h.textContent.trim().slice(0, 140), kids: [] };
    stack[stack.length - 1].node.kids.push(node); stack.push({ lv, node });
  });
  const tag = style === "num" ? "ol" : "ul", tog = style === "tog";
  const list = (ks) => `<${tag}>${ks.map((k) => `<li${tog && k.kids.length ? ' class="shut"' : ""}>${tog && k.kids.length ? '<span class="toc-tg"></span>' : ""}<span class="toc-t">${esc(k.text)}</span>${k.kids.length ? list(k.kids) : ""}</li>`).join("")}</${tag}>`;
  return head + list(top.kids);
}
function refreshToc(root = edBody) {
  root.querySelectorAll("div.toc").forEach((t) => {
    const html = tocInner(root, TOC_STYLES.some((s) => s[0] === t.dataset.toc) ? t.dataset.toc : "num");
    if (t._sig !== html) { t.innerHTML = html; t._sig = html; }   // unchanged titles: keep what the user opened or closed
  });
}
let tocTimer = 0;
const tocSoon = () => { clearTimeout(tocTimer); tocTimer = setTimeout(() => refreshToc(), 350); };
function insertToc() {
  const old = edBody.querySelector("div.toc");
  if (old) { old.scrollIntoView({ behavior: "smooth", block: "center" }); toast(_t("Questa nota ha già un sommario: tocca “Sommario” per cambiarne colori ed elenco.")); return; }
  exec("insertHTML", '<div class="toc" contenteditable="false" data-toc="num"></div><p><br></p>');
  refreshToc();
}
function tocMenu(t, anchor) {
  const set = (k, v) => () => { if (v) t.dataset[k] = v; else delete t.dataset[k]; t._sig = ""; refreshToc(); scheduleSave(); };
  const colors = (k, title) => () => setTimeout(() => openMenu(anchor, [{ head: title }, ...COLORS.map(([c, l]) => ({ label: l, swatch: c, k: t.dataset[k] === c.slice(2) ? "✓" : "", action: set(k, c.slice(2)) })), "-", { label: _t("Nessun colore"), icon: "i-clear", action: set(k, "") }]), 0);
  const cur = t.dataset.toc || "num";
  openMenu(anchor, [
    { head: _t("Elenca le sezioni con") }, ...TOC_STYLES.map(([v, l, i]) => ({ label: l, icon: i, k: cur === v ? "✓" : "", action: set("toc", v) })),
    "-", { label: _t("Colore di sfondo…"), icon: "i-palette", action: colors("bg", _t("Colore di sfondo")) },
    { label: _t("Colore del testo…"), icon: "i-palette", action: colors("fg", _t("Colore del testo")) },
    "-", { label: _t("Elimina il sommario"), icon: "i-trash", danger: true, action: () => { t.remove(); scheduleSave(); } },
  ]);
}
function tocClick(e, t) {
  e.preventDefault();
  const h = e.target.closest(".toc-h");
  if (h) { if (edBody.isContentEditable && !S.readOnly) tocMenu(t, h); return; }
  const li = e.target.closest("li");
  if (!li) return;
  if (e.target.closest(".toc-tg")) { li.classList.toggle("shut"); return; }
  const to = tocHeads(edBody)[[...t.querySelectorAll("li")].indexOf(li)];
  if (to) { to.scrollIntoView({ behavior: "smooth", block: "start" }); to.classList.add("toc-flash"); setTimeout(() => to.classList.remove("toc-flash"), 1200); }
}
/* ---------- flowcharts ----------
   A block of the note: <div class="fcx" data-flow='{"n":[[id,type,x,y,text]],"e":[[from,to,label]]}'> with its drawing (svg)
   inside, so previews, versions and the readable copies show it as it is. x and y are the centre of a shape.
   The drawing is always made here from the data: a pasted or imported svg is never kept. */
const FLOW_KINDS = { s: ["#2f9e5b", _t("Inizio o fine")], a: ["#4a7de0", _t("Azione")], d: ["#d9822b", _t("Decisione")], i: ["#8a63d2", _t("Dati")] };
const FLOW_MAX = 60;
function flowParse(raw) {
  let o; try { o = typeof raw === "string" ? JSON.parse(raw) : raw; } catch (e) { return null; }
  if (!o || !Array.isArray(o.n) || !Array.isArray(o.e)) return null;
  const num = (v) => Math.max(0, Math.min(6000, Math.round(+v || 0))), ids = new Set(), n = [], e = [];
  for (const x of o.n.slice(0, FLOW_MAX)) {
    if (!Array.isArray(x) || !Number.isInteger(x[0]) || x[0] < 0 || ids.has(x[0]) || !Object.prototype.hasOwnProperty.call(FLOW_KINDS, x[1])) continue;
    ids.add(x[0]); n.push([x[0], x[1], num(x[2]), num(x[3]), String(x[4] == null ? "" : x[4]).slice(0, 120)]);
  }
  for (const x of o.e.slice(0, FLOW_MAX * 3)) if (Array.isArray(x) && x[0] !== x[1] && ids.has(x[0]) && ids.has(x[1]) && !e.some((y) => y[0] === x[0] && y[1] === x[1])) e.push([x[0], x[1], String(x[2] == null ? "" : x[2]).slice(0, 40)]);
  return n.length ? { n, e } : null;
}
function flowLines(text, max) {
  const out = []; let cur = "";
  for (let w of String(text).trim().split(/\s+/)) {
    while (w.length > max) { if (cur) { out.push(cur); cur = ""; } out.push(w.slice(0, max)); w = w.slice(max); }
    if (cur && (cur + " " + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
  }
  if (cur) out.push(cur);
  return out;
}
/* a shape's box, sized on its text */
function flowBox([id, k, x, y, text]) {
  const lines = flowLines(text, k === "d" ? 13 : 18), h = lines.length * 19;
  const [w, hh] = k === "d" ? [Math.max(150, 120 + lines.length * 16), Math.max(84, h * 1.7 + 34)] : [k === "i" ? 176 : 160, Math.max(46, h + 24)];
  return { id, k, x, y, w, h: hh, lines, l: x - w / 2, r: x + w / 2, t: y - hh / 2, b: y + hh / 2 };
}
/* the way of an arrow: among a few simple routes, the first that crosses no shape and leaves from a side still free */
function flowRoute(a, b, boxes, used) {
  const right = b.x >= a.x, my = (a.b + b.t) / 2, sx = right ? a.r : a.l, ex = right ? b.l : b.r, mx = (sx + ex) / 2;
  const far = Math.max(...boxes.map((q) => q.r)) + 26, near = Math.min(...boxes.map((q) => q.l)) - 26, r0 = Math.max(a.r, b.r) + 26, l0 = Math.min(a.l, b.l) - 26;
  const loop = (x, s) => ({ s, p: [[s === "r" ? a.r : a.l, a.y], [x, a.y], [x, b.y], [s === "r" ? b.r : b.l, b.y]] });
  const ways = [
    { s: "b", p: a.x === b.x ? [[a.x, a.b], [b.x, b.t]] : [[a.x, a.b], [a.x, my], [b.x, my], [b.x, b.t]], bad: b.t < a.b + 14 },
    { s: right ? "r" : "l", p: [[sx, a.y], [b.x, a.y], [b.x, b.t]], bad: b.t < a.y + 14 || (right ? b.x < a.r + 10 : b.x > a.l - 10) },
    { s: right ? "r" : "l", p: a.y === b.y ? [[sx, a.y], [ex, b.y]] : [[sx, a.y], [mx, a.y], [mx, b.y], [ex, b.y]], bad: right ? ex < sx + 20 : ex > sx - 20 },
    loop(r0, "r"), loop(l0, "l"), loop(far, "r"), loop(near, "l"),
  ];
  const cost = (w) => {
    let c = w.bad ? 100 : 0;
    for (const q of boxes) for (let i = 1; i < w.p.length; i++) {
      const [x1, y1] = w.p[i - 1], [x2, y2] = w.p[i];
      if (Math.max(x1, x2) > q.l + 2 && Math.min(x1, x2) < q.r - 2 && Math.max(y1, y2) > q.t + 2 && Math.min(y1, y2) < q.b - 2) { c += 10; break; }
    }
    return c + (used.has(a.id + w.s) ? 6 : 0);
  };
  const best = ways.map((w, i) => [cost(w) + i * 0.5, w]).sort((x, y) => x[0] - y[0])[0][1];
  used.add(a.id + best.s);
  return best.p;
}
/* the drawing. opt (only in the editor): sel = what is selected, from = the shape an arrow starts from, view = the visible area */
function flowSvg(d, opt) {
  const boxes = d.n.map(flowBox), by = new Map(boxes.map((q) => [q.id, q])), used = new Set(), f = (v) => Math.round(v * 10) / 10;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity, wires = "", shapes = "";
  const seen = (x, y) => { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); };
  d.e.forEach(([from, to, label], i) => {
    const p = flowRoute(by.get(from), by.get(to), boxes, used), [px, py] = p[p.length - 2], [ex, ey] = p[p.length - 1], dx = Math.sign(ex - px), dy = Math.sign(ey - py);
    p.forEach(([x, y]) => seen(x, y));
    const on = opt && opt.sel === "e" + i, line = p.map(([x, y]) => f(x) + "," + f(y)).join(" "), col = on ? "var(--accent)" : "currentColor";
    let t = "";
    if (label) {
      const [ax, ay] = p[0], side = p[1][0] !== ax, left = p[1][0] < ax, w = label.length * 7.5;
      const lx = side ? ax + (left ? -8 : 8) : ax + 8, ly = side ? ay - 7 : ay + 17;
      seen(left ? lx - w : lx + w, ly - 12);
      t = `<text x="${f(lx)}" y="${f(ly)}" font-size="13" text-anchor="${side && left ? "end" : "start"}" fill="${col}" stroke="none">${esc(label)}</text>`;
    }
    wires += `<g${opt ? ` data-e="${i}"` : ""}>${opt ? `<polyline points="${line}" fill="none" stroke="transparent" stroke-width="18"/>` : ""}<polyline points="${line}" fill="none" stroke="${col}" stroke-width="${on ? 2.6 : 1.6}" stroke-linejoin="round"/><path d="M${f(ex)} ${f(ey)}L${f(ex - dx * 9 - dy * 4.5)} ${f(ey - dy * 9 - dx * 4.5)}L${f(ex - dx * 9 + dy * 4.5)} ${f(ey - dy * 9 + dx * 4.5)}Z" fill="${col}" stroke="none"/>${t}</g>`;
  });
  for (const q of boxes) {
    seen(q.l, q.t); seen(q.r, q.b);
    const c = FLOW_KINDS[q.k][0], on = opt && (opt.sel === "n" + q.id || opt.from === q.id), st = `fill="${c}" fill-opacity=".16" stroke="${on ? "var(--accent)" : c}" stroke-width="${on ? 3 : 1.8}"${opt && opt.from === q.id ? ' stroke-dasharray="6 4"' : ""}`;
    const pts = q.k === "d" ? [[q.x, q.t], [q.r, q.y], [q.x, q.b], [q.l, q.y]] : [[q.l + 16, q.t], [q.r, q.t], [q.r - 16, q.b], [q.l, q.b]];
    const shape = q.k === "s" || q.k === "a" ? `<rect x="${f(q.l)}" y="${f(q.t)}" width="${f(q.w)}" height="${f(q.h)}" rx="${q.k === "s" ? f(q.h / 2) : 8}" ${st}/>` : `<polygon points="${pts.map(([x, y]) => f(x) + "," + f(y)).join(" ")}" stroke-linejoin="round" ${st}/>`;
    shapes += `<g${opt ? ` data-n="${q.id}"` : ""}>${shape}<text font-size="14.5" text-anchor="middle" fill="currentColor" stroke="none">${q.lines.map((l, i) => `<tspan x="${f(q.x)}" y="${f(q.y + 5 + (i - (q.lines.length - 1) / 2) * 19)}">${esc(l)}</tspan>`).join("")}</text></g>`;
  }
  const v = opt && opt.view ? opt.view(x2, y2) : { x: Math.floor(x1 - 6), y: Math.floor(y1 - 6), w: Math.ceil(x2 - x1 + 12), h: Math.ceil(y2 - y1 + 12), k: 1 };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.x} ${v.y} ${v.w} ${v.h}" width="${Math.round(v.w * v.k)}" height="${Math.round(v.h * v.k)}" role="img" font-family="'Segoe UI',system-ui,sans-serif"${opt ? "" : ' style="max-width:100%;height:auto"'}><title>${_t("Diagramma di flusso")}</title>${wires}${shapes}</svg>`;
}
/* the same diagram in words, for the shared text and the search */
function flowText(d) {
  const nm = new Map(d.n.map((x) => [x[0], x[4].trim() || FLOW_KINDS[x[1]][1]])), tied = new Set(d.e.flatMap((e) => [e[0], e[1]]));
  return [_t("Diagramma di flusso") + ":", ...d.n.filter((x) => !tied.has(x[0])).map((x) => nm.get(x[0])), ...d.e.map(([a, b, l]) => nm.get(a) + (l ? " (" + l + ")" : "") + " → " + nm.get(b))].join("\n");
}
/* Mermaid code: GitHub, Obsidian and others draw it from the exported Markdown */
function flowMermaid(d) {
  const q = (s) => '"' + String(s).replace(/"/g, "#quot;") + '"', wrap = { s: ["([", "])"], a: ["[", "]"], d: ["{", "}"], i: ["[/", "/]"] };
  return "```mermaid\nflowchart TD\n" + [...d.n.map((x) => `  n${x[0]}${wrap[x[1]][0]}${q(x[4] || " ")}${wrap[x[1]][1]}`), ...d.e.map(([a, b, l]) => `  n${a} -->${l ? "|" + q(l) + "|" : ""} n${b}`)].join("\n") + "\n```";
}
function flowFill(el, force) { if (!force && el.querySelector("svg")) return; const d = flowParse(el.dataset.flow); if (d) el.innerHTML = flowSvg(d); }

const FLOW_START = () => [
  [_t("Sequenza"), { n: [[1, "s", 180, 50, _t("Inizio")], [2, "a", 180, 150, _t("Primo passo")], [3, "a", 180, 250, _t("Secondo passo")], [4, "s", 180, 350, _t("Fine")]], e: [[1, 2, ""], [2, 3, ""], [3, 4, ""]] }],
  [_t("Con una decisione"), { n: [[1, "s", 180, 50, _t("Inizio")], [2, "d", 180, 170, _t("Va bene?")], [3, "a", 180, 300, _t("Procedi")], [4, "a", 410, 300, _t("Correggi")], [5, "s", 180, 410, _t("Fine")]], e: [[1, 2, ""], [2, 3, _t("Sì")], [2, 4, _t("No")], [3, 5, ""], [4, 5, ""]] }],
  [_t("Con una ripetizione"), { n: [[1, "s", 180, 50, _t("Inizio")], [2, "a", 180, 150, _t("Fai un passo")], [3, "d", 180, 275, _t("Finito?")], [4, "s", 180, 400, _t("Fine")]], e: [[1, 2, ""], [2, 3, ""], [3, 4, _t("Sì")], [3, 2, _t("No")]] }],
];
/* the editor. el: the diagram to change, or null for a new one, put where the cursor is */
function flowEditor(el) {
  if (!ed.id || S.readOnly || !edBody.isContentEditable || document.querySelector(".fxe")) return;
  const range = el ? null : saveRange(), noteId = ed.id, was = el ? el.getAttribute("data-flow") : "";
  const NEW = () => ({ n: [[1, "s", 180, 50, _t("Inizio")]], e: [] });
  let d = (el && flowParse(was)) || NEW(), sel = el ? "" : "n1", from = null, drag = null, sure = false;
  const past = [], first = JSON.stringify(d), root = document.createElement("div");
  root.className = "modal fxe";
  const face = { s: '<rect x="2" y="6" width="20" height="12" rx="6"/>', a: '<rect x="2" y="5" width="20" height="14" rx="2"/>', d: '<path d="M12 3l10 9-10 9L2 12z"/>', i: '<path d="M7 5h15l-5 14H2z"/>' };
  root.innerHTML = `<form role="dialog" aria-modal="true" aria-labelledby="fxeT"><h2 id="fxeT">${_t("Diagramma di flusso")}</h2>
    <div class="fxe-bar">${Object.keys(FLOW_KINDS).map((k) => `<button class="btn" type="button" data-add="${k}"><svg class="ic" viewBox="0 0 24 24" style="color:${FLOW_KINDS[k][0]}" aria-hidden="true">${face[k]}</svg>${FLOW_KINDS[k][1]}</button>`).join("")}<span class="sep"></span><button class="btn" type="button" data-x="link">${ic("i-flow-arrow")}${_t("Freccia")}</button><button class="btn" type="button" data-x="undo">${ic("i-undo")}${_t("Annulla modifica")}</button><button class="btn" type="button" data-x="tpl" aria-haspopup="menu">${ic("i-tpl")}${_t("Schemi pronti")}</button></div>
    <div class="fxe-area" tabindex="0" aria-label="${_t("Diagramma di flusso")}"></div>
    <div class="fxe-edit"><input type="text" maxlength="120" autocomplete="off"><button class="btn danger" type="button" data-x="del">${ic("i-trash")}${_t("Elimina")}</button></div>
    <p class="hv-note"></p>
    <div class="row">${el ? `<button class="btn danger" type="button" data-x="drop">${_t("Togli dalla nota")}</button><span class="sp"></span>` : ""}<button class="btn" type="button" data-x="close">${_t("Chiudi")}</button><button class="btn primary" type="submit">${el ? _t("Salva") : _t("Inserisci")}</button></div></form>`;
  const q = (s) => root.querySelector(s), area = q(".fxe-area"), inp = q(".fxe-edit input"), hint = q(".hv-note");
  const node = (id) => d.n.find((x) => x[0] === id), selN = () => sel[0] === "n" ? node(+sel.slice(1)) : null, selE = () => sel[0] === "e" ? d.e[+sel.slice(1)] : null;
  const k = isNarrow() ? 0.82 : 1;
  const view = (x2, y2) => ({ x: -40, y: -10, w: Math.max((area.offsetWidth - 22) / k, x2 + 160), h: Math.max((area.offsetHeight - 22) / k, y2 + 120), k });
  const draw = () => { area.innerHTML = flowSvg(d, { sel, from, view }); };
  const keep = () => { const s = JSON.stringify(d); if (past[past.length - 1] !== s) past.push(s); if (past.length > 60) past.shift(); };
  const paint = () => {
    draw();
    const n = selN(), e = selE();
    q(".fxe-edit").classList.toggle("off", !n && !e); inp.disabled = !n && !e; q('[data-x="del"]').disabled = !n && !e;
    inp.value = n ? n[4] : e ? e[2] : ""; inp.placeholder = n ? _t("Testo della forma") : e ? _t("Testo sulla freccia, per esempio Sì o No") : _t("Tocca una forma o una freccia per scrivere"); inp.setAttribute("aria-label", inp.placeholder);
    q('[data-x="undo"]').disabled = !past.length;
    q('[data-x="link"]').classList.toggle("primary", from !== null);
    hint.textContent = from !== null ? _t("Ora tocca la forma a cui deve arrivare la freccia.") : n ? _t("Scegli una forma qui sopra: si aggiunge già collegata a quella selezionata. Trascina una forma per spostarla.") : _t("Tocca una forma per selezionarla, trascinala per spostarla. Con Freccia colleghi due forme.");
    sure = false; q('[data-x="close"]').textContent = _t("Chiudi");
  };
  const focusText = () => { if (!matchMedia("(pointer: coarse)").matches) { inp.focus(); inp.select(); } };
  const reveal = () => { const n = selN(), g = n && area.querySelector(`[data-n="${n[0]}"]`); if (g) g.scrollIntoView({ block: "nearest", inline: "nearest" }); };
  const add = (kind) => {
    if (d.n.length >= FLOW_MAX) { toast(_t("Il diagramma ha già il numero massimo di forme: ") + FLOW_MAX); return; }
    keep();
    const a = selN(), id = Math.max(0, ...d.n.map((x) => x[0])) + 1, outs = a ? d.e.filter((e) => e[0] === a[0]).length : 0;
    const x = [id, kind, 180, 50, kind === "s" ? (d.n.length ? _t("Fine") : _t("Inizio")) : FLOW_KINDS[kind][1]], boxes = d.n.map(flowBox);
    if (a) { const A = flowBox(a); x[2] = a[2] + (a[1] === "d" && outs ? 220 : 0); x[3] = Math.round((A.b + 46 + flowBox(x).h / 2) / 10) * 10; }
    else if (d.n.length) x[3] = Math.round((Math.max(...boxes.map((b) => b.b)) + 46 + flowBox(x).h / 2) / 10) * 10;
    for (let i = 0; i < 40; i++) { const b = flowBox(x); if (!boxes.some((o) => b.l < o.r + 12 && b.r > o.l - 12 && b.t < o.b + 12 && b.b > o.t - 12)) break; x[2] += 220; }
    d.n.push(x);
    if (a) d.e.push([a[0], id, a[1] === "d" ? (outs === 0 ? _t("Sì") : outs === 1 ? _t("No") : "") : ""]);
    sel = "n" + id; from = null; paint(); reveal(); focusText();
  };
  const remove = () => {
    const n = selN(), e = selE();
    if (!n && !e) return;
    keep();
    if (n) { d.n = d.n.filter((x) => x !== n); d.e = d.e.filter((x) => x[0] !== n[0] && x[1] !== n[0]); } else d.e = d.e.filter((x) => x !== e);
    sel = ""; from = null; paint(); area.focus();
  };
  const undo = () => { if (past.length) { d = JSON.parse(past.pop()); sel = ""; from = null; paint(); } };
  const done = () => { root.remove(); };
  const close = () => { if (JSON.stringify(d) !== first && !sure) { sure = true; q('[data-x="close"]').textContent = _t("Esci senza salvare"); hint.textContent = _t("Hai modifiche non salvate: premi di nuovo per scartarle."); return; } done(); };
  /* the note may have been drawn again meanwhile (a sync): the block is then found by its data */
  const target = () => (el && el.isConnected ? el : el ? [...edBody.querySelectorAll("div.fcx")].find((x) => x.getAttribute("data-flow") === was) : null);
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.add) { add(b.dataset.add); return; }
    const x = b.dataset.x;
    if (x === "undo") undo();
    else if (x === "del") remove();
    else if (x === "close") close();
    else if (x === "link") {
      if (from !== null) from = null;
      else if (selN()) from = selN()[0];
      else { toast(_t("Tocca prima la forma da cui parte la freccia.")); return; }
      paint();
    } else if (x === "tpl") openMenu(b, FLOW_START().map(([l, v]) => ({ label: l, icon: "i-flow", action: () => { keep(); d = flowParse(v); sel = ""; from = null; paint(); } })));
    else if (x === "drop") { const t = target(); if (t && ed.id === noteId) { t.remove(); scheduleSave(); toast(_t("Diagramma tolto. Lo ritrovi nella cronologia della nota.")); Hist.keep(noteId, S.items.get(noteId)); } done(); }
  });
  area.addEventListener("pointerdown", (e) => {
    const g = e.target.closest("[data-n]"), w = e.target.closest("[data-e]");
    if (e.button) return;
    if (g) {
      const id = +g.dataset.n;
      if (from !== null) {
        e.preventDefault();
        if (from !== id && !d.e.some((x) => x[0] === from && x[1] === id)) { keep(); const o = d.e.filter((x) => x[0] === from).length; d.e.push([from, id, node(from)[1] === "d" ? (o === 0 ? _t("Sì") : o === 1 ? _t("No") : "") : ""]); sel = "e" + (d.e.length - 1); }
        from = null; paint(); return;
      }
      e.preventDefault();
      sel = "n" + id; paint(); area.focus({ preventScroll: true });
      const m = area.querySelector("svg").getScreenCTM(), n = node(id);
      drag = { id: e.pointerId, n, m, dx: n[2] - (e.clientX - m.e) / m.a, dy: n[3] - (e.clientY - m.f) / m.d, x: e.clientX, y: e.clientY, on: false };
      area.setPointerCapture(e.pointerId);
    } else if (w) { sel = "e" + w.dataset.e; from = null; paint(); }
    else if (sel || from !== null) { sel = ""; from = null; paint(); }
  });
  area.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; drag.on = true; keep(); }
    const b = flowBox(drag.n), snap = (v, lo) => Math.max(Math.ceil(lo / 10) * 10, Math.min(5000, Math.round(v / 10) * 10));
    drag.n[2] = snap((e.clientX - drag.m.e) / drag.m.a + drag.dx, b.w / 2); drag.n[3] = snap((e.clientY - drag.m.f) / drag.m.d + drag.dy, b.h / 2);
    draw();
  });
  const drop = () => { if (drag) { drag = null; paint(); } };
  area.addEventListener("pointerup", drop); area.addEventListener("pointercancel", drop);
  /* a finger that starts on a shape moves it; elsewhere it scrolls the area */
  area.addEventListener("touchstart", (e) => { if (e.target.closest("[data-n]")) e.preventDefault(); }, { passive: false });
  area.addEventListener("dblclick", () => { if (sel) { inp.focus(); inp.select(); } });
  let typing = false;
  inp.addEventListener("focus", () => { typing = false; });
  inp.addEventListener("input", () => { const n = selN(), e = selE(); if (!n && !e) return; if (!typing) { keep(); typing = true; q('[data-x="undo"]').disabled = false; } if (n) n[4] = inp.value; else e[2] = inp.value.slice(0, 40); draw(); });
  root.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); if (from !== null) { from = null; paint(); } else close(); }
    else if (e.key === "Enter" && e.target === inp) { e.preventDefault(); area.focus(); }
    else if (e.target === inp) return;
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  });
  q("form").onsubmit = (e) => {
    e.preventDefault();
    const v = flowParse(d);
    if (!v) { toast(_t("Il diagramma è vuoto: aggiungi almeno una forma.")); return; }
    if (ed.id !== noteId || S.readOnly) { toast(_t("La nota è cambiata: riapri quella giusta e riprova.")); return; }
    const raw = JSON.stringify(v), t = target();
    done();
    if (t) { t.setAttribute("data-flow", raw); flowFill(t, true); }
    else {
      restoreRange(range && range.startContainer.isConnected ? range : null);
      exec("insertHTML", `<div class="fcx" contenteditable="false" data-flow="${esc(raw)}"></div><p><br></p>`);
      edBody.querySelectorAll("div.fcx").forEach((x) => flowFill(x));
    }
    scheduleSave();
  };
  document.body.appendChild(root);
  paint();
  if (el) area.focus(); else focusText();
}
/* table: the size is chosen before inserting */
async function tablePicker() {
  const range = saveRange();
  const nums = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => ({ value: String(a + i), label: String(a + i) }));
  const r = await dialog({ title: _t("Inserisci una tabella"), text: _t("La prima riga è l'intestazione. Righe e colonne si aggiungono anche dopo: tocca la tabella e poi il tasto Tabella."),
    fields: [{ name: "cols", label: _t("Colonne"), type: "select", value: "3", options: nums(1, 8) }, { name: "rows", label: _t("Righe"), type: "select", value: "3", options: nums(1, 20) }], ok: _t("Inserisci") });
  restoreRange(range);
  if (!r) return;
  insertTable(+r.values.rows, +r.values.cols); scheduleSave();
}
function insertTable(rows = 3, cols = 3) {
  const row = (tag) => `<tr>${`<${tag}><br></${tag}>`.repeat(cols)}</tr>`;
  exec("insertHTML", `<table><tbody>${row("th")}${row("td").repeat(Math.max(0, rows - 1))}</tbody></table><p><br></p>`);
}
function tableOp(op) {
  const cell = closestSel("td,th");
  if (!cell) return;
  const row = cell.parentElement, table = cell.closest("table"), idx = [...row.children].indexOf(cell);
  if (op === "row-below") { const nr = document.createElement("tr"); [...row.children].forEach(() => { const td = document.createElement("td"); td.innerHTML = "<br>"; nr.appendChild(td); }); row.after(nr); placeCaret(nr.children[0], true); }
  if (op === "col-right") table.querySelectorAll("tr").forEach((tr) => { const ref = tr.children[idx]; const c = document.createElement(ref && ref.tagName === "TH" ? "th" : "td"); c.innerHTML = "<br>"; if (ref) ref.after(c); else tr.appendChild(c); });
  if (op === "del-row") { if (table.querySelectorAll("tr").length <= 1) table.remove(); else row.remove(); }
  if (op === "del-col") { if (row.children.length <= 1) table.remove(); else table.querySelectorAll("tr").forEach((tr) => { if (tr.children[idx]) tr.children[idx].remove(); }); }
  if (op === "del-table") table.remove();
  scheduleSave();
}
function tableMenu(btn) {
  const range = saveRange();
  const run = (op) => () => { restoreRange(range); tableOp(op); };
  openMenu(btn, [
    { label: _t("Aggiungi riga sotto"), icon: "i-plus", k: _t("Tab nell'ultima cella"), action: run("row-below") },
    { label: _t("Aggiungi colonna a destra"), icon: "i-plus", action: run("col-right") },
    "-",
    { label: _t("Elimina riga"), icon: "i-trash", action: run("del-row") },
    { label: _t("Elimina colonna"), icon: "i-trash", action: run("del-col") },
    { label: _t("Elimina tabella"), icon: "i-trash", danger: true, action: run("del-table") },
  ]);
}
/* cell borders to stand out: data-bd on the cell holds the marked sides (t, r, b, l). They are drawn by the style sheet.
   Neighbouring cells share a line, so taking a side away also takes the facing side of the cell next to it. */
const BD_RE = /^(?=.)t?r?b?l?$/;
const BD_OPS = [["box", _t("Quadrato attorno")], ["cross", _t("Crociato (linee interne)")], ["l", _t("Bordo sinistro")], ["r", _t("Bordo destro")], ["t", _t("Bordo sopra")], ["b", _t("Bordo sotto")], ["tb", _t("Sopra e sotto")]];
const BD_SCOPES = [["cell", _t("Questa cella")], ["row", _t("Tutta la riga")], ["col", _t("Tutta la colonna")], ["table", _t("Tutta la tabella")]];
let bdScope = "cell";
const bdHas = (c, s) => (c.dataset.bd || "").includes(s);
function bdPut(c, s, on) {
  const set = new Set(c.dataset.bd || ""); if (on) set.add(s); else set.delete(s);
  const v = [..."trbl"].filter((x) => set.has(x)).join("");
  if (v) c.dataset.bd = v; else c.removeAttribute("data-bd");
}
/* the cells to work on, as a rectangle: the selected ones when more than one, otherwise those of the chosen scope */
function bdArea(range) {
  const cellOf = (n) => { const c = (n.nodeType === 3 ? n.parentNode : n).closest("td,th"); return c && edBody.contains(c) ? c : null; };
  const a = range && cellOf(range.startContainer);
  if (!a) return null;
  const table = a.closest("table"), rows = [...table.rows], at = (c) => [rows.indexOf(c.parentElement), c.cellIndex];
  const [r, k] = at(a), last = rows.length - 1, wide = Math.max(...rows.map((x) => x.cells.length)) - 1;
  let z = range.collapsed ? null : cellOf(range.endContainer);
  if (z && z.closest("table") !== table) z = null;
  // a triple click ends at the start of the next cell without taking anything of it
  const own = a.textContent.trim();
  if (z && z !== a && !(own && range.toString().trim() === own)) { const [r2, k2] = at(z); return { rows, many: true, r1: Math.min(r, r2), r2: Math.max(r, r2), c1: Math.min(k, k2), c2: Math.max(k, k2) }; }
  const all = { r1: 0, r2: last, c1: 0, c2: wide }, cur = { r1: r, r2: r, c1: k, c2: k };
  return { rows, many: false, ...cur, ...(bdScope === "table" ? all : bdScope === "row" ? { c1: 0, c2: wide } : bdScope === "col" ? { r1: 0, r2: last } : {}) };
}
/* the lines an option stands for, as [row, column, side] */
function bdLines(a, op) {
  const out = [];
  for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) {
    if (!a.rows[r].cells[c]) continue;
    const edge = { t: r === a.r1, b: r === a.r2, l: c === a.c1, r: c === a.c2 };
    if (op === "cross") { if (!edge.b) out.push([r, c, "b"]); if (!edge.r) out.push([r, c, "r"]); }
    else for (const s of op === "box" ? "trbl" : op === "all" ? "trbl" : op) if (op === "all" || edge[s]) out.push([r, c, s]);
  }
  return out;
}
const bdFacing = (a, [r, c, s]) => { const row = a.rows[r + (s === "b" ? 1 : s === "t" ? -1 : 0)], cell = row && row.cells[c + (s === "r" ? 1 : s === "l" ? -1 : 0)]; return cell ? [cell, { t: "b", b: "t", l: "r", r: "l" }[s]] : null; };
const bdOn = (a, op) => { const ls = bdLines(a, op); return ls.length > 0 && ls.every((l) => { const f = bdFacing(a, l); return bdHas(a.rows[l[0]].cells[l[1]], l[2]) || !!(f && bdHas(...f)); }); };
function bdApply(range, op) {
  const a = bdArea(range);
  if (!a) return;
  const on = op !== "all" && !bdOn(a, op);
  bdLines(a, op).forEach((l) => { bdPut(a.rows[l[0]].cells[l[1]], l[2], on); const f = on ? null : bdFacing(a, l); if (f) bdPut(f[0], f[1], false); });
  scheduleSave();
}
function borderMenu(btn) {
  const range = saveRange(), a = bdArea(range);
  if (!a) { toast(_t("Metti il cursore in una cella della tabella, poi tocca Bordi.")); return; }
  const n = (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1);
  openMenu(btn, [
    { head: a.many ? _t("Celle selezionate: ") + n : _t("Applica a") },
    ...(a.many ? [] : BD_SCOPES.map(([v, l]) => ({ label: l, k: v === bdScope ? "✓" : "", action: () => { bdScope = v; restoreRange(range); borderMenu(btn); } }))),
    { head: _t("Bordi da rimarcare") },
    ...BD_OPS.map(([op, l]) => ({ label: l, icon: "i-bd-" + op, disabled: op === "cross" && n < 2, k: op === "cross" && n < 2 ? _t("più celle") : bdOn(a, op) ? "✓" : "", action: () => { restoreRange(range); bdApply(range, op); } })),
    "-",
    { label: _t("Annulla i bordi rimarcati"), icon: "i-clear", action: () => { restoreRange(range); bdApply(range, "all"); } },
  ]);
}
async function addNoteLink() {
  const range = saveRange();
  const opts = liveNotes().filter((n) => n.id !== ed.id).sort(byUpdated).slice(0, 400).map((n) => ({ value: n.id, label: (n.title || _t("Senza titolo")).slice(0, 70) + (containerName(n) ? " — " + containerName(n).slice(0, 30) : "") }));
  if (!opts.length) { toast(_t("Non ci sono altre note da collegare.")); return; }
  const r = await dialog({ title: _t("Collega un'altra nota"), text: _t("Il collegamento apre la nota scelta. Nella nota collegata comparirà “Collegata da”."), fields: [{ name: "id", label: _t("Nota"), type: "select", value: opts[0].value, options: opts }], ok: _t("Collega") });
  restoreRange(range);
  if (!r) return;
  const target = S.items.get(r.values.id);
  if (!target) return;
  const href = "#nota-" + r.values.id;
  if (range && !range.collapsed) {
    exec("createLink", href);
    edBody.querySelectorAll(`a[href="${href}"]`).forEach((a) => { a.setAttribute("data-note", r.values.id); a.removeAttribute("target"); a.removeAttribute("rel"); });
  } else exec("insertHTML", `<a href="${href}" data-note="${esc(r.values.id)}">${esc(target.title || _t("Senza titolo"))}</a>&nbsp;`);
  scheduleSave();
}

/* ---------- Wallet: passwords kept in notes, encrypted ----------
   A password in a note is <span class="secret" data-enc="…">••••••••</span>: AES-GCM with a key derived (PBKDF2-SHA256)
   from the Wallet passphrase. Only the encrypted text is saved, so OneDrive, backups, exports and readable copies
   never contain the password. prefs.wallet = { s: salt, c: a known text encrypted with the key, to check the passphrase }.
   The key stays in memory only: it is forgotten after 10 minutes, when the PIN locks Quaderno and on reload. */
const WALLET_ITER = 310000, WALLET_CHECK = "quaderno-wallet", WALLET_IDLE = 10 * 60000, SECRET_DOTS = "••••••••";
const u8b64 = (u8) => { let s = ""; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const b64u8 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const WALLET = {
  key: null, timer: 0,
  get set() { const w = P().wallet; return !!(w && w.s && w.c); },
  get open() { return !!this.key; },
  forget() { this.key = null; clearTimeout(this.timer); },
  touch() { clearTimeout(this.timer); this.timer = setTimeout(() => this.forget(), WALLET_IDLE); },
  async derive(pass, salt) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: WALLET_ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  },
  async enc(key, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return u8b64(out);
  },
  async dec(key, b64) {
    const u8 = b64u8(b64);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u8.subarray(0, 12) }, key, u8.subarray(12)));
  },
  /* A new passphrase: returns { key, rec } or null. */
  async ask(title, text) {
    const r = await dialog({ title, text, fields: [{ name: "a", label: _t("Parola chiave (almeno 8 caratteri)"), type: "password" }, { name: "b", label: _t("Scrivila di nuovo"), type: "password" }], ok: _t("Salva") });
    if (!r) return null;
    const a = String(r.values.a || ""), b = String(r.values.b || "");
    if (a.length < 8) { toast(_t("La parola chiave deve avere almeno 8 caratteri.")); return null; }
    if (a !== b) { toast(_t("Le due parole chiave non sono uguali: riprova.")); return null; }
    toast(_t("Preparo il Wallet…"));
    const salt = crypto.getRandomValues(new Uint8Array(16)), key = await this.derive(a, salt);
    return { key, rec: { s: u8b64(salt), c: await this.enc(key, WALLET_CHECK) } };
  },
  /* The key, asking the passphrase if needed (and creating the Wallet the first time). */
  async unlock() {
    if (this.key) { this.touch(); return this.key; }
    if (S.readOnly && !this.set) return null;
    if (!this.set) {
      const nw = await this.ask(_t("Crea il Wallet"), _t("Scegli la parola chiave del Wallet: serve a cifrare le password e te la chiederò per vederle.\n\nNon si può recuperare: se la dimentichi, le password salvate non si leggono più. Usane una diversa dal PIN e dalla password di Microsoft."));
      if (!nw) return null;
      setPrefs({ wallet: nw.rec });
      this.key = nw.key; this.touch();
      toast(_t("Wallet creato"));
      return this.key;
    }
    const r = await dialog({ title: _t("Apri il Wallet"), text: _t("Scrivi la parola chiave del Wallet."), fields: [{ name: "p", label: _t("Parola chiave"), type: "password" }], ok: _t("Apri") });
    if (!r) return null;
    const w = P().wallet;
    try {
      const key = await this.derive(String(r.values.p || ""), b64u8(w.s));
      if ((await this.dec(key, w.c)) !== WALLET_CHECK) throw new Error("check");
      this.key = key; this.touch();
      return key;
    } catch (e) { toast(_t("Parola chiave sbagliata.")); return null; }
  },
};
/* ---------- password generator ----------
   Two algorithms, with the options and limits of KeePassDX (own code): "chars" draws random characters from the chosen
   groups, "words" draws random words from the EFF large word list (parole-eff.js, loaded on first use).
   Randomness is crypto.getRandomValues without modulo bias. Only the options are kept (localStorage), never a password. */
const PG_EXT = Array.from({ length: 95 }, (_, i) => String.fromCharCode(0xA1 + i)).filter((c) => c !== "\u00AD").join("");
const PG_SETS = [
  ["upper", _t("Maiuscole"), "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "A-Z"], ["lower", _t("Minuscole"), "abcdefghijklmnopqrstuvwxyz", "a-z"], ["digits", _t("Numeri"), "0123456789", "0-9"],
  ["minus", _t("Meno"), "-", "-"], ["under", _t("Trattino basso"), "_", "_"], ["space", _t("Spazio"), " ", "␣"],
  ["special", _t("Speciali"), "&/,^@.#:%\\='$!?*`;+\"|~", "&@#%!?"], ["brackets", _t("Parentesi"), "[]{}()<>", "[]{}"], ["ext", _t("ASCII esteso"), PG_EXT, "é ñ £"],
];
const PG_AMBIGUOUS = "iI|lLoO01", PG_DEF = { mode: "chars", len: 16, on: ["upper", "lower", "digits", "special"], add: "", skip: "", each: true, clear: true, words: 8, sep: "-", cas: "lower" };
function randInt(n) {
  const max = Math.floor(2 ** 32 / n) * n, a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= max);
  return a[0] % n;
}
function pgOptions() {
  let o = {};
  try { o = JSON.parse(lsGet("quaderno.pwgen") || "{}") || {}; } catch (e) { o = {}; }
  const r = { ...PG_DEF, ...o }, num = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v))) : d);
  r.len = num(r.len, 1, 64, 16); r.words = num(r.words, 1, 20, 8);
  if (!Array.isArray(r.on)) r.on = PG_DEF.on;
  r.add = String(r.add || ""); r.skip = String(r.skip || ""); r.sep = String(r.sep ?? "-").slice(0, 10);
  return r;
}
/* → { text, bits } or { error } */
function pgChars(o) {
  const no = new Set([...o.skip, ...(o.clear ? PG_AMBIGUOUS : "")]);
  const groups = [...PG_SETS.filter((g) => o.on.includes(g[0])).map((g) => g[2]), o.add].map((s) => [...new Set(s)].filter((c) => !no.has(c))).filter((g) => g.length);
  const all = [...new Set(groups.flat())];
  if (!all.length) return { error: _t("Scegli almeno un tipo di caratteri.") };
  const out = [];
  // One from each group first (in random order, so a very short password does not always favour the first ones).
  if (o.each) { const left = [...groups]; while (left.length && out.length < o.len) { const g = left.splice(randInt(left.length), 1)[0]; if (!out.some((c) => g.includes(c))) out.push(g[randInt(g.length)]); } }
  while (out.length < o.len) out.push(all[randInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = randInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return { text: out.join(""), bits: o.len * Math.log2(all.length) };
}
let pgWordsLoading = null;
function pgLoadWords() {
  if (window.EFF_WORDS) return Promise.resolve(window.EFF_WORDS);
  return (pgWordsLoading = pgWordsLoading || new Promise((res, rej) => {
    const app = document.querySelector('script[src*="app.js"]'), s = document.createElement("script");
    s.src = "parole-eff.js" + ((app && (app.getAttribute("src").match(/\?.*$/) || [""])[0]) || "");
    s.onload = () => (window.EFF_WORDS && window.EFF_WORDS.length === 7776 ? res(window.EFF_WORDS) : rej(new Error("words")));
    s.onerror = () => rej(new Error("words"));
    document.head.appendChild(s);
  }).catch((e) => { pgWordsLoading = null; throw e; }));
}
async function pgWords(o) {
  let list;
  try { list = await pgLoadWords(); } catch (e) { return { error: _t("Non riesco a caricare l'elenco delle parole. Controlla la connessione e riprova.") }; }
  const cas = (w) => (o.cas === "upper" ? w.toUpperCase() : o.cas === "title" ? w[0].toUpperCase() + w.slice(1) : w);
  return { text: Array.from({ length: o.words }, () => cas(list[randInt(list.length)])).join(o.sep), bits: o.words * Math.log2(list.length) };
}
const pgStrength = (bits) => (bits < 20 ? [0, _t("Rischiosa")] : bits < 40 ? [1, _t("Molto debole")] : bits < 66 ? [2, _t("Discreta")] : bits < 100 ? [3, _t("Robusta")] : [4, _t("Molto robusta")]);
const pgPaint = (t) => [...t].map((c) => { const k = /[0-9]/.test(c) ? "n" : /[A-Za-z]/.test(c) ? "" : "s", h = c === " " ? "␣" : esc(c); return k ? `<i class="${k}">${h}</i>` : h; }).join("");
/* The window. pick: opened to fill a password field, resolves with the chosen password (or null). */
function passwordGenerator({ pick = false } = {}) {
  return new Promise((resolve) => {
    closeMenu();
    let o = pgOptions(), cur = "", turn = 0;
    const root = document.createElement("div");
    root.className = "modal pwgen";
    root.innerHTML = `<form role="dialog" aria-modal="true" aria-labelledby="pgTitle">
      <h2 id="pgTitle">${_t("Generatore di password")}</h2>
      <div class="seg pwg-mode"><button type="button" data-mode="chars">${_t("Caratteri casuali")}</button><button type="button" data-mode="words">${_t("Parole casuali")}</button></div>
      <div class="pwg-out"><output id="pgOut" aria-live="polite"></output>
        <button type="button" class="btn" data-pg="new" title="${_t("Genera un'altra")}" aria-label="${_t("Genera un'altra")}">${ic("i-refresh")}</button>
        <button type="button" class="btn" data-pg="copy" title="${_t("Copia")}" aria-label="${_t("Copia")}">${ic("i-copy")}</button></div>
      <div class="pwg-str"><span class="pwg-bar"><b></b></span><span id="pgInfo"></span></div>
      <div class="pwg-pane" data-pane="chars">
        <label class="fld">${_t("Lunghezza")}<span class="pwg-num"><input type="range" min="1" max="64" data-o="len"><input type="number" min="1" max="64" data-o="len" aria-label="${_t("Lunghezza")}"></span></label>
        <div class="pwg-sets">${PG_SETS.map((g) => `<label class="chk-l"><input type="checkbox" data-set="${g[0]}"><span>${esc(g[1])} <small>${esc(g[3])}</small></span></label>`).join("")}</div>
        <label class="chk-l"><input type="checkbox" data-o="each">${_t("Almeno un carattere di ciascun tipo")}</label>
        <label class="chk-l"><input type="checkbox" data-o="clear"><span>${_t("Escludi i caratteri che si confondono")} <small>${esc(PG_AMBIGUOUS)}</small></span></label>
        <div class="pwg-two"><label class="fld">${_t("Aggiungi questi caratteri")}<input type="text" maxlength="60" data-o="add" autocomplete="off" spellcheck="false"></label>
        <label class="fld">${_t("Non usare questi caratteri")}<input type="text" maxlength="60" data-o="skip" autocomplete="off" spellcheck="false"></label></div>
      </div>
      <div class="pwg-pane" data-pane="words">
        <label class="fld">${_t("Numero di parole")}<span class="pwg-num"><input type="range" min="1" max="20" data-o="words"><input type="number" min="1" max="20" data-o="words" aria-label="${_t("Numero di parole")}"></span></label>
        <div class="pwg-two"><label class="fld">${_t("Separatore")}<input type="text" maxlength="10" data-o="sep" autocomplete="off" spellcheck="false"></label>
        <label class="fld">${_t("Lettere")}<select data-o="cas"><option value="lower">${_t("minuscole")}</option><option value="upper">${_t("MAIUSCOLE")}</option><option value="title">${_t("Iniziali Maiuscole")}</option></select></label></div>
        <p>${_t("Le parole sono in inglese: vengono dalla lista EFF di 7776 parole, la stessa di KeePassDX.")}</p>
      </div>
      <div class="row"><button class="btn" type="button" data-pg="close">${pick ? _t("Annulla") : _t("Chiudi")}</button><button class="btn primary" type="submit">${pick ? _t("Usa questa password") : _t("Copia la password")}</button></div></form>`;
    const q = (s) => root.querySelector(s), qa = (s) => [...root.querySelectorAll(s)];
    const back = document.activeElement;
    const done = (v) => { root.remove(); if (back && back.isConnected && !pick) back.focus(); resolve(v); };
    const show = () => {
      qa("[data-mode]").forEach((b) => { b.classList.toggle("on", b.dataset.mode === o.mode); b.setAttribute("aria-pressed", b.dataset.mode === o.mode); });
      qa("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== o.mode; });
      qa("[data-set]").forEach((c) => { c.checked = o.on.includes(c.dataset.set); });
      qa("[data-o]").forEach((i) => { if (i === document.activeElement && i.type !== "range") return; if (i.type === "checkbox") i.checked = !!o[i.dataset.o]; else i.value = o[i.dataset.o]; });
    };
    const make = async () => {
      const t = ++turn, r = o.mode === "words" ? await pgWords(o) : pgChars(o);
      if (t !== turn) return;
      cur = r.text || "";
      const [lv, name] = cur ? pgStrength(r.bits) : [0, ""];
      q("#pgOut").innerHTML = cur ? pgPaint(cur) : `<em>${esc(r.error)}</em>`;
      q("#pgInfo").textContent = cur ? `${name} · ${_t("circa")} ${Math.floor(r.bits)} bit · ${cur.length} ${cur.length === 1 ? _t("carattere") : _t("caratteri")}` : "";
      const bar = q(".pwg-bar b"); bar.style.width = (cur ? Math.min(100, Math.max(4, r.bits / 1.28)) : 0) + "%"; bar.dataset.lv = lv;
      qa('[data-pg="copy"],[type="submit"]').forEach((b) => { b.disabled = !cur; });
    };
    const change = () => { lsSet("quaderno.pwgen", JSON.stringify(o)); show(); make(); };
    const copy = async () => { if (cur) toast((await copyToClipboard(cur)) ? _t("Password copiata") : _t("Non riesco a copiare qui.")); };
    root.addEventListener("input", (e) => {
      const i = e.target;
      if (i.dataset.set) o.on = PG_SETS.map((g) => g[0]).filter((k) => (k === i.dataset.set ? i.checked : o.on.includes(k)));
      else if (i.dataset.o) {
        const k = i.dataset.o;
        if (i.type === "checkbox") o[k] = i.checked;
        else if (i.type === "range" || i.type === "number") { const v = Math.round(+i.value); if (!i.value || !(v >= +i.min && v <= +i.max)) return; o[k] = v; }
        else o[k] = i.value;
      } else return;
      change();
    });
    root.addEventListener("focusout", (e) => { if (e.target.type === "number") e.target.value = o[e.target.dataset.o]; });
    root.addEventListener("click", (e) => {
      if (e.target === root) { done(null); return; }
      const m = e.target.closest("[data-mode]"), b = e.target.closest("[data-pg]");
      if (m) { o.mode = m.dataset.mode; change(); }
      else if (b) { if (b.dataset.pg === "new") make(); else if (b.dataset.pg === "copy") copy(); else done(null); }
    });
    root.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    root.querySelector("form").onsubmit = (e) => { e.preventDefault(); if (!cur) return; if (pick) done(cur); else copy(); };
    document.body.appendChild(root);
    show(); make();
    q('[data-pg="new"]').focus();
  });
}
/* field: the heading of the cell when it is not a password (CVV, PIN, card number…). */
const otherSecret = (field) => (field && SECRET_FIELD.test(field) && !PASS_FIELD.test(field) ? field : "");
async function askSecret(title, value = "", field = "") {
  for (;;) {
    const r = await dialog({ title, text: field ? _t("Viene cifrato con la parola chiave del Wallet.") : _t("La password viene cifrata con la parola chiave del Wallet."), fields: [{ name: "p", label: field || _t("Password"), value }], ok: _t("Salva"), extra: field ? [] : [{ label: _t("Genera una password sicura"), value: "gen" }] });
    if (!r) return null;
    if (r.action === "gen") { value = (await passwordGenerator({ pick: true })) || String(r.values.p || ""); continue; }
    const p = String(r.values.p || "");
    if (!p) { toast(field ? _t("La casella è vuota: non ho salvato niente.") : _t("Scrivi la password.")); return null; }
    if (p.length > 500) { toast(field ? _t("Il testo è troppo lungo: al massimo 500 caratteri.") : _t("La password è troppo lunga.")); return null; }
    return p;
  }
}
const SECRET_RE = /^[A-Za-z0-9+/=]{24,1400}$/;
function secretEl(enc) {
  const s = document.createElement("span");
  s.className = "secret"; s.dataset.enc = enc; s.contentEditable = "false"; s.textContent = SECRET_DOTS;
  return s;
}
async function insertSecret(name = "") {
  const field = otherSecret(name);
  const range = saveRange();
  const key = await WALLET.unlock();
  if (!key) return;
  const p = await askSecret(field || _t("Nuova password"), "", field);
  if (p == null) return;
  const el = secretEl(await WALLET.enc(key, p));
  restoreRange(range);
  const r = selInBody();
  if (!r) return;
  r.deleteContents();
  const sp = document.createTextNode(" ");
  r.insertNode(sp); r.insertNode(el);
  const nr = document.createRange(); nr.setStartAfter(sp); nr.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(nr);
  scheduleSave();
  toast(field ? field + ": " + _t("cifrato e salvato") : _t("Password cifrata e salvata"));
}
async function readSecret(el) {
  const key = await WALLET.unlock();
  if (!key) return null;
  try { return await WALLET.dec(key, el.dataset.enc); }
  catch (e) { toast(_t("Non riesco a leggere questa password con la parola chiave attuale.")); return null; }
}
function secretMenu(el) {
  const ro = S.readOnly || !edBody.isContentEditable, f = otherSecret(cellField(el.closest("td")).name);
  const copy = async (p) => toast((await copyToClipboard(p)) ? (f ? f + ": " + _t("copiato") : _t("Password copiata")) : _t("Non riesco a copiare qui."));
  openMenu(el, [
    { head: f ? f + _t(" (cifrato)") : _t("Password cifrata") },
    { label: f ? _t("Mostra") : _t("Mostra la password"), icon: "i-hide", action: async () => {
      const p = await readSecret(el);
      if (p == null) return;
      const r = await dialog({ title: f || _t("Password"), fields: [{ name: "p", label: f || _t("Password"), value: p }], ok: _t("Chiudi"), cancel: null, extra: [{ label: _t("Copia"), value: "copy" }] });
      if (r && r.action === "copy") copy(p);
    } },
    { label: f ? _t("Copia") : _t("Copia la password"), icon: "i-copy", action: async () => { const p = await readSecret(el); if (p != null) copy(p); } },
    { label: f ? _t("Cambia…") : _t("Cambia la password…"), icon: "i-edit", disabled: ro, action: async () => {
      const cur = await readSecret(el);
      if (cur == null) return;
      const p = await askSecret(f || _t("Cambia la password"), cur, f);
      if (p == null || p === cur) return;
      el.dataset.enc = await WALLET.enc(WALLET.key, p);
      scheduleSave(); toast(f ? f + ": " + _t("cambiato") : _t("Password cambiata"));
    } },
    { label: f ? _t("Elimina") : _t("Elimina la password"), icon: "i-trash", danger: true, disabled: ro, action: () => { el.remove(); scheduleSave(); } },
  ]);
}
/* The ready-made tables with secrets: WALLET, WIFI, CREDIT CARD, CRYPTO WALLET, SOCIAL, BANK. Fields follow the KeePassDX
   templates (SOCIAL is ours). The heading says what a cell holds: on its row (a form) or above it (one item per row). */
const WIFI_TYPES = ["WPA3", "WPA2", "WPA", "WEP"];
const PASS_FIELD = /^password$/i, SECRET_FIELD = /^(password|cvv|pin|seed|numero della carta|card number|chiave privata|private key)$/i;
const READY_TABLE = /\bSSID\b|^(CVV|Seed|Social|Sito|Site|Banca|Bank)$/;
const cellText = (c) => (c ? c.textContent.replace(/\s+/g, " ").trim() : "");
function cellField(cell) {
  const tr = cell && cell.parentElement, table = cell && cell.closest("table");
  if (!table || cell.tagName !== "TD") return { name: "", form: false };
  if (tr.cells[0].tagName === "TH") return { name: cellText(tr.cells[0]), form: true };
  const h = table.rows[0].cells[cell.cellIndex];
  return { name: h && h.tagName === "TH" ? cellText(h) : "", form: false };
}
function readyCellMenu(cell) {
  const f = cellField(cell).name, now = cellText(cell);
  if (!f || ![...cell.closest("table").querySelectorAll("th")].some((h) => READY_TABLE.test(cellText(h)))) return false;
  if (SECRET_FIELD.test(f) && !now) {
    openMenu(cell, [{ head: f }, { label: PASS_FIELD.test(f) ? _t("Aggiungi la password cifrata…") : _t("Scrivi e cifra…"), icon: "i-lock", action: () => insertSecret(f) }]);
    return true;
  }
  if (/^(tipo|type)$/i.test(f) && (!now || WIFI_TYPES.includes(now))) {
    openMenu(cell, [{ head: _t("Protezione della rete") }, ...WIFI_TYPES.map((v) => ({ label: v, k: v === now ? "✓" : "", action: () => { cell.textContent = v; scheduleSave(); } }))]);
    return true;
  }
  return false;
}
/* Every password in every note (trash and templates included), with the row it sits in. CVV, PIN and other secrets are
   not passwords one chooses: the password check leaves them out. */
function walletEntries() {
  const out = [];
  for (const n of notes()) {
    if (!n.html || !n.html.includes("data-enc")) continue;
    const t = document.createElement("template"); t.innerHTML = n.html;
    t.content.querySelectorAll("span.secret[data-enc]").forEach((el, i) => {
      const tr = el.closest("tr"), cells = tr ? [...tr.children] : [], fld = cellField(el.closest("td"));
      if (otherSecret(fld.name)) return;
      const site = (!fld.form && cells[0] && cells[0] !== el.closest("td,th") ? cells[0].textContent : "").replace(/\s+/g, " ").trim();
      out.push({ note: n, i, enc: el.dataset.enc, site: site || (n.title || _t("Senza titolo")) });
    });
  }
  return out;
}
async function walletCheck() {
  const key = await WALLET.unlock();
  if (!key) return;
  const all = walletEntries();
  if (!all.length) { toast(_t("Nel Wallet non ci sono ancora password.")); return; }
  const seen = new Map(), weak = [], bad = [];
  for (const e of all) {
    let p;
    try { p = await WALLET.dec(key, e.enc); } catch (x) { bad.push(e.site); continue; }
    if (!seen.has(p)) seen.set(p, []);
    seen.get(p).push(e.site);
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(p)).length;
    if (p.length < 10 || kinds < 3) weak.push(e.site);
  }
  const reused = [...seen.values()].filter((l) => l.length > 1);
  const lines = [`${_t("Password controllate:")} ${all.length}.`];
  lines.push(reused.length ? `${_t("\nRiutilizzate (stessa password su più siti):\n")}` + reused.map((l) => "• " + l.join(", ")).join("\n") : _t("\nNessuna password riutilizzata."));
  lines.push(weak.length ? `${_t("\nDeboli (corte o poco varie):\n")}` + weak.map((s) => "• " + s).join("\n") : _t("\nNessuna password debole."));
  if (bad.length) lines.push(`${_t("\nNon leggibili con questa parola chiave:\n")}` + bad.map((s) => "• " + s).join("\n"));
  dialog({ title: _t("Controllo password"), text: lines.join("\n"), ok: _t("Chiudi"), cancel: null });
}
async function walletChangeKey() {
  const old = await WALLET.unlock();
  if (!old) return;
  const nw = await WALLET.ask(_t("Nuova parola chiave del Wallet"), _t("Tutte le password verranno cifrate di nuovo con la nuova parola chiave."));
  if (!nw) return;
  flushEditor();
  const changes = [];
  for (const n of notes()) {
    if (!n.html || !n.html.includes("data-enc")) continue;
    const t = document.createElement("template"); t.innerHTML = n.html;
    for (const el of t.content.querySelectorAll("span.secret[data-enc]")) {
      try { el.dataset.enc = await WALLET.enc(nw.key, await WALLET.dec(old, el.dataset.enc)); }
      catch (e) { toast(`${_t("Una password in “")}${n.title || _t("Senza titolo")}${_t("” non si legge: la parola chiave non è stata cambiata.")}`); return; }
    }
    changes.push([n.id, t.innerHTML]);
  }
  Hist.quiet = true;                                       // same text, new encryption: not a version
  try { changes.forEach(([id, html]) => patchNote(id, { html }, false)); } finally { Hist.quiet = false; }
  setPrefs({ wallet: nw.rec });
  WALLET.key = nw.key; WALLET.touch();
  if (ed.id && changes.some(([id]) => id === ed.id)) loadEditor();
  toast(_t("Parola chiave del Wallet cambiata"));
}
function walletMenu(anchor) {
  if (!WALLET.set) { newFromTemplate("b:" + BUILTIN_TPL.findIndex((t) => t.wallet)); return; }
  openMenu(anchor, [
    { head: _t("Wallet delle password: ") + (WALLET.open ? _t("aperto") : _t("chiuso")) },
    { label: _t("Nuova nota WALLET"), icon: "i-tpl", disabled: S.readOnly, action: () => newFromTemplate("b:" + BUILTIN_TPL.findIndex((t) => t.wallet)) },
    { label: _t("Controllo password"), icon: "i-task", action: walletCheck },
    { label: _t("Cambia la parola chiave…"), icon: "i-edit", disabled: S.readOnly, action: walletChangeKey },
    WALLET.open && { label: _t("Chiudi il Wallet adesso"), icon: "i-lock", action: () => { WALLET.forget(); toast(_t("Wallet chiuso: per vedere le password servirà di nuovo la parola chiave.")); } },
  ]);
}

async function runCmd(cmd, btn) {
  if (!ed.id || S.readOnly) return;
  if (cmd === "sketch") { openSketch({ target: "note" }); return; }
  if (cmd === "voice") { recordVoice("note"); return; }
  if (cmd !== "image" && cmd !== "attach" && cmd !== "link" && !selInBody()) restoreRange(null);
  switch (cmd) {
    case "undo": exec("undo"); break;
    case "redo": exec("redo"); break;
    case "p": exec("formatBlock", "p"); break;
    case "h1": toggleBlock("h1"); break;
    case "h2": toggleBlock("h2"); break;
    case "quote": toggleBlock("blockquote"); break;
    case "code": toggleBlock("pre"); break;
    case "bold": exec("bold"); break;
    case "italic": exec("italic"); break;
    case "underline": exec("underline"); break;
    case "strike": exec("strikeThrough"); break;
    case "hr": exec("insertHorizontalRule"); break;
    case "clear": exec("removeFormat"); { const m = closestSel("mark"); if (m) m.replaceWith(...m.childNodes); const c = closestSel('span[class^="c-"]'); if (c) c.replaceWith(...c.childNodes); } break;
    case "color": colorMenu(btn || $('[data-cmd="color"]')); return;
    case "secret": insertSecret(); return;
    case "table": if (closestSel("td,th")) { tableMenu(btn && btn.isConnected && btn.offsetParent ? btn : $('[data-grp="insert"]')); return; } await tablePicker(); return;
    case "borders": borderMenu(btn && btn.isConnected && btn.offsetParent ? btn : $('[data-grp="insert"]')); return;
    case "flow": flowEditor(null); return;
    case "toc": insertToc(); break;
    case "notelink": await addNoteLink(); break;
    case "indent": if (closestSel("li")) exec("indent"); else { toast(_t("Il rientro si usa negli elenchi: crea prima un elenco.")); return; } break;
    case "outdent": if (closestSel("li")) exec("outdent"); else return; break;
    case "ol": exec("insertOrderedList"); break;
    case "ul": {
      const ul = closestSel("ul");
      if (ul && ul.dataset.type === "checklist") { delete ul.dataset.type; ul.querySelectorAll(":scope>li").forEach((li) => delete li.dataset.checked); }
      else exec("insertUnorderedList");
      break;
    }
    case "check": toggleChecklist(); break;
    case "mark": {
      const m = closestSel("mark");
      if (m) { m.replaceWith(...m.childNodes); break; }
      const r = selInBody();
      if (!r || r.collapsed) { toast(_t("Seleziona del testo da evidenziare.")); break; }
      const d = document.createElement("div"); d.appendChild(r.cloneContents());
      exec("insertHTML", "<mark>" + d.innerHTML + "</mark>");
      break;
    }
    case "link": await addLink(); break;
    case "image": $("#imgInput").click(); return;
    case "attach": $("#fileInput").click(); return;
  }
  scheduleSave(); updateToolbarState();
}

function toggleChecklist() {
  let ul = closestSel("ul");
  if (ul && ul.dataset.type === "checklist") { exec("insertUnorderedList"); return; }
  if (!ul) exec("insertUnorderedList");
  ul = closestSel("ul");
  if (ul) { ul.dataset.type = "checklist"; ul.querySelectorAll(":scope>li").forEach((li) => { if (!li.dataset.checked) li.dataset.checked = "false"; }); }
}

async function addLink() {
  const existing = closestSel("a");
  if (existing) { const r = document.createRange(); r.selectNodeContents(existing); restoreRange(r); exec("unlink"); return; }
  const range = saveRange();
  let url = await ask({ title: _t("Inserisci un link"), text: _t("Incolla l'indirizzo della pagina."), input: "https://", ok: _t("Inserisci") });
  if (!url || url === "https://") { restoreRange(range); return; }
  if (!/^(https?:|mailto:)/i.test(url)) url = "https://" + url;
  restoreRange(range);
  if (!range || range.collapsed) exec("insertHTML", `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>&nbsp;`);
  else exec("createLink", url);
  edBody.querySelectorAll("a:not([target]):not([data-note])").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
}

function updateToolbarState() {
  if (!selInBody()) return;
  const q = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
  const block = closestSel("h1,h2,h3,blockquote,pre");
  const ul = closestSel("ul"), ol = closestSel("ol");
  const on = {
    bold: q("bold"), italic: q("italic"), underline: q("underline"), strike: q("strikeThrough"),
    h1: block && block.tagName === "H1", h2: block && block.tagName === "H2", quote: !!closestSel("blockquote"), code: !!closestSel("pre"),
    ul: ul && ul.dataset.type !== "checklist", ol: !!ol, check: ul && ul.dataset.type === "checklist", mark: !!closestSel("mark"), link: !!closestSel("a:not([data-note])"),
    notelink: !!closestSel("a[data-note]"), color: !!closestSel('span[class^="c-"]'), table: !!closestSel("table"),
  };
  Object.keys(TB_ON).forEach((k) => delete TB_ON[k]); Object.assign(TB_ON, on);
  document.querySelectorAll("#toolbar [data-cmd]").forEach((b) => b.classList.toggle("on", !!on[b.dataset.cmd]));
  document.querySelectorAll("#toolbar [data-grp]").forEach((b) => b.classList.toggle("on", groupTools(b.dataset.grp).some((t) => t !== "-" && on[t[0]])));
  const face = $('#toolbar [data-grp="text"] .tb-face');
  if (face) face.textContent = on.h1 ? "H1" : on.h2 ? "H2" : "T";
  paintColorBtns();
}
function paintColorBtns() {
  const cur = selInBody() && closestSel('span[class^="c-"]'), c = cur ? cur.className : lsGet("quaderno.lastcolor") || "c-red";
  document.querySelectorAll(".t-color").forEach((b) => { b.style.setProperty("--cb", COLOR_RE.test(c) ? `var(--${c})` : "var(--c-red)"); });
}

/* ---------- floating menu over a selection ----------
   Whenever text is selected, a small bar appears just above it: copy, cut, paste and the quick styles, so they are
   at hand even when the formatting toolbar is far away, cut off in a narrow window or hidden by the phone keyboard.
   On touch screens it goes below the selection, so it does not cover the phone's own copy/paste bubble. */
const SELBAR = [
  ["copy", _t("Copia (Ctrl+C)"), "i-copy"], ["cut", _t("Taglia, per spostare il testo (Ctrl+X)"), "i-cut"], ["paste", _t("Incolla al posto della selezione (Ctrl+V)"), "i-paste"], "|",
  ["bold", _t("Grassetto (Ctrl+B)"), "B", "t-b"], ["italic", _t("Corsivo (Ctrl+I)"), "I", "t-i"], ["underline", _t("Sottolineato (Ctrl+U)"), "U", "t-u"], ["strike", _t("Barrato"), "S", "t-s"], "|",
  ["color", _t("Colore del testo"), "i-palette", "t-color"], ["mark", _t("Evidenzia"), "i-hl"], ["clear", _t("Rimuovi formattazione"), "i-clear"],
];
const selBar = document.createElement("div");
selBar.className = "sel-bar"; selBar.id = "selBar"; selBar.hidden = true;
selBar.setAttribute("role", "toolbar"); selBar.setAttribute("aria-label", _t("Menu rapido della selezione"));
selBar.innerHTML = SELBAR.map((t) => t === "|" ? '<span class="sep"></span>' :
  `<button type="button" data-sb="${t[0]}" title="${t[1]}" aria-label="${t[1]}"${t[3] ? ` class="${t[3]}"` : ""}>${t[2].startsWith("i-") ? ic(t[2]) : t[2]}</button>`).join("");
document.body.appendChild(selBar);
const SB_EDIT = new Set(["cut", "paste", "bold", "italic", "underline", "strike", "mark", "color", "clear"]);
let sbDrag = false, sbTimer = 0, sbClip = 0, sbKeep = null;   // sbKeep: what Copy/Cut took, for when the browser won't read the clipboard   // sbClip: until when a click in the text offers just "Paste" (after Copy or Cut)
function sbViewport() { const v = window.visualViewport; return v ? { top: v.offsetTop, bottom: v.offsetTop + v.height, left: v.offsetLeft, right: v.offsetLeft + v.width } : { top: 0, bottom: innerHeight, left: 0, right: innerWidth }; }
function hideSelBar() { selBar.hidden = true; }
function placeSelBar() {
  const r = selInBody(), sk = document.querySelector(".sk:not([hidden])");
  const editable = edBody.isContentEditable && !S.readOnly;
  const pasteOnly = !!r && r.collapsed && editable && Date.now() < sbClip;
  if (!r || (r.collapsed ? !pasteOnly : !r.toString().trim() && !r.cloneContents().querySelector("img")) || sbDrag || sk || !ed.id) { hideSelBar(); return; }
  const vp = sbViewport();
  const rects = [...r.getClientRects()].filter((x) => x.width || x.height);
  if (!rects.length && r.collapsed) {   // a bare caret: measure the character next to it, or the line it sits in
    const n = r.startContainer, o = r.startOffset, cr = document.createRange();
    if (n.nodeType === 3 && n.length) { if (o > 0) cr.setStart(n, o - 1), cr.setEnd(n, o); else cr.setStart(n, 0), cr.setEnd(n, 1); const q = cr.getBoundingClientRect(); rects.push(new DOMRect(o > 0 ? q.right : q.left, q.top, 1, q.height)); }
    else { const el = n.nodeType === 1 ? (n.childNodes[o] && n.childNodes[o].nodeType === 1 ? n.childNodes[o] : n) : n.parentElement; const q = el.getBoundingClientRect(); rects.push(new DOMRect(q.left + 8, q.top, 1, Math.min(q.height, 28) || 20)); }
  }
  const box = rects.length ? rects : [r.getBoundingClientRect()];
  const first = box[0], last = box[box.length - 1];
  const sc = $("#edScroll").getBoundingClientRect();
  const top = Math.max(first.top, sc.top, vp.top), bottom = Math.min(last.bottom, sc.bottom, vp.bottom);
  if (!sc.width || !sc.height || !rects.length || top >= bottom) { hideSelBar(); return; }   // note closed, or the selection is scrolled out of sight
  selBar.querySelectorAll("[data-sb]").forEach((b) => { b.hidden = pasteOnly ? b.dataset.sb !== "paste" : !editable && SB_EDIT.has(b.dataset.sb); });
  selBar.querySelectorAll(".sep").forEach((s) => { s.hidden = !editable || pasteOnly; });
  const q = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
  const on = { bold: q("bold"), italic: q("italic"), underline: q("underline"), strike: q("strikeThrough"), mark: !!closestSel("mark"), color: !!closestSel('span[class^="c-"]') };
  selBar.querySelectorAll("[data-sb]").forEach((b) => b.classList.toggle("on", !!on[b.dataset.sb])); paintColorBtns();
  selBar.hidden = false;
  const w = selBar.offsetWidth, h = selBar.offsetHeight, touch = matchMedia("(pointer: coarse)").matches;
  let y = touch ? bottom + 14 : top - h - 10;
  if (!touch && y < Math.max(vp.top, sc.top) + 4) y = bottom + 10;
  if (touch && y + h > vp.bottom - 4) y = top - h - 14;
  y = Math.max(vp.top + 4, Math.min(y, vp.bottom - h - 4));
  const mid = touch ? (last.left + last.right) / 2 : (first.left + (rects.length > 1 ? first.right : last.right)) / 2;
  const lo = Math.max(vp.left + 6, w + 12 <= sc.width ? sc.left + 6 : 0), hi = Math.min(vp.right, w + 12 <= sc.width ? sc.right : Infinity) - w - 6;   // stay over the note when it fits
  const x = Math.max(lo, Math.min(mid - w / 2, hi));
  selBar.style.left = x + "px"; selBar.style.top = y + "px";
}
function queueSelBar(ms = 160) { clearTimeout(sbTimer); sbTimer = setTimeout(placeSelBar, ms); }
async function pasteFromClipboard() {
  const range = saveRange();
  let html = "", txt = "";
  try {
    if (navigator.clipboard && navigator.clipboard.read) {
      for (const it of await navigator.clipboard.read()) {
        if (!html && it.types.includes("text/html")) html = await (await it.getType("text/html")).text();
        if (!txt && it.types.includes("text/plain")) txt = await (await it.getType("text/plain")).text();
      }
    } else txt = await navigator.clipboard.readText();
  } catch (e) {
    if (!sbKeep) { restoreRange(range); toast(_t("Il browser non lascia incollare da qui: usa Ctrl+V (o tieni premuto e scegli Incolla).")); return; }
    html = sbKeep.html; txt = sbKeep.text;
  }
  restoreRange(range);
  if (html) { exec("insertHTML", sanitize(html)); hydrate(edBody, false); }
  else if (txt) exec("insertText", txt);
  else { toast(_t("Non c'è niente da incollare: copia o taglia prima del testo.")); return; }
  sbClip = 0; scheduleSave(); hideSelBar();
}
selBar.addEventListener("mousedown", (e) => e.preventDefault());
selBar.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-sb]");
  if (!b) return;
  const c = b.dataset.sb;
  if (c === "copy" || c === "cut") { const r = selInBody(); if (r) { const d = document.createElement("div"); d.appendChild(r.cloneContents()); sbKeep = { html: d.innerHTML, text: r.toString() }; } }
  if (c === "copy") { const ok = document.execCommand("copy"); if (ok) sbClip = Date.now() + 120000; toast(ok ? _t("Copiato: fai clic dove vuoi e premi Incolla.") : _t("Il browser non lascia copiare da qui: usa Ctrl+C.")); hideSelBar(); return; }
  if (S.readOnly || !edBody.isContentEditable) return;
  if (c === "cut") {
    const ok = document.execCommand("cut");
    if (ok) { sbClip = Date.now() + 120000; scheduleSave(); toast(_t("Tagliato: fai clic dove vuoi spostarlo e premi Incolla.")); } else toast(_t("Il browser non lascia tagliare da qui: usa Ctrl+X."));
    hideSelBar(); return;
  }
  if (c === "paste") { await pasteFromClipboard(); return; }
  await runCmd(c, b);
  if (c !== "color") queueSelBar(0);
});
edBody.addEventListener("pointerdown", (e) => { if (e.button === 0 && e.pointerType === "mouse") { sbDrag = true; hideSelBar(); } });
document.addEventListener("pointerup", () => { if (sbDrag) { sbDrag = false; queueSelBar(60); } });
document.addEventListener("selectionchange", () => { if (selBar.hidden) queueSelBar(); else queueSelBar(30); });
document.addEventListener("scroll", () => { if (!selBar.hidden || selInBody()) queueSelBar(40); }, true);
addEventListener("resize", () => queueSelBar(80));
if (window.visualViewport) { visualViewport.addEventListener("resize", () => queueSelBar(80)); visualViewport.addEventListener("scroll", () => queueSelBar(40)); }
edBody.addEventListener("keydown", (e) => { if (e.key === "Escape" && !selBar.hidden) { e.stopPropagation(); hideSelBar(); } });

/* ---------- attachments ---------- */
const uploadErr = (e, f) => e && e.code === "quota_exceeded" ? _t("Spazio esaurito su questo dispositivo: libera spazio e riprova.") : `${_t("Non riesco ad allegare “")}${f.name}”.`;
function attachmentHtml(path, name, type, size) {
  if (/^image\//.test(type || "")) return `<img data-od="${esc(path)}" alt="${esc(name)}">`;
  return `<a class="att" data-od="${esc(path)}" data-name="${esc(name)}" data-size="${+size || 0}" contenteditable="false">${esc(name)}</a>`;
}
async function uploadAttachment(file) {
  const r = await Store.assets.upload(file);
  return attachmentHtml(r.path, file.name, file.type, r.sizeBytes || file.size);
}
async function attachFiles(files) {
  if (!files.length || !ed.id || S.readOnly) return;
  if (!Store.assets) { toast(_t("Gli allegati sono disponibili quando le note sono salvate nel tuo account.")); return; }
  const noteId = ed.id, range = saveRange();
  for (const file of files) {
    if (file.size > MAX_FILE) { toast(`“${file.name}${_t("” è troppo grande: il limite è 100 MB.")}`); continue; }
    try {
      const snip = await uploadAttachment(file);
      if (ed.id !== noteId) { toast(_t("File salvato, ma la nota è cambiata: riprova nella nota giusta.")); return; }
      if (!selInBody()) restoreRange(range);
      exec("insertHTML", file.type.startsWith("image/") ? snip : snip + "&nbsp;");
      hydrate(edBody, false);
      scheduleSave();
      toast(`“${file.name}${_t("” allegato")}` + (Store.mode === "cloud" ? _t(": lo carico su OneDrive") : ""));
    } catch (e) { toast(uploadErr(e, file)); }
  }
}
async function uploadAsNotes(files) {
  if (!files.length || S.readOnly) return;
  if (!Store.assets) { toast(_t("Gli allegati sono disponibili quando le note sono salvate nel tuo account.")); return; }
  for (const file of files) {
    if (file.size > MAX_FILE) { toast(`“${file.name}${_t("” è troppo grande: il limite è 100 MB.")}`); continue; }
    try { const snip = await uploadAttachment(file); newNote({ title: file.name.replace(/\.[^.]+$/, "").slice(0, 120), html: `<p>${snip}</p>` }); }
    catch (e) { toast(uploadErr(e, file)); }
  }
}

/* ---------- paste sanitizing ---------- */
const KEEP = new Set("P BR B STRONG I EM U S STRIKE DEL H1 H2 H3 UL OL LI BLOCKQUOTE PRE CODE A MARK HR TABLE THEAD TBODY TR TD TH".split(" "));
const DROP = new Set("SCRIPT STYLE IFRAME OBJECT EMBED NOSCRIPT TEMPLATE META LINK SVG MATH FORM INPUT BUTTON SELECT TEXTAREA IMG PICTURE VIDEO AUDIO CANVAS HEAD TITLE".split(" "));
function sanitize(html, rich) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walk = (node) => {
    [...node.childNodes].forEach((c) => {
      if (c.nodeType === 8) { c.remove(); return; }
      if (c.nodeType !== 1) return;
      const t = c.tagName;
      const odOk = OD_PATH_RE.test(c.getAttribute && c.getAttribute("data-od") || "");
      const richImg = t === "IMG" && (rich || odOk);
      const richAtt = t === "A" && c.classList.contains("att") && ((rich && c.hasAttribute("data-asset")) || odOk);
      const noteLink = t === "A" && /^[\w-]{1,80}$/.test(c.getAttribute("data-note") || "") && c.getAttribute("href") === "#nota-" + c.getAttribute("data-note");
      const colorSpan = t === "SPAN" && COLOR_RE.test(c.getAttribute("class") || "");
      if (t === "SPAN" && c.getAttribute("class") === "secret" && SECRET_RE.test(c.getAttribute("data-enc") || "")) {
        const enc = c.getAttribute("data-enc"); [...c.attributes].forEach((a) => c.removeAttribute(a.name));
        c.className = "secret"; c.setAttribute("data-enc", enc); c.setAttribute("contenteditable", "false"); c.textContent = SECRET_DOTS; return;
      }
      if (t === "DIV" && c.getAttribute("class") === "fcx") {
        const d = flowParse(c.getAttribute("data-flow")); if (!d) { c.remove(); return; }
        [...c.attributes].forEach((a) => c.removeAttribute(a.name));
        c.className = "fcx"; c.setAttribute("contenteditable", "false"); c.setAttribute("data-flow", JSON.stringify(d)); c.innerHTML = flowSvg(d); return;
      }
      if (t === "DIV" && c.getAttribute("class") === "toc") {
        const v = {}, ok = { toc: /^(num|dot|tog)$/, bg: TOC_COL, fg: TOC_COL };
        Object.keys(ok).forEach((k) => { const x = c.getAttribute("data-" + k) || ""; if (ok[k].test(x)) v[k] = x; });
        [...c.attributes].forEach((a) => c.removeAttribute(a.name)); c.textContent = "";
        c.className = "toc"; c.setAttribute("contenteditable", "false"); Object.keys(v).forEach((k) => c.setAttribute("data-" + k, v[k])); return;
      }
      if (DROP.has(t) && !richImg) { c.remove(); return; }
      walk(c);
      if (colorSpan) { [...c.attributes].forEach((a) => { if (a.name !== "class") c.removeAttribute(a.name); }); return; }
      if (noteLink) { [...c.attributes].forEach((a) => { if (a.name !== "href" && a.name !== "data-note") c.removeAttribute(a.name); }); return; }
      if (!KEEP.has(t) && !richImg) {
        if (/^(DIV|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE)$/.test(t) && !c.querySelector("p,div,ul,ol,h1,h2,h3,blockquote,pre,table")) {
          const p = doc.createElement("p"); while (c.firstChild) p.appendChild(c.firstChild); c.replaceWith(p);
        } else if (/^H[4-6]$/.test(t)) {
          const h = doc.createElement("h3"); while (c.firstChild) h.appendChild(c.firstChild); c.replaceWith(h);
        } else c.replaceWith(...c.childNodes);
        return;
      }
      [...c.attributes].forEach((a) => {
        if (t === "A" && a.name === "href" && /^(https?:|mailto:)/i.test(a.value.trim())) return;
        if (richAtt && ((a.name === "href" && /^https:/i.test(a.value.trim())) || (a.name === "data-od" && odOk) || ["class", "data-asset", "data-name", "data-size", "data-dur", "contenteditable"].includes(a.name))) return;
        if (richImg && ((a.name === "src" && !odOk && /^https:/i.test(a.value.trim())) || (a.name === "data-od" && odOk) || a.name === "data-asset" || a.name === "alt")) return;
        if (rich && t === "UL" && a.name === "data-type" && a.value === "checklist") return;
        if (rich && t === "LI" && a.name === "data-checked") return;
        if ((t === "TD" || t === "TH") && a.name === "data-bd" && BD_RE.test(a.value)) return;
        c.removeAttribute(a.name);
      });
      if (t === "A" && c.hasAttribute("href")) { c.setAttribute("target", "_blank"); c.setAttribute("rel", "noopener"); }
      if (richImg && !c.getAttribute("src") && !odOk) c.remove();
    });
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

/* ---------- export ---------- */
function toMarkdown(title, html) {
  const t = document.createElement("template"); t.innerHTML = html || "";
  const inline = (node) => {
    let s = "";
    node.childNodes.forEach((c) => {
      if (c.nodeType === 3) { s += c.textContent; return; }
      if (c.nodeType !== 1) return;
      const g = c.tagName, x = inline(c);
      if (g === "B" || g === "STRONG") s += "**" + x + "**";
      else if (g === "I" || g === "EM") s += "*" + x + "*";
      else if (g === "S" || g === "STRIKE" || g === "DEL") s += "~~" + x + "~~";
      else if (g === "CODE") s += "`" + x + "`";
      else if (g === "MARK") s += "==" + x + "==";
      else if (g === "A" && c.dataset.note) s += "[[" + x + "]]";
      else if (g === "A") s += "[" + x + "](" + new URL(c.getAttribute("href") || "", location.href).href + ")";
      else if (g === "IMG") s += "![](" + new URL(c.getAttribute("src") || "", location.href).href + ")";
      else if (g === "BR") s += "\n";
      else s += x;
    });
    return s;
  };
  const out = [];
  const block = (node) => {
    node.childNodes.forEach((c) => {
      if (c.nodeType === 3) { if (c.textContent.trim()) out.push(c.textContent.trim()); return; }
      if (c.nodeType !== 1) return;
      const g = c.tagName;
      if (/^H[1-3]$/.test(g)) out.push("#".repeat(+g[1] + 1) + " " + inline(c).trim());
      else if (g === "UL" || g === "OL") {
        const chk = c.dataset.type === "checklist";
        out.push([...c.children].map((li, i) => (chk ? (li.dataset.checked === "true" ? "- [x] " : "- [ ] ") : g === "OL" ? i + 1 + ". " : "- ") + inline(li).trim()).join("\n"));
      } else if (g === "BLOCKQUOTE") out.push(inline(c).trim().split("\n").map((l) => "> " + l).join("\n"));
      else if (g === "PRE") out.push("```\n" + c.textContent + "\n```");
      else if (g === "HR") out.push("---");
      else if (c.classList.contains("fcx")) { const d = flowParse(c.dataset.flow); if (d) out.push(flowMermaid(d)); }
      else if (g === "TABLE") {
        const rows = [...c.querySelectorAll("tr")].map((tr) => "| " + [...tr.children].map((td) => inline(td).trim().replace(/\|/g, "\\|").replace(/\n/g, " ")).join(" | ") + " |");
        if (rows.length) { const n = (rows[0].match(/ \| /g) || []).length + 1; rows.splice(1, 0, "|" + " --- |".repeat(n)); out.push(rows.join("\n")); }
      }
      else if (g === "DIV" && c.querySelector("p,h1,h2,h3,ul,ol,div,blockquote,pre")) block(c);
      else { const s = inline(c).trim(); if (s) out.push(s); }
    });
  };
  block(t.content);
  return "# " + (title || _t("Senza titolo")) + "\n\n" + out.join("\n\n") + "\n";
}

async function exportNote() {
  flushEditor();
  const n = S.items.get(ed.id);
  if (!n) return;
  if (!Store.downloads) { toast(_t("L'esportazione non è disponibile in questa vista.")); return; }
  try { await Store.downloads.save({ filename: safeName(n.title, "nota") + ".md", data: toMarkdown(n.title, n.html) }); }
  catch (e) { if (e && e.code !== "dismissed" && e.code !== "declined") toast(_t("Esportazione non riuscita.")); }
}
async function exportAll() {
  flushEditor();
  if (!Store.downloads) { toast(_t("L'esportazione non è disponibile in questa vista.")); return; }
  const ns = notes().filter((n) => !n.trashed).sort((a, b) => containerName(a).localeCompare(containerName(b), "it") || byUpdated(a, b));
  if (!ns.length) { toast(_t("Non ci sono note da esportare.")); return; }
  const md = ns.map((n) => toMarkdown(n.title, n.html).replace(/^# (.*)\n/, (m, t) => `# ${t}\n\n_${containerName(n) || _t("Senza taccuino")}${(n.tags || []).length ? " · " + n.tags.map((x) => "#" + x).join(" ") : ""} · ${fFull.format(n.updatedAt || Date.now())}_\n`)).join("\n\n---\n\n");
  try { await Store.downloads.save({ filename: "Quaderno " + todayStr() + ".md", data: md }); }
  catch (e) { if (e && e.code !== "dismissed" && e.code !== "declined") toast(_t("Esportazione non riuscita.")); }
}

/* ---------- full backup (.json) ---------- */
const BACKUP_KINDS = new Set(["note", "notebook", "task", "event", "space", "prefs"]);
function backupMsg(head, ok, missing) {
  let msg = head + (ok ? ` ${_t("con")} ${ok === 1 ? _t("1 tra immagini e allegati") : ok + _t(" tra immagini e allegati")}` : "");
  if (missing) msg += " · " + (missing === 1 ? _t("1 file non trovato: forse non è ancora arrivato da un altro dispositivo") : missing + _t(" file non trovati: forse non sono ancora arrivati da un altro dispositivo"));
  return msg;
}
async function exportBackup() {
  flushEditor();
  if (!Store.downloads) { toast(_t("Il backup non è disponibile in questa vista.")); return; }
  const b = await buildBackup();
  try {
    await Store.downloads.save({ filename: "Quaderno backup " + todayStr() + ".json", data: b.blob });
    toast(backupMsg(_t("Backup salvato"), b.ok, b.missing));
  }
  catch (e) { if (e && e.code !== "dismissed" && e.code !== "declined") toast(_t("Backup non riuscito.")); }
}
/* The whole Quaderno in one .json: every record, plus every image and attachment as base64. */
async function buildBackup(quiet) {
  const items = {};
  for (const [id, d] of S.items) { if (!d || !BACKUP_KINDS.has(d.kind)) continue; const c = { ...d }; delete c._shared; items[id] = c; }
  // Every image and attachment of every note (trash included) travels inside the backup, as base64.
  const paths = backupPaths(Object.values(items));
  const parts = [`{"app":"quaderno","version":4,"exportedAt":${JSON.stringify(new Date().toISOString())},"items":${JSON.stringify(items)},"files":{`];
  let n = 0, ok = 0, missing = 0, first = true;
  await pool(paths, 3, async (path) => {
    let b = null;
    try { b = await Files.blob(path); } catch (e) {}
    ++n;
    if (!quiet) toast(`${_t("Preparo il backup: immagini e allegati")} ${n} ${_t("di")} ${paths.length}…`);
    if (!b) { missing++; return; }
    const entry = { name: path.replace(/^files\/[^-]*-/, ""), type: b.type || "application/octet-stream", size: b.size };
    const b64 = await blobToB64(b);
    parts.push(new Blob([(first ? "" : ",") + JSON.stringify(path) + ":" + JSON.stringify(entry).slice(0, -1) + ',"data":"', b64, '"}']));
    first = false; ok++;
  });
  parts.push("}}");
  return { blob: new Blob(parts, { type: "application/json" }), ok, missing };
}

/* ---------- OneDrive: the same full backup in App/Quaderno/Backup (the notes' own sync never reads that folder) ---------- */
const OD_BACKUP = "Backup";
function odErr(e, what) {
  const c = e && (e.code || "");
  if (c === "offline") return toast(_t("Sei offline: riprova quando sei connesso."));
  if (c === "reauth" || e && e.status === 401) return toast(_t("Serve un nuovo accesso a Microsoft: usa «Sincronizza ora» nel menu del tuo nome e riprova."));
  if (e && e.status === 507) return toast(_t("Spazio esaurito su OneDrive: non riesco a salvare il backup."));
  toast((what || _t("OneDrive non ha risposto")) + _t(": riprova tra poco."));
}
async function backupToOneDrive() {
  if (Store.mode !== "cloud") { toast(_t("Il backup su OneDrive è disponibile quando le note sono collegate a OneDrive (menu del tuo nome › Collega OneDrive…).")); return; }
  flushEditor();
  const b = await buildBackup(), now = new Date();
  toast(_t("Carico il backup su OneDrive…"));
  try {
    await Cloud.Drive.put(`${OD_BACKUP}/Quaderno backup ${todayStr()} ${hm(now).replace(":", ".")}.json`, b.blob, { contentType: "application/json" });
    toast(backupMsg(_t("Backup salvato su OneDrive, nella cartella App › Quaderno › Backup"), b.ok, b.missing));
  } catch (e) { odErr(e, _t("Non riesco a salvare il backup su OneDrive")); }
}
async function restoreFromOneDrive() {
  if (S.readOnly) return;
  if (Store.mode !== "cloud") { toast(_t("Il ripristino da OneDrive è disponibile quando le note sono collegate a OneDrive.")); return; }
  let list;
  try { list = (await Cloud.Drive.list(OD_BACKUP)).filter((f) => f.file && /\.json$/i.test(f.name || "")); }
  catch (e) { odErr(e, _t("Non riesco a leggere i backup su OneDrive")); return; }
  if (!list.length) { toast(_t("Su OneDrive non c'è ancora nessun backup di Quaderno (cartella App › Quaderno › Backup).")); return; }
  list.sort((a, b) => String(b.lastModifiedDateTime || "").localeCompare(String(a.lastModifiedDateTime || "")));
  const r = await dialog({
    title: _t("Ripristina da OneDrive"),
    text: _t("Questi sono i backup di Quaderno nella cartella App › Quaderno › Backup del tuo OneDrive, dal più recente. Prima di cambiare qualcosa ti chiederò conferma."),
    fields: [{ name: "i", label: "Backup", type: "select", value: "0", options: list.map((f, i) => ({ value: String(i), label: f.name.replace(/\.json$/i, "") + (f.size ? " · " + fmtSize(f.size) : "") })) }],
    ok: _t("Scarica e continua"),
  });
  if (!r) return;
  toast(_t("Scarico il backup da OneDrive…"));
  let blob;
  try { blob = await Cloud.Drive.download(list[+r.values.i]); } catch (e) { odErr(e, _t("Non riesco a scaricare il backup da OneDrive")); return; }
  if (!blob) { toast(_t("Non trovo più quel backup su OneDrive.")); return; }
  importBackup(blob);
}

/* ---------- history of each note ----------
   Before a note changes, the text it had is kept as a version: one per working session (10 minutes), and always when a
   large part of the text, an attachment or an encrypted password disappears. Versions are [{ t, s, title, html }]: t = when
   that text was written, s = when the version was taken. They live on this device (meta "hist:<id>") and in OneDrive
   (Cronologia/<id>.json, joined with those of the other devices). The ids still to upload are in meta "histq". */
const HIST_GAP = 10 * 60000, HIST_MAX = 30, HIST_DIR = "Cronologia", HIST_CHARS = 3e6;
const Hist = {
  chain: new Map(), quiet: false,
  /* one thing at a time for each note, in order */
  run(key, fn) { const p = (this.chain.get(key) || Promise.resolve()).then(fn).catch(() => null); this.chain.set(key, p); return p; },
  settle() { return Promise.all([...this.chain.values()]); },
  async load(id) { const h = await idb.get("meta", "hist:" + id); return Array.isArray(h) ? h : []; },
  same: (a, b) => (a.html || "") === (b.html || "") && (a.title || "") === (b.title || ""),
  text: (h) => String(h || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
  bulk(prev, next) {
    const a = this.text(prev.html).length, b = this.text(next.html).length, k = (h) => (String(h || "").match(/data-(od|enc)=/g) || []).length;
    return (a - b >= 60 && b < a * 0.7) || k(next.html) < k(prev.html);
  },
  /* newest first; the last 10 all stay, before them one a day; at most 30 */
  tidy(list) {
    const seen = new Set(), days = new Set(), out = [];
    let chars = 0;
    for (const v of list.filter((v) => v && +v.t && typeof v.html === "string").sort((a, b) => b.t - a.t)) {
      const key = (v.title || "") + "\n" + v.html, day = new Date(v.t).toDateString();
      if (seen.has(key) || (out.length >= 10 && days.has(day))) continue;
      if (out.length >= HIST_MAX || (out.length && chars + key.length > HIST_CHARS)) break;
      seen.add(key); days.add(day); chars += key.length; out.push(v);
    }
    return out;
  },
  async queue(id, on) { await this.run("queue", async () => { const q = new Set((await idb.get("meta", "histq")) || []); if (on) q.add(id); else q.delete(id); await idb.set("meta", "histq", [...q]); }); },
  onPut(id, prev, next) {
    if (this.quiet || !prev || prev.kind !== "note" || next.kind !== "note" || this.same(prev, next)) return;
    this.take(id, prev, this.bulk(prev, next));
  },
  keep(id, note) { return this.take(id, note, true); },
  take(id, note, force) {
    if (!note || (!this.text(note.html) && !/<img|data-od/.test(note.html || ""))) return Promise.resolve();
    const v = { t: note.updatedAt || Date.now(), s: Date.now(), title: note.title || "", html: note.html || "" };
    return this.run(id, async () => {
      const h = await this.load(id), last = h.reduce((m, x) => Math.max(m, x.s || x.t), note.createdAt || 0);
      if (!force && v.s - last < HIST_GAP) return;
      if (h.some((x) => this.same(x, v))) return;
      while (h.some((x) => x.t === v.t)) v.t++;
      await idb.set("meta", "hist:" + id, this.tidy([...h, v]));
      await this.queue(id, true);
    });
  },
  /* the note is gone for ever: its versions too. here: deleted by another device, which takes care of OneDrive */
  drop(id, here) { this.run(id, async () => { await idb.del("meta", "hist:" + id); await this.queue(id, !here); }); },
  /* joins this device's versions with those in OneDrive; true when they are both up to date */
  join(id, upload) {
    return this.run(id, async () => {
      const path = `${HIST_DIR}/${id}.json`, here = await this.load(id);
      let meta = null, there = [];
      try { meta = await Cloud.Drive.meta(path); } catch (e) { if (e.status !== 404) throw e; }
      if (meta) { try { there = JSON.parse(await Cloud.Drive.downloadText(meta)).versions; } catch (e) { if (!(e instanceof SyntaxError)) throw e; } }
      const list = this.tidy([...here, ...(Array.isArray(there) ? there : [])]);
      await idb.set("meta", "hist:" + id, list);
      if (upload && list.length) await Cloud.Drive.putJson(path, { note: id, versions: list }, { ifMatch: meta ? meta.eTag : "" });
      return true;
    });
  },
  async push() {
    await this.settle();                                        // versions being taken right now go too
    for (const id of (await idb.get("meta", "histq")) || []) {
      const gone = !S.items.has(id);
      const ok = gone ? await Cloud.Drive.remove(`${HIST_DIR}/${id}.json`).then(() => true, () => false) : await this.join(id, true);
      if (ok) await this.queue(id, false); else break;               // offline or full: next time
    }
  },
};
async function noteHistory(id) {
  if (id === ed.id) flushEditor();
  const n0 = S.items.get(id);
  if (!n0) return;
  await Hist.settle();
  let shared = true;
  if (Store.mode === "cloud") { toast(_t("Cerco le versioni precedenti…")); shared = !!(await Hist.join(id, false)); $("#toast").hidden = true; }
  const list = (await Hist.load(id)).filter((v) => !Hist.same(v, S.items.get(id) || {}));
  if (!list.length) { dialog({ title: _t("Cronologia della nota"), text: _t("Non ci sono ancora versioni precedenti di questa nota. Quaderno ne conserva una ogni volta che riprendi a scriverci, e sempre quando cancelli una parte grande del testo.") + (shared ? "" : "\n\n" + _t("Non riesco a leggere OneDrive adesso: potrebbero esserci versioni salvate da altri dispositivi.")), ok: _t("Chiudi"), cancel: null }); return; }
  closeMenu();
  const root = document.createElement("div"), locked = S.readOnly || !!n0.trashed;
  root.className = "modal hv-win";
  const words = (h) => { const t = Hist.text(h); return t ? t.split(" ").length : 0; };
  root.innerHTML = `<form role="dialog" aria-modal="true" aria-labelledby="hvTitle"><h2 id="hvTitle">${_t("Cronologia della nota")}</h2>
    ${shared ? "" : `<p>${_t("Non riesco a leggere OneDrive adesso: potrebbero esserci versioni salvate da altri dispositivi.")}</p>`}
    <div class="hv-cols"><div class="hv-list" role="listbox" aria-label="${_t("Versioni")}">${list.map((v, i) => { const w = words(v.html); return `<button type="button" role="option" data-v="${i}"><b>${esc(fWhen.format(new Date(v.t)))}</b><span>${w} ${w === 1 ? _t("parola") : _t("parole")}</span></button>`; }).join("")}</div>
    <div class="hv-view" tabindex="0"><h3></h3><div class="ed-body"></div></div></div>
    <p class="hv-note">${n0.trashed ? _t("La nota è nel cestino: per riportare una versione, prima ripristina la nota.") : _t("Ripristinando una versione, il testo di adesso resta nella cronologia.")}</p>
    <div class="row"><button class="btn" type="button" data-h="close">${_t("Chiudi")}</button><button class="btn" type="button" data-h="copy"${S.readOnly ? " disabled" : ""}>${_t("Apri come nuova nota")}</button><button class="btn primary" type="submit"${locked ? " disabled" : ""}>${_t("Ripristina questa versione")}</button></div></form>`;
  const q = (s) => root.querySelector(s), done = () => root.remove();
  let cur = 0;
  const show = (i) => {
    cur = i;
    root.querySelectorAll("[data-v]").forEach((b) => { const on = +b.dataset.v === i; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    q(".hv-view h3").textContent = list[i].title || _t("Senza titolo");
    const body = q(".hv-view .ed-body"); body.innerHTML = sanitize(list[i].html, true); hydrate(body, false); q(".hv-view").scrollTop = 0;
  };
  root.addEventListener("click", (e) => {
    const v = e.target.closest("[data-v]"), h = e.target.closest("[data-h]");
    if (e.target === root) done();
    else if (v) show(+v.dataset.v);
    else if (h && h.dataset.h === "close") done();
    else if (h) { const x = list[cur]; done(); newNote({ title: (x.title || _t("Senza titolo")) + " (" + fWhen.format(new Date(x.t)) + ")", html: sanitize(x.html, true), tags: [...(n0.tags || [])] }); toast(_t("Versione aperta come nuova nota")); }
    else if (e.target.closest(".hv-view a")) e.preventDefault();
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); done(); return; }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.target.closest(".hv-list")) { e.preventDefault(); const i = Math.min(list.length - 1, Math.max(0, cur + (e.key === "ArrowDown" ? 1 : -1))); show(i); root.querySelector(`[data-v="${i}"]`).focus(); }
  });
  q("form").onsubmit = async (e) => {
    e.preventDefault();
    const x = list[cur], now = S.items.get(id);
    done();
    if (!now || now.trashed || S.readOnly) return;
    if (id === ed.id) flushEditor();
    await Hist.keep(id, S.items.get(id));
    patchNote(id, { title: x.title, html: sanitize(x.html, true) }, true);
    if (id === ed.id) loadEditor();
    toast(_t("Versione ripristinata. Quella di prima resta nella cronologia."));
  };
  document.body.appendChild(root);
  show(0); root.querySelector('[data-v="0"]').focus();
}

/* ---------- automatic backup in OneDrive ----------
   The full backup by itself, every week unless another rhythm is chosen (prefs.autoBackup), in the same Backup folder.
   Only the last 4 automatic ones stay; the backups made by hand are never touched. The dates are read from the file
   names, so all the devices share the same rhythm. A phone does it only when no computer has for twice the time. */
const ABK_DAYS = { day: 1, week: 7, month: 30 }, ABK_KEEP = 4, ABK_NAME = "Quaderno backup automatico ", ABK_RE = /^Quaderno backup automatico (\d{4})-(\d\d)-(\d\d) (\d\d)\.(\d\d)\.json$/;
const AutoBackup = {
  running: false,
  get mode() { const m = P().autoBackup; return m === "off" || ABK_DAYS[m] ? m : "week"; },
  get last() { return +lsGet("quaderno.abk") || 0; },
  start() { setTimeout(() => this.check(), 60000); setInterval(() => this.check(), 30 * 60000); },
  time(name) { const m = ABK_RE.exec(name || ""); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0; },
  async check() {
    if (this.running || this.mode === "off" || S.readOnly || Store.mode !== "cloud" || Store.needAuth || Store.offline || Store.leaving || !Store.lastSync || Store.upq.length) return;
    const phone = WebPostIt.phone, net = navigator.connection || {};
    if (phone && (net.saveData || net.type === "cellular")) return;
    // an hour of tolerance, so a daily backup does not slip later and later
    const every = ABK_DAYS[this.mode] * 86400000 * (phone ? 2 : 1) - 3600000;
    if (Date.now() - this.last < every || Date.now() - (+lsGet("quaderno.abktry") || 0) < 6 * 3600000 || !notes().length) return;
    this.running = true;
    const who = S.me;
    try {
      const files = async () => (await Cloud.Drive.list(OD_BACKUP)).map((f) => ({ name: f.name, t: this.time(f.name) })).filter((f) => f.t).sort((a, b) => b.t - a.t);
      const newest = (await files())[0];
      if (newest && Date.now() - newest.t < every) { lsSet("quaderno.abk", String(newest.t)); return; }
      flushEditor();
      const b = await buildBackup(true), now = new Date();
      if (Store.leaving || S.me !== who) return;
      await Cloud.Drive.put(`${OD_BACKUP}/${ABK_NAME}${todayStr()} ${hm(now).replace(":", ".")}.json`, b.blob, { contentType: "application/json" });
      lsSet("quaderno.abk", String(now.getTime())); lsSet("quaderno.abktry", ""); lsSet("quaderno.abkerr", "");
      for (const f of (await files()).slice(ABK_KEEP)) await Cloud.Drive.remove(`${OD_BACKUP}/${f.name}`);
      toast(backupMsg(_t("Backup automatico salvato su OneDrive"), b.ok, b.missing));
    } catch (e) {
      if (!+lsGet("quaderno.abk") || Date.now() - this.last >= every) { lsSet("quaderno.abktry", String(Date.now())); lsSet("quaderno.abkerr", e && (e.status === 507 || e.code === "quotaLimitReached") ? "full" : "err"); }
    } finally { this.running = false; }
  },
  label() { return { day: _t("ogni giorno"), week: _t("ogni settimana"), month: _t("ogni mese"), off: _t("spento") }[this.mode]; },
  menu(anchor) {
    const err = lsGet("quaderno.abkerr"), set = (m) => { setPrefs({ autoBackup: m }); lsSet("quaderno.abktry", ""); toast(m === "off" ? _t("Backup automatico spento") : _t("Backup automatico: ") + this.label()); if (m !== "off") setTimeout(() => this.check(), 3000); };
    openMenu(anchor, [
      { head: _t("Backup automatico su OneDrive") },
      { head: this.last ? _t("Ultimo: ") + fWhen.format(new Date(this.last)) : _t("Ancora nessuno") },
      err && { head: err === "full" ? _t("L'ultimo tentativo non è riuscito: OneDrive è pieno.") : _t("L'ultimo tentativo non è riuscito: riprovo da solo.") },
      ...[["day", _t("Ogni giorno")], ["week", _t("Ogni settimana")], ["month", _t("Ogni mese")], ["off", _t("Mai")]].map(([m, l]) => ({ label: l, icon: "i-clock", k: m === this.mode ? "✓" : "", disabled: S.readOnly, action: () => set(m) })),
      "-",
      { label: _t("Torna a Backup e ripristino"), icon: "i-back", action: () => backupMenu(anchor) },
    ]);
  },
};
/* ---------- Google Drive: the same full backup, saved in and restored from the user's Google Drive ---------- */
function gErr(e, what) {
  const c = e && e.code;
  if (c === "dismissed") return toast(_t("Accesso a Google annullato."));
  if (c === "g_popup") return toast(_t("Il browser ha bloccato la finestra di Google: consenti le finestre pop-up per questo sito e riprova."));
  if (c === "g_denied") return toast(_t("Google non ha dato il permesso richiesto: riprova e, nella finestra di Google, lascia spuntato l'accesso."));
  if (c === "g_reauth") return toast(_t("L'accesso a Google è scaduto: riprova, Google lo rinnova con un clic."));
  if (c === "offline") return toast(_t("Sei offline, oppure Google non è raggiungibile."));
  if (c === "g_config") return googleAccount();
  if (c === "g_api_off") return toast(_t("Su Google manca un servizio: in console.cloud.google.com, progetto Quaderno, abilita «Google Drive API» e «Google Calendar API», poi riprova."));
  toast((what || _t("Google non ha risposto")) + _t(": riprova tra poco.") + (e && e.message && e.message !== c ? " (" + String(e.message).slice(0, 80) + ")" : ""));
}
async function backupToGoogle() {
  if (!Cloud.GAuth.configured) { googleAccount(); return; }
  try { await (PIN.grace(), Cloud.GAuth.token(Cloud.G_SCOPES.drive, true)); } catch (e) { gErr(e); return; }
  flushEditor();
  const b = await buildBackup(), now = new Date();
  toast(_t("Carico il backup su Google Drive…"));
  try {
    await Cloud.GDrive.upload(`Quaderno backup ${todayStr()} ${hm(now).replace(":", ".")}.json`, b.blob, (p) => toast(`${_t("Carico il backup su Google Drive:")} ${Math.round(p * 100)}%`));
    toast(backupMsg(_t("Backup salvato su Google Drive, nella cartella «Quaderno backup»"), b.ok, b.missing));
  } catch (e) { gErr(e, _t("Non riesco a salvare il backup su Google Drive")); }
}
async function restoreFromGoogle() {
  if (S.readOnly) return;
  if (!Cloud.GAuth.configured) { googleAccount(); return; }
  try { await (PIN.grace(), Cloud.GAuth.token(Cloud.G_SCOPES.drive, true)); } catch (e) { gErr(e); return; }
  let list;
  try { list = await Cloud.GDrive.list(); } catch (e) { gErr(e, _t("Non riesco a leggere i backup su Google Drive")); return; }
  if (!list.length) { toast(_t("Su Google Drive non c'è ancora nessun backup di Quaderno (cartella «Quaderno backup»).")); return; }
  const r = await dialog({
    title: _t("Ripristina da Google Drive"),
    text: _t("Questi sono i backup di Quaderno nella cartella «Quaderno backup» del tuo Google Drive, dal più recente. Prima di cambiare qualcosa ti chiederò conferma."),
    fields: [{ name: "id", label: "Backup", type: "select", value: list[0].id, options: list.map((f) => ({ value: f.id, label: f.name.replace(/\.json$/i, "") + (f.size ? " · " + fmtSize(f.size) : "") })) }],
    ok: _t("Scarica e continua"),
  });
  if (!r) return;
  toast(_t("Scarico il backup da Google Drive…"));
  let blob;
  try { blob = await Cloud.GDrive.download(r.values.id); } catch (e) { gErr(e, _t("Non riesco a scaricare il backup da Google Drive")); return; }
  importBackup(blob);
}
/* The files/… paths that the notes among these items use (images and attachments). */
function backupPaths(list) {
  const out = new Set();
  for (const d of list) {
    if (!d || d.kind !== "note") continue;
    for (const m of String(d.html || "").matchAll(/data-od="([^"]+)"/g)) { const p = m[1].replace(/&amp;/g, "&"); if (OD_PATH_RE.test(p)) out.add(p); }
  }
  return [...out];
}
/* Puts back on this device (and in OneDrive) the files carried by a backup, keeping their files/… paths,
   so the notes that point at them work as they are. A file already here or already in OneDrive is left alone. */
async function restoreBackupFiles(files, paths, fstats) {
  await pool(paths, 3, async (path) => {
    const f = files[path];
    try {
      let have = null;
      try { have = await idb.get("blobs", path); } catch (e) {}
      if (!have) {
        const bytes = b64ToBytes(f.data);
        if (bytes.length > MAX_FILE) throw new Error("too_large");
        await idb.set("blobs", path, new Blob([bytes], { type: String(f.type || "application/octet-stream") }));
        let inDrive = false;
        if (Store.mode === "cloud") { try { await Cloud.Drive.meta(path); inDrive = true; } catch (e) {} }
        if (!inDrive) await Store.queueUpload(path);
      }
      fstats.ok++;
    } catch (e) { fstats.missing++; }
    toast(`${_t("Ripristino immagini e allegati:")} ${fstats.ok + fstats.missing} ${_t("di")} ${paths.length}…`);
  });
}
async function importBackup(file) {
  if (S.readOnly) return;
  let obj;
  try { obj = JSON.parse(await file.text()); } catch (e) { toast(_t("Il file non è un backup valido di Quaderno.")); return; }
  const items = obj && obj.app === "quaderno" && obj.items && typeof obj.items === "object"
    ? Object.entries(obj.items).filter(([id, d]) => d && typeof d === "object" && BACKUP_KINDS.has(d.kind) && /^[\w.~:@+-]{1,200}$/.test(id) && (d.kind !== "prefs" || id === "prefs") && (d.kind === "prefs" || id !== "prefs")) : [];
  if (!items.length) { toast(_t("Il backup non contiene note.")); return; }
  const nn = items.filter(([, d]) => d.kind === "note").length;
  const ok = await ask({ title: _t("Ripristinare il backup?"), text: `${_t("Il file contiene")} ${nn === 1 ? _t("1 nota") : nn + _t(" note")} ${_t("e")} ${items.length - nn} ${_t("altri elementi (taccuini, attività, eventi, impostazioni). Gli elementi con lo stesso identificativo verranno sostituiti dalla copia del backup; tutti gli altri restano come sono.")}`, ok: _t("Ripristina") });
  if (!ok) return;
  flushEditor();
  let done = 0;
  const files = obj.files && typeof obj.files === "object" ? obj.files : null, adopted = new Map(), fstats = { ok: 0, missing: 0 };
  if (files) {
    const has = (p) => Object.prototype.hasOwnProperty.call(files, p) && files[p] && typeof files[p].data === "string";
    const paths = backupPaths(items.map(([, d]) => d)).filter(has);
    if (paths.length) await restoreBackupFiles(files, paths, fstats);
  }
  for (const [id, d0] of items) {
    const d = { ...d0 };
    if (d.kind === "note") { d.html = sanitize(await adoptAssets(String(d.html || ""), files, adopted, fstats), true); d.tags = Array.isArray(d.tags) ? d.tags.map(String).slice(0, 50) : []; }
    if (JSON.stringify(d).length > MAX_DOC) continue;
    const was = S.items.get(id);
    if (d.kind === "note" && was && was.kind === "note" && !Hist.same(was, d)) Hist.keep(id, was);   // a wrong restore can be undone
    Store.put(id, d);
    done++;
    while (Store.inflight.size >= 8) await sleep(150);
    if (done % 25 === 0) { toast(`${_t("Ripristino")} ${done} ${_t("di")} ${items.length}…`); renderAll(); }
  }
  showView();
  let msg = done === 1 ? _t("1 elemento ripristinato") : done + _t(" elementi ripristinati");
  if (fstats.ok) msg += ` · ${fstats.ok} ${_t("tra immagini e allegati")}`;
  if (fstats.missing) msg += ` · ${fstats.missing} ${_t("immagini o allegati non inclusi nel backup")}`;
  toast(msg);
}
/* Notes from the Claude version keep images and attachments as data-asset ids (served there at /_blob/<id>).
   "Backup completo con immagini" carries their bytes in obj.files: here they become files (OneDrive files/…).
   Without the bytes, a short placeholder says what is missing instead of dropping it silently. */
async function adoptAssets(html, files, adopted, fstats) {
  if (!/data-asset=/.test(html)) return html;
  const t = document.createElement("template"); t.innerHTML = html;
  for (const el of [...t.content.querySelectorAll("img[data-asset], a[data-asset]")]) {
    const aid = el.getAttribute("data-asset") || "";
    const f = files && Object.prototype.hasOwnProperty.call(files, aid) && files[aid] && typeof files[aid].data === "string" ? files[aid] : null;
    const isImg = el.tagName === "IMG";
    const name = String((f && f.name) || el.getAttribute("data-name") || el.getAttribute("alt") || el.textContent.trim() || _t("allegato")).slice(0, 200);
    let rep = "";
    if (f && Store.assets) {
      try {
        if (!adopted.has(aid)) {
          const bytes = b64ToBytes(f.data);
          if (bytes.length > MAX_FILE) throw new Error("too_large");
          const type = String(f.type || (isImg ? "image/png" : "application/octet-stream"));
          adopted.set(aid, Store.assets.upload(new File([bytes], name, { type })).then((up) => ({ ...up, type })));
        }
        const up = await adopted.get(aid);
        rep = attachmentHtml(up.path, name, up.type, up.sizeBytes);
        fstats.ok++;
      } catch (e) { rep = ""; }
    }
    if (!rep) { rep = `<i>[${isImg ? _t("Immagine") : _t("Allegato")} “${esc(name)}” ${isImg ? _t("non inclusa nel backup") : _t("non incluso nel backup")}]</i>`; fstats.missing++; }
    const r = document.createElement("template"); r.innerHTML = rep;
    el.replaceWith(r.content);
  }
  return t.innerHTML;
}

/* ---------- assistant (Claude) ---------- */
function updateAiBtn() { const b = $("#btnAI"); if (b) b.hidden = !Store.sample; }
function aiErr(e) {
  const c = e && e.code;
  if (["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(c)) { Store.sample = null; updateAiBtn(); return _t("L'assistente non è disponibile: non è stato autorizzato oppure non è attivo per il tuo account."); }
  if (c === "rate_limited") return _t("Troppe richieste all'assistente. Riprova tra qualche minuto.");
  if (c === "session_expired") return _t("La sessione è scaduta: accedi di nuovo a Claude e riprova.");
  if (c === "prompt_too_large") return _t("La nota è troppo lunga per l'assistente.");
  if (c === "refused") return _t("L'assistente non ha voluto rispondere a questa richiesta.");
  if (c === "invalid_json") return _t("L'assistente ha risposto in un formato inatteso. Riprova.");
  return _t("L'assistente non ha risposto. Riprova.");
}
function noteForAI() {
  flushEditor();
  const n = S.items.get(ed.id);
  if (!n) return null;
  const text = (edBody.innerText || "").trim();
  if (!text && !n.title) { toast(_t("La nota è vuota: scrivi qualcosa prima di chiedere all'assistente.")); return null; }
  return { n, block: `${_t("Titolo:")} ${n.title || _t("(senza titolo)")}${_t("\n\nTesto della nota:\n<<<\n")}${text.slice(0, 15000)}\n>>>` };
}
async function aiStream(title, prompt, okLabel, onOk) {
  if (!Store.sample) return;
  const ctl = new AbortController();
  let result = null;
  const pr = dialog({ title, text: _t("Sto pensando…"), ok: okLabel, cancel: _t("Chiudi") });
  const p = $("#modalText"), okBtn = $("#modalOk");
  p.className = "ai"; okBtn.disabled = true;
  Store.sample(prompt, { signal: ctl.signal, onText: ({ text }) => { p.textContent = text; } })
    .then((r) => { result = r.text; p.textContent = r.text + (r.truncated ? _t("\n\n(Risposta interrotta perché troppo lunga.)") : ""); okBtn.disabled = false; })
    .catch((e) => { if (e && e.code === "cancelled") return; p.textContent = (e && e.text ? e.text + "\n\n" : "") + aiErr(e); });
  const v = await pr;
  if (!v) { ctl.abort(); return; }
  if (result && onOk) onOk(result);
}
const linesToList = (text) => `<ul>${text.split(/\n+/).map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean).map((l) => `<li>${esc(l).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</li>`).join("")}</ul>`;
async function aiAction(kind) {
  const ctx = noteForAI();
  if (!ctx || S.readOnly || ctx.n.trashed) return;
  const id = ed.id;
  if (kind === "summary") {
    aiStream(_t("Riassunto della nota"), `${_t("Riassumi in italiano la nota seguente in 3-6 punti elenco brevi e concreti. Rispondi solo con i punti, uno per riga, ognuno che inizia con \"- \". Nessun preambolo.\n\n")}${ctx.block}`, _t("Inserisci in cima alla nota"), (text) => {
      if (ed.id !== id) return;
      edBody.insertAdjacentHTML("afterbegin", `<h3>${_t("Riassunto")}</h3>${linesToList(text)}<hr>`);
      scheduleSave(); toast(_t("Riassunto inserito"));
    });
  } else if (kind === "ask") {
    const q = await ask({ title: _t("Chiedi all'assistente"), text: _t("Fai una domanda su questa nota."), input: "", ok: _t("Chiedi") });
    if (!q) return;
    aiStream(_t("Risposta"), `${_t("Rispondi in italiano, in modo chiaro e breve, alla domanda dell'utente usando la nota seguente come contesto. Se la nota non contiene la risposta, dillo.\n\nDomanda:")} ${q}\n\n${ctx.block}`, _t("Aggiungi in fondo alla nota"), (text) => {
      if (ed.id !== id) return;
      edBody.insertAdjacentHTML("beforeend", `<blockquote><b>${esc(q)}</b><br>${esc(text).replace(/\n/g, "<br>")}</blockquote>`);
      scheduleSave(); toast(_t("Risposta aggiunta"));
    });
  } else if (kind === "tags") {
    toast(_t("L'assistente sta leggendo la nota…"));
    try {
      const res = await Store.sample.json(`${_t("Suggerisci da 2 a 5 tag brevi in italiano, minuscoli, per classificare questa nota. Preferisci, se adatti, questi tag già usati:")} ${[...allTags().keys()].slice(0, 60).join(", ") || "(nessuno)"}${_t(". Rispondi solo con un array JSON di stringhe, ad esempio [\"lavoro\",\"idee\"].\n\n")}${ctx.block}`, { modelTier: "quick" });
      const add = (Array.isArray(res) ? res : []).map((t) => String(t).trim().replace(/^#/, "").replace(/,/g, " ").slice(0, 40)).filter(Boolean);
      const n = S.items.get(id);
      if (!n || !add.length) { toast(_t("Nessun tag suggerito.")); return; }
      const tags = [...(n.tags || [])];
      const added = [...new Set(add)].filter((t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase()));
      if (!added.length) { toast(_t("La nota ha già i tag giusti.")); return; }
      patchNote(id, { tags: [...tags, ...added] }, true);
      toast(_t("Tag aggiunti: ") + added.join(", "));
    } catch (e) { toast(aiErr(e)); }
  } else if (kind === "tasks") {
    toast(_t("L'assistente sta cercando le cose da fare…"));
    try {
      const res = await Store.sample.json(`${_t("Estrai dalla nota le azioni concrete da fare. Oggi è")} ${todayStr()}${_t(". Rispondi solo con un array JSON di oggetti {\"titolo\": string, \"scadenza\": \"YYYY-MM-DD\" oppure null}. Se non ci sono azioni rispondi []. Massimo 12 elementi.\n\n")}${ctx.block}`, { modelTier: "quick" });
      const list = (Array.isArray(res) ? res : []).map((x) => ({ title: String((x && (x.titolo || x.title)) || "").trim(), due: /^\d{4}-\d{2}-\d{2}$/.test(String(x && (x.scadenza || x.due))) ? String(x.scadenza || x.due) : "" })).filter((x) => x.title).slice(0, 12);
      if (!list.length) { toast(_t("Non ho trovato cose da fare in questa nota.")); return; }
      const ok = await ask({ title: `${_t("Creare")} ${list.length === 1 ? _t("1 attività") : list.length + _t(" attività")}?`, text: list.map((x) => "• " + x.title + (x.due ? "  (" + dueLabel(x.due) + ")" : "")).join("\n") + _t("\n\nSaranno collegate a questa nota."), ok: _t("Crea attività") });
      if (!ok) return;
      list.forEach((x) => addTask({ title: x.title, due: x.due, noteId: id }));
      toast(list.length === 1 ? _t("Attività creata") : list.length + _t(" attività create"));
    } catch (e) { toast(aiErr(e)); }
  }
}
function aiMenu(anchor) {
  const n = S.items.get(ed.id);
  const off = !n || S.readOnly || !!n.trashed;
  openMenu(anchor, [
    { head: _t("Assistente") },
    { label: _t("Riassumi la nota"), icon: "i-spark", disabled: off, action: () => aiAction("summary") },
    { label: _t("Chiedi qualcosa sulla nota…"), icon: "i-search", disabled: off, action: () => aiAction("ask") },
    { label: _t("Suggerisci tag"), icon: "i-tag", disabled: off, action: () => aiAction("tags") },
    { label: _t("Trova le cose da fare"), icon: "i-task", disabled: off, action: () => aiAction("tasks") },
  ], { alignRight: true });
}

/* ---------- readable copies in OneDrive ----------
   Besides its data file, every note is also written as an ordinary web page:
   App/Quaderno/Leggibili/<taccuino>/<titolo> [id].html, with its images and files taken from App/Quaderno/files/.
   They open with a double click on any PC, without Quaderno. The id -> path map is the synced "readmap" record,
   so a rename on any device removes the old copy. */
function safeName(s, fallback) {
  let n = String(s || "").replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).replace(/[. ]+$/, "");
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n += "_";
  return n || fallback;
}
async function blobToB64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}
const fStamp = new Intl.DateTimeFormat(L10N.locale, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
function odFolder(n) {
  if (n.trashed) return "Cestino";      // OneDrive folder names: never translated
  if (n.isTemplate) return "Modelli";
  return safeName(nbName(n.notebookId), "Senza taccuino");
}
function noteDoc(n, body) {
  const nb = n.trashed ? _t("Cestino") : containerName(n);
  const meta = [nb ? _t("Taccuino: ") + esc(nb) : "", n.createdAt ? _t("Creata ") + esc(fStamp.format(n.createdAt)) : "", n.updatedAt ? _t("Modificata ") + esc(fStamp.format(n.updatedAt)) : ""].filter(Boolean).join(" · ");
  const tags = (n.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("");
  return `<!doctype html><html lang="${L10N.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(n.title || _t("Senza titolo"))}</title><style>
body{font:17px/1.65 Georgia,"Times New Roman",serif;max-width:740px;margin:40px auto;padding:0 16px;color:#1a1f29;background:#fff}
h1.t{font:700 30px/1.2 "Segoe UI",system-ui,sans-serif;margin:0 0 8px}.m{font:13px "Segoe UI",system-ui,sans-serif;color:#646d7e;margin-bottom:28px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.tag{background:#eceff4;border-radius:99px;padding:1px 9px}img{max-width:100%;height:auto;border-radius:8px;display:block;margin:.6em 0}a{color:#2f54d4}
a.att{display:inline-block;border:1px solid #e2e6ed;border-radius:8px;padding:3px 10px;font:14px "Segoe UI",system-ui,sans-serif;color:#1a1f29;text-decoration:none}a.att::before{content:"\\1F4CE  "}
blockquote{border-left:3px solid #2f54d4;margin:.8em 0;padding-left:1em;color:#646d7e;font-style:italic}pre{background:#f4f6f9;padding:12px 14px;border-radius:8px;white-space:pre-wrap;font:14px/1.55 Consolas,monospace}
.c-red{color:#c53030}.c-orange{color:#c05621}.c-yellow{color:#a17a00}.c-green{color:#2f855a}.c-teal{color:#1f7a7a}.c-blue{color:#2b6cb0}.c-purple{color:#6b46c1}.c-pink{color:#c2337a}.c-brown{color:#8a5a2b}.c-gray{color:#718096}
mark{background:#fff0a3}hr{border:0;border-top:1px solid #e2e6ed;margin:1.4em 0}td,th{border:1px solid #e2e6ed;padding:4px 8px}table{border-collapse:collapse}[data-bd*="t"]{border-top:2.5px solid currentColor}[data-bd*="r"]{border-right:2.5px solid currentColor}[data-bd*="b"]{border-bottom:2.5px solid currentColor}[data-bd*="l"]{border-left:2.5px solid currentColor}
ul[data-type=checklist]{list-style:none;padding-left:.2em}ul[data-type=checklist]>li::before{content:"\\2610  "}ul[data-type=checklist]>li[data-checked=true]::before{content:"\\2611  "}ul[data-type=checklist]>li[data-checked=true]{text-decoration:line-through;color:#646d7e}
@media(prefers-color-scheme:dark){body{background:#12151b;color:#e6e9ef}.tag{background:#232835}pre{background:#181c24}mark{background:#5e5316}a{color:#84a0ff}a.att{color:#e6e9ef;border-color:#272c37}}
${paperCss(n)}
</style></head><body><h1 class="t">${esc(n.title || _t("Senza titolo"))}</h1><div class="m">${meta}${tags ? " " + tags : ""}</div>
${body}
</body></html>`;
}
/* Rewrites every attachment (images and attached files) through `mapEl(el) -> new url | null` and returns the body HTML. */
async function noteBody(html, mapEl) {
  const t = document.createElement("template");
  t.innerHTML = html || "";
  for (const el of [...t.content.querySelectorAll("img, a[data-asset], a[data-od]")]) {
    let url = null;
    try { url = await mapEl(el); } catch (e) { url = null; }
    if (url) el.setAttribute(el.tagName === "IMG" ? "src" : "href", url);
    if (el.classList.contains("voice") && el.getAttribute("href")) { const au = document.createElement("audio"); au.controls = true; au.preload = "none"; au.src = el.getAttribute("href"); el.before(au); }
    if (el.tagName === "A" && el.dataset.name) el.setAttribute("download", el.dataset.name);
    ["data-asset", "data-od", "data-size", "contenteditable"].forEach((a) => el.removeAttribute(a));
  }
  t.content.querySelectorAll("a[data-note]").forEach((a) => { a.removeAttribute("href"); a.removeAttribute("data-note"); });
  return t.innerHTML;
}
async function fetchEl(el) {
  if (el.dataset.od) return Files.blob(el.dataset.od);
  const src = el.getAttribute("src") || el.getAttribute("href");
  if (!src || !/^https:/.test(src)) return null;
  const r = await fetch(src);
  if (!r.ok) throw new Error("http " + r.status);
  return r.blob();
}

const OD = {
  busy: 0, err: "", last: 0, timers: new Map(), queue: Promise.resolve(), retry: new Set(),
  get avail() { return Store.mode === "cloud"; },
  get on() { return Store.mode === "cloud" && P().readable !== false; },
  init() {},
  onPut(id, data, prev) {
    if (!data) return;
    if (data.kind === "note") this.schedule(id);
    else if (data.kind === "notebook" && prev && prev.name !== data.name) notes().filter((n) => n.notebookId === id).forEach((n) => this.schedule(n.id));
  },
  schedule(id) {
    if (!this.on) return;
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => { this.timers.delete(id); this.enqueue(id); }, 4000));
  },
  enqueue(id) {
    this.busy++; this.render();
    const p = this.queue.then(() => (this.on ? this.syncNote(id) : false));
    this.queue = p.catch(() => {}).then(() => { this.busy--; this.render(); });
    return p;
  },
  map() { const m = S.items.get("readmap"); return { ...((m && m.paths) || {}) }; },
  async syncNote(id) {
    const n = S.items.get(id), map = this.map(), old = map[id];
    try {
      if (!n || n.kind !== "note") {
        if (old) { await Cloud.Drive.remove("Leggibili/" + old); delete map[id]; Store.put("readmap", { kind: "readmap", paths: map }); }
      } else {
        const folder = odFolder(n);
        const rel = folder + "/" + safeName(n.title, "Senza titolo") + " [" + id + "].html";
        const up = "../".repeat(rel.split("/").length);
        const body = await noteBody(n.html, async (el) => (el.dataset.od ? up + el.dataset.od.split("/").map(encodeURIComponent).join("/") : null));
        await Cloud.Drive.put("Leggibili/" + rel, noteDoc(n, body), { contentType: "text/html" });
        if (old && old !== rel) await Cloud.Drive.remove("Leggibili/" + old);
        if (old !== rel) { map[id] = rel; Store.put("readmap", { kind: "readmap", paths: map }); }
      }
      this.err = ""; this.last = Date.now(); this.retry.delete(id);
      return true;
    } catch (e) {
      this.retry.add(id);
      this.err = e && (e.code === "offline" || e.code === "reauth") ? "" : _t("non aggiornate");
      return false;
    }
  },
  retryNow() { if (this.on) [...this.retry].forEach((id) => this.enqueue(id)); },
  async syncAll() {
    if (!this.avail) return;
    if (P().readable === false) setPrefs({ readable: true });
    flushEditor();
    const list = notes();
    if (!list.length) { toast(_t("Non ci sono ancora note.")); return; }
    toast(_t("Aggiorno le copie leggibili in OneDrive…"));
    let ok = 0;
    for (const n of list) if (await this.enqueue(n.id)) ok++;
    toast(ok === list.length ? (ok === 1 ? _t("1 copia leggibile aggiornata") : ok + _t(" copie leggibili aggiornate")) + _t(" in OneDrive › App › Quaderno › Leggibili") : `${_t("Aggiornate")} ${ok} ${_t("copie su")} ${list.length}${_t(": riprovo appena possibile.")}`);
  },
  async toggle() {
    const on = P().readable !== false;
    setPrefs({ readable: !on });
    this.render();
    if (on) toast(_t("Copie leggibili disattivate. Quelle già create restano in OneDrive."));
    else this.syncAll();
  },
  async open(id) {
    const rel = this.map()[id];
    if (!rel) { toast(this.on ? _t("La copia leggibile di questa nota non è ancora pronta: riprova tra qualche secondo.") : _t("Le copie leggibili sono disattivate.")); return; }
    try { const m = await Cloud.Drive.meta("Leggibili/" + rel); if (m && m.webUrl) openUrl(m.webUrl); }
    catch (e) { toast(_t("Non riesco ad aprirla adesso.")); }
  },
  render() {
    const foot = $("#odFoot");
    if (!foot) return;
    foot.hidden = Store.mode !== "cloud";
    if (foot.hidden) return;
    const dot = $("#odDot"), txt = $("#odText"), btn = $("#odBtn");
    dot.className = "dot"; btn.hidden = true;
    foot.title = _t("Ogni nota è anche una pagina .html in OneDrive › App › Quaderno › Leggibili: si apre con un doppio clic, anche senza Quaderno.");
    if (P().readable === false) { txt.textContent = _t("Copie leggibili: disattivate"); return; }
    if (this.busy) { dot.classList.add("busy"); txt.textContent = _t("Copie leggibili: aggiorno…"); }
    else if (this.retry.size || this.err) { dot.classList.add("err"); txt.textContent = _t("Copie leggibili: da aggiornare"); btn.hidden = false; btn.textContent = _t("Riprova"); btn.onclick = () => this.retryNow(); }
    else { dot.classList.add("ok"); txt.textContent = _t("Copie leggibili in OneDrive"); }
  },
};

/* One note as a single .html file with its images inside, saved where the user wants. */
async function saveToOneDrive() {
  flushEditor();
  const n = S.items.get(ed.id);
  if (!n) return;
  await downloadNoteHtml(n);
  $("#toast").hidden = true;
}
async function downloadNoteHtml(n) {
  toast(_t("Preparo la pagina con gli allegati…"));
  const body = await noteBody(n.html, async (el) => { const b = await fetchEl(el); return b ? "data:" + (b.type || "application/octet-stream") + ";base64," + (await blobToB64(b)) : null; });
  saveBlob(safeName(n.title, "nota") + ".html", noteDoc(n, body), "text/html;charset=utf-8");
  return true;
}

/* ---------- Evernote import (.enex) ---------- */
function md5Hex(bytes) {
  const K = new Int32Array(64), R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  const len = bytes.length, nBlocks = ((len + 8) >>> 6) + 1, W = new Int32Array(nBlocks * 16);
  for (let i = 0; i < len; i++) W[i >> 2] |= bytes[i] << ((i % 4) * 8);
  W[len >> 2] |= 0x80 << ((len % 4) * 8);
  W[nBlocks * 16 - 2] = (len * 8) | 0;
  W[nBlocks * 16 - 1] = Math.floor(len / 536870912) | 0;
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  for (let o = 0; o < W.length; o += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const s = R[(i >> 4) * 4 + (i % 4)];
      const x = (a + f + K[i] + W[o + g]) | 0;
      a = d; d = c; c = b;
      b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  let hex = "";
  for (const v of [a0, b0, c0, d0]) for (let i = 0; i < 4; i++) hex += ((v >>> (i * 8)) & 255).toString(16).padStart(2, "0");
  return hex;
}
function b64ToBytes(s) {
  const bin = atob(String(s || "").replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function enexDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(String(s || "").trim());
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
}
const childText = (el, tag) => { const c = [...el.children].find((x) => x.localName === tag); return c ? c.textContent : ""; };

/* ENML (Evernote's note markup) -> HTML the editor understands. `media(hash, type)` returns the replacement HTML for an attachment. */
async function enmlToHtml(enml, media) {
  const src = String(enml || "")
    .replace(/<\?xml[^>]*>/gi, "").replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<(en-media|en-todo)\b([^>]*?)\/\s*>/gi, "<$1$2></$1>");
  const doc = new DOMParser().parseFromString(src, "text/html");
  const root = doc.querySelector("en-note") || doc.body;
  root.querySelectorAll("en-crypt").forEach((e) => { const p = doc.createElement("p"); p.textContent = "[Testo cifrato in Evernote: non importato]"; e.replaceWith(p); });
  for (const m of [...root.querySelectorAll("en-media")]) {
    const span = doc.createElement("span");
    span.innerHTML = await media((m.getAttribute("hash") || "").toLowerCase(), m.getAttribute("type") || "");
    m.replaceWith(...span.childNodes);
  }
  // Old-style checkboxes: <div><en-todo checked="true"></en-todo>text</div>
  for (const t of [...root.querySelectorAll("en-todo")]) {
    const checked = t.getAttribute("checked") === "true";
    const parent = t.parentElement;
    const block = parent && parent !== root && /^(DIV|P|LI)$/.test(parent.tagName) && parent.querySelectorAll("en-todo").length === 1 ? parent : null;
    if (!block) { t.replaceWith(doc.createTextNode(checked ? "☑ " : "☐ ")); continue; }
    t.remove();
    const li = doc.createElement("li");
    li.setAttribute("data-checked", checked ? "true" : "false");
    while (block.firstChild) li.appendChild(block.firstChild);
    if (block.tagName === "LI") { const ul = block.parentElement; block.replaceWith(li); if (ul && ul.tagName === "UL") ul.setAttribute("data-type", "checklist"); continue; }
    const prev = block.previousElementSibling;
    if (prev && prev.tagName === "UL" && prev.getAttribute("data-type") === "checklist" && prev.dataset.imp === "1") { prev.appendChild(li); block.remove(); }
    else { const ul = doc.createElement("ul"); ul.setAttribute("data-type", "checklist"); ul.dataset.imp = "1"; ul.appendChild(li); block.replaceWith(ul); }
  }
  // New-style checklists: <ul style="--en-todo:true"><li style="--en-checked:true">
  root.querySelectorAll("ul").forEach((ul) => {
    if (!/--en-todo\s*:\s*true/i.test(ul.getAttribute("style") || "")) return;
    ul.setAttribute("data-type", "checklist");
    [...ul.children].forEach((li) => { if (li.tagName === "LI") li.setAttribute("data-checked", /--en-checked\s*:\s*true/i.test(li.getAttribute("style") || "") ? "true" : "false"); });
  });
  // Evernote code blocks
  root.querySelectorAll("div").forEach((d) => {
    if (!/--en-codeblock\s*:\s*true/i.test(d.getAttribute("style") || "")) return;
    const pre = doc.createElement("pre");
    d.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
    d.querySelectorAll("div,p").forEach((b) => b.append("\n"));
    pre.textContent = d.textContent.replace(/\n+$/, "");
    d.replaceWith(pre);
  });
  // Highlight spans
  root.querySelectorAll("span[style]").forEach((s) => {
    if (!/--en-highlight|background-color\s*:\s*rgb\(255,\s*2[0-9]{2},\s*[0-9]{1,3}\)/i.test(s.getAttribute("style"))) return;
    const mk = doc.createElement("mark"); while (s.firstChild) mk.appendChild(s.firstChild); s.replaceWith(mk);
  });
  root.querySelectorAll("[data-imp]").forEach((e) => e.removeAttribute("data-imp"));
  return sanitize(root.innerHTML, true);
}

function enexNotes(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  if (doc.getElementsByTagName("parsererror").length || !doc.documentElement || doc.documentElement.localName !== "en-export") return null;
  return [...doc.documentElement.children].filter((n) => n.localName === "note");
}

async function importEnexNote(noteEl, notebookId, stats) {
  const res = new Map();
  [...noteEl.children].filter((c) => c.localName === "resource").forEach((r, i) => {
    const dataEl = [...r.children].find((c) => c.localName === "data");
    if (!dataEl) return;
    let bytes;
    try { bytes = b64ToBytes(dataEl.textContent); } catch (e) { return; }
    const attrs = [...r.children].find((c) => c.localName === "resource-attributes");
    const name = (attrs && childText(attrs, "file-name")) || "allegato-" + (i + 1);
    res.set(md5Hex(bytes), { bytes, mime: childText(r, "mime") || "application/octet-stream", name });
  });
  const media = async (hash, type) => {
    const r = res.get(hash);
    const name = r ? r.name : _t("allegato");
    if (r && Store.assets && r.bytes.length <= MAX_FILE) {
      try {
        const up = await Store.assets.upload(new File([r.bytes], name, { type: r.mime }));
        if (/^image\//.test(r.mime)) { stats.images++; return attachmentHtml(up.path, name, r.mime, up.sizeBytes); }
        stats.files++;
        return `<p>${attachmentHtml(up.path, name, r.mime, up.sizeBytes || r.bytes.length)}</p>`;
      } catch (e) {
        if (/^image\//.test(r.mime)) { stats.failedImages++; return `<p>${_t("[Immagine “")}${esc(name)}${_t("” non caricata]")}</p>`; }
      }
    }
    stats.attachments++;
    return `<p>📎 ${esc(name)} <i>${_t("(allegato di Evernote non importato)")}</i></p>`;
  };
  const title = childText(noteEl, "title").trim().slice(0, 300);
  const html = await enmlToHtml(childText(noteEl, "content"), media);
  const tags = [...new Set([...noteEl.children].filter((c) => c.localName === "tag").map((t) => t.textContent.trim().slice(0, 40)).filter(Boolean))];
  const created = enexDate(childText(noteEl, "created")) || Date.now();
  const updated = enexDate(childText(noteEl, "updated")) || created;
  const na = [...noteEl.children].find((c) => c.localName === "note-attributes");
  const remAt = na ? enexDate(childText(na, "reminder-time")) : 0;
  const remDone = na ? !!enexDate(childText(na, "reminder-done-time")) : false;
  const data = { kind: "note", title, html, notebookId, tags, pinned: false, trashed: false, reminder: remAt || null, reminderDone: remAt ? remDone : false, createdAt: created, updatedAt: updated, source: "evernote", importKey: norm(title) + "|" + created };
  if (JSON.stringify(data).length > MAX_DOC) {
    const t = document.createElement("template"); t.innerHTML = html;
    t.content.querySelectorAll("p,li,h1,h2,h3,div,blockquote,pre,br,tr").forEach((e) => e.append("\n"));
    const lines = (t.content.textContent || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    data.html = lines.map((l) => "<p>" + esc(l) + "</p>").join("");
    if (JSON.stringify(data).length > MAX_DOC) data.html = data.html.slice(0, MAX_DOC - 20000).replace(/<[^>]*$/, "") + _t("<p><i>[Nota troppo lunga: il resto non è stato importato]</i></p>");
    stats.shortened++;
  }
  return data;
}

let importing = false;
async function importEnexFiles(files) {
  if (S.readOnly || importing || !files.length) return;
  importing = true;
  flushEditor();
  const stats = { notes: 0, skipped: 0, images: 0, files: 0, failedImages: 0, attachments: 0, shortened: 0, badFiles: [] };
  const known = new Set(notes().map((n) => n.importKey).filter(Boolean));
  let lastNb = null;
  try {
    for (const file of files) {
      let list = null;
      try { list = enexNotes(await file.text()); } catch (e) { list = null; }
      if (!list) { stats.badFiles.push(file.name); continue; }
      const nbLabel = (file.name.replace(/\.enex$/i, "").trim() || _t("Evernote")).slice(0, 80);
      let nb = notebooks().find((b) => norm(b.name) === norm(nbLabel));
      if (!nb) { const id = newId("b"); Store.put(id, { kind: "notebook", name: nbLabel, createdAt: Date.now() }); nb = { id }; }
      lastNb = nb.id;
      for (let i = 0; i < list.length; i++) {
        toast(`${_t("Importo “")}${nbLabel}”: ${i + 1} ${_t("di")} ${list.length}…`);
        const data = await importEnexNote(list[i], nb.id, stats);
        if (known.has(data.importKey)) { stats.skipped++; continue; }
        known.add(data.importKey);
        Store.put(newId("n"), data);
        stats.notes++;
        while (Store.inflight.size >= 8) await sleep(150);
        if (stats.notes % 20 === 0) renderAll();
      }
    }
  } finally { importing = false; }
  const parts = [stats.notes === 1 ? _t("1 nota importata") : stats.notes + _t(" note importate")];
  if (stats.images) parts.push(stats.images + _t(" immagini"));
  if (stats.files) parts.push(stats.files + _t(" file allegati"));
  if (stats.skipped) parts.push(stats.skipped + _t(" già presenti saltate"));
  if (stats.attachments) parts.push(stats.attachments + _t(" allegati non importati"));
  if (stats.failedImages) parts.push(stats.failedImages + _t(" immagini non caricate"));
  if (stats.shortened) parts.push(stats.shortened + _t(" note semplificate perché troppo lunghe"));
  if (stats.badFiles.length) parts.push(_t("file non validi: ") + stats.badFiles.join(", "));
  if (lastNb) setFilter({ type: "notebook", id: lastNb }); else renderAll();
  await ask({ title: stats.notes ? _t("Importazione completata") : _t("Nessuna nota importata"), text: parts.join(" · ") + ".", ok: "OK" });
}

async function startImport() {
  if (S.readOnly) return;
  closeDrawer();
  const go = await ask({ title: _t("Importa da Evernote"), text: _t("Nell'app desktop di Evernote, fai clic destro su un taccuino → Esporta taccuino → formato ENEX. Poi scegli qui uno o più file .enex: ognuno diventa un taccuino con lo stesso nome. Immagini e allegati (PDF, testo, video…) vengono importati; i formati non supportati restano solo come nome."), ok: _t("Scegli file .enex") });
  if (go) $("#enexInput").click();
}

/* ---------- samples (only on request) ---------- */
function addSamples() {
  if (S.readOnly) return;
  const now = Date.now(), nb = newId("b");
  Store.put(nb, { kind: "notebook", name: _t("Esempi"), createdAt: now });
  const mk = (title, html, tags, extra = {}) => {
    const id = newId("n");
    Store.put(id, { kind: "note", title, html, notebookId: nb, tags, pinned: false, trashed: false, createdAt: now - (extra.ago || 0), updatedAt: now - (extra.ago || 0), ...extra.p });
    return id;
  };
  mk(_t("Idee per il weekend"), _t("<h2>Sabato</h2><p>Mercato contadino la mattina, poi giro in bici lungo il fiume.</p><h2>Domenica</h2><blockquote>Prenotare il ristorante entro venerdì.</blockquote><p>Libri da portare: <i>Le città invisibili</i>, quaderno degli schizzi.</p>"), ["personale"], { ago: 7200000 });
  const shop = mk(_t("Lista della spesa"), _t('<ul data-type="checklist"><li data-checked="true">Pane integrale</li><li data-checked="false">Pomodori San Marzano</li><li data-checked="false">Parmigiano 24 mesi</li><li data-checked="false">Caffè</li></ul>'), ["casa"], { ago: 3600000, p: { pinned: true, reminder: now + 3 * 3600000, reminderDone: false } });
  const first = mk(_t("Benvenuto in Quaderno (esempio)"), `<p>${_t("Questa è una")} <b>${_t("nota di esempio")}</b>${_t(". Puoi modificarla, spostarla in un altro taccuino o eliminarla.")}</p><h2>${_t("Cose da provare")}</h2><ul data-type="checklist"><li data-checked="true">${_t("Creare una nota con")} <b>${_t("Alt+N")}</b></li><li data-checked="false">${_t("Aggiungere un tag qui sopra")}</li><li data-checked="false">${_t("Cercare con")} <b>${_t("Ctrl+K")}</b>${_t(", anche con")} <code>tag:casa</code> ${_t("o")} <code>todo:false</code></li><li data-checked="false">${_t("Evidenziare una")} <mark>${_t("parola importante")}</mark> ${_t("o")} <span class="c-blue">${_t("colorarla")}</span></li><li data-checked="false">${_t("Impostare un promemoria con la campanella in alto")}</li></ul><p>${_t("Questa nota rimanda alla")} <a href="#nota-${shop}" data-note="${shop}">${_t("Lista della spesa")}</a>${_t(": aprila e in fondo vedrai “Collegata da”.")}</p><table><tbody><tr><th>${_t("Scorciatoia")}</th><th>${_t("Cosa fa")}</th></tr><tr><td>${_t("Alt+N")}</td><td>${_t("Nuova nota")}</td></tr><tr><td>${_t("Ctrl+K")}</td><td>${_t("Cerca")}</td></tr><tr><td>Tab</td><td>${_t("Cella successiva / rientro")}</td></tr></tbody></table><p>${_t("Le note si salvano da sole mentre scrivi.")}</p>`, ["guida"]);
  addTask({ title: _t("Prenotare il ristorante"), due: addDays(todayStr(), 1) });
  addTask({ title: _t("Comprare il caffè"), noteId: shop });
  addEvent({ title: _t("Mercato contadino"), date: addDays(todayStr(), (13 - new Date().getDay()) % 7 || 7), time: "09:00" });
  S.filter = { type: "notebook", id: nb };
  showView();
  openNote(first);
}

/* ---------- PIN lock (design: docs/superpowers/specs/2026-11-25-pin-design.md) ----------
   One PIN for every device: prefs.pin = { s: salt, h: PBKDF2-SHA256 hash, n: digits } (synced like any preference).
   It keeps curious people out of an unlocked PC or phone; the notes on the device are not encrypted.
   Locks: at opening; when Quaderno goes to the background (minimised, another app, screen off) for the chosen
   time (prefs.pinDelay seconds, 0 = at once); when another window stays in front for at least 30 seconds;
   after 10 minutes open but not used (no touch, click, key or scroll), also when the page was asleep meanwhile.
   The failed-attempts counter belongs to this device. */
const PIN_ITER = 150000, PIN_DELAYS = [[0, _t("Subito")], [60, _t("Dopo 1 minuto")], [300, _t("Dopo 5 minuti")], [900, _t("Dopo 15 minuti")]];
const PIN_IDLE = 10 * 60000, PIN_BLUR = 30000;
const b64e = (u8) => btoa(String.fromCharCode(...u8));
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function pinHash(pin, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return b64e(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PIN_ITER }, key, 256)));
}
const PIN = {
  locked: document.documentElement.classList.contains("pin-locked"), typed: "", resetOk: false, busy: false,
  awayAt: 0, blurAt: 0, lastAct: Date.now(), graceUntil: 0,
  get rec() { const p = P().pin; return p && typeof p.h === "string" && typeof p.s === "string" ? p : null; },
  get on() { return !!this.rec; },
  get delay() { const d = +P().pinDelay; return PIN_DELAYS.some(([v]) => v === d) ? d : 0; },
  /* keeps the early lock in index.html in step with the synced preference */
  watch() { lsSet("quaderno.pinon", this.on ? "1" : ""); if (!this.on && this.locked) this.unlock(); },
  async check(pin) { const r = this.rec; return !!r && (await pinHash(pin, b64d(r.s))) === r.h; },
  async make(pin) { const s = crypto.getRandomValues(new Uint8Array(16)); return { s: b64e(s), h: await pinHash(pin, s), n: pin.length }; },
  fails() { try { return JSON.parse(lsGet("quaderno.pinfail") || "null") || { n: 0, until: 0 }; } catch (e) { return { n: 0, until: 0 }; } },
  lock() {
    if (!this.on || this.locked) return;
    flushEditor(); closeMenu(); if (!$("#palette").hidden) closePalette();
    if (typeof stopVoice === "function") stopVoice();
    WALLET.forget();
    this.locked = true; this.typed = "";
    document.documentElement.classList.add("pin-locked");
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.draw();
  },
  unlock() {
    this.locked = false; this.typed = ""; this.lastAct = Date.now(); this.awayAt = this.blurAt = 0;
    document.documentElement.classList.remove("pin-locked");
  },
  draw(msg, err) {
    const n = (this.rec && this.rec.n) || 4, f = this.fails(), wait = Math.max(0, Math.ceil((f.until - Date.now()) / 1000));
    $("#lockDots").innerHTML = Array.from({ length: Math.max(n, this.typed.length) }, (_, i) => `<i class="${i < this.typed.length ? "on" : ""}"></i>`).join("");
    const m = $("#lockMsg");
    m.textContent = wait ? `${_t("Troppi tentativi: riprova tra")} ${wait} ${_t("secondi.")}` : msg || (S.ready ? _t("Scrivi il PIN per aprire le note.") : _t("Apro Quaderno…"));
    m.classList.toggle("err", !!(err || wait));
    $$("#lockPad button").forEach((b) => (b.disabled = !!wait || this.busy));
    $("#lockForgot").hidden = !S.ready;
    if (wait) { clearTimeout(this.tick); this.tick = setTimeout(() => this.draw(), 1000); }
  },
  key(k) {
    if (!this.locked || this.busy || this.fails().until > Date.now()) return;
    const n = (this.rec && this.rec.n) || 8;
    if (k === "del") this.typed = this.typed.slice(0, -1);
    else if (k === "ok") { if (this.typed.length >= 4) this.try(); return; }
    else if (/^\d$/.test(k) && this.typed.length < 8) this.typed += k;
    this.draw();
    if (this.typed.length >= n && this.rec) this.try();
  },
  async try() {
    if (!S.ready || !this.rec) { this.draw(_t("Un momento: sto aprendo le note…")); return; }
    this.busy = true; this.draw(_t("Controllo…"));
    const ok = await this.check(this.typed);
    this.busy = false;
    if (ok) { lsSet("quaderno.pinfail", ""); this.unlock(); return; }
    const f = this.fails(); f.n++;
    if (f.n >= 5) f.until = Date.now() + 30000 * Math.pow(2, Math.min(f.n - 5, 6));
    lsSet("quaderno.pinfail", JSON.stringify(f));
    this.typed = "";
    const d = $("#lockDots"); d.classList.remove("shake"); void d.offsetWidth; d.classList.add("shake");
    this.draw(f.n < 5 ? `${_t("PIN sbagliato. Ancora")} ${5 - f.n} ${5 - f.n === 1 ? _t("tentativo") : _t("tentativi")} ${_t("prima di una breve attesa.")}` : "", true);
  },
  /* opening a file chooser, a Google or Microsoft window: coming back within 2 minutes does not lock */
  grace() { this.graceUntil = Date.now() + 120000; },
  away() { if (!this.on || this.locked) return; this.awayAt = Date.now(); if (this.delay === 0 && Date.now() >= this.graceUntil) this.lock(); },
  back() {
    if (!this.on || this.locked || !this.awayAt) return;
    const gone = Date.now() - this.awayAt; this.awayAt = 0;
    if (Date.now() < this.graceUntil && gone < 120000) return;
    if (gone >= this.delay * 1000) this.lock();
  },
};
document.addEventListener("visibilitychange", () => (document.hidden ? PIN.away() : PIN.back()));
addEventListener("blur", () => { if (!document.hidden) PIN.blurAt = Date.now(); });
addEventListener("focus", () => {
  const t = PIN.blurAt; PIN.blurAt = 0;
  if (!t || !PIN.on || PIN.locked || Date.now() < PIN.graceUntil) return;
  if (Date.now() - t >= Math.max(PIN_BLUR, PIN.delay * 1000)) PIN.lock();
});
["pointerdown", "keydown", "wheel", "touchstart"].forEach((ev) => addEventListener(ev, () => { PIN.lastAct = Date.now(); }, { capture: true, passive: true }));
/* Unused for 10 minutes: checked every 15 s, and again whenever the page wakes up (phones pause timers in the background). */
const pinIdle = () => { if (PIN.on && !PIN.locked && Date.now() - PIN.lastAct >= PIN_IDLE) PIN.lock(); };
setInterval(pinIdle, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) pinIdle(); });
addEventListener("focus", pinIdle);
addEventListener("pageshow", pinIdle);
document.addEventListener("click", (e) => { if (e.target && e.target.matches && e.target.matches('input[type="file"]')) PIN.grace(); }, true);
$("#lockPad").addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b && !b.disabled) PIN.key(b.dataset.k); });
document.addEventListener("keydown", (e) => {
  if (!PIN.locked || !$("#modal").hidden) return;
  e.stopPropagation();
  if (/^\d$/.test(e.key)) { e.preventDefault(); PIN.key(e.key); }
  else if (e.key === "Backspace") { e.preventDefault(); PIN.key("del"); }
  else if (e.key === "Enter") { e.preventDefault(); PIN.key("ok"); }
  else if (e.key !== "Tab") e.preventDefault();
}, true);
$("#lockForgot").onclick = async () => {
  const cloud = Store.mode === "cloud", who = (Cloud.Auth.account || {}).username || "";
  $("#modal").classList.add("pin-ask");
  const r = await dialog(cloud
    ? { title: _t("PIN dimenticato?"), text: `${_t("Per scegliere un nuovo PIN, accedi di nuovo al tuo account Microsoft")}${who ? " (" + who + ")" : ""}${_t(": ti verrà chiesta la password. Le note restano come sono.")}`, ok: _t("Vai all'accesso Microsoft") }
    : { title: _t("PIN dimenticato?"), text: _t("Stai usando Quaderno solo su questo dispositivo: senza un account non c'è modo di verificare chi sei. L'unica strada è cancellare le note da questo dispositivo e ricominciare. Se hai un backup, dopo potrai ripristinarlo."), ok: _t("Cancella le note da questo dispositivo"), danger: true });
  $("#modal").classList.remove("pin-ask");
  if (!r) return;
  if (cloud) { flushEditor(); try { await Cloud.Auth.signIn({ hint: who, reset: true }); } catch (e) { PIN.draw(_t("Non riesco ad aprire l'accesso Microsoft adesso."), true); } return; }
  await Store.wipeLocal();
  ["quaderno.mode", "quaderno.last", "quaderno.pinon", "quaderno.pinfail"].forEach((k) => lsSet(k, ""));
  location.reload();
};
/* Asks a new PIN twice (4–8 digits). Returns the record for prefs.pin, or null. */
async function askNewPin(title, text) {
  const p = dialog({ title, text, fields: [{ name: "a", label: _t("Nuovo PIN (da 4 a 8 cifre)"), type: "password" }, { name: "b", label: _t("Scrivilo di nuovo"), type: "password" }], ok: _t("Salva il PIN") });
  ["#mf0", "#mf1"].forEach((s) => { const i = $(s); i.inputMode = "numeric"; i.maxLength = 8; i.autocomplete = "off"; i.pattern = "[0-9]*"; });
  const r = await p;
  if (!r) return null;
  const a = String(r.values.a || "").trim(), b = String(r.values.b || "").trim();
  if (!/^\d{4,8}$/.test(a)) { toast(_t("Il PIN deve avere da 4 a 8 cifre, solo numeri.")); return null; }
  if (a !== b) { toast(_t("I due PIN non sono uguali: riprova.")); return null; }
  return PIN.make(a);
}
async function askCurrentPin(title) {
  const p = dialog({ title, text: _t("Per sicurezza scrivi il PIN attuale."), fields: [{ name: "a", label: _t("PIN attuale"), type: "password" }], ok: _t("Continua") });
  const i = $("#mf0"); i.inputMode = "numeric"; i.maxLength = 8; i.autocomplete = "off";
  const r = await p;
  if (!r) return false;
  if (PIN.fails().until > Date.now()) { toast(_t("Troppi tentativi: aspetta qualche secondo e riprova.")); return false; }
  if (await PIN.check(String(r.values.a || "").trim())) { lsSet("quaderno.pinfail", ""); return true; }
  const f = PIN.fails(); f.n++; if (f.n >= 5) f.until = Date.now() + 30000 * Math.pow(2, Math.min(f.n - 5, 6));
  lsSet("quaderno.pinfail", JSON.stringify(f));
  toast(_t("PIN sbagliato."));
  return false;
}
async function setPinFlow() {
  const local = Store.mode !== "cloud";
  const rec = await askNewPin(_t("Imposta un PIN"), _t("Il PIN serve ad aprire Quaderno su tutti i tuoi dispositivi e viene chiesto quando torni all'app dopo averla lasciata.") + (local ? _t("\n\nAttenzione: usi Quaderno solo su questo dispositivo. Se dimentichi il PIN non c'è modo di recuperarlo: dovrai cancellare le note e ripartire da un backup.") : _t("\n\nSe lo dimentichi, lo cambi accedendo di nuovo al tuo account Microsoft.")));
  if (!rec) return;
  setPrefs({ pin: rec }); PIN.watch(); lsSet("quaderno.pinfail", "");
  toast(`${_t("PIN attivo. Blocco:")} ${PIN_DELAYS.find(([v]) => v === PIN.delay)[1].toLowerCase()} ${_t("quando lasci Quaderno.")}`);
}
function pinMenu(anchor) {
  if (!PIN.on) { setPinFlow(); return; }
  const cur = PIN_DELAYS.find(([v]) => v === PIN.delay)[1];
  openMenu(anchor, [
    { head: _t("Blocco con PIN: attivo") },
    { label: _t("Blocca adesso"), icon: "i-hide", action: () => PIN.lock() },
    { label: _t("Quando bloccare…"), icon: "i-clock", k: cur, action: () => openMenu(anchor, [{ head: _t("Blocca quando lasci Quaderno") }, ...PIN_DELAYS.map(([v, l]) => ({ label: l, icon: "i-clock", k: v === PIN.delay ? "✓" : "", action: () => { setPrefs({ pinDelay: v }); toast(_t("Blocco: ") + l.toLowerCase() + _t(" quando lasci Quaderno.")); } }))]) },
    { label: _t("Cambia PIN…"), icon: "i-edit", action: async () => { if (!(await askCurrentPin(_t("Cambia PIN")))) return; const rec = await askNewPin(_t("Nuovo PIN"), ""); if (rec) { setPrefs({ pin: rec }); PIN.watch(); toast(_t("PIN cambiato su tutti i dispositivi.")); } } },
    { label: _t("Rimuovi PIN"), icon: "i-trash", danger: true, action: async () => { if (!(await askCurrentPin(_t("Rimuovi PIN")))) return; setPrefs({ pin: null }); PIN.watch(); toast(_t("PIN rimosso: Quaderno si apre senza blocco.")); } },
  ]);
}

/* ---------- ready ---------- */
function onReady() {
  S.ready = true;
  S.filter = { type: "home" };                       // Quaderno always opens on Home
  PIN.watch();
  if (PIN.resetOk) {
    PIN.resetOk = false; PIN.unlock(); lsSet("quaderno.pinfail", "");
    setTimeout(async () => {
      const rec = await askNewPin(_t("Scegli un nuovo PIN"), _t("Hai confermato la password del tuo account Microsoft: ora scegli il nuovo PIN, valido su tutti i dispositivi."));
      if (rec) { setPrefs({ pin: rec }); PIN.watch(); toast(_t("Nuovo PIN salvato su tutti i dispositivi.")); }
      else toast(_t("PIN non cambiato: resta quello di prima. Puoi cambiarlo da menu del tuo nome › Blocco con PIN."));
    }, 500);
  } else if (PIN.on) { PIN.locked = false; PIN.lock(); }
  else PIN.unlock();
  $("#sort").value = S.sort;
  if (lsGet("quaderno.rail") === "1") app.classList.add("rail");
  showView();
  if (!isNarrow()) {
    const last = lsGet("quaderno.last");
    const vis = visibleNotes();
    const pick = vis.find((n) => n.id === last) || vis[0];
    if (pick) openNote(pick.id);
  }
  updateImageTool();
  updateSync();
}

/* ---------- events ---------- */
$("#btnNew").onclick = (e) => newMenu(e.currentTarget);
$("#btnNew2").onclick = () => newNote();
["#btnSketch", "#btnSketch2"].forEach((s) => ($(s).onclick = () => openSketch()));
["#btnVoice", "#btnVoice2"].forEach((s) => ($(s).onclick = () => recordVoice("new")));
$("#btnRem").onclick = () => { closeDrawer(); setFilter({ type: "reminders" }); };
$("#btnMute").onclick = (e) => { e.stopPropagation(); muteMenu($("#btnMute")); };
setInterval(updateMuteBtn, 30000);
$("#btnSearch").onclick = () => openPalette();
$("#btnAcct").onclick = (e) => acctMenu(e.currentTarget);
$("#btnCollapse").onclick = toggleRail;
$("#enexInput").addEventListener("change", (e) => { const fs = [...e.target.files]; e.target.value = ""; importEnexFiles(fs); });
$("#btnMenu").onclick = openDrawer;
$("#scrim").onclick = closeDrawer;
$("#btnBack").onclick = () => { flushEditor(); discardIfEmpty(ed.id); setView("list"); renderList(); };

$("#nav").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.add === "nb") { addNotebook(); return; }
  if (b.dataset.add === "space") { addSpace(); return; }
  if (b.id === "btnMoreNav") { openMoreMenu(b); return; }
  if (b.dataset.stack) {                                // a stack opens and closes in place; with the narrow rail menu there is no room, so the Taccuini page opens
    if (app.classList.contains("rail")) { setFilter({ type: "notebooks" }); return; }
    setStackOpen(b.dataset.stack, !isOpen("stack:" + b.dataset.stack));
    return;
  }
  if (b.dataset.toggle && b.dataset.toggle.startsWith("stack:")) { setStackOpen(b.dataset.toggle.slice(6), !isOpen(b.dataset.toggle)); return; }
  const inStack = b.dataset.nb && b.closest("[data-stack-kids]");
  if (inStack) { rollUp(inStack.dataset.stackKids).then(() => { keepStacks(""); handleAction(b); }); return; }
  handleAction(b);
});
$("#nav").addEventListener("contextmenu", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const pt = { x: e.clientX, y: e.clientY };
  let items = null;
  if (b.dataset.nb) items = notebookMenu(b.dataset.nb);
  else if (b.dataset.space) items = notebookMenu(b.dataset.space);
  else if (b.dataset.tag) items = tagMenu(b.dataset.tag);
  else if (b.dataset.stack) items = stackMenu(b.dataset.stack);
  else if (b.dataset.note) items = [{ label: _t("Apri"), icon: "i-notes", action: () => goNote(b.dataset.note) }, { label: _t("Togli dalle scorciatoie"), icon: "i-star", disabled: S.readOnly, action: () => patchNote(b.dataset.note, { pinned: false }, false) }];
  else if (b.dataset.sec) items = sectionMenu(b.dataset.sec);
  if (!items) return;
  e.preventDefault();
  openMenu(pt, items);
});

pagePane.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) {
    const d = b.dataset;
    if (d.pg === "menu") return openDrawer();
    if (d.pg === "hero-next") { HERO.next(); renderPage(true); return; }
    if (d.url) { if (/^https:\/\//.test(d.url)) openUrl(d.url); return; }
    if (d.pg === "wx-set") return chooseCity();
    if (d.pg === "ol-connect") return calWhich() === "other" ? connectCalendar(calWho()) : connectOutlook();
    if (d.pg === "ol-account") return calendarAccount();
    if (d.pg === "ol-cals") return pickCalendars();
    if (d.pg === "g-connect") return gConnect();
    if (d.pg === "g-cals") return gPickCalendars();
    if (d.pg === "g-account") return googleAccount();
    if (d.pg === "todo-sync") { TODO.sync(true); renderPage(); return; }
    if (d.pg === "todo-connect") { todoConnect(); return; }
    if (d.pg === "todo-off") { todoDisconnect(); return; }
    if (d.pg === "g-refresh") { if (!Cloud.GAuth.valid(Cloud.G_SCOPES.cal)) return gConnect(); GG.tried = 0; GG.ensure(todayStr(), addDays(todayStr(), 14), true); toast(_t("Aggiorno Google Calendar…")); return; }
    if (d.pg === "ol-refresh") { OL.state = OL.state === "ok" ? "ok" : ""; OL.ensure(todayStr(), addDays(todayStr(), 14), true); toast(_t("Aggiorno il calendario di Outlook…")); return; }
    if (d.pg === "ol-on") { setPrefs({ outlook: true }); renderPage(true); return; }
    if (d.pg === "wx-menu") return wxMenu(b);
    if (d.grip || d.wgrip) return; // dragging is handled by the pointer events below
    if (d.untile) { const un = S.items.get(d.untile); if (un && un.home) patchNote(d.untile, { home: null }, false); setHome(homeIds().filter((x) => x !== d.untile)); toast(_t("Tolta dalla Home: la nota resta in Note.")); return; }
    if (d.pg === "home-add") return homeAdd();
    if (d.pg === "home-reset") { setPrefs({ homeNotes: null }); renderPage(true); toast(_t("La Home mostra di nuovo le note più recenti")); return; }
    if (d.pg === "home-autosize") { setPrefs({ homeBox: null }); renderPage(true); return; }
    if (d.pg === "new-note") { const ids = P().homeNotes; const id = newNote(); if (id && Array.isArray(ids)) setPrefs({ homeNotes: [id, ...ids].slice(0, 80) }); return; }
    if (d.pg === "new-sketch") return openSketch();
    if (d.pg === "new-voice") return recordVoice("new");
    if (d.pg === "new-event") return newEvent();
    if (d.pg === "new-nb") return addNotebook();
    if (d.pg === "new-space") return addSpace();
    if (d.pg === "upload") return $("#fileNew").click();
    if (d.pg === "scratch-note") {
      const txt = ($("#scratch") && $("#scratch").value || "").trim();
      if (!txt) { toast(_t("Il blocco appunti è vuoto.")); return; }
      setPrefs({ scratch: "" });
      newNote({ title: _t("Appunti del ") + fFull.format(new Date()), html: txt.split(/\n{2,}/).map((p) => "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>").join("") });
      return;
    }
    if (calAction(b) || nbAction(b)) return;
    if (d.fk) { S.filesKind = d.fk; renderPage(true); return; }
    if (d.menuNb) return openMenu(b, notebookMenu(d.menuNb), { alignRight: true });
    if (d.menuSpace) return openMenu(b, notebookMenu(d.menuSpace), { alignRight: true });
    if (d.menuTag) return openMenu(b, tagMenu(d.menuTag), { alignRight: true });
    if (d.menuStack) return openMenu(b, stackMenu(d.menuStack), { alignRight: true });
    if (handleAction(b)) return;
    return;
  }
  const day = e.target.closest("[data-day]");
  if (day && !S.readOnly) {
    let tm = "";
    if (day.classList.contains("cx-g-col")) { const r = day.getBoundingClientRect(), m = Math.min(1410, Math.max(0, Math.floor((e.clientY - r.top) / CX_H * 2) * 30)); tm = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
    newEvent(day.dataset.day, "", tm);
  }
});
pagePane.addEventListener("input", (e) => { if (e.target.id === "nbFind") nbFilter(e.target.value); });
pagePane.addEventListener("pointerdown", (e) => {
  const wg = e.target.closest("[data-wgrip]");
  if (wg && !S.readOnly && e.button <= 0) {
    e.preventDefault();
    const w = wg.closest("[data-wbox]");
    drag = { wbox: w, tile: w, box: w.parentElement, pid: e.pointerId, moved: false };
    try { wg.setPointerCapture(e.pointerId); } catch (er) {}
    w.classList.add("dragging");
    return;
  }
  const g = e.target.closest("[data-grip]");
  if (!g || S.readOnly || e.button > 0) return;
  e.preventDefault();
  const tile = g.closest(".tile");
  drag = { tile, box: tile.parentElement, pid: e.pointerId, moved: false };
  try { g.setPointerCapture(e.pointerId); } catch (er) {}
  tile.classList.add("dragging");
});
pagePane.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  if (drag.wbox) {
    const o = el && el.closest("[data-wbox]");
    if (!o || o === drag.wbox || o.parentElement !== drag.box) return;
    // side by side: the middle of the box decides left or right; otherwise above or below
    const r = o.getBoundingClientRect(), side = Math.abs(r.top - drag.wbox.getBoundingClientRect().top) < 8;
    const before = side ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
    if ((before ? o.previousElementSibling : o.nextElementSibling) === drag.wbox) return;
    if (before) o.before(drag.wbox); else o.after(drag.wbox);
    drag.moved = true;
    return;
  }
  const t = el && el.closest(".tile");
  if (!t || t === drag.tile || t.parentElement !== drag.box) return;
  const tiles = $$(".tile", drag.box);
  if (tiles.indexOf(drag.tile) < tiles.indexOf(t)) t.after(drag.tile); else t.before(drag.tile);
  drag.moved = true;
});
function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.pid)) return;
  const d = drag; drag = null;
  d.tile.classList.remove("dragging");
  if (d.wbox) { if (d.moved) { saveHomeOrder($$("[data-wbox]", d.box).map((w) => w.dataset.wbox)); toast(_t("Ordine della Home salvato")); } return; }
  if (d.moved) { setHome($$(".tile", d.box).map((t) => t.dataset.tile)); toast(_t("Ordine della Home salvato")); }
}
pagePane.addEventListener("pointerup", endDrag);
pagePane.addEventListener("pointercancel", endDrag);
pagePane.addEventListener("keydown", (e) => {
  const wg = e.target.closest && e.target.closest("[data-wgrip]");
  if (wg && /^Arrow/.test(e.key) && !S.readOnly) {
    e.preventDefault();
    const ks = $$("[data-wbox]", pagePane).map((w) => w.dataset.wbox), i = ks.indexOf(wg.dataset.wgrip), j = i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1);
    if (i < 0 || j < 0 || j >= ks.length) return;
    [ks[i], ks[j]] = [ks[j], ks[i]];
    saveHomeOrder(ks); // renderPage keeps the focus on the handle
    return;
  }
  const g = e.target.closest && e.target.closest("[data-grip]");
  if (g && /^Arrow/.test(e.key) && !S.readOnly) {
    e.preventDefault();
    const ids = homeIds(), i = ids.indexOf(g.dataset.grip), j = i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1);
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setHome(ids);
    const ng = $(`[data-grip="${CSS.escape(g.dataset.grip)}"]`, pagePane);
    if (ng) ng.focus();
    return;
  }
  const day = e.target.closest && e.target.closest("[data-day]");
  if (day && e.target === day && (e.key === "Enter" || e.key === " ") && !S.readOnly) { e.preventDefault(); newEvent(day.dataset.day); }
});
pagePane.addEventListener("submit", (e) => {
  const form = e.target.closest("form[data-form]");
  if (!form) return;
  e.preventDefault();
  const t = form.elements.t.value.trim();
  if (!t) return;
  addTask({ title: t, due: form.elements.d ? form.elements.d.value : "", noteId: form.elements.n ? form.elements.n.value : "" });
  const kind = form.dataset.form;
  renderPage(true);
  const inp = $(`form[data-form="${kind}"] [name=t]`, pagePane);
  if (inp) inp.focus();
  toast(_t("Attività aggiunta"));
});
let scratchTimer;
pagePane.addEventListener("input", (e) => {
  if (e.target.id !== "scratch") return;
  clearTimeout(scratchTimer);
  const v = e.target.value;
  scratchTimer = setTimeout(() => setPrefs({ scratch: v.slice(0, 20000) }), 700);
});
pagePane.addEventListener("focusout", () => setTimeout(() => { if (S.pageStale && !pagePane.contains(document.activeElement)) renderPage(); }, 0));
pagePane.addEventListener("contextmenu", (e) => {
  const b = e.target.closest("[data-nb],[data-tag],[data-space]");
  if (!b) return;
  e.preventDefault();
  openMenu({ x: e.clientX, y: e.clientY }, b.dataset.nb ? notebookMenu(b.dataset.nb) : b.dataset.space ? notebookMenu(b.dataset.space) : tagMenu(b.dataset.tag));
});

$("#edLinks").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) handleAction(b); });

noteList.addEventListener("click", (e) => {
  const card = e.target.closest(".card");
  if (card) { openNote(card.dataset.id); return; }
  const act = e.target.closest("[data-act]");
  if (!act) return;
  const a = act.dataset.act;
  if (a === "new") newNote();
  else if (a === "samples") addSamples();
  else if (a === "import") startImport();
  else if (a === "from-tpl") newFromTemplate();
});

$("#listActions").addEventListener("click", async (e) => {
  const act = e.target.closest("[data-act]");
  if (!act) return;
  const f = S.filter, a = act.dataset.act;
  if (a === "nb-menu" || a === "space-menu") openMenu(act, notebookMenu(f.id), { alignRight: true });
  else if (a === "from-tpl") newFromTemplate();
  else if (a === "empty-trash") {
    const tr = notes().filter((n) => n.trashed);
    const ok = await ask({ title: _t("Svuotare il cestino?"), text: `${tr.length === 1 ? _t("1 nota verrà eliminata") : tr.length + _t(" note verranno eliminate")} ${_t("per sempre. Non potrai recuperarle.")}`, ok: _t("Svuota cestino"), danger: true });
    if (!ok) return;
    tr.forEach((n) => Store.remove(n.id));
    if (tr.some((n) => n.id === ed.id)) { ed.id = null; S.activeId = null; loadEditor(); }
    renderAll(); toast(_t("Cestino svuotato"));
  }
});

$("#search").addEventListener("input", (e) => {
  S.query = e.target.value; renderList();
  if (!isNarrow() && !MV.on) { const vis = visibleNotes(); if (vis.length && !vis.some((n) => n.id === S.activeId)) openNote(vis[0].id); }
});
$("#sort").addEventListener("change", (e) => { S.sort = e.target.value; renderList(); });

edTitle.addEventListener("input", scheduleSave);
edTitle.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); edBody.focus(); } });
edBody.addEventListener("input", () => { scheduleSave(); if (edBody.querySelector("div.toc")) tocSoon(); });
edBody.addEventListener("blur", flushEditor);
edTitle.addEventListener("blur", flushEditor);

function openUrl(href) {
  const tmp = document.createElement("a"); tmp.href = href; tmp.target = "_blank"; tmp.rel = "noopener";
  document.body.appendChild(tmp); tmp.click(); tmp.remove();
}
edBody.addEventListener("click", (e) => {
  const toc = e.target.closest("div.toc");
  if (toc) { tocClick(e, toc); return; }
  const fl = e.target.closest("div.fcx");
  if (fl) { e.preventDefault(); flowEditor(fl); return; }
  const li = e.target.closest('ul[data-type="checklist"] > li');
  if (li && e.target === li && edBody.isContentEditable) {
    const r = li.getBoundingClientRect();
    if (e.clientX - r.left < 26) { li.dataset.checked = li.dataset.checked === "true" ? "false" : "true"; scheduleSave(); e.preventDefault(); return; }
  }
  const sec = e.target.closest("span.secret[data-enc]");
  if (sec) { e.preventDefault(); secretMenu(sec); return; }
  const cell = e.target.closest("td");
  if (cell && !S.readOnly && edBody.isContentEditable && readyCellMenu(cell)) return;
  const vc = e.target.closest("a.att.voice");
  if (vc) { e.preventDefault(); playVoice(vc); return; }
  const skImg = e.target.closest('img[data-od]:is([alt^="Schizzo"],[alt^="Sketch"])');
  if (skImg && edBody.isContentEditable) { e.preventDefault(); openSketch({ target: "note", img: skImg }); return; }
  const nl = e.target.closest("a[data-note]");
  if (nl) { e.preventDefault(); flushEditor(); goNote(nl.dataset.note); return; }
  const att = e.target.closest("a.att");
  if (att) { e.preventDefault(); openAttachment(att); return; }
  const a = e.target.closest("a[href]");
  if (a && (e.ctrlKey || e.metaKey || !edBody.isContentEditable)) { e.preventDefault(); openUrl(a.href); }
});
edBody.addEventListener("mouseover", (e) => {
  if (e.target.matches('img[data-od]:is([alt^="Schizzo"],[alt^="Sketch"])') && !e.target.title) { e.target.title = edBody.isContentEditable ? _t("Fai clic per modificare la nota a mano") : _t("Nota a mano"); return; }
  const a = e.target.closest("a[href]");
  if (a && !a.title && a.dataset.note) { const t = S.items.get(a.dataset.note); a.title = t ? _t("Apri la nota “") + (t.title || _t("Senza titolo")) + "”" : _t("Questa nota non esiste più"); return; }
  if (a && !a.title) a.title = a.classList.contains("att") ? _t("Apri “") + (a.dataset.name || "file") + "”" + (a.dataset.size ? " (" + fmtSize(+a.dataset.size) + ")" : "") : a.href + _t(" — Ctrl+clic per aprire");
});

edBody.addEventListener("paste", (e) => {
  const cd = e.clipboardData;
  if (!cd) return;
  const files = [...cd.files];
  if (files.length) { e.preventDefault(); attachFiles(files); return; }
  const html = cd.getData("text/html");
  if (html) { e.preventDefault(); exec("insertHTML", sanitize(html)); hydrate(edBody, false); scheduleSave(); }
});
edBody.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === "file")) e.preventDefault(); });
edBody.addEventListener("drop", (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(e.clientX, e.clientY); if (r) restoreRange(r); }
  attachFiles(files);
});
$("#imgInput").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; attachFiles(f); });
$("#fileInput").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; attachFiles(f); });
$("#fileNew").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; uploadAsNotes(f); });

$("#toolbar").addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
$("#toolbar").addEventListener("click", (e) => { const g = e.target.closest("[data-grp]"); if (g) { if (ed.id && !S.readOnly) toolGroupMenu(g); return; } const b = e.target.closest("[data-cmd]"); if (b && !b.disabled) runCmd(b.dataset.cmd, b); });
edBody.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey || !edBody.isContentEditable) return;
  const cell = closestSel("td,th");
  if (cell) {
    e.preventDefault();
    const cells = [...cell.closest("table").querySelectorAll("td,th")];
    const i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
    if (i >= cells.length) tableOp("row-below");
    else if (i >= 0) placeCaret(cells[i], false);
    return;
  }
  if (closestSel("li")) { e.preventDefault(); exec(e.shiftKey ? "outdent" : "indent"); scheduleSave(); }
});
document.addEventListener("selectionchange", updateToolbarState);

$("#edNotebook").addEventListener("change", (e) => moveNote(ed.id, e.target.value));
$("#btnHome").onclick = () => { if (ed.id) toggleHome(ed.id); };
$("#btnPostit").onclick = () => { if (!ed.id) return; if (PostIt.avail) PostIt.toggle(ed.id); else WebPostIt.toggle(ed.id); };
$("#btnStar").onclick = () => { const n = S.items.get(ed.id); if (n) patchNote(ed.id, { pinned: !n.pinned }, false); };
$("#btnNoteMore").onclick = (e) => noteMenu(e.currentTarget);
$("#btnPaper").onclick = (e) => paperMenu(e.currentTarget);
$("#btnRefresh").onclick = (e) => { e.stopPropagation(); refreshApp(); };
$("#btnInfo").onclick = () => { closeDrawer(); showInfo(); };
$("#infoVer").textContent = APP.version ? "v" + APP.version : "";
$("#btnShare").onclick = (e) => shareMenu(e.currentTarget);
$("#btnOneDrive").onclick = saveToOneDrive;
$("#btnBell").onclick = () => { if (ed.id) setReminder(ed.id); };
$("#btnAI").onclick = (e) => aiMenu(e.currentTarget);
$("#edBack").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) handleAction(b); });
$("#backupInput").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importBackup(f); });
$("#odBtn").onclick = () => OD.syncAll();
$("#btnTrash").onclick = () => {
  const id = ed.id; if (!id) return;
  patchNote(id, { trashed: true, trashedAt: Date.now() }, false);
  toast(_t("Nota spostata nel cestino"));
  if (MV.on) { MV.close(id, true); return; }
  if (S.filter.type !== "trash") {
    const vis = visibleNotes();
    if (isNarrow()) { ed.id = null; S.activeId = null; loadEditor(); setView("list"); renderList(); }
    else openNote(vis[0] ? vis[0].id : null);
  } else renderEditorMeta();
};
$("#btnRestore").onclick = () => {
  const n = S.items.get(ed.id); if (!n) return;
  if (!hasContainer(n)) moveNote(ed.id, "nb:" + defaultNotebook());
  patchNote(ed.id, { trashed: false, trashedAt: null }, false);
  toast(_t("Nota ripristinata"));
};
$("#btnPurge").onclick = async () => {
  const n = S.items.get(ed.id); if (!n) return;
  const ok = await ask({ title: _t("Eliminare la nota per sempre?"), text: `“${n.title || _t("Senza titolo")}${_t("” verrà cancellata definitivamente. Non potrai recuperarla.")}`, ok: _t("Elimina"), danger: true });
  if (!ok) return;
  const gone = ed.id;
  Store.remove(ed.id);
  if (MV.on) { MV.close(gone, true); toast(_t("Nota eliminata")); return; }
  ed.id = null; S.activeId = null; loadEditor();
  const vis = visibleNotes();
  if (!isNarrow() && vis[0]) openNote(vis[0].id); else { setView("list"); renderAll(); }
  toast(_t("Nota eliminata"));
};

/* tags */
function addTag(raw) {
  const t = raw.replace(/^#/, "").replace(/,/g, " ").trim().slice(0, 40);
  if (!t || !ed.id) return;
  const n = S.items.get(ed.id);
  const tags = [...(n.tags || [])];
  if (tags.some((x) => x.toLowerCase() === t.toLowerCase())) return;
  tags.push(t);
  patchNote(ed.id, { tags }, true);
}
$("#tagInput").addEventListener("keydown", (e) => {
  const inp = e.target;
  if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(inp.value); inp.value = ""; }
  else if (e.key === "Backspace" && !inp.value) {
    const n = S.items.get(ed.id);
    if (n && (n.tags || []).length) patchNote(ed.id, { tags: n.tags.slice(0, -1) }, true);
  }
});
$("#tagInput").addEventListener("change", (e) => { if (e.target.value && [...$("#tagSuggest").options].some((o) => o.value === e.target.value)) { addTag(e.target.value); e.target.value = ""; } });
$("#tagInput").addEventListener("blur", (e) => { if (e.target.value.trim()) { addTag(e.target.value); e.target.value = ""; } });
$("#tagChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rmtag]");
  if (!b) return;
  const n = S.items.get(ed.id);
  const tags = [...(n.tags || [])]; tags.splice(+b.dataset.rmtag, 1);
  patchNote(ed.id, { tags }, true);
});

/* palette */
$("#palInput").addEventListener("input", renderPalette);
$("#palInput").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); palSelect(pal.sel + 1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); palSelect(pal.sel - 1); }
  else if (e.key === "Enter") { e.preventDefault(); palRun(pal.sel); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePalette(); }
});
$("#palList").addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) palRun(+b.dataset.i); });
$("#palette").addEventListener("click", (e) => { if (e.target.id === "palette") closePalette(); });

/* keyboard shortcuts */
document.addEventListener("keydown", (e) => {
  if (!$("#modal").hidden || !$("#palette").hidden) return;
  const mod = e.ctrlKey || e.metaKey;
  if (e.altKey && !mod && (e.key === "n" || e.key === "N" || e.code === "KeyN")) { e.preventDefault(); newNote(); }
  else if (mod && !e.shiftKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (selInBody() && edBody.isContentEditable && !app.classList.contains("paged")) runCmd("link");
    else openPalette();
  }
  else if (mod && e.shiftKey && e.key.toLowerCase() === "c" && selInBody()) { e.preventDefault(); runCmd("check"); }
  else if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); flushEditor(); toast(_t("Le note si salvano da sole mentre scrivi.")); }
  else if (e.key === "Escape") { closeMenu(); closeDrawer(); }
});

window.addEventListener("beforeunload", flushEditor);
document.addEventListener("visibilitychange", () => { if (document.hidden) flushEditor(); });
setInterval(() => { OD.render(); if (!S.ready) return; if (app.classList.contains("paged")) renderPage(); else { renderList(); const n = ed.id && S.items.get(ed.id); if (n) updateFoot(n); } }, 60000);

setInterval(checkReminders, 30000);
setInterval(() => { const c = $("#heroClock"), t = hm(new Date()); if (c && c.textContent !== t) c.textContent = t; }, 1000); // the clock of the Home, 24 hours
setTimeout(checkReminders, 4000);
try { document.execCommand("defaultParagraphSeparator", false, "p"); document.execCommand("styleWithCSS", false, false); } catch (e) {}
updateImageTool();
if (GG.on) Cloud.GAuth.preload();
if (PIN.locked) PIN.draw();
injectPalettes();
WX.load();
applyPalette(PALETTES[lsGet("quaderno.palette")] ? lsGet("quaderno.palette") : ""); // last colours used on this device, until the notes load

/* sign-in screen, sync status, installable app */
$("#btnSignIn").onclick = connectOneDrive;
$("#btnLocal").onclick = () => { lsSet("quaderno.mode", "local"); Store.start("local"); };
$("#syncText").parentElement.addEventListener("click", () => {
  if (Store.needAuth) { flushEditor(); Cloud.Auth.signIn({ hint: (Cloud.Auth.account || {}).username || "" }); }
  else if (Store.mode === "cloud") { Store.syncErr = ""; Store.sync(); }
});
if ("serviceWorker" in navigator && /^(https:|http:\/\/localhost)/.test(location.href)) {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.openNote && S.ready) goNote(e.data.openNote); });
}
/* ---------- width of the note list: drag the divider; very narrow closes it, double click goes back to normal ----------
   Saved per device (localStorage "quaderno.listw"; 0 = closed). */
const LISTW_MIN = 200, LISTW_MAX = 640;
const listDefault = () => (isDrawer() ? 320 : 340);
function setListW(w, save) {
  const closed = w === 0;
  app.classList.toggle("list-closed", closed);
  if (w == null) app.style.removeProperty("--listw"); else app.style.setProperty("--listw", w + "px");
  const rz = $("#listResizer");
  rz.setAttribute("aria-valuenow", String(w == null ? listDefault() : w));
  rz.title = closed ? _t("Elenco delle note chiuso: trascina verso destra (o doppio clic) per riaprirlo.") : _t("Trascina per allargare o stringere l'elenco delle note. Doppio clic: misura normale.");
  if (save) lsSet("quaderno.listw", w == null ? "" : String(w));
  if (MV.on) MV.render();
}
(() => {
  const v = lsGet("quaderno.listw");
  if (v !== null && v !== "" && isFinite(+v)) setListW(Math.min(LISTW_MAX, Math.max(0, +v)), false);
  const rz = $("#listResizer");
  rz.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || isNarrow()) return;
    e.preventDefault();
    const list = $("#listPane"), start = e.clientX, w0 = app.classList.contains("list-closed") ? 0 : list.getBoundingClientRect().width;
    rz.classList.add("drag"); app.classList.add("list-dragging");
    try { rz.setPointerCapture(e.pointerId); } catch (er) {}
    let w = w0;
    const move = (ev) => {
      const want = w0 + ev.clientX - start;
      w = want < LISTW_MIN * 0.6 ? 0 : Math.round(Math.min(LISTW_MAX, Math.max(LISTW_MIN, want)));
      setListW(w, false);
    };
    const end = () => {
      rz.removeEventListener("pointermove", move); rz.removeEventListener("pointerup", end); rz.removeEventListener("pointercancel", end);
      rz.classList.remove("drag"); app.classList.remove("list-dragging");
      setListW(w, true);
      if (w === 0 && w0 !== 0) toast(_t("Elenco delle note chiuso: trascina il bordo a sinistra della nota per riaprirlo."));
    };
    rz.addEventListener("pointermove", move); rz.addEventListener("pointerup", end); rz.addEventListener("pointercancel", end);
  });
  rz.addEventListener("dblclick", () => setListW(null, true));
  rz.addEventListener("keydown", (e) => {
    if (!/^(ArrowLeft|ArrowRight|Home)$/.test(e.key)) return;
    e.preventDefault();
    if (e.key === "Home") { setListW(null, true); return; }
    const cur = app.classList.contains("list-closed") ? 0 : $("#listPane").getBoundingClientRect().width;
    let w = cur + (e.key === "ArrowRight" ? 30 : -30);
    w = w < LISTW_MIN ? (e.key === "ArrowRight" ? LISTW_MIN : 0) : Math.min(LISTW_MAX, w);
    setListW(Math.round(w), true);
  });
})();

/* multi view controls */
$("#btnMulti").onclick = () => (MV.on ? MV.stop() : MV.start());
$("#mvBar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-lay],[data-mvx]");
  if (!b) return;
  if (b.dataset.mvx === "exit") MV.stop();
  else if (b.dataset.lay === "min") MV.setLayout(b.dataset.act || "min");
  else MV.setLayout(b.dataset.lay);
});
$("#mvDock").addEventListener("click", (e) => { const b = e.target.closest("[data-open]"); if (b) MV.activate(b.dataset.open); });
$("#mvArea").addEventListener("click", (e) => {
  const w = e.target.closest(".mv-win");
  if (!w) return;
  const b = e.target.closest("[data-mv]");
  if (b) { e.stopPropagation(); if (b.dataset.mv === "close") MV.close(w.dataset.id); else MV.minimize(w.dataset.id); return; }
  if (MV.layout === "tile" && e.target.closest(".mv-edge")) return;
  if (w.dataset.id !== MV.active) MV.activate(w.dataset.id);
});
$("#mvArea").addEventListener("dblclick", (e) => { if (MV.layout === "tile" && e.target.closest(".mv-edge")) { MV.cols = {}; MV.tileCols(); } });
/* borders and corners resize; cascade: drag a window by its title bar */
$("#mvArea").addEventListener("pointerdown", (e) => {
  const w = e.target.closest(".mv-win");
  if (!w) return;
  const edge = e.button === 0 && e.target.closest(".mv-edge");
  if (edge) { e.preventDefault(); MV.resizeFrom(e, w, edge); }
  if (MV.layout !== "cascade") return;
  const id = w.dataset.id;
  MV.z = MV.z.filter((x) => x !== id).concat(id); w.style.zIndex = 1 + MV.z.indexOf(id) + 50;
  const head = e.target.closest(".mv-head");
  if (!head || e.target.closest("[data-mv]")) return;
  e.preventDefault();
  const area = $("#mvArea"), sx = e.clientX, sy = e.clientY, p = MV.pos[id] || { x: w.offsetLeft, y: w.offsetTop };
  const move = (ev) => {
    p.x = Math.max(0, Math.min(area.clientWidth - 120, p.x + ev.clientX - (move.lx ?? sx)));
    p.y = Math.max(0, Math.min(area.clientHeight - 40, p.y + ev.clientY - (move.ly ?? sy)));
    move.lx = ev.clientX; move.ly = ev.clientY;
    w.style.left = p.x + "px"; w.style.top = p.y + "px";
  };
  const upd = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", upd); MV.pos[id] = { ...p, w: w.offsetWidth, h: w.offsetHeight }; };
  addEventListener("pointermove", move); addEventListener("pointerup", upd);
});
edTitle.addEventListener("input", () => { if (MV.on) { const w = MV.wins.get(ed.id); if (w) w.querySelector(".mv-t").textContent = edTitle.value || _t("Senza titolo"); } });
addEventListener("resize", () => { if (MV.on && isNarrow()) MV.stop(); else if (MV.on) MV.render(); });

const startNote = new URLSearchParams(location.search).get("nota");
Store.init().then(() => {
  PostIt.start();
  if (startNote && S.items.get(startNote)) goNote(startNote);
  if (lsGet("quaderno.todoPending")) { lsSet("quaderno.todoPending", ""); setTimeout(todoConnect, 800); }
  else TODO.soon(3000);
  if (lsGet("quaderno.onotePending")) { lsSet("quaderno.onotePending", ""); if (Cloud.NotesAuth.connected && !S.readOnly) { setPrefs({ onote: { ...ONOTE.cfg, on: true } }); toast(_t("Leggo le Note di Outlook…")); ONOTE.soon(1200, true); } }
  else ONOTE.soon(5000);
});
})();
