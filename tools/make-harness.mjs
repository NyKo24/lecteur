/**
 * Fabrique une page de test : télécharge un article réel, y injecte une balise
 * <base> vers son URL d'origine (les images relatives se résolvent donc comme
 * sur le vrai site) puis le bundle du lecteur. Le résultat est servi en
 * http://localhost:8765/<nom>.html.
 *
 * Usage : node tools/make-harness.mjs <nom> <url>
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";

const [name, url] = process.argv.slice(2);
if (!name || !url) {
  console.error("Usage : node tools/make-harness.mjs <nom> <url>");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const html = execFileSync(
  "curl",
  ["-fsSL", "--compressed", "-A",
   "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
   url],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
);

const base = `<base href="${url.replace(/"/g, "&quot;")}">`;
const script = `<script src="http://localhost:8765/lecteur.bundle.js?v=${Date.now()}" defer></script>`;

// <base> doit précéder toute URL relative ; on l'insère juste après <head>.
let out = html.replace(/<head([^>]*)>/i, `<head$1>${base}`);
if (!out.includes(base)) out = base + out;
out = out.replace(/<\/body>/i, `${script}</body>`);
if (!out.includes(script)) out += script;

mkdirSync(join(root, "build"), { recursive: true });
const file = join(root, `build/${name}.html`);
writeFileSync(file, out);
console.log(`✓ build/${name}.html (${(out.length / 1024).toFixed(0)} Ko) ← ${url}`);
