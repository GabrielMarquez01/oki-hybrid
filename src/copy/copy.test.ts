// Contract C11 on the app's own wording, plus a scan for secrets in what the repo would publish.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { frasesProhibidasEn } from "./prohibidas";

const raiz = join(import.meta.dirname, "..", "..");
const caminar = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    if (n === "node_modules" || n === "dist" || n === ".git") return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? caminar(p) : [p];
  });

const todos = caminar(raiz);
const rel = (p: string) => relative(raiz, p);
const copiaDeLaApp = todos.filter((p) => {
  const r = rel(p);
  return (r === "index.html" || (r.startsWith("src/") && /\.(ts|css)$/.test(r))) && !r.endsWith(".test.ts") && r !== "src/copy/prohibidas.ts";
});
const textoPublicable = todos.filter((p) => /\.(ts|md|html|json|css|mjs|example)$/.test(p) || p.endsWith("NOTICE") || p.endsWith("LICENSE"));

describe("C11: claims the product has not demonstrated", () => {
  it("scans the app's own wording (index.html and src, tests excluded) and it is not empty", () => {
    expect(copiaDeLaApp.length).toBeGreaterThanOrEqual(10);
  });
  it.each(copiaDeLaApp.map((p) => [rel(p), p] as const))("%s has no prohibited claim", (_r, ruta) => {
    expect(frasesProhibidasEn(readFileSync(ruta, "utf8"))).toEqual([]);
  });
  it("the filter itself catches the claims it exists for", () => {
    for (const mala of ["funciona offline", "es 100 % privado", "100% private", "verificado por el banco", "verified by the bank", "hecho con IA", "sin IA", "Fully private"]) {
      expect(frasesProhibidasEn(mala).length, mala).toBeGreaterThan(0);
    }
    expect(frasesProhibidasEn("La IA solo lee; las reglas deciden.")).toEqual([]);
  });
});

describe("no secrets or private data in what would be published", () => {
  const patrones: [string, RegExp][] = [
    ["Google API key", /AIza[0-9A-Za-z_-]{35}/],
    ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ["App Check debug token (UUID assigned to the debug flag)", /APPCHECK_DEBUG_TOKEN\s*[=:]\s*["']?[0-9a-f]{8}-[0-9a-f]{4}-/i],
    ["service account marker", /"type"\s*:\s*"service_account"/],
  ];
  it.each(patrones)("no %s", (_nombre, patron) => {
    const hallazgos = textoPublicable.filter((p) => !p.endsWith("copy.test.ts") && patron.test(readFileSync(p, "utf8"))).map(rel);
    expect(hallazgos).toEqual([]);
  });
  it("no .env file other than .env.example is present in the project folder", () => {
    const envs = readdirSync(raiz).filter((n) => n.startsWith(".env") && n !== ".env.example");
    // .env.local is allowed on a developer machine only because .gitignore excludes it
    const ignorados = readFileSync(join(raiz, ".gitignore"), "utf8");
    for (const n of envs) expect(ignorados).toMatch(/^\.env(\.\*)?$/m);
  });
});
