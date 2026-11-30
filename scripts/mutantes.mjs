// Mutation check (contract C6): each mutant breaks ONE behaviour and the tests for that file must fail.
// Groups: the receipt rules (src/reglas/motor.ts, including the comparison of the two readings of the tracking key), the
// reader (src/lector/lector-hibrido.ts, the second reading of the key) and the photo shrinking (src/lector/reducir.ts).
// Every original file is always restored (also on Ctrl+C) and verified byte for byte at the end.
// Run (inside a memory cap on tight machines):  systemd-run --user --scope -p MemoryMax=3G node scripts/mutantes.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");

const grupos = [
  {
    archivo: "src/reglas/motor.ts",
    pruebas: ["src/reglas"],
    mutantes: [
      ["double use of the tracking key is no longer detected", "if (usadas.has(primera)) return", "if (false as boolean) return"],
      ["tracking keys are compared case-sensitively", '.replace(/\\s+/g, "").toUpperCase()', '.replace(/\\s+/g, "")'],
      ["tracking keys are compared without removing spaces", '.replace(/\\s+/g, "").toUpperCase()', ".toUpperCase()"],
      ["amount: any amount up to the balance passes", "centavos(lectura.monto) === centavos(cobro.saldo)", "centavos(lectura.monto) <= centavos(cobro.saldo)"],
      ["amount: compared as floats instead of cents", "centavos(lectura.monto) === centavos(cobro.saldo)", "lectura.monto === cobro.saldo"],
      ["date window is ignored", "dias <= politica.ventanaComprobanteDias", "true"],
      ["date distance is signed (late receipts always pass)", "Math.abs((Date.parse(a) - Date.parse(b)) / 86_400_000)", "(Date.parse(a) - Date.parse(b)) / 86_400_000"],
      ["date window is one day too wide", "dias <= politica.ventanaComprobanteDias", "dias <= politica.ventanaComprobanteDias + 1"],
      ["confidence at exactly the minimum is rejected", "lectura.confianza >= politica.confianzaMinima", "lectura.confianza > politica.confianzaMinima"],
      ["confidence is ignored", "lectura.confianza >= politica.confianzaMinima", "true"],
      ["a missing tracking key no longer blocks", 'if (lectura.claveRastreo === null) return { id: "clave", estado: "sin_datos", detalle: { tipo: "clave_ilegible" } };', 'if (lectura.claveRastreo === null) return { id: "clave", estado: "ok", detalle: { tipo: "clave_libre" } };'],
      ["an already-paid charge accepts receipts", 'cobro.estado === "pagado" || cobro.saldo <= 0', "false"],
      ["approval skips the re-check of the rules", 'if (evaluacion.estado !== "por_confirmar" || lectura.claveRastreo === null) {', "if (lectura.claveRastreo === null) {"],
      ["approval does not zero the balance", 'cobro: { ...cobro, estado: "pagado", saldo: 0 }', 'cobro: { ...cobro, estado: "pagado" }'],
      ["the two readings of the tracking key are not compared", "segunda === null || normalizarClave(segunda) !== primera", "false"],
      ["a failed second reading of the key counts as a match", "segunda === null || normalizarClave(segunda) !== primera", "segunda !== null && normalizarClave(segunda) !== primera"],
      ["the two readings of the key are compared without normalising (spaces, case)", "normalizarClave(segunda) !== primera", "segunda !== lectura.claveRastreo"],
      ["a key confirmed by the owner is no longer recognised as confirmed", "lectura.claveConfirmada === true", "false"],
    ],
  },
  {
    archivo: "src/lector/lector-hibrido.ts",
    pruebas: ["src/lector/lector-hibrido.test.ts"],
    mutantes: [
      ["the second reading of the key is never made", "if (claves !== undefined && lectura.claveRastreo !== null) {", "if (false as boolean) {"],
      ["a failed second reading is taken as the same key", "lectura = { ...lectura, claveSegunda: null };", "lectura = { ...lectura, claveSegunda: lectura.claveRastreo };"],
      ["the second reading is forced onto the cloud model", "const m = primera.respaldo === undefined ? claves.principal : claves.respaldoNube;", "const m = claves.respaldoNube ?? claves.principal;"],
      ["the second reading asks the main question instead of the key only", "generar(m, [INSTRUCCION_CLAVE, imagen])", "generar(m, [INSTRUCCION_LECTURA, imagen])"],
      ["the key-only model gets a fixed cloud mode instead of the reader's mode", "mode: MODO_SDK[modo],\n    inCloudParams: {\n      model: modeloNube,\n      generationConfig: { responseMimeType: \"application/json\", responseSchema: ESQUEMA_CLAVE },", "mode: MODO_SDK.solo_nube,\n    inCloudParams: {\n      model: modeloNube,\n      generationConfig: { responseMimeType: \"application/json\", responseSchema: ESQUEMA_CLAVE },"],
    ],
  },
  {
    archivo: "src/lector/reducir.ts",
    pruebas: ["src/lector/reducir.test.ts"],
    mutantes: [
      ["a shrunk result that is still over the limit is accepted", "salida.length > 0 && salida.length <= MAX_BYTES_IMAGEN", "salida.length > 0"],
      ["photos over the limit are no longer shrunk (returned as they came)", "if (bytes.length <= MAX_BYTES_IMAGEN) return", "if (bytes.length <= Infinity) return"],
      ["the absolute size ceiling is gone", 'if (bytes.length > MAX_BYTES_ORIGINAL) throw new ErrorLector("imagen_invalida");', ""],
      ["the picture is enlarged to the target side instead of only shrunk", "const factor = Math.min(1, lado / Math.max(ancho, alto));", "const factor = lado / Math.max(ancho, alto);"],
    ],
  },
];

const originales = new Map(grupos.map((g) => [g.archivo, readFileSync(join(raiz, g.archivo), "utf8")]));
const restaurar = () => { for (const g of grupos) writeFileSync(join(raiz, g.archivo), originales.get(g.archivo)); };
process.on("SIGINT", () => { restaurar(); process.exit(130); });

function correrPruebas(pruebas) {
  const r = spawnSync("npx", ["vitest", "run", ...pruebas], { cwd: raiz, encoding: "utf8" });
  return r.status ?? 1;
}

let total = 0;
let fallos = 0;
try {
  for (const g of grupos) {
    const original = originales.get(g.archivo);
    const base = correrPruebas(g.pruebas);
    console.log(`baseline (${g.archivo} unmodified): exit ${base} ${base === 0 ? "OK" : "FAIL"}`);
    if (base !== 0) fallos++;
    for (const [nombre, viejo, nuevo] of g.mutantes) {
      total++;
      const ocurrencias = original.split(viejo).length - 1;
      if (ocurrencias !== 1) {
        console.log(`MUTANT NOT APPLICABLE (${ocurrencias} matches): ${nombre}`);
        fallos++;
        continue;
      }
      writeFileSync(join(raiz, g.archivo), original.replace(viejo, nuevo));
      const muerto = correrPruebas(g.pruebas) !== 0;
      writeFileSync(join(raiz, g.archivo), original);
      console.log(`${muerto ? "killed  " : "SURVIVED"} · [${g.archivo}] ${nombre}`);
      if (!muerto) fallos++;
    }
  }
} finally {
  restaurar();
}
const intactos = grupos.every((g) => readFileSync(join(raiz, g.archivo), "utf8") === originales.get(g.archivo));
console.log(`files restored byte-for-byte: ${intactos ? "yes" : "NO"}`);
console.log(`mutants: ${total}, failures: ${fallos}`);
process.exit(fallos === 0 && intactos ? 0 : 1);
