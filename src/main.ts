import "./styles.css";
import { iniciarFirebase } from "./firebase";
import { crearModeloMensaje, redactarMensaje, type TipoMensaje } from "./ia/mensaje";
import {
  crearLector,
  crearModeloLector,
  MODELO_NUBE_PREDETERMINADO,
  type Camino,
  type LectorHibrido,
  type ModeloIA,
  type ModoIA,
} from "./lector/lector-hibrido";
import { clasificarFallo, ErrorLector } from "./lector/parser";
import { cobrosDemo } from "./reglas/libro";
import { aprobarPago, evaluarComprobante } from "./reglas/motor";
import { politicaDemo } from "./reglas/politica";
import type { Estado } from "./ui/estado";
import { detectarIdioma, TEXTOS, type Idioma } from "./ui/textos";
import { vistaApp } from "./ui/vista";

interface Motor {
  lector(modo: ModoIA): LectorHibrido;
  modeloMensaje(modo: ModoIA): ModeloIA;
}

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
let motor: Motor | null = null;
let ticket = 0;

async function construirMotor(): Promise<void> {
  const parametros = new URLSearchParams(location.search);
  if (import.meta.env.DEV && parametros.has("simulado")) {
    const { lectorSimulado, mensajeSimulado } = await import("./ui/simulado");
    const camino: Camino = parametros.get("simulado") === "nube" ? "nube" : parametros.get("simulado") === "local" ? "local" : "no_reportado";
    motor = { lector: (modo) => lectorSimulado(modo, camino), modeloMensaje: () => mensajeSimulado() };
    estado.appCheck = "simulado";
    return;
  }
  const env = {
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_RECAPTCHA_SITE_KEY: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
    VITE_APPCHECK_PROVIDER: import.meta.env.VITE_APPCHECK_PROVIDER,
    // The debug token is read only in development: in a production build this branch is removed.
    VITE_APPCHECK_DEBUG_TOKEN: import.meta.env.DEV ? import.meta.env.VITE_APPCHECK_DEBUG_TOKEN : undefined,
  };
  const resultado = iniciarFirebase(env, import.meta.env.DEV);
  if ("faltan" in resultado) {
    estado.errorConfig = resultado.faltan;
    return;
  }
  estado.appCheck = resultado.appCheck;
  const modeloNube = (import.meta.env.VITE_CLOUD_MODEL ?? "").trim() || MODELO_NUBE_PREDETERMINADO;
  const lectores = new Map<ModoIA, LectorHibrido>();
  const mensajes = new Map<ModoIA, ModeloIA>();
  motor = {
    lector(modo) {
      let l = lectores.get(modo);
      if (!l) lectores.set(modo, (l = crearLector(crearModeloLector(resultado.ai, modo, modeloNube), modo)));
      return l;
    },
    modeloMensaje(modo) {
      let m = mensajes.get(modo);
      if (!m) mensajes.set(modo, (m = crearModeloMensaje(resultado.ai, modo, modeloNube)));
      return m;
    },
  };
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

async function leerArchivo(bytes: Uint8Array, nombre: string, tipoMime: string): Promise<void> {
  const cobro = cobroSeleccionado();
  if (!cobro || cobro.estado === "pagado" || estado.analisis?.fase === "leyendo") return;
  limpiarVistaPrevia();
  const mi = ++ticket;
  estado.mensaje = null;
  estado.analisis = {
    cobroId: cobro.id,
    nombreArchivo: nombre,
    vistaPrevia: URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipoMime })),
    fase: motor ? "leyendo" : "error",
    ...(motor ? {} : { error: estado.errorConfig ? TEXTOS[estado.idioma].faltaConfig(estado.errorConfig) : TEXTOS[estado.idioma].iniciando }),
    aprobado: false,
  };
  render();
  mostrarTrabajo();
  if (!motor) return;
  try {
    const resultado = await motor.lector(estado.modo).leer(bytes);
    if (mi !== ticket || !estado.analisis) return;
    const actual = estado.cobros.find((c) => c.id === cobro.id) ?? cobro;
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
  if (!cobro || !motor) return;
  estado.copiado = false;
  estado.mensaje = { cobroId, tipo, fase: "redactando" };
  render();
  const borrador = await redactarMensaje(motor.modeloMensaje(estado.modo), tipo, cobro);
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
      if (!motor || estado.iaLocal.fase === "preparando") return;
      estado.iaLocal = { fase: "preparando", progreso: null };
      render();
      try {
        await motor.lector(estado.modo).preparar((fraccion) => {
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
        const { cobro: pagado, claveUsada } = aprobarPago(cobro, a.resultado.lectura, politicaDemo, estado.clavesUsadas);
        estado.cobros = estado.cobros.map((c) => (c.id === pagado.id ? pagado : c));
        estado.clavesUsadas = [...estado.clavesUsadas, claveUsada];
        estado.analisis = { ...a, aprobado: true };
        render();
        await redactar("confirmacion_pago", pagado.id);
      } catch {
        // The rules no longer clear it (e.g. the same key was approved meanwhile): re-evaluate and show why.
        estado.analisis = { ...a, evaluacion: evaluarComprobante(a.resultado.lectura, cobro, politicaDemo, estado.clavesUsadas) };
        render();
      }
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

void construirMotor().then(render);
