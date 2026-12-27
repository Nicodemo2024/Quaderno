/* Quaderno — storage layer.
   - Microsoft sign-in in the browser: OAuth 2.0 authorization code flow with PKCE (no secret, no server).
   - Microsoft Graph: the app only asks for its own OneDrive folder (Files.ReadWrite.AppFolder),
     which OneDrive shows as "App/Quaderno" (or "Apps/Quaderno").
     Layout inside it:  items/<id>.json   one file per note, notebook, task, event, preference
                        files/<name>      images and attachments
                        Leggibili/…       a readable .html copy of every note, by notebook
   - IndexedDB: a copy of everything on this device, so the app opens instantly and works offline. */
(() => {
"use strict";
const CFG = window.QUADERNO_CONFIG || {};
const AUTHORITY = String(CFG.authority || "https://login.microsoftonline.com/common").replace(/\/+$/, "");
const SCOPES = "openid profile offline_access Files.ReadWrite.AppFolder";
// Outlook calendar, read-only. Asked at every interactive sign-in, used with its own token,
// so syncing the notes keeps working even if this permission has not been given yet.
const CAL_SCOPES = "openid offline_access Calendars.Read";
const TODO_SCOPES = "openid offline_access Tasks.ReadWrite";   // Microsoft To Do, asked only when the user connects it
const GRAPH = "https://graph.microsoft.com/v1.0";
const TOKENS_KEY = "quaderno.auth";
const PKCE_KEY = "quaderno.pkce";
const SIMPLE_MAX = 4 * 1024 * 1024 - 1024;      // Graph simple upload limit
const CHUNK = 320 * 1024 * 16;                   // upload session chunks: a multiple of 320 KiB

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (code, message, extra) => Object.assign(new Error(message || code), { code }, extra || {});
const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/i, "");
const b64url = (buf) => { const a = new Uint8Array(buf); let s = ""; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const randomString = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = (s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
function jwtPayload(t) {
  try {
    let p = String(t).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    p += "===".slice(0, (4 - (p.length % 4)) % 4);
    const bin = atob(p), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) { return {}; }
}
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} };

/* ---------- sign-in ---------- */
const Auth = {
  tokens: null,
  refreshing: null,
  get configured() { return !!CFG.clientId; },
  get account() { return (this.tokens && this.tokens.account) || null; },
  get signedIn() { return !!(this.tokens && this.tokens.refresh); },
  load() { try { this.tokens = JSON.parse(lsGet(TOKENS_KEY) || "null"); } catch (e) { this.tokens = null; } return this.tokens; },
  save(t) { this.tokens = t; lsSet(TOKENS_KEY, t ? JSON.stringify(t) : null); },

  /* Leaves the page for Microsoft's sign-in page. silent: try without showing anything (prompt=none). */
  /* reset: "PIN dimenticato?" — Microsoft always asks the password again (prompt=login). */
  async signIn({ silent = false, hint = "", reset = false, extra = "" } = {}) {
    if (!this.configured) throw fail("not_configured", _t("Manca il clientId in config.js"));
    const verifier = randomString(48), state = randomString(16);
    try { sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, silent, reset })); } catch (e) {}
    const q = new URLSearchParams({
      client_id: CFG.clientId, response_type: "code", redirect_uri: redirectUri(), response_mode: "query",
      scope: silent ? SCOPES : SCOPES + " Calendars.Read" + (extra ? " " + extra : ""), state, code_challenge: b64url(await sha256(verifier)), code_challenge_method: "S256",
      prompt: silent ? "none" : reset ? "login" : "select_account",
    });
    if (hint) q.set("login_hint", hint);
    location.assign(AUTHORITY + "/oauth2/v2.0/authorize?" + q);
  },

  /* Call once at start-up. null: the page was not opened by a sign-in redirect. */
  async handleRedirect() {
    const p = new URLSearchParams(location.search);
    if (!p.has("code") && !p.has("error")) return null;
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(PKCE_KEY) || "null"); sessionStorage.removeItem(PKCE_KEY); } catch (e) {}
    history.replaceState(null, "", redirectUri() + location.hash);
    if (!saved || p.get("state") !== saved.state) return { error: "state_mismatch", description: _t("La risposta di accesso non corrisponde: riprova."), silent: !!(saved && saved.silent) };
    if (saved.purpose === "cal") return CalAuth.finish(p, saved);           // sign-in of the calendar account
    if (saved.purpose === "todo") return TodoAuth.finish(p, saved);         // sign-in just for Microsoft To Do
    if (saved.purpose === "onote") return NotesAuth.finish(p, saved);       // sign-in just for the Outlook notes
    if (p.has("error")) return { error: p.get("error"), description: p.get("error_description") || "", silent: saved.silent };
    const r = await this.tokenRequest({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: redirectUri(), code_verifier: saved.verifier });
    return r.ok ? { ok: true, silent: saved.silent, reset: !!saved.reset } : { error: r.error, description: r.description, silent: saved.silent };
  },

  async tokenRequest(params) {
    let res, j;
    try {
      res = await fetch(AUTHORITY + "/oauth2/v2.0/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: CFG.clientId, scope: SCOPES, ...params }),
      });
      j = await res.json();
    } catch (e) { return { ok: false, error: "network" }; }
    if (!res.ok || !j.access_token) return { ok: false, error: j.error || "token_error", description: j.error_description || "" };
    const prev = this.tokens || {};
    const c = j.id_token ? jwtPayload(j.id_token) : null;
    const account = c ? { id: c.oid || c.sub || "", tid: c.tid || "", name: c.name || "", username: c.preferred_username || c.email || "" } : prev.account || null;
    this.save({ access: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000, refresh: j.refresh_token || prev.refresh || "", account });
    return { ok: true };
  },

  /* A valid access token; refreshes it when needed. Throws code "offline" or "reauth". */
  async token() {
    const t = this.tokens;
    if (!t || !t.refresh) throw fail("reauth");
    if (t.access && t.exp - 120000 > Date.now()) return t.access;
    if (!this.refreshing) this.refreshing = this.tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh }).finally(() => { this.refreshing = null; });
    const r = await this.refreshing;
    if (r.ok) return this.tokens.access;
    if (r.error === "network") throw fail("offline");
    throw fail("reauth", r.description);
  },
  expire() { if (this.tokens) this.tokens.exp = 0; },

  /* A token for the Outlook calendar. Throws code "cal_consent" when the user has not allowed it yet. */
  cal: null,
  calRefreshing: null,
  async calToken() {
    const t = this.tokens;
    if (!t || !t.refresh) throw fail("reauth");
    if (this.cal && this.cal.exp - 120000 > Date.now()) return this.cal.access;
    if (!this.calRefreshing) this.calRefreshing = (async () => {
      let res, j;
      try {
        res = await fetch(AUTHORITY + "/oauth2/v2.0/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ client_id: CFG.clientId, scope: CAL_SCOPES, grant_type: "refresh_token", refresh_token: this.tokens.refresh }),
        });
        j = await res.json();
      } catch (e) { throw fail("offline"); }
      if (!res.ok || !j.access_token) {
        const why = (j.error || "") + " " + (j.error_description || "");
        throw fail(/consent|AADSTS65001|interaction_required|invalid_scope|AADSTS70011/i.test(why) ? "cal_consent" : /invalid_grant/i.test(why) ? "reauth" : "cal_error", j.error_description || j.error || "");
      }
      this.cal = { access: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000 };
      if (j.refresh_token) this.save({ ...this.tokens, refresh: j.refresh_token });
      return j.access_token;
    })().finally(() => { this.calRefreshing = null; });
    return this.calRefreshing;
  },
  signOutUrl() { return AUTHORITY + "/oauth2/v2.0/logout?post_logout_redirect_uri=" + encodeURIComponent(redirectUri()); },

  /* Microsoft To Do has its own sign-in and its own key (TodoAuth): personal accounts do not let the notes key
     be stretched to the tasks, even after the user has allowed it. */
  todoToken() { return TodoAuth.token(); },
};

/* ---------- calendar account ----------
   The Outlook calendar can come from a different Microsoft account than the notes (OneDrive).
   Its tokens live apart ("quaderno.calauth") and only carry Calendars.Read. */
const CAL_TOKENS_KEY = "quaderno.calauth";
const CAL_SIGNIN = "openid profile offline_access Calendars.Read";
const CalAuth = {
  tokens: null,
  refreshing: null,
  get connected() { return !!(this.tokens && this.tokens.refresh); },
  get account() { return (this.tokens && this.tokens.account) || null; },
  load() { try { this.tokens = JSON.parse(lsGet(CAL_TOKENS_KEY) || "null"); } catch (e) { this.tokens = null; } return this.tokens; },
  save(t) { this.tokens = t; lsSet(CAL_TOKENS_KEY, t ? JSON.stringify(t) : null); },
  signOut() { this.save(null); },

  /* Leaves the page for Microsoft: the user picks any account. silent: renew without showing anything. */
  async signIn({ silent = false, hint = "" } = {}) {
    if (!CFG.clientId) throw fail("not_configured", _t("Manca il clientId in config.js"));
    const verifier = randomString(48), state = randomString(16);
    try { sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, silent, purpose: "cal" })); } catch (e) {}
    const q = new URLSearchParams({
      client_id: CFG.clientId, response_type: "code", redirect_uri: redirectUri(), response_mode: "query",
      scope: CAL_SIGNIN, state, code_challenge: b64url(await sha256(verifier)), code_challenge_method: "S256",
      prompt: silent ? "none" : "select_account",
    });
    if (hint) q.set("login_hint", hint);
    location.assign(AUTHORITY + "/oauth2/v2.0/authorize?" + q);
  },
  async finish(p, saved) {
    if (p.has("error")) return { calendar: true, error: p.get("error"), description: p.get("error_description") || "", silent: !!saved.silent };
    const r = await this.tokenRequest({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: redirectUri(), code_verifier: saved.verifier });
    return r.ok ? { calendar: true, ok: true, silent: !!saved.silent } : { calendar: true, error: r.error, description: r.description, silent: !!saved.silent };
  },
  async tokenRequest(params) {
    let res, j;
    try {
      res = await fetch(AUTHORITY + "/oauth2/v2.0/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: CFG.clientId, scope: CAL_SIGNIN, ...params }),
      });
      j = await res.json();
    } catch (e) { return { ok: false, error: "network" }; }
    if (!res.ok || !j.access_token) return { ok: false, error: j.error || "token_error", description: j.error_description || "" };
    const prev = this.tokens || {};
    const cl = j.id_token ? jwtPayload(j.id_token) : null;
    const account = cl ? { id: cl.oid || cl.sub || "", name: cl.name || "", username: cl.preferred_username || cl.email || "" } : prev.account || null;
    this.save({ access: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000, refresh: j.refresh_token || prev.refresh || "", account });
    return { ok: true };
  },
  async token() {
    const t = this.tokens;
    if (!t || !t.refresh) throw fail("reauth");
    if (t.access && t.exp - 120000 > Date.now()) return t.access;
    if (!this.refreshing) this.refreshing = this.tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh }).finally(() => { this.refreshing = null; });
    const r = await this.refreshing;
    if (r.ok) return this.tokens.access;
    if (r.error === "network") throw fail("offline");
    throw fail(/consent|AADSTS65001/i.test(r.error + " " + r.description) ? "cal_consent" : "reauth", r.description);
  },
  expire() { if (this.tokens) this.tokens.exp = 0; },
};
CalAuth.load();

/* ---------- Microsoft To Do account ----------
   Its own sign-in (scope Tasks.ReadWrite) and its own tokens ("quaderno.todoauth"), like the calendar account.
   The code is redeemed for Tasks.ReadWrite itself, so the refresh token really carries that permission. */
const TODO_TOKENS_KEY = "quaderno.todoauth";
const TODO_SIGNIN = "openid profile offline_access Tasks.ReadWrite";
const TodoAuth = {
  tokens: null,
  refreshing: null,
  get connected() { return !!(this.tokens && this.tokens.refresh); },
  get account() { return (this.tokens && this.tokens.account) || null; },
  load() { try { this.tokens = JSON.parse(lsGet(TODO_TOKENS_KEY) || "null"); } catch (e) { this.tokens = null; } return this.tokens; },
  save(t) { this.tokens = t; lsSet(TODO_TOKENS_KEY, t ? JSON.stringify(t) : null); },
  signOut() { this.save(null); },
  /* Leaves the page for Microsoft. consent: always show the permission page (when the last try was refused). */
  async signIn({ hint = "", consent = false } = {}) {
    if (!CFG.clientId) throw fail("not_configured", _t("Manca il clientId in config.js"));
    const verifier = randomString(48), state = randomString(16);
    try { sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, purpose: "todo" })); } catch (e) {}
    const q = new URLSearchParams({
      client_id: CFG.clientId, response_type: "code", redirect_uri: redirectUri(), response_mode: "query",
      scope: TODO_SIGNIN, state, code_challenge: b64url(await sha256(verifier)), code_challenge_method: "S256",
      prompt: consent ? "consent" : "select_account",
    });
    if (hint) q.set("login_hint", hint);
    location.assign(AUTHORITY + "/oauth2/v2.0/authorize?" + q);
  },
  async finish(p, saved) {
    if (p.has("error")) return { todo: true, error: p.get("error"), description: p.get("error_description") || "" };
    const r = await this.tokenRequest({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: redirectUri(), code_verifier: saved.verifier });
    return r.ok ? { todo: true, ok: true } : { todo: true, error: r.error, description: r.description };
  },
  async tokenRequest(params) {
    let res, j;
    try {
      res = await fetch(AUTHORITY + "/oauth2/v2.0/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: CFG.clientId, scope: TODO_SIGNIN, ...params }),
      });
      j = await res.json();
    } catch (e) { return { ok: false, error: "network" }; }
    if (!res.ok || !j.access_token) return { ok: false, error: j.error || "token_error", description: j.error_description || "" };
    const prev = this.tokens || {};
    const cl = j.id_token ? jwtPayload(j.id_token) : null;
    const account = cl ? { id: cl.oid || cl.sub || "", name: cl.name || "", username: cl.preferred_username || cl.email || "" } : prev.account || null;
    this.save({ access: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000, refresh: j.refresh_token || prev.refresh || "", account });
    return { ok: true };
  },
  /* A valid token for To Do. "todo_consent": not connected yet, or Microsoft wants the sign-in again. */
  async token() {
    const t = this.tokens;
    if (!t || !t.refresh) throw fail("todo_consent", "", { gcode: "", gmsg: "", url: "" });
    if (t.access && t.exp - 120000 > Date.now()) return t.access;
    if (!this.refreshing) this.refreshing = this.tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh }).finally(() => { this.refreshing = null; });
    const r = await this.refreshing;
    if (r.ok) return this.tokens.access;
    if (r.error === "network") throw fail("offline");
    throw fail("todo_consent", r.description, { gcode: r.error || "", gmsg: String(r.description || "").split(/\r?\n/)[0].slice(0, 300), url: "token (Tasks.ReadWrite)" });
  },
  expire() { if (this.tokens) this.tokens.exp = 0; },
};
TodoAuth.load();

/* ---------- Outlook notes account ----------
   Its own sign-in and tokens ("quaderno.onoteauth"), asked only when the user connects the notes. Microsoft has no
   permission for the notes alone: Mail.Read (read-only) covers the whole mailbox. Quaderno only reads the Notes folder. */
const NotesAuth = {
  KEY: "quaderno.onoteauth", SCOPE: "openid profile offline_access Mail.Read",
  tokens: null, refreshing: null,
  get connected() { return !!(this.tokens && this.tokens.refresh); },
  get account() { return (this.tokens && this.tokens.account) || null; },
  load() { try { this.tokens = JSON.parse(lsGet(this.KEY) || "null"); } catch (e) { this.tokens = null; } return this.tokens; },
  save(t) { this.tokens = t; lsSet(this.KEY, t ? JSON.stringify(t) : null); },
  signOut() { this.save(null); },
  expire() { if (this.tokens) this.tokens.exp = 0; },
  async signIn({ hint = "", consent = false } = {}) {
    if (!CFG.clientId) throw fail("not_configured", _t("Manca il clientId in config.js"));
    const verifier = randomString(48), state = randomString(16);
    try { sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, purpose: "onote" })); } catch (e) {}
    const q = new URLSearchParams({
      client_id: CFG.clientId, response_type: "code", redirect_uri: redirectUri(), response_mode: "query",
      scope: this.SCOPE, state, code_challenge: b64url(await sha256(verifier)), code_challenge_method: "S256",
      prompt: consent ? "consent" : "select_account",
    });
    if (hint) q.set("login_hint", hint);
    location.assign(AUTHORITY + "/oauth2/v2.0/authorize?" + q);
  },
  async finish(p, saved) {
    if (p.has("error")) return { onote: true, error: p.get("error"), description: p.get("error_description") || "" };
    const r = await this.tokenRequest({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: redirectUri(), code_verifier: saved.verifier });
    return r.ok ? { onote: true, ok: true } : { onote: true, error: r.error, description: r.description };
  },
  async tokenRequest(params) {
    let res, j;
    try {
      res = await fetch(AUTHORITY + "/oauth2/v2.0/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: CFG.clientId, scope: this.SCOPE, ...params }),
      });
      j = await res.json();
    } catch (e) { return { ok: false, error: "network" }; }
    if (!res.ok || !j.access_token) return { ok: false, error: j.error || "token_error", description: j.error_description || "" };
    const prev = this.tokens || {}, cl = j.id_token ? jwtPayload(j.id_token) : null;
    const account = cl ? { id: cl.oid || cl.sub || "", name: cl.name || "", username: cl.preferred_username || cl.email || "" } : prev.account || null;
    this.save({ access: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000, refresh: j.refresh_token || prev.refresh || "", account });
    return { ok: true };
  },
  async token() {
    const t = this.tokens;
    if (!t || !t.refresh) throw fail("onote_consent");
    if (t.access && t.exp - 120000 > Date.now()) return t.access;
    if (!this.refreshing) this.refreshing = this.tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh }).finally(() => { this.refreshing = null; });
    const r = await this.refreshing;
    if (r.ok) return this.tokens.access;
    if (r.error === "network") throw fail("offline");
    throw fail("onote_consent", r.description, { gcode: r.error || "", gmsg: String(r.description || "").split(/\r?\n/)[0].slice(0, 300) });
  },
};
NotesAuth.load();
async function onoteFetch(url) {
  for (let attempt = 0; ; attempt++) {
    const tok = await NotesAuth.token();
    let res;
    // ImmutableId: the id of a note stays the same for good, so it is never imported twice
    try { res = await fetch(url, { headers: { Authorization: "Bearer " + tok, Prefer: 'IdType="ImmutableId"' } }); } catch (e) { throw fail("offline"); }
    if (res.status === 401 && attempt === 0) { NotesAuth.expire(); continue; }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep((+res.headers.get("Retry-After") || 2) * 1000 * (attempt + 1)); continue; }
    if (res.ok) return res.json();
    let gcode = "", gmsg = "";
    try { const j = await res.json(); gcode = (j.error && j.error.code) || ""; gmsg = (j.error && j.error.message) || ""; } catch (e) {}
    throw fail(res.status === 401 || res.status === 403 ? "onote_consent" : "onote_error", gmsg, { status: res.status, gcode, gmsg });
  }
}
const OutNotes = {
  /* Every note of the Outlook "Notes" folder: [{ id, subject, body: { contentType, content }, createdDateTime, lastModifiedDateTime }] */
  async list() {
    const sel = "$select=id,subject,body,createdDateTime,lastModifiedDateTime&$top=100";
    const read = async (url) => {
      const out = [];
      for (let pages = 0; url && pages < 50; pages++) { const j = await onoteFetch(url); out.push(...(j.value || [])); url = j["@odata.nextLink"] || null; }
      return out;
    };
    try { return await read(`${GRAPH}/me/mailFolders/notes/messages?${sel}`); }
    catch (e) { if (e.status !== 400 && e.status !== 404) throw e; }
    // The short name "notes" is not accepted: look for the folder by its name, and take only real notes from it (never e-mails).
    let url = `${GRAPH}/me/mailFolders?includeHiddenFolders=true&$select=id,displayName&$top=200`;
    const dirs = [];
    for (let pages = 0; url && pages < 10; pages++) { const j = await onoteFetch(url); dirs.push(...(j.value || []).filter((d) => /^(note|notes|notizen|notas|notities)$/i.test(d.displayName || ""))); url = j["@odata.nextLink"] || null; }
    if (!dirs.length) throw fail("onote_nofolder");
    const out = [];
    for (const d of dirs) out.push(...(await read(`${GRAPH}/me/mailFolders/${encodeURIComponent(d.id)}/messages?${sel}&$expand=singleValueExtendedProperties($filter=id eq 'String 0x001A')`))
      .filter((m) => (m.singleValueExtendedProperties || []).some((x) => /^IPM\.StickyNote/i.test(x.value || ""))));
    return out;
  },
};

/* ---------- Microsoft Graph ---------- */
async function graph(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  const url = /^https:/.test(path) ? path : GRAPH + path;
  for (let attempt = 0; ; attempt++) {
    const tok = await Auth.token();
    let res;
    try { res = await fetch(url, { method, body, headers: { Authorization: "Bearer " + tok, ...headers } }); }
    catch (e) { throw fail("offline"); }
    if (res.status === 401 && attempt === 0) { Auth.expire(); continue; }
    if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < 4) {
      const ra = +res.headers.get("Retry-After");
      await sleep(Math.min(ra > 0 ? ra : 2 ** attempt * 2, 60) * 1000);
      continue;
    }
    if (raw) return res;
    if (!res.ok) {
      let j = null; try { j = await res.json(); } catch (e) {}
      const err = j && j.error;
      throw fail((err && err.code) || "http_" + res.status, (err && err.message) || _t("Errore ") + res.status, { status: res.status });
    }
    if (res.status === 204) return null;
    const ct = res.headers.get("content-type") || "";
    return ct.includes("json") ? res.json() : res.text();
  }
}

/* ---------- OneDrive app folder ---------- */
const encPath = (p) => String(p).split("/").map(encodeURIComponent).join("/");
const ROOT = "/me/drive/special/approot";
const Drive = {
  at: (p) => `${ROOT}:/${encPath(p)}`,
  info() { return graph(ROOT + "?$select=id,name,webUrl"); },
  meta(p) { return graph(this.at(p)); },

  /* All files in a folder (follows paging). [] when the folder does not exist yet. */
  async list(folder) {
    const out = [];
    let url = `${this.at(folder)}:/children?$top=999`;
    while (url) {
      let j;
      try { j = await graph(url); } catch (e) { if (e.status === 404) return out; throw e; }
      out.push(...(j.value || []));
      url = j["@odata.nextLink"] || null;
    }
    return out;
  },

  /* Downloads a driveItem (from list/meta) or a path. */
  async download(itemOrPath) {
    let item = itemOrPath;
    if (typeof item === "string") {
      try { item = await this.meta(item); } catch (e) { if (e.status === 404) return null; throw e; }
    }
    const direct = item["@microsoft.graph.downloadUrl"];
    if (direct) {
      try { const r = await fetch(direct); if (r.ok) return r.blob(); } catch (e) {}
    }
    const r = await graph(`/me/drive/items/${encodeURIComponent(item.id)}/content`, { raw: true });
    if (r.status === 404) return null;
    if (!r.ok) throw fail("http_" + r.status, _t("Download non riuscito"), { status: r.status });
    return r.blob();
  },
  async downloadText(item) { const b = await this.download(item); return b ? b.text() : null; },

  /* Writes a file (creating folders as needed); returns the driveItem. ifMatch: eTag for conflict detection. */
  async put(p, data, { ifMatch = "", contentType = "application/octet-stream" } = {}) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: contentType });
    if (blob.size > SIMPLE_MAX) return this.putLarge(p, blob);
    const headers = { "Content-Type": blob.type || contentType };
    if (ifMatch) headers["If-Match"] = ifMatch;
    return graph(`${this.at(p)}:/content`, { method: "PUT", body: blob, headers });
  },
  putJson(p, obj, opts = {}) { return this.put(p, JSON.stringify(obj), { ...opts, contentType: "application/json" }); },
  async putLarge(p, blob) {
    const s = await graph(`${this.at(p)}:/createUploadSession`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }) });
    let last = null;
    for (let off = 0; off < blob.size; off += CHUNK) {
      const end = Math.min(off + CHUNK, blob.size);
      let res;
      for (let attempt = 0; ; attempt++) {
        try { res = await fetch(s.uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes ${off}-${end - 1}/${blob.size}` }, body: blob.slice(off, end) }); }
        catch (e) { if (attempt < 3) { await sleep(1500 * (attempt + 1)); continue; } throw fail("offline"); }
        if ((res.status >= 500 || res.status === 429) && attempt < 3) { await sleep(2000 * (attempt + 1)); continue; }
        break;
      }
      if (!res.ok) throw fail("upload_failed", _t("Caricamento non riuscito"), { status: res.status });
      last = res;
    }
    return last.json();
  },
  async remove(p) {
    try { await graph(this.at(p), { method: "DELETE" }); }
    catch (e) { if (e.status !== 404) throw e; }
  },
};

/* ---------- IndexedDB (falls back to memory if the browser refuses it) ---------- */
const STORES = ["items", "blobs", "meta"];
const IDB = {
  db: null,
  mem: null,
  async open(name) {
    try {
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open(name || "quaderno", 1);
        r.onupgradeneeded = () => STORES.forEach((s) => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error("blocked"));
      });
      return true;
    } catch (e) {
      this.mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));
      return false;
    }
  },
  req(store, mode, fn) {
    if (this.mem) return Promise.resolve(fn(null, this.mem[store]));
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, mode), st = tx.objectStore(store);
      let out;
      const r = fn(st);
      if (r && "onsuccess" in r) r.onsuccess = () => { out = r.result; };
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  },
  get(store, k) { return this.req(store, "readonly", (s, m) => (m ? m.get(k) : s.get(k))); },
  set(store, k, v) { return this.req(store, "readwrite", (s, m) => (m ? void m.set(k, v) : s.put(v, k))); },
  del(store, k) { return this.req(store, "readwrite", (s, m) => (m ? void m.delete(k) : s.delete(k))); },
  clear(store) { return this.req(store, "readwrite", (s, m) => (m ? void m.clear() : s.clear())); },
  async entries(store) {
    if (this.mem) return [...this.mem[store]];
    const [keys, vals] = await Promise.all([this.req(store, "readonly", (s) => s.getAllKeys()), this.req(store, "readonly", (s) => s.getAll())]);
    return keys.map((k, i) => [k, vals[i]]);
  },
  async wipe() { for (const s of STORES) await this.clear(s); },
};

/* ---------- Outlook calendar (read-only) ---------- */
const pad2 = (n) => String(n).padStart(2, "0");
const ymdL = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
const hmL = (d) => pad2(d.getHours()) + ":" + pad2(d.getMinutes());
async function calFetch(url, which) {
  const other = which === "other";
  for (let attempt = 0; ; attempt++) {
    const tok = other ? await CalAuth.token() : await Auth.calToken();
    let res;
    try { res = await fetch(url, { headers: { Authorization: "Bearer " + tok } }); }
    catch (e) { throw fail("offline"); }
    if (res.status === 401 && attempt === 0) { if (other) CalAuth.expire(); else Auth.cal = null; continue; }
    if (res.status === 403) throw fail("cal_consent");
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep(2000 * (attempt + 1)); continue; }
    if (!res.ok) throw fail("cal_error", _t("Errore ") + res.status, { status: res.status });
    return res.json();
  }
}
/* Graph gives times in UTC: they become local day and hour here. All-day events keep their own dates. */
function normEvent(ev) {
  const st = ev.start || {}, en = ev.end || {};
  if (!st.dateTime) return null;
  const base = { id: ev.id, title: ev.subject || _t("(senza titolo)"), location: (ev.location && ev.location.displayName) || "", link: ev.webLink || "" };
  if (ev.isAllDay) {
    const d = st.dateTime.slice(0, 10), last = new Date((en.dateTime || st.dateTime).slice(0, 10) + "T12:00:00");
    last.setDate(last.getDate() - 1);
    const endDate = ymdL(last) < d ? d : ymdL(last);
    return { ...base, allDay: true, date: d, endDate, time: "", endTime: "" };
  }
  const s = new Date(st.dateTime.replace(/\.\d+$/, "") + "Z"), e = new Date((en.dateTime || st.dateTime).replace(/\.\d+$/, "") + "Z");
  return { ...base, allDay: false, date: ymdL(s), endDate: e > s ? ymdL(new Date(e - 1)) : ymdL(s), time: hmL(s), endTime: hmL(e) };
}
const Cal = {
  /* Every calendar of the account: the main one, imported or subscribed ones, birthdays, holidays,
     including the ones hidden in Outlook (each calendar group is read too, in case a calendar lives only there). */
  async calendars(which) {
    const sel = "$select=id,name,hexColor,color,isDefaultCalendar,canEdit,owner&$top=200";
    const out = new Map();
    const add = (list, group) => (list || []).forEach((c) => { if (c && c.id && !out.has(c.id)) out.set(c.id, { id: c.id, name: c.name || _t("Senza nome"), color: /^#[0-9a-f]{6}$/i.test(c.hexColor || "") ? c.hexColor : "", main: !!c.isDefaultCalendar, group: group || "", owner: (c.owner && c.owner.address) || "" }); });
    const j = await calFetch(`${GRAPH}/me/calendars?${sel}`, which);
    add(j.value, "");
    try {
      const g = await calFetch(`${GRAPH}/me/calendarGroups?$select=id,name&$top=50`, which);
      for (const grp of g.value || []) {
        try { const cj = await calFetch(`${GRAPH}/me/calendarGroups/${encodeURIComponent(grp.id)}/calendars?${sel}`, which); add(cj.value, grp.name); } catch (e) { if (e && (e.code === "offline" || e.code === "reauth")) throw e; }
      }
    } catch (e) { if (e && (e.code === "offline" || e.code === "reauth")) throw e; }
    return [...out.values()];
  },
  /* Appointments from day `from` (included) to day `to` (excluded), "YYYY-MM-DD" in local time.
     calId: one calendar of the account; without it, the main calendar. */
  async view(from, to, which, calId) {
    const s = new Date(from + "T00:00:00").toISOString(), e = new Date(to + "T00:00:00").toISOString();
    const base = calId ? `${GRAPH}/me/calendars/${encodeURIComponent(calId)}/calendarView` : `${GRAPH}/me/calendarView`;
    let url = `${base}?startDateTime=${encodeURIComponent(s)}&endDateTime=${encodeURIComponent(e)}&$select=id,subject,start,end,isAllDay,isCancelled,location,webLink&$orderby=start/dateTime&$top=200`;
    const out = [];
    for (let pages = 0; url && pages < 30; pages++) {
      const j = await calFetch(url, which);
      for (const ev of j.value || []) { if (ev.isCancelled) continue; const x = normEvent(ev); if (x) out.push(x); }
      url = j["@odata.nextLink"] || null;
    }
    return out;
  },
};

/* ---------- Microsoft To Do (lists and tasks, read and write) ---------- */
async function todoFetch(url, { method = "GET", body } = {}) {
  for (let attempt = 0; ; attempt++) {
    const tok = await Auth.todoToken();
    let res;
    try {
      res = await fetch(url, { method, headers: { Authorization: "Bearer " + tok, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) { throw fail("offline"); }
    if (res.status === 401 && attempt === 0) { TodoAuth.expire(); continue; }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep((+res.headers.get("Retry-After") || 2) * 1000 * (attempt + 1)); continue; }
    if (res.ok) return res.status === 204 ? null : res.json();
    // Microsoft's own words about the error, so Quaderno can show them
    let gcode = "", gmsg = "";
    try { const j = await res.json(); gcode = (j.error && j.error.code) || ""; gmsg = (j.error && j.error.message) || ""; } catch (e) {}
    const info = { status: res.status, gcode, gmsg, url: url.replace(/^https:\/\/graph\.microsoft\.com\/v1\.0/, "").split("?")[0].replace(/\/(lists|tasks|checklistItems)\/[^/]+/g, "/$1/…") };
    if (res.status === 404) throw fail("not_found", gmsg, info);
    if (res.status === 403 || (res.status === 401 && /consent|scope|permission|AccessDenied/i.test(gcode + " " + gmsg))) throw fail("todo_consent", gmsg, info);
    if (res.status === 400) throw fail("bad_request", gmsg, info);
    throw fail("todo_error", gmsg || _t("Errore ") + res.status, info);
  }
}
const TODO_BASE = GRAPH + "/me/todo/lists";
const Todo = {
  async lists() {
    const out = [];
    let url = TODO_BASE;
    for (let pages = 0; url && pages < 20; pages++) {
      const j = await todoFetch(url);
      for (const l of j.value || []) out.push({ id: l.id, name: l.displayName || _t("Senza nome"), kind: l.wellknownListName || "none", shared: !!l.isShared });
      url = j["@odata.nextLink"] || null;
    }
    return out;
  },
  /* Every task of a list, with its checklist (the steps). If To Do refuses $expand, the steps are read task by task. */
  expandOk: true,
  async tasks(list) {
    const base = `${TODO_BASE}/${encodeURIComponent(list)}/tasks`;
    const read = async (url) => {
      const out = [];
      for (let pages = 0; url && pages < 50; pages++) { const j = await todoFetch(url); out.push(...(j.value || [])); url = j["@odata.nextLink"] || null; }
      return out;
    };
    if (this.expandOk) {
      try { return await read(base + "?$expand=checklistItems"); }
      catch (e) { if (e.code !== "bad_request") throw e; this.expandOk = false; }
    }
    const out = await read(base);
    for (const t of out) t.checklistItems = await this.steps(list, t.id);
    return out;
  },
  async steps(list, id) {
    const j = await todoFetch(`${TODO_BASE}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}/checklistItems`);
    return j.value || [];
  },
  async task(list, id) {
    const url = `${TODO_BASE}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}`;
    if (this.expandOk) {
      try { return await todoFetch(url + "?$expand=checklistItems"); }
      catch (e) { if (e.code !== "bad_request") throw e; this.expandOk = false; }
    }
    const t = await todoFetch(url);
    t.checklistItems = await this.steps(list, id);
    return t;
  },
  create: (list, body) => todoFetch(`${TODO_BASE}/${encodeURIComponent(list)}/tasks`, { method: "POST", body }),
  update: (list, id, body) => todoFetch(`${TODO_BASE}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body }),
  remove: (list, id) => todoFetch(`${TODO_BASE}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  addStep: (list, id, body) => todoFetch(`${TODO_BASE}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}/checklistItems`, { method: "POST", body }),
  updStep: (list, id, step, body) => todoFetch(`${TODO_BASE}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}/checklistItems/${encodeURIComponent(step)}`, { method: "PATCH", body }),
  delStep: (list, id, step) => todoFetch(`${TODO_BASE}/${encodeURIComponent(list)}/tasks/${encodeURIComponent(id)}/checklistItems/${encodeURIComponent(step)}`, { method: "DELETE" }),
};

/* ---------- Google (optional): Calendar read-only, Drive for backups ----------
   Google Identity Services, "token model": Google opens a small window and gives a short-lived access token
   (about one hour). No secret and no refresh token, so nothing to protect in this public code: when the token
   expires, Quaderno asks again from a click (Google usually closes the window by itself).
   Scopes: calendar.readonly (read the calendars) and drive.file (only the files Quaderno itself creates). */
const G_KEY = "quaderno.gauth";
const G_SCOPES = { cal: "https://www.googleapis.com/auth/calendar.readonly", drive: "https://www.googleapis.com/auth/drive.file" };
const GAuth = {
  t: null, gis: null,
  get configured() { return !!CFG.googleClientId; },
  load() { try { this.t = JSON.parse(lsGet(G_KEY) || "null"); } catch (e) { this.t = null; } return this.t; },
  save(t) { this.t = t; lsSet(G_KEY, t ? JSON.stringify(t) : null); },
  get account() { if (!this.t) this.load(); return this.t && this.t.email ? { username: this.t.email } : null; },
  has(scope) { if (!this.t) this.load(); return !!(this.t && Array.isArray(this.t.granted) && this.t.granted.includes(scope)); },
  valid(scope) { return this.has(scope) && !!this.t.token && this.t.exp > Date.now() + 60000; },
  expire() { if (this.t) this.save({ ...this.t, token: "", exp: 0 }); },
  /* Google's sign-in script, loaded only when Google is used; preload() early so a click can open the window at once. */
  loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (!this.gis) this.gis = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true;
      s.onload = () => res(); s.onerror = () => { this.gis = null; rej(fail("offline")); };
      document.head.appendChild(s);
    });
    return this.gis;
  },
  preload() { if (this.configured) this.loadGis().catch(() => {}); },
  /* A valid token for `scope`. interactive: only from a click, because Google opens a window. */
  async token(scope, interactive) {
    if (!this.t) this.load();
    if (this.valid(scope)) return this.t.token;
    if (!interactive) throw fail("g_reauth");
    if (!this.configured) throw fail("g_config");
    await this.loadGis();
    const prev = this.t || {}, granted = Array.isArray(prev.granted) ? prev.granted : [];
    const want = [...new Set(["openid", "email", ...granted.filter((x) => /^https:/.test(x)), scope])].join(" ");
    const resp = await new Promise((res, rej) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: CFG.googleClientId, scope: want, include_granted_scopes: true,
        prompt: granted.includes(scope) ? "" : undefined, login_hint: prev.email || undefined, hint: prev.email || undefined,
        callback: (r) => (r && r.access_token ? res(r) : rej(fail(r && r.error === "access_denied" ? "g_denied" : "g_error", (r && (r.error_description || r.error)) || ""))),
        error_callback: (e) => rej(fail(e && e.type === "popup_failed_to_open" ? "g_popup" : "dismissed")),
      });
      client.requestAccessToken();
    });
    if (!google.accounts.oauth2.hasGrantedAllScopes(resp, scope)) throw fail("g_denied");
    let email = prev.email || "";
    try { const u = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: "Bearer " + resp.access_token } }); if (u.ok) email = (await u.json()).email || email; } catch (e) {}
    this.save({ token: resp.access_token, exp: Date.now() + (+resp.expires_in || 3600) * 1000, granted: String(resp.scope || "").split(" ").filter(Boolean), email });
    return resp.access_token;
  },
  signOut() {
    const tok = this.t && this.t.token;
    if (tok && window.google && google.accounts && google.accounts.oauth2) { try { google.accounts.oauth2.revoke(tok, () => {}); } catch (e) {} }
    this.save(null);
  },
};
async function gFetch(url, scope, opts = {}) {
  for (let attempt = 0; ; attempt++) {
    const tok = await GAuth.token(scope, false);
    let res;
    try { res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: "Bearer " + tok } }); }
    catch (e) { throw fail("offline"); }
    if (res.status === 401) { GAuth.expire(); throw fail("g_reauth"); }
    if ((res.status === 429 || res.status >= 500 || (res.status === 403 && /rate|quota/i.test(await res.clone().text().catch(() => "")))) && attempt < 3) { await sleep(2000 * (attempt + 1)); continue; }
    if (res.status === 403) {
      let why = "";
      try { const j = await res.clone().json(); why = (j.error && ((j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || j.error.status)) || ""; } catch (e) {}
      throw fail(/accessNotConfigured|SERVICE_DISABLED/i.test(why) ? "g_api_off" : "g_denied", _t("Errore 403") + (why ? " " + why : ""), { status: 403 });
    }
    if (!res.ok) throw fail("g_error", _t("Errore ") + res.status, { status: res.status });
    return res;
  }
}
const GAPI = "https://www.googleapis.com";
function normGEvent(ev) {
  if (!ev || ev.status === "cancelled") return null;
  const st = ev.start || {}, en = ev.end || {};
  const base = { id: "g:" + ev.id, title: ev.summary || _t("(senza titolo)"), location: ev.location || "", link: ev.htmlLink || "", src: "google" };
  if (st.date) {
    const last = new Date((en.date || st.date) + "T12:00:00");
    last.setDate(last.getDate() - 1);
    return { ...base, allDay: true, date: st.date, endDate: ymdL(last) < st.date ? st.date : ymdL(last), time: "", endTime: "" };
  }
  if (!st.dateTime) return null;
  const s = new Date(st.dateTime), e = new Date(en.dateTime || st.dateTime);
  if (isNaN(s)) return null;
  return { ...base, allDay: false, date: ymdL(s), endDate: e > s ? ymdL(new Date(e - 1)) : ymdL(s), time: hmL(s), endTime: hmL(e) };
}
const GCal = {
  /* All the calendars in the Google account's list, hidden ones too. */
  async calendars() {
    const out = [], base = `${GAPI}/calendar/v3/users/me/calendarList?showHidden=true&maxResults=250&fields=items(id,summary,summaryOverride,backgroundColor,primary,hidden),nextPageToken`;
    let url = base;
    for (let pages = 0; url && pages < 10; pages++) {
      const j = await (await gFetch(url, G_SCOPES.cal)).json();
      for (const c of j.items || []) out.push({ id: c.id, name: c.summaryOverride || c.summary || _t("Senza nome"), color: /^#[0-9a-f]{6}$/i.test(c.backgroundColor || "") ? c.backgroundColor : "", main: !!c.primary, hidden: !!c.hidden, group: "", owner: "" });
      url = j.nextPageToken ? base + "&pageToken=" + encodeURIComponent(j.nextPageToken) : null;
    }
    return out;
  },
  /* Appointments from day `from` (included) to day `to` (excluded); calId: one calendar, or the main one. */
  async view(from, to, calId) {
    const s = new Date(from + "T00:00:00").toISOString(), e = new Date(to + "T00:00:00").toISOString();
    const base = `${GAPI}/calendar/v3/calendars/${encodeURIComponent(calId || "primary")}/events?timeMin=${encodeURIComponent(s)}&timeMax=${encodeURIComponent(e)}&singleEvents=true&orderBy=startTime&maxResults=2500&fields=items(id,summary,start,end,location,htmlLink,status),nextPageToken`;
    const out = [];
    let url = base;
    for (let pages = 0; url && pages < 10; pages++) {
      const j = await (await gFetch(url, G_SCOPES.cal)).json();
      for (const ev of j.items || []) { const x = normGEvent(ev); if (x) out.push(x); }
      url = j.nextPageToken ? base + "&pageToken=" + encodeURIComponent(j.nextPageToken) : null;
    }
    return out;
  },
};
/* Backups in the user's Google Drive, folder "Quaderno backup" (created by Quaderno: with drive.file it sees nothing else). */
const GDrive = {
  FOLDER: "Quaderno backup",
  async folder() {
    const q = encodeURIComponent(`name='${this.FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const j = await (await gFetch(`${GAPI}/drive/v3/files?q=${q}&fields=files(id)&spaces=drive`, G_SCOPES.drive)).json();
    if (j.files && j.files[0]) return j.files[0].id;
    const r = await (await gFetch(`${GAPI}/drive/v3/files?fields=id`, G_SCOPES.drive, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: this.FOLDER, mimeType: "application/vnd.google-apps.folder" }) })).json();
    return r.id;
  },
  /* Up to 5 MB: one request (multipart). Bigger: resumable upload in 8 MB pieces; onProgress(0…1).
     Google does not let web pages read the "Location" of a resumable upload, but it does expose its id
     (X-GUploader-UploadID), from which the same address is rebuilt. */
  async upload(name, blob, onProgress) {
    const parent = await this.folder();
    const type = blob.type || "application/json", meta = { name, parents: [parent], mimeType: type };
    if (blob.size <= 5 * 1024 * 1024) {
      const b = "quaderno" + Math.random().toString(36).slice(2);
      const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`, blob, `\r\n--${b}--\r\n`]);
      const r = await gFetch(`${GAPI}/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,webViewLink`, G_SCOPES.drive, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${b}` }, body });
      if (onProgress) onProgress(1);
      return r.json();
    }
    const init = await gFetch(`${GAPI}/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,webViewLink`, G_SCOPES.drive, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": type },
      body: JSON.stringify(meta),
    });
    const upId = init.headers.get("X-GUploader-UploadID");
    const loc = init.headers.get("Location") || (upId ? `${GAPI}/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,webViewLink&upload_id=${encodeURIComponent(upId)}` : "");
    if (!loc) throw fail("g_error", _t("Google Drive non ha aperto il caricamento"));
    const CH = 8 * 1024 * 1024;
    let off = 0;
    for (let guard = 0; guard < 100000; guard++) {
      const end = Math.min(off + CH, blob.size);
      let res;
      try { res = await fetch(loc, { method: "PUT", headers: { Authorization: "Bearer " + (await GAuth.token(G_SCOPES.drive, false)), "Content-Range": blob.size ? `bytes ${off}-${end - 1}/${blob.size}` : "bytes */0" }, body: blob.slice(off, end) }); }
      catch (e) { throw fail("offline"); }
      if (res.status === 308) { const rg = res.headers.get("Range"); off = rg ? +rg.split("-")[1] + 1 : end; if (onProgress) onProgress(off / blob.size); continue; }
      if (res.ok) { if (onProgress) onProgress(1); return res.json(); }
      throw fail("g_error", _t("Errore ") + res.status, { status: res.status });
    }
    throw fail("g_error");
  },
  async list() {
    const parent = await this.folder();
    const q = encodeURIComponent(`'${parent}' in parents and trashed=false`);
    const j = await (await gFetch(`${GAPI}/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=50&fields=files(id,name,size,modifiedTime)`, G_SCOPES.drive)).json();
    return (j.files || []).map((f) => ({ id: f.id, name: f.name, size: +f.size || 0, at: Date.parse(f.modifiedTime) || 0 }));
  },
  async download(id) { return (await gFetch(`${GAPI}/drive/v3/files/${encodeURIComponent(id)}?alt=media`, G_SCOPES.drive)).blob(); },
};

window.Cloud = { Auth, CalAuth, TodoAuth, NotesAuth, OutNotes, graph, Drive, IDB, redirectUri, Cal, Todo, GAuth, GCal, GDrive, G_SCOPES };
})();
