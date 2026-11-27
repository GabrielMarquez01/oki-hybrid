import type { Borrador, TipoMensaje } from "../ia/mensaje";
import type { ModoIA, ResultadoLectura } from "../lector/lector-hibrido";
import type { Cobro } from "../reglas/libro";
import type { Evaluacion } from "../reglas/motor";

export interface Analisis {
  cobroId: string;
  nombreArchivo: string;
  vistaPrevia: string;
  fase: "leyendo" | "listo" | "error";
  resultado?: ResultadoLectura;
  evaluacion?: Evaluacion;
  error?: string;
  aprobado: boolean;
}

export interface EstadoMensaje {
  cobroId: string;
  tipo: TipoMensaje;
  fase: "redactando" | "listo";
  borrador?: Borrador;
}

export type EstadoIALocal =
  | { fase: "sin_preparar" }
  | { fase: "preparando"; progreso: number | null }
  | { fase: "lista" }
  | { fase: "error"; mensaje: string };

export interface Estado {
  cobros: Cobro[];
  clavesUsadas: string[];
  seleccionado: string | null;
  modo: ModoIA;
  /** Set when Firebase could not be initialised (missing config): reading is disabled and this is shown. */
  errorConfig: string | null;
  appCheck: "depuracion" | "recaptcha" | "sin_configurar" | "simulado";
  iaLocal: EstadoIALocal;
  analisis: Analisis | null;
  mensaje: EstadoMensaje | null;
  copiado: boolean;
}
