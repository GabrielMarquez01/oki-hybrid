import type { Borrador, TipoMensaje } from "../ia/mensaje";
import type { ModoIA, ResultadoLectura } from "../lector/lector-hibrido";
import type { Cobro } from "../reglas/libro";
import { conClaveConfirmada, type Evaluacion, type LecturaComprobante } from "../reglas/motor";
import type { Idioma } from "./textos";

export interface Analisis {
  cobroId: string;
  nombreArchivo: string;
  vistaPrevia: string;
  fase: "leyendo" | "listo" | "error";
  /** Mode this reading started in: the "use the cloud" button only exists for "on-device if possible". */
  modo: ModoIA;
  /** performance.now() when the reading started (for the elapsed-time counter). */
  inicio: number;
  resultado?: ResultadoLectura;
  /** Set when the photo was shrunk in the browser before reading (sizes in bytes). */
  reducida?: { antes: number; despues: number };
  /** The tracking key as the owner confirmed or corrected it, after the two readings did not match. */
  claveConfirmada?: string;
  evaluacion?: Evaluacion;
  error?: string;
  /** Raw provider message, shown small next to the plain-language explanation. */
  detalleTecnico?: string;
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
  idioma: Idioma;
  /** Names of the missing VITE_FIREBASE_* variables when Firebase could not be initialised: reading is disabled. */
  errorConfig: string[] | null;
  appCheck: "depuracion" | "recaptcha" | "sin_configurar" | "simulado";
  iaLocal: EstadoIALocal;
  analisis: Analisis | null;
  mensaje: EstadoMensaje | null;
  copiado: boolean;
}

/** The reading the rules see: the model's, with the key replaced by the owner's when the owner confirmed or corrected it. */
export function lecturaVigente(a: Pick<Analisis, "resultado" | "claveConfirmada">): LecturaComprobante | null {
  if (!a.resultado) return null;
  return a.claveConfirmada === undefined ? a.resultado.lectura : conClaveConfirmada(a.resultado.lectura, a.claveConfirmada);
}
