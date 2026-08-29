/**
 * Lecteur — service worker.
 *
 * Un seul point d'entrée : le clic sur l'icône. On sonde d'abord l'onglet pour
 * savoir si le lecteur y est déjà injecté ; si oui on bascule, sinon on injecte.
 * La sonde évite de ré-exécuter readability.js dans un monde isolé qui le
 * contient déjà.
 */

const FILES = [
  "src/reader/prefs.js",
  "src/reader/readability.js",
  "src/reader/readerable.js",
  "src/reader/extract.js",
  "src/reader/reader.js",
];

const INJECTABLE = /^(https?|file):/i;

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;

  if (!INJECTABLE.test(tab.url || "")) {
    // chrome://, chrome-extension://, le Web Store… : injection interdite par Chrome.
    await flashBadge(tab.id, "—");
    return;
  }

  const target = { tabId: tab.id };

  try {
    const [probe] = await chrome.scripting.executeScript({
      target,
      func: () => Boolean(window.__dcReader),
    });

    if (probe && probe.result) {
      await chrome.scripting.executeScript({
        target,
        func: () => window.__dcReader.toggle(),
      });
      return;
    }

    await chrome.scripting.executeScript({ target, files: FILES });
  } catch (err) {
    console.error("[Lecteur] injection impossible :", err);
    await flashBadge(tab.id, "!");
  }
});

async function flashBadge(tabId, text) {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#b3261e" });
    await chrome.action.setBadgeText({ tabId, text });
    setTimeout(() => chrome.action.setBadgeText({ tabId, text: "" }), 1600);
  } catch {
    /* onglet fermé entre-temps */
  }
}
