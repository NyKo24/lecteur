/**
 * Serveur statique pour build/, sans cache : chaque rechargement de la page de
 * test reprend le bundle fraîchement construit.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, normalize } from "node:path";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "build");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

createServer(async (req, res) => {
  try {
    // decodeURIComponent jette sur un échappement mal formé (« GET /% ») : le
    // laisser hors du try tuerait le serveur sur une requête égarée.
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    const file = join(dir, path === "/" ? "index.html" : path);
    const body = await readFile(file);
    const ext = file.slice(file.lastIndexOf("."));
    res.writeHead(200, { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": "no-store", "access-control-allow-origin": "*" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("404");
  }
}).listen(8765, () => console.log("→ http://localhost:8765/"));
