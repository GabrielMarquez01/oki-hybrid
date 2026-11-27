// Post-build check on dist/: what must be there, and what must NOT be in a production bundle.
// Run after `npm run build`:  node scripts/verificar-dist.mjs [dir]   (default: dist/)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = process.argv[2] ? resolve(process.argv[2]) : join(raiz, "dist");
if (!existsSync(dist)) { console.error("dist/ not found: run `npm run build` first"); process.exit(2); }

const archivos = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? archivos(p) : [p]; });
const texto = archivos(dist).filter((p) => /\.(js|css|html)$/.test(p)).map((p) => readFileSync(p, "utf8")).join("\n");

const comprobaciones = [];
const debe = (nombre, ok) => comprobaciones.push([nombre, ok]);

debe("hybrid mode PREFER_ON_DEVICE is in the bundle", texto.includes("prefer_on_device"));
debe("private mode ONLY_ON_DEVICE is in the bundle", texto.includes("only_on_device"));
debe("structured output (responseMimeType application/json) is in the bundle", texto.includes("application/json") && texto.includes("clave_rastreo"));
// The canned answers of src/ui/simulado.ts (sample tracking keys, "texto simulado") must be tree-shaken out.
debe("dev-only simulated model is NOT in the bundle", !/texto simulado|DEMO20261116000(00|01|05)/.test(texto));
debe("no App Check debug flag is set in the bundle", !/FIREBASE_APPCHECK_DEBUG_TOKEN\s*=\s*["'`][0-9a-f]{8}-/i.test(texto));

// Values from .env.local (if present) must not appear in the bundle, except the public Firebase web config.
const envLocal = join(raiz, ".env.local");
if (existsSync(envLocal)) {
  for (const linea of readFileSync(envLocal, "utf8").split(/\r?\n/)) {
    const m = /^(VITE_APPCHECK_DEBUG_TOKEN)=(.+)$/.exec(linea.trim());
    if (m && m[2].trim().length >= 8) debe("the App Check debug token from .env.local is NOT in the bundle", !texto.includes(m[2].trim().replace(/^["']|["']$/g, "")));
  }
}

let mal = 0;
for (const [nombre, ok] of comprobaciones) { console.log(`${ok ? "ok  " : "FAIL"} · ${nombre}`); if (!ok) mal++; }
process.exit(mal === 0 ? 0 : 1);
