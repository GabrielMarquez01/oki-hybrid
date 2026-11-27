// Lab page: runs the bundled FICTITIOUS receipts through the reader in the chosen mode and compares every field with
// what the image shows. Nothing is hidden: failures are rows too, and the JSON export has the raw readings.
import "./styles.css";
import { CAMPOS, compararCampos, resumir, type Esperado, type FilaLab } from "./lector/comparar";
import type { LecturaComprobante } from "./reglas/motor";
import type { ModoIA } from "./lector/lector-hibrido";
import { crearProveedorFirebase, type Proveedor } from "./proveedor";
import { esc } from "./ui/esc";

interface ImagenLab {
  id: string;
  caso: string;
  archivo: string;
  esperado: Esperado;
}
interface FilaConLectura extends FilaLab {
  leido?: LecturaComprobante;
  esperado: Esperado;
}

const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
const raiz = document.getElementById("lab")!;
let proveedor: Proveedor | null = null;
let faltan: string[] | null = null;
let modo: ModoIA = "local_o_nube";
let filas: FilaConLectura[] = [];
let corriendo = false;
let estadoIA = "not prepared";
let ultimaCorrida: { fecha: string; modo: ModoIA } | null = null;

const resultado = crearProveedorFirebase();
if ("faltan" in resultado) faltan = resultado.faltan;
else proveedor = resultado.proveedor;

const pct = (x: number | null): string => (x === null ? "–" : `${(x * 100).toFixed(0)} %`);

function vista(): string {
  const r = resumir(filas);
  const tabla = filas
    .map((f) => {
      const celda = (c: (typeof CAMPOS)[number], esperado: string, leido: string | undefined) =>
        `<td class="${f.aciertos ? (f.aciertos[c] ? "acierto" : "fallo") : ""}">${esc(leido ?? "–")}<small>${esc(esperado)}</small></td>`;
      return `<tr><td>${esc(f.id)}<small>${esc(f.caso)}</small></td>
        ${celda("monto", String(f.esperado.monto), f.leido?.monto === null ? "∅" : f.leido?.monto?.toString())}
        ${celda("fecha", f.esperado.fecha, f.leido?.fecha ?? (f.leido ? "∅" : undefined))}
        ${celda("banco", f.esperado.banco, f.leido?.banco ?? (f.leido ? "∅" : undefined))}
        ${celda("clave", f.esperado.claveRastreo, f.leido?.claveRastreo ?? (f.leido ? "∅" : undefined))}
        <td>${f.error ? `<span class="fallo">${esc(f.error)}</span>` : `${esc(f.camino ?? "")}${f.respaldoNube ? " (backup after on-device error)" : ""}<small>${f.ms ?? ""} ms</small>`}</td></tr>`;
    })
    .join("");
  return `<main class="lab">
    <h1>OKI lab <span class="demo">FICTITIOUS RECEIPTS</span></h1>
    <p>Runs the ${filas.length || 18} bundled fictitious receipts through the reader and compares each field with what the image shows (small text under each value = expected). Publish the numbers as they come out.</p>
    ${faltan ? `<p class="aviso" role="alert">Firebase is not configured: ${esc(faltan.join(", "))} (see .env.example).</p>` : ""}
    <div class="lab-controles">
      <label>Mode <select data-accion="modo">${(["local_o_nube", "solo_local", "solo_nube"] as const)
        .map((m) => `<option value="${m}" ${m === modo ? "selected" : ""}>${{ local_o_nube: "PREFER_ON_DEVICE", solo_local: "ONLY_ON_DEVICE", solo_nube: "ONLY_IN_CLOUD" }[m]}</option>`)
        .join("")}</select></label>
      <button class="secundario" data-accion="preparar" ${faltan || corriendo ? "disabled" : ""}>Prepare on-device AI</button>
      <span class="chico" id="lab-ia">${esc(estadoIA)}</span>
      <button class="primario" data-accion="correr" ${faltan || corriendo ? "disabled" : ""}>${corriendo ? "Running…" : "Run lab"}</button>
      <button class="secundario" data-accion="descargar" ${filas.length === 0 || corriendo ? "disabled" : ""}>Download JSON</button>
    </div>
    <table class="lab-tabla"><thead><tr><th>Image</th><th>Amount</th><th>Date</th><th>Bank</th><th>Tracking key</th><th>Path / time</th></tr></thead><tbody>${tabla}</tbody></table>
    <section class="tarjeta" aria-live="polite"><h2>Summary</h2>
      <p>${r.leidas} read, ${r.conError} with errors, of ${r.imagenes}. All four fields right: ${r.imagenesTodoCorrecto}.</p>
      <p>Per-field accuracy over the images that were read: amount ${pct(r.exactitudPorCampo.monto)}, date ${pct(r.exactitudPorCampo.fecha)}, bank ${pct(r.exactitudPorCampo.banco)}, tracking key ${pct(r.exactitudPorCampo.clave)}.</p>
      <p>Paths: ${r.porCamino.local} on-device, ${r.porCamino.nube} cloud, ${r.porCamino.no_reportado} not reported. Median time: ${r.medianaMs === null ? "–" : r.medianaMs + " ms"}.</p>
    </section>
  </main>`;
}

function render(): void {
  raiz.innerHTML = vista();
}

async function correr(): Promise<void> {
  if (!proveedor || corriendo) return;
  corriendo = true;
  filas = [];
  ultimaCorrida = { fecha: new Date().toISOString(), modo };
  render();
  const lector = proveedor.lector(modo);
  const manifiesto = (await (await fetch(`${base}ejemplos/lab/manifiesto.json`)).json()) as { imagenes: ImagenLab[] };
  for (const img of manifiesto.imagenes) {
    const fila: FilaConLectura = { id: img.id, caso: img.caso, esperado: img.esperado };
    try {
      const bytes = new Uint8Array(await (await fetch(`${base}ejemplos/lab/${img.archivo}`)).arrayBuffer());
      const r = await lector.leer(bytes);
      Object.assign(fila, { camino: r.camino, ms: r.ms, respaldoNube: r.respaldoNube !== undefined, leido: r.lectura, aciertos: compararCampos(img.esperado, r.lectura) });
    } catch (error: unknown) {
      fila.error = error instanceof Error ? error.message : "unknown error";
    }
    filas.push(fila);
    render();
  }
  corriendo = false;
  render();
}

raiz.addEventListener("change", (e) => {
  const el = e.target as HTMLSelectElement;
  if (el.dataset["accion"] === "modo") {
    modo = el.value as ModoIA;
    render();
  }
});
raiz.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-accion]");
  if (!el || el.hasAttribute("disabled")) return;
  const accion = el.dataset["accion"];
  if (accion === "correr") void correr();
  if (accion === "preparar" && proveedor) {
    estadoIA = "preparing…";
    render();
    void proveedor
      .lector(modo)
      .preparar((f) => {
        estadoIA = `preparing… ${Math.round(f * 100)} %`;
        const nodo = document.getElementById("lab-ia");
        if (nodo) nodo.textContent = estadoIA;
      })
      .then(() => (estadoIA = "ready (if this device supports it)"))
      .catch((err: unknown) => (estadoIA = `could not prepare: ${err instanceof Error ? err.message : "error"}`))
      .finally(render);
  }
  if (accion === "descargar") {
    const datos = { corrida: { ...ultimaCorrida, userAgent: navigator.userAgent }, resumen: resumir(filas), filas };
    const enlace = document.createElement("a");
    enlace.href = URL.createObjectURL(new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" }));
    enlace.download = `oki-lab-${ultimaCorrida?.modo ?? "modo"}-${Date.now()}.json`;
    enlace.click();
    URL.revokeObjectURL(enlace.href);
  }
});

render();
