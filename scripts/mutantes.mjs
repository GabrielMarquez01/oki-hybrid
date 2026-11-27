// Mutation check for the receipt rules (contract C6): each mutant breaks ONE rule in src/reglas/motor.ts and the
// test suite must fail. The original file is always restored (also on Ctrl+C) and verified byte for byte at the end.
// Run (inside a memory cap on tight machines):  systemd-run --user --scope -p MemoryMax=3G node scripts/mutantes.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const archivo = join(raiz, "src", "reglas", "motor.ts");
const original = readFileSync(archivo, "utf8");

const mutantes = [
  ["double use of the tracking key is no longer detected", "usadas.has(normalizarClave(lectura.claveRastreo))", "false"],
  ["tracking keys are compared case-sensitively", '.replace(/\\s+/g, "").toUpperCase()', '.replace(/\\s+/g, "")'],
  ["tracking keys are compared without removing spaces", '.replace(/\\s+/g, "").toUpperCase()', ".toUpperCase()"],
  ["amount: any amount up to the balance passes", "centavos(lectura.monto) === centavos(cobro.saldo)", "centavos(lectura.monto) <= centavos(cobro.saldo)"],
  ["amount: compared as floats instead of cents", "centavos(lectura.monto) === centavos(cobro.saldo)", "lectura.monto === cobro.saldo"],
  ["date window is ignored", "dias <= politica.ventanaComprobanteDias", "true"],
  ["date distance is signed (late receipts always pass)", "Math.abs((Date.parse(a) - Date.parse(b)) / 86_400_000)", "(Date.parse(a) - Date.parse(b)) / 86_400_000"],
  ["date window is one day too wide", "dias <= politica.ventanaComprobanteDias", "dias <= politica.ventanaComprobanteDias + 1"],
  ["confidence at exactly the minimum is rejected", "lectura.confianza >= politica.confianzaMinima", "lectura.confianza > politica.confianzaMinima"],
  ["confidence is ignored", "lectura.confianza >= politica.confianzaMinima", "true"],
  ["a missing tracking key no longer blocks", 'if (lectura.claveRastreo === null) {\n    verificaciones.push({ id: "clave", estado: "sin_datos"', 'if (false as boolean) {\n    verificaciones.push({ id: "clave", estado: "sin_datos"'],
  ["an already-paid charge accepts receipts", 'cobro.estado === "pagado" || cobro.saldo <= 0', "false"],
  ["approval skips the re-check of the rules", 'if (evaluacion.estado !== "por_confirmar" || lectura.claveRastreo === null) {', "if (lectura.claveRastreo === null) {"],
  ["approval does not zero the balance", 'cobro: { ...cobro, estado: "pagado", saldo: 0 }', 'cobro: { ...cobro, estado: "pagado" }'],
];

function correrPruebas() {
  const r = spawnSync("npx", ["vitest", "run", "src/reglas"], { cwd: raiz, encoding: "utf8" });
  return r.status ?? 1;
}
const restaurar = () => writeFileSync(archivo, original);
process.on("SIGINT", () => { restaurar(); process.exit(130); });

let fallos = 0;
try {
  const base = correrPruebas();
  console.log(`baseline (unmodified rules): exit ${base} ${base === 0 ? "OK" : "FAIL"}`);
  if (base !== 0) { fallos++; }
  for (const [nombre, viejo, nuevo] of mutantes) {
    const ocurrencias = original.split(viejo).length - 1;
    if (ocurrencias !== 1) {
      console.log(`MUTANT NOT APPLICABLE (${ocurrencias} matches): ${nombre}`);
      fallos++;
      continue;
    }
    writeFileSync(archivo, original.replace(viejo, nuevo));
    const estado = correrPruebas();
    const muerto = estado !== 0;
    console.log(`${muerto ? "killed  " : "SURVIVED"} · ${nombre}`);
    if (!muerto) fallos++;
  }
} finally {
  restaurar();
}
const intacto = readFileSync(archivo, "utf8") === original;
console.log(`motor.ts restored byte-for-byte: ${intacto ? "yes" : "NO"}`);
console.log(`mutants: ${mutantes.length}, failures: ${fallos}`);
process.exit(fallos === 0 && intacto ? 0 : 1);
