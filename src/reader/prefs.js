/**
 * Lecteur — préférences.
 *
 * chrome.storage.sync quand on tourne dans l'extension (les réglages suivent
 * d'un onglet et d'une machine à l'autre), localStorage en repli — ce repli est
 * ce qui permet de tester le lecteur en injectant le bundle dans une page,
 * sans recharger l'extension.
 */
(() => {
  "use strict";
  if (window.__dcPrefs) return;

  const KEY = "dcReaderPrefs";

  const DEFAULTS = Object.freeze({
    theme: "white",
    font: "newyork",
    sizePx: 20,
    lineHeight: 1.6,
    widthPx: 700,
  });

  const sync =
    typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync
      ? chrome.storage.sync
      : null;

  let pending = null;

  window.__dcPrefs = {
    DEFAULTS,

    async load() {
      try {
        if (sync) {
          const got = await sync.get(KEY);
          return { ...DEFAULTS, ...(got[KEY] || {}) };
        }
        return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
      } catch {
        return { ...DEFAULTS };
      }
    },

    /** Écriture débattue : les boutons +/− peuvent être martelés sans quota. */
    save(prefs) {
      clearTimeout(pending);
      const snapshot = { ...prefs };
      pending = setTimeout(() => {
        try {
          if (sync) sync.set({ [KEY]: snapshot });
          else localStorage.setItem(KEY, JSON.stringify(snapshot));
        } catch {
          /* quota, mode navigation privée… : sans conséquence pour la lecture */
        }
      }, 300);
    },
  };
})();
