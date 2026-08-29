/**
 * Lecteur — overlay et panneau de réglages.
 *
 * L'article est rendu dans un shadow root posé sur <html> : la page reste en
 * place derrière (URL, historique et base des URLs inchangés, donc les images
 * relatives et les srcset continuent de se résoudre), et aucun style ne fuit
 * dans un sens ou dans l'autre.
 */
(() => {
  "use strict";
  if (window.__dcReader) {
    window.__dcReader.toggle();
    return;
  }

  const ROOT_ID = "dc-reader-root";

  const FONTS = [
    { id: "sf", label: "San Francisco", stack: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif' },
    { id: "newyork", label: "New York", stack: 'ui-serif, "New York", "Times New Roman", serif' },
    { id: "georgia", label: "Georgia", stack: 'Georgia, "Times New Roman", serif' },
    { id: "palatino", label: "Palatino", stack: 'Palatino, "Palatino Linotype", "Book Antiqua", serif' },
    { id: "iowan", label: "Iowan Old Style", stack: '"Iowan Old Style", Palatino, Georgia, serif' },
    { id: "charter", label: "Charter", stack: 'Charter, "Bitstream Charter", Georgia, serif' },
    { id: "athelas", label: "Athelas", stack: 'Athelas, Georgia, serif' },
    { id: "seravek", label: "Seravek", stack: 'Seravek, "Avenir Next", "Helvetica Neue", sans-serif' },
    { id: "avenir", label: "Avenir Next", stack: '"Avenir Next", Avenir, "Helvetica Neue", sans-serif' },
    { id: "times", label: "Times New Roman", stack: '"Times New Roman", Times, serif' },
  ];

  const THEMES = [
    { id: "white", label: "Blanc", swatch: "#ffffff", ink: "#1a1a1a" },
    { id: "sepia", label: "Sépia", swatch: "#f4ecd8", ink: "#5b4636" },
    { id: "gray", label: "Gris", swatch: "#575757", ink: "#eaeaea" },
    { id: "night", label: "Nuit", swatch: "#000000", ink: "#c8c8c8" },
  ];

  const RANGES = {
    sizePx: { min: 14, max: 32, step: 1, unit: " px" },
    lineHeight: { min: 1.3, max: 2.0, step: 0.05, unit: "", digits: 2 },
    // Course volontairement plus longue que les écrans courants : au-delà de la
    // largeur de la fenêtre, la colonne l'occupe entièrement.
    widthPx: { min: 480, max: 2560, step: 20, unit: " px" },
  };

  const clamp = (v, { min, max }) => Math.min(max, Math.max(min, v));
  const round = (v, digits = 0) => Number(v.toFixed(digits));

  function h(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style") el.setAttribute("style", v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const c of [].concat(children)) {
      if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  function toast(message) {
    const host = h("div", {
      style:
        "all:initial;position:fixed;left:50%;bottom:32px;transform:translateX(-50%);" +
        "z-index:2147483647;background:rgba(28,28,30,.94);color:#fff;padding:11px 18px;" +
        "border-radius:10px;font:14px/1.4 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;" +
        "box-shadow:0 8px 30px rgba(0,0,0,.3);pointer-events:none;",
    });
    host.textContent = message;
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 2600);
  }

  async function loadStyles() {
    // Le bundle de développement pré-remplit __dcInlineCss ; l'extension va
    // chercher la feuille et l'inline, pour survivre aux CSP strictes.
    if (window.__dcInlineCss) return window.__dcInlineCss;
    const url = chrome.runtime.getURL("src/reader/reader.css");
    const res = await fetch(url);
    return res.text();
  }

  /* ------------------------------------------------------------- état --- */

  let host = null;
  let shadow = null;
  let prefs = { ...window.__dcPrefs.DEFAULTS };
  let panelOpen = false;
  let saved = null;
  let cssText = null;
  let opening = false;

  const refs = {};

  function fontStack(id) {
    return (FONTS.find((f) => f.id === id) || FONTS[1]).stack;
  }

  function applyPrefs() {
    if (!host) return;
    host.setAttribute("data-theme", prefs.theme);
    const s = host.style;
    s.setProperty("--dc-font", fontStack(prefs.font));
    s.setProperty("--dc-size", `${prefs.sizePx}px`);
    s.setProperty("--dc-lh", String(prefs.lineHeight));
    s.setProperty("--dc-width", `${prefs.widthPx}px`);
    syncControls();
  }

  function syncControls() {
    if (!refs.panel) return;

    for (const btn of refs.swatches) {
      btn.setAttribute("aria-checked", String(btn.dataset.theme === prefs.theme));
    }
    for (const btn of refs.fontButtons) {
      btn.setAttribute("aria-checked", String(btn.dataset.font === prefs.font));
    }
    for (const [key, ctl] of Object.entries(refs.steppers)) {
      const range = RANGES[key];
      const value = prefs[key];
      ctl.output.textContent =
        (range.digits ? value.toFixed(range.digits) : String(value)) + range.unit;
      ctl.minus.disabled = value <= range.min + 1e-9;
      ctl.plus.disabled = value >= range.max - 1e-9;
    }
    for (const [key, ctl] of Object.entries(refs.sliders)) {
      const value = prefs[key];
      ctl.input.value = String(value);
      // Au-delà de la fenêtre, afficher « 2200 px » n'apprendrait rien : ce que
      // l'utilisateur voit, c'est une colonne qui va d'un bord à l'autre.
      ctl.output.textContent =
        value >= window.innerWidth ? "pleine" : `${value} px`;
    }
  }

  function update(patch) {
    prefs = { ...prefs, ...patch };
    applyPrefs();
    window.__dcPrefs.save(prefs);
  }

  function nudge(key, direction) {
    const range = RANGES[key];
    const next = clamp(prefs[key] + direction * range.step, range);
    update({ [key]: round(next, range.digits || 0) });
  }

  /* ---------------------------------------------------------- interface --- */

  function buildStepper(key, labelText, minusLabel, plusLabel) {
    const minus = h("button", { class: "dc-btn", type: "button", "aria-label": `${labelText} : diminuer`, text: minusLabel });
    const plus = h("button", { class: "dc-btn", type: "button", "aria-label": `${labelText} : augmenter`, text: plusLabel });
    const output = h("output");

    minus.addEventListener("click", () => nudge(key, -1));
    plus.addEventListener("click", () => nudge(key, +1));

    refs.steppers[key] = { minus, plus, output };

    return h("div", { class: "dc-row" }, [
      h("span", { class: "dc-row-label", text: labelText }),
      h("div", { class: "dc-stepper" }, [minus, output, plus]),
    ]);
  }

  /**
   * Curseur, et non paire de boutons : la largeur couvre une course dix fois
   * plus longue que la taille ou l'interligne, et doit s'atteindre d'un seul
   * geste jusqu'au bord de la fenêtre.
   */
  function buildSlider(key, labelText) {
    const range = RANGES[key];
    const input = h("input", {
      class: "dc-slider",
      type: "range",
      min: range.min,
      max: range.max,
      step: range.step,
      "aria-label": labelText,
    });
    const output = h("output", { class: "dc-slider-value" });

    input.addEventListener("input", () => update({ [key]: Number(input.value) }));

    refs.sliders[key] = { input, output };

    return h("div", { class: "dc-row dc-row-slider" }, [
      h("span", { class: "dc-row-label", text: labelText }),
      input,
      output,
    ]);
  }

  function buildPanel() {
    refs.steppers = {};
    refs.sliders = {};

    refs.swatches = THEMES.map((theme) => {
      const btn = h("button", {
        class: "dc-swatch",
        type: "button",
        role: "radio",
        title: theme.label,
        "aria-label": `Thème ${theme.label}`,
        "aria-checked": "false",
        style: `background:${theme.swatch};color:${theme.ink}`,
      });
      btn.dataset.theme = theme.id;
      btn.addEventListener("click", () => update({ theme: theme.id }));
      return btn;
    });

    refs.fontButtons = FONTS.map((font) => {
      const btn = h("button", {
        class: "dc-font",
        type: "button",
        role: "radio",
        "aria-checked": "false",
        style: `font-family:${font.stack}`,
      }, [
        h("span", { text: font.label }),
        h("span", { class: "dc-check", text: "✓" }),
      ]);
      btn.dataset.font = font.id;
      btn.addEventListener("click", () => update({ font: font.id }));
      return btn;
    });

    const panel = h("div", { class: "dc-panel", role: "dialog", "aria-label": "Réglages de lecture", hidden: true }, [
      h("div", { class: "dc-row" }, [
        h("span", { class: "dc-row-label", text: "Thème" }),
        h("div", { class: "dc-swatches", role: "radiogroup", "aria-label": "Thème" }, refs.swatches),
      ]),
      buildStepper("sizePx", "Taille", "A−", "A+"),
      buildStepper("lineHeight", "Interligne", "−", "+"),
      buildSlider("widthPx", "Largeur"),
      h("hr", { class: "dc-sep" }),
      h("div", { class: "dc-fonts", role: "radiogroup", "aria-label": "Police" }, refs.fontButtons),
    ]);

    refs.panel = panel;
    return panel;
  }

  function togglePanel(force) {
    panelOpen = force === undefined ? !panelOpen : force;
    refs.panel.hidden = !panelOpen;
    refs.aa.setAttribute("aria-expanded", String(panelOpen));
  }

  function buildBar(article) {
    refs.aa = h("button", {
      class: "dc-btn dc-btn-aa",
      type: "button",
      "aria-expanded": "false",
      "aria-label": "Réglages de lecture",
      title: "Réglages de lecture",
    });
    refs.aa.append(h("small", { text: "A" }), document.createTextNode("A"));
    refs.aa.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePanel();
    });

    const close = h("button", {
      class: "dc-btn dc-btn-close",
      type: "button",
      "aria-label": "Fermer le lecteur (Échap)",
      title: "Fermer le lecteur (Échap)",
      text: "✕",
    });
    close.addEventListener("click", () => closeReader());

    const site = [article.siteName, article.byline].filter(Boolean).join(" · ");

    return h("div", { class: "dc-bar" }, [
      h("span", { class: "dc-bar-site", text: site, title: site }),
      h("div", {}, [refs.aa, close]),
    ]);
  }

  function buildArticle(article) {
    const meta = [article.siteName, article.byline, readingTime(article.length)]
      .filter(Boolean)
      .join(" · ");

    const content = h("div", { class: "dc-content" });
    content.appendChild(article.content);

    return h("article", {
      class: "dc-article",
      lang: article.lang || false,
      dir: article.dir || "ltr",
    }, [
      h("h1", { class: "dc-title", text: article.title }),
      meta ? h("p", { class: "dc-meta", text: meta }) : null,
      content,
    ]);
  }

  function readingTime(chars) {
    if (!chars) return "";
    const minutes = Math.max(1, Math.round(chars / 1100));
    return `${minutes} min de lecture`;
  }

  /* ------------------------------------------------------ ouvrir/fermer --- */

  function onKeydown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (panelOpen) togglePanel(false);
      else closeReader();
      return;
    }
    // ⌘+ et ⌘− appartiennent au zoom du navigateur : y toucher ferait varier
    // le texte du lecteur sous les pieds de qui zoome sa fenêtre.
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // composedPath()[0] plutôt que e.target : vu depuis le document, la cible
    // est reciblée sur l'hôte du shadow root, et le test « suis-je dans le
    // panneau ? » ne répondrait jamais oui — régler la largeur au curseur
    // changerait aussi la taille du texte.
    const target = e.composedPath()[0];
    if (target instanceof Element && target.closest(".dc-panel")) return;

    if (e.key === "+" || e.key === "=") nudge("sizePx", +1);
    else if (e.key === "-" || e.key === "_") nudge("sizePx", -1);
  }

  function freezePage() {
    const paused = [];
    for (const media of document.querySelectorAll("video, audio")) {
      if (!media.paused && !media.muted) {
        media.pause();
        paused.push(media);
      }
    }

    saved = {
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      htmlOverflow: document.documentElement.style.overflow,
      bodyOverflow: document.body ? document.body.style.overflow : "",
      paused,
    };
    document.documentElement.style.overflow = "hidden";
    if (document.body) document.body.style.overflow = "hidden";
  }

  /** Rend la page exactement dans l'état où le lecteur l'a trouvée. */
  function thawPage() {
    if (!saved) return;
    document.documentElement.style.overflow = saved.htmlOverflow;
    if (document.body) document.body.style.overflow = saved.bodyOverflow;
    window.scrollTo(saved.scrollX, saved.scrollY);

    for (const media of saved.paused) {
      // Une reprise refusée (lecture automatique bloquée, média détaché entre
      // temps) ne doit pas empêcher la fermeture.
      media.play().catch(() => {});
    }

    saved = null;
  }

  function installPrintRule() {
    const style = h("style", { id: "dc-reader-print" });
    style.textContent =
      `@media print{html>body,html>*:not(#${ROOT_ID}):not(head){display:none !important}` +
      `#${ROOT_ID}{position:static !important}}`;
    document.head?.appendChild(style);
  }

  async function openReader() {
    if (host || opening) return;
    opening = true;
    try {
      const article = window.__dcExtract();
      if (!article) {
        toast("Cette page ne semble pas être un article.");
        return;
      }

      if (cssText === null) cssText = await loadStyles();
      prefs = await window.__dcPrefs.load();

      host = h("div", { id: ROOT_ID });
      shadow = host.attachShadow({ mode: "open" });

      // tabindex : rend le conteneur focusable, donc Espace, Page préc./suiv.
      // et les flèches font défiler le lecteur comme sur une page ordinaire.
      const surface = h("div", { class: "dc-surface", tabindex: "-1" }, [
        buildBar(article),
        buildArticle(article),
      ]);

      shadow.append(h("style", { text: cssText }), surface, buildPanel());
      document.documentElement.appendChild(host);

      applyPrefs();
      freezePage();
      installPrintRule();

      surface.addEventListener("click", () => panelOpen && togglePanel(false));
      // « wheel » plutôt que « scroll » : agrandir la police change la hauteur
      // du document et déclencherait un scroll qui refermerait le panneau en
      // pleine séance de réglage.
      surface.addEventListener("wheel", () => panelOpen && togglePanel(false), { passive: true });
      window.addEventListener("resize", syncControls, { passive: true });
      // Un seul écouteur : en capture, le document est déjà sur le chemin des
      // touches frappées dans le shadow root. En inscrire un second sur le
      // shadow root ferait tout passer deux fois, et « + » sauterait 2 px.
      document.addEventListener("keydown", onKeydown, true);

      surface.focus?.();
    } finally {
      opening = false;
    }
  }

  function closeReader() {
    if (!host) return;
    window.removeEventListener("resize", syncControls);
    document.removeEventListener("keydown", onKeydown, true);
    document.getElementById("dc-reader-print")?.remove();
    host.remove();
    host = null;
    shadow = null;
    panelOpen = false;
    refs.panel = null;
    refs.sliders = {};
    thawPage();
  }

  window.__dcReader = {
    get isOpen() {
      return Boolean(host);
    },
    open: openReader,
    close: closeReader,
    toggle() {
      if (host) closeReader();
      else openReader();
    },
  };

  openReader();
})();
