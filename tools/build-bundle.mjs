/**
 * Concatène le lecteur en un seul fichier auto-exécutable, avec la feuille de
 * style inlinée dans window.__dcInlineCss. Sert au test hors extension : le
 * bundle tourne dans une page ordinaire, sans chrome.runtime ni rechargement
 * de l'extension entre deux itérations.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const bundle = [
  "/* Lecteur — bundle de développement. Généré par tools/build-bundle.mjs. */",
  `window.__dcInlineCss = ${JSON.stringify(read("src/reader/reader.css"))};`,
  read("src/reader/prefs.js"),
  read("src/reader/readability.js"),
  read("src/reader/readerable.js"),
  read("src/reader/extract.js"),
  read("src/reader/reader.js"),
].join("\n\n");

mkdirSync(join(root, "build"), { recursive: true });
writeFileSync(join(root, "build/lecteur.bundle.js"), bundle);
console.log(`✓ build/lecteur.bundle.js (${(bundle.length / 1024).toFixed(0)} Ko)`);

// Les pages de test versionnées sont recopiées à côté du bundle, qu'elles
// chargent en absolu depuis le serveur de développement.
for (const name of readdirSync(join(root, "test")).filter((f) => f.endsWith(".html"))) {
  copyFileSync(join(root, "test", name), join(root, "build", name));
  console.log(`✓ build/${name}`);
}
