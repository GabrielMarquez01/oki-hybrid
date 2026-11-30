import "./styles.css";
import { redactarMensaje, type TipoMensaje } from "./ia/mensaje";
import type { Camino, ModoIA } from "./lector/lector-hibrido";
import { crearProveedorFirebase, type Proveedor } from "./proveedor";
import { clasificarFallo, ErrorLector } from "./lector/parser";
import { reducirImagen } from "./lector/reducir";
import { decodificarEnNavegador } from "./lector/reducir-navegador";
import { cobrosDemo } from "./reglas/libro";
import { aprobarPago, evaluarComprobante } from "./reglas/motor";
import { politicaDemo } from "./reglas/politica";
import { lecturaVigente, type Estado } from "./ui/estado";
import { detectarIdioma, TEXTOS, type Idioma } from "./ui/textos";
import { vistaApp } from "./ui/vista";

const raiz = document.getElementById("app");
if (!raiz) throw new Error("Falta el elemento #app");
const contenedor: HTMLElement = raiz;

const entrada = document.createElement("input");
entrada.type = "file";
entrada.accept = "image/jpeg,image/png";
entrada.hidden = true;
document.body.append(entrada);

function guardado(): string | null {
  try {
    return localStorage.getItem("oki-idioma");
  } catch {
    return null;
  }
}

function estadoInicial(previo?: Pick<Estado, "modo" | "errorConfig" | "appCheck" | "iaLocal" | "idioma">): Estado {
  return {
    cobros: cobrosDemo(),
    clavesUsadas: [],
    seleccionado: "DEMO-001",
    modo: previo?.modo ?? "local_o_nube",
    idioma: previo?.idioma ?? detectarIdioma(location.search, guardado(), navigator.language),
    errorConfig: previo?.errorConfig ?? null,
    appCheck: previo?.appCheck ?? "sin_configurar",
    iaLocal: previo?.iaLocal ?? { fase: "sin_preparar" },
    analisis: null,
    mensaje: null,
    copiado: false,
  };
}

let estado = estadoInicial();
let proveedor: Proveedor | null = null;
let ticket = 0;

async function construirProveedor(): Promise<void> {
  const parametros = new URLSearchParams(location.search);
  if (import.meta.env.DEV && parametros.has("simulado")) {
    const { lectorSimulado, mensajeSimulado } = await import("./ui/simulado");
    const camino: Camino = parametros.get("simulado") === "nube" ? "nube" : parametros.get("simulado") === "local" ? "local" : "no_reportado";
    const lento = Number(parametros.get("lento") ?? 0) || 0;
    const doble = parametros.get("doble");
    proveedor = { lector: (modo) => lectorSimulado(modo, camino, lento, doble === "coincide" || doble === "difiere" || doble === "no_leida" ? doble : undefined), modeloMensaje: () => mensajeSimulado() };
    estado.appCheck = "simulado";
    return;
  }
  const resultado = crearProveedorFirebase();
  if ("faltan" in resultado) {
    estado.errorConfig = resultado.faltan;
    return;
  }
  estado.appCheck = resultado.appCheck;
  proveedor = resultado.proveedor;
}

function render(): void {
  document.documentElement.lang = estado.idioma;
  document.title = estado.idioma === "es" ? "OKI · Tú apruebas" : "OKI · You approve";
  contenedor.innerHTML = vistaApp(estado);
}

/** On narrow screens the work panel is below the list: bring it into view after an action. */
function mostrarTrabajo(): void {
  if (!window.matchMedia("(max-width: 919px)").matches) return;
  const reducido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById("t-trabajo")?.scrollIntoView({ block: "start", behavior: reducido ? "auto" : "smooth" });
}

function cobroSeleccionado() {
  return estado.cobros.find((c) => c.id === estado.seleccionado);
}

function limpiarVistaPrevia(): void {
  if (estado.analisis) URL.revokeObjectURL(estado.analisis.vistaPrevia);
}

let bytesEnCurso: Uint8Array | null = null;

async function leerArchivo(bytes: Uint8Array, nombre: string, tipoMime: string): Promise<void> {
  const cobro = cobroSeleccionado();
  if (!cobro || cobro.estado === "pagado" || estado.analisis?.fase === "leyendo") return;
  limpiarVistaPrevia();
  const mi = ++ticket;
  bytesEnCurso = null; // "use the cloud" has nothing to re-read until this photo is ready (it may still be shrinking)
  estado.mensaje = null;
  estado.analisis = {
    cobroId: cobro.id,
    nombreArchivo: nombre,
    vistaPrevia: URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipoMime })),
    fase: proveedor ? "leyendo" : "error",
    modo: estado.modo,
    inicio: performance.now(),
    ...(proveedor ? {} : { error: estado.errorConfig ? TEXTOS[estado.idioma].faltaConfig(estado.errorConfig) : TEXTOS[estado.idioma].iniciando }),
    aprobado: false,
  };
  render();
  mostrarTrabajo();
  if (!proveedor) return;
  // A photo over the reader's limit is shrunk here, in the browser, before anything is sent; it is rejected only if it does not fit even then.
  let aLeer = bytes;
  try {
    const r = await reducirImagen(bytes, decodificarEnNavegador);
    aLeer = r.bytes;
    if (mi === ticket && estado.analisis && r.reducida) estado.analisis = { ...estado.analisis, reducida: { antes: r.antes, despues: r.despues } };
  } catch (error: unknown) {
    if (mi !== ticket || !estado.analisis) return;
    estado.analisis = { ...estado.analisis, fase: "error", error: TEXTOS[estado.idioma].errImagen };
    if (!(error instanceof ErrorLector)) estado.analisis.detalleTecnico = error instanceof Error ? error.message : "error";
    render();
    return;
  }
  if (mi !== ticket) return;
  bytesEnCurso = aLeer;
  await procesar(aLeer, cobro.id, estado.modo, mi);
}

/** Reads `bytes` in `modo` and stores the outcome, unless a newer reading replaced this one in the meantime (`mi`). */
async function procesar(bytes: Uint8Array, cobroId: string, modo: ModoIA, mi: number): Promise<void> {
  if (!proveedor) return;
  try {
    const resultado = await proveedor.lector(modo).leer(bytes);
    if (mi !== ticket || !estado.analisis) return;
    const actual = estado.cobros.find((c) => c.id === cobroId);
    if (!actual) return;
    estado.analisis = { ...estado.analisis, fase: "listo", resultado, evaluacion: evaluarComprobante(resultado.lectura, actual, politicaDemo, estado.clavesUsadas) };
  } catch (error: unknown) {
    if (mi !== ticket || !estado.analisis) return;
    const t = TEXTOS[estado.idioma];
    let texto = t.errGenerico;
    let detalleTecnico: string | undefined;
    if (error instanceof ErrorLector && error.codigo === "imagen_invalida") texto = t.errImagen;
    else if (error instanceof ErrorLector && error.codigo === "respuesta_invalida") texto = t.errRespuesta;
    else if (error instanceof ErrorLector && error.codigo === "proveedor_fallo") {
      texto = t.fallo[clasificarFallo(error.message)];
      detalleTecnico = error.message;
    }
    estado.analisis = { ...estado.analisis, fase: "error", error: texto, ...(detalleTecnico ? { detalleTecnico } : {}) };
  }
  render();
}

async function redactar(tipo: TipoMensaje, cobroId: string): Promise<void> {
  const cobro = estado.cobros.find((c) => c.id === cobroId);
  if (!cobro || !proveedor) return;
  estado.copiado = false;
  estado.mensaje = { cobroId, tipo, fase: "redactando" };
  render();
  const borrador = await redactarMensaje(proveedor.modeloMensaje(estado.modo), tipo, cobro);
  if (estado.mensaje?.cobroId !== cobroId || estado.mensaje.tipo !== tipo) return;
  estado.mensaje = { cobroId, tipo, fase: "listo", borrador };
  render();
}

async function ejecutar(accion: string, el: HTMLElement): Promise<void> {
  switch (accion) {
    case "seleccionar": {
      const id = el.dataset["id"];
      if (!id || estado.analisis?.fase === "leyendo") return;
      limpiarVistaPrevia();
      ticket++;
      estado.seleccionado = id;
      estado.analisis = null;
      estado.mensaje = null;
      render();
      mostrarTrabajo();
      return;
    }
    case "modo": {
      estado.modo = (el as HTMLInputElement).value as ModoIA;
      render();
      return;
    }
    case "preparar": {
      if (!proveedor || estado.iaLocal.fase === "preparando") return;
      estado.iaLocal = { fase: "preparando", progreso: null };
      render();
      try {
        await proveedor.lector(estado.modo).preparar((fraccion) => {
          estado.iaLocal = { fase: "preparando", progreso: fraccion };
          const nodo = document.getElementById("ia-estado");
          if (nodo) nodo.textContent = `Preparando… ${Math.round(fraccion * 100)} %`;
        });
        estado.iaLocal = { fase: "lista" };
      } catch (error: unknown) {
        estado.iaLocal = { fase: "error", mensaje: error instanceof Error ? error.message : "error desconocido" };
      }
      render();
      return;
    }
    case "subir":
      entrada.value = "";
      entrada.click();
      return;
    case "ejemplo": {
      const id = el.dataset["ejemplo"];
      if (!id) return;
      const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
      const respuesta = await fetch(`${base}ejemplos/${id}.png`);
      await leerArchivo(new Uint8Array(await respuesta.arrayBuffer()), `${id}.png`, "image/png");
      return;
    }
    case "aprobar": {
      const a = estado.analisis;
      const cobro = cobroSeleccionado();
      if (!a?.resultado || !cobro || a.aprobado) return;
      try {
        const { cobro: pagado, claveUsada } = aprobarPago(cobro, lecturaVigente(a) ?? a.resultado.lectura, politicaDemo, estado.clavesUsadas);
        estado.cobros = estado.cobros.map((c) => (c.id === pagado.id ? pagado : c));
        estado.clavesUsadas = [...estado.clavesUsadas, claveUsada];
        estado.analisis = { ...a, aprobado: true };
        render();
        await redactar("confirmacion_pago", pagado.id);
      } catch {
        // The rules no longer clear it (e.g. the same key was approved meanwhile): re-evaluate and show why.
        estado.analisis = { ...a, evaluacion: evaluarComprobante(lecturaVigente(a) ?? a.resultado.lectura, cobro, politicaDemo, estado.clavesUsadas) };
        render();
      }
      return;
    }
    case "confirmar_clave": {
      // The two readings of the key did not match: the owner confirms or corrects it, and the rules run again on that key.
      const a = estado.analisis;
      const cobro = cobroSeleccionado();
      const campo = document.getElementById("clave-confirmada");
      const clave = campo instanceof HTMLInputElement ? campo.value.trim() : "";
      if (!a?.resultado || !cobro || a.aprobado || clave === "" || clave.length > 64) return;
      const confirmada = { ...a, claveConfirmada: clave };
      estado.analisis = { ...confirmada, evaluacion: evaluarComprobante(lecturaVigente(confirmada) ?? a.resultado.lectura, cobro, politicaDemo, estado.clavesUsadas) };
      render();
      return;
    }
    case "usar_nube": {
      const a = estado.analisis;
      if (!a || a.fase !== "leyendo" || a.modo !== "local_o_nube" || !bytesEnCurso || !proveedor) return;
      // The SDK cannot cancel an on-device call: its late answer is ignored (the ticket moves on) and the cloud reads instead.
      const mi = ++ticket;
      estado.analisis = { ...a, inicio: performance.now() };
      render();
      await procesar(bytesEnCurso, a.cobroId, "solo_nube", mi);
      return;
    }
    case "descartar":
      limpiarVistaPrevia();
      ticket++;
      estado.analisis = null;
      estado.mensaje = null;
      render();
      return;
    case "recordatorio":
      if (estado.seleccionado) await redactar("recordatorio_cobro", estado.seleccionado);
      return;
    case "copiar": {
      const texto = estado.mensaje?.borrador?.texto;
      if (!texto) return;
      try {
        await navigator.clipboard.writeText(texto);
        estado.copiado = true;
        render();
      } catch {
        /* clipboard may be blocked; the text stays on screen */
      }
      return;
    }
    case "idioma": {
      const i = el.dataset["idioma"];
      if (i !== "es" && i !== "en") return;
      estado.idioma = i as Idioma;
      document.documentElement.lang = i;
      try {
        localStorage.setItem("oki-idioma", i);
      } catch {
        /* storage may be blocked: the choice just is not remembered */
      }
      render();
      return;
    }
    case "reiniciar":
      limpiarVistaPrevia();
      ticket++;
      estado = estadoInicial(estado);
      render();
      return;
  }
}

contenedor.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-accion]");
  if (el && !(el instanceof HTMLInputElement) && !el.hasAttribute("disabled")) void ejecutar(el.dataset["accion"] ?? "", el);
});
contenedor.addEventListener("change", (e) => {
  const el = e.target as HTMLElement;
  if (el instanceof HTMLInputElement && el.dataset["accion"] === "modo") void ejecutar("modo", el);
});
entrada.addEventListener("change", () => {
  const archivo = entrada.files?.[0];
  if (archivo) void archivo.arrayBuffer().then((b) => leerArchivo(new Uint8Array(b), archivo.name, archivo.type));
});
contenedor.addEventListener("dragover", (e) => {
  if ((e.target as HTMLElement).closest("[data-zona]")) e.preventDefault();
});
contenedor.addEventListener("drop", (e) => {
  if (!(e.target as HTMLElement).closest("[data-zona]")) return;
  e.preventDefault();
  const archivo = e.dataTransfer?.files[0];
  if (archivo) void archivo.arrayBuffer().then((b) => leerArchivo(new Uint8Array(b), archivo.name, archivo.type));
});

// Elapsed-time counter for a reading in progress (updates only the counter, not the whole page).
setInterval(() => {
  const a = estado.analisis;
  const nodo = document.getElementById("tiempo");
  if (a?.fase === "leyendo" && nodo) nodo.textContent = TEXTOS[estado.idioma].tiempo(Math.floor((performance.now() - a.inicio) / 1000));
}, 250);

void construirProveedor().then(render);
