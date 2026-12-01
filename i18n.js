/* Quaderno — language.
   The app is written in Italian; every text of the interface goes through _t("italian text"), which gives the
   English text from i18n-en.js when the language is English (or the Italian text itself when there is no
   translation). The language is chosen per device (Personalizza › Lingua / Language) and kept in localStorage
   "quaderno.lang"; the first time it follows the browser: Italian for Italian browsers, English for the others. */
(function () {
  "use strict";
  let lang = "it";
  try { lang = localStorage.getItem("quaderno.lang") || ""; } catch (e) { lang = ""; }
  if (lang !== "it" && lang !== "en") lang = /^it\b/i.test(navigator.language || "it") ? "it" : "en";
  const L10N = {
    lang,
    locale: lang === "en" ? "en-GB" : "it-IT",
    dict: null,
    /* A few keys carry a hint for the translator, e.g. "File (sezione)": in Italian the hint is dropped. */
    it: { "File (sezione)": "File" },
    t(s) {
      if (typeof s !== "string") return s;
      if (lang === "it") return Object.prototype.hasOwnProperty.call(this.it, s) ? this.it[s] : s;
      const d = this.dict || (this.dict = window.QUADERNO_EN || {});
      return Object.prototype.hasOwnProperty.call(d, s) ? d[s] : s;
    },
    set(l) { try { localStorage.setItem("quaderno.lang", l); } catch (e) {} },
    /* Static texts of index.html: text nodes and title / aria-label / placeholder / alt, when they are in the dictionary. */
    dom(root) {
      if (lang === "it" || !root) return;
      const tr = (v) => { const k = v.trim(); if (!k) return v; const x = this.t(k); return x === k ? v : v.replace(k, x); };
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (w.nextNode()) nodes.push(w.currentNode);
      nodes.forEach((n) => { if (!n.parentElement || /^(SCRIPT|STYLE)$/.test(n.parentElement.tagName)) return; const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; });
      root.querySelectorAll("[title],[aria-label],[placeholder],[alt],[data-placeholder]").forEach((el) => {
        ["title", "aria-label", "placeholder", "alt", "data-placeholder"].forEach((a) => { if (el.hasAttribute(a)) { const v = el.getAttribute(a), x = tr(v); if (x !== v) el.setAttribute(a, x); } });
      });
    },
  };
  window.L10N = L10N;
  if (lang === "en") {
    const me = document.currentScript, v = me && /[?&]v=([\w.]+)/.exec(me.src);
    document.write('<script src="i18n-en.js' + (v ? "?v=" + v[1] : "") + '"><\/script>');
  }
  window._t = (s) => L10N.t(s);
  document.documentElement.lang = lang;
})();
