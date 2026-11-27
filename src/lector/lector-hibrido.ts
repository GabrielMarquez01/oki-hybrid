// Hybrid receipt reader on Firebase AI Logic. API names taken from the official docs
// (https://firebase.google.com/docs/ai-logic/hybrid/web/get-started, .../configuration-options,
// .../generate-structured-output, read 2026-11-27) and checked against @firebase/ai 3.1.0 (firebase 13.4.0) types.
import {
  AIError,
  getGenerativeModel,
  InferenceMode,
  InferenceSource,
  Schema,
  type AI,
  type GenerativeModel,
} from "firebase/ai";
import { bytesABase64, ErrorLector, interpretarRespuesta, tipoDeImagen } from "./parser";
import type { LecturaComprobante } from "../reglas/motor";

/** The three ways the UI can run inference. `solo_local` is the "private" switch. */
export type ModoIA = "local_o_nube" | "solo_local" | "solo_nube";

export const MODO_SDK: Record<ModoIA, InferenceMode> = {
  local_o_nube: InferenceMode.PREFER_ON_DEVICE,
  solo_local: InferenceMode.ONLY_ON_DEVICE,
  solo_nube: InferenceMode.ONLY_IN_CLOUD,
};

/** Documented default cloud model of SDK >= 13.0.0; override with VITE_CLOUD_MODEL. */
export const MODELO_NUBE_PREDETERMINADO = "gemini-3.5-flash-lite";

export type Camino = "local" | "nube" | "no_reportado";

/** Minimal surface of GenerativeModel we use; the real class satisfies it, tests pass a fake. */
export type ModeloIA = Pick<GenerativeModel, "generateContent" | "initializeDeviceModel">;

// Shape measured on the real device (prueba-a, Chrome 158, 2026-11-27): all-string fields were accepted as the on-device
// response constraint and read correctly. So amount and date are asked "as printed" and normalised by the parser;
// `confianza` is the only number. No min/max/ordering keywords: the parser validates the range, and keywords the
// on-device decoder may not support are not worth the risk.
export const ESQUEMA_LECTURA = Schema.object({
  properties: {
    monto: Schema.string({ description: "Amount paid, exactly as printed, for example $1,250.00 MXN. Empty string if not readable" }),
    fecha: Schema.string({ description: "Receipt date, exactly as printed. Empty string if not readable" }),
    banco: Schema.string({ description: "Sending bank name. Empty string if not visible" }),
    clave_rastreo: Schema.string({ description: "Tracking key (clave de rastreo) exactly as printed. Empty string if not visible" }),
    confianza: Schema.number({ description: "Confidence from 0 to 1 that every field is correct" }),
  },
});

export const INSTRUCCION_LECTURA =
  "You are reading a photo or screenshot of a Mexican bank transfer receipt (SPEI) from a small-business demo. " +
  "Return ONLY a JSON object with these keys: " +
  "monto (the amount paid, exactly as printed, for example $1,250.00 MXN; empty string if you cannot read it), " +
  "fecha (the receipt date, exactly as printed; empty string if you cannot read it), " +
  "banco (name of the sending bank, empty string if not visible), " +
  "clave_rastreo (the tracking key, called 'clave de rastreo', exactly as printed, empty string if not visible), " +
  "confianza (your confidence from 0 to 1 that every field above is correct). " +
  "Never guess: if a field is not clearly visible, leave it empty and lower confianza.";

export function crearModeloLector(ai: AI, modo: ModoIA, modeloNube: string = MODELO_NUBE_PREDETERMINADO): GenerativeModel {
  return getGenerativeModel(ai, {
    mode: MODO_SDK[modo],
    // Cloud-hosted model: JSON mime type + response schema.
    inCloudParams: {
      model: modeloNube,
      generationConfig: { responseMimeType: "application/json", responseSchema: ESQUEMA_LECTURA },
    },
    // On-device model: the same Schema object as the response constraint, as in the docs (measured working on Chrome 158).
    onDeviceParams: { promptOptions: { responseConstraint: ESQUEMA_LECTURA } },
  });
}

export function caminoDe(fuente: string | undefined): Camino {
  if (fuente === InferenceSource.ON_DEVICE) return "local";
  if (fuente === InferenceSource.IN_CLOUD) return "nube";
  return "no_reportado";
}

export interface ResultadoLectura {
  lectura: LecturaComprobante;
  camino: Camino;
  ms: number;
  textoCrudo: string;
  /** Set when the on-device attempt threw and the cloud model answered instead (the message of the on-device error). */
  respaldoNube?: string;
}

export interface LectorHibrido {
  modo: ModoIA;
  /** Must be called from a user gesture (Chrome requirement). Resolves when the local model is ready, if any. */
  preparar(onProgreso?: (fraccion: number) => void): Promise<void>;
  leer(bytes: Uint8Array): Promise<ResultadoLectura>;
}

/**
 * `respaldoNube` (a cloud-only model) is used ONLY in "on-device if possible" mode, and only when the first attempt
 * failed with an error that did not come from Firebase AI Logic itself: those come from Chrome's on-device model
 * (the SDK does not fall back to the cloud when an on-device call throws). A failure that is an `AIError`
 * (cloud, App Check, network, private mode) is never retried, so nothing is sent twice.
 */
export function crearLector(
  modelo: ModeloIA,
  modo: ModoIA,
  ahora: () => number = () => performance.now(),
  respaldoNube?: ModeloIA,
): LectorHibrido {
  const generar = async (m: ModeloIA, partes: Parameters<ModeloIA["generateContent"]>[0]) => {
    const resultado = await m.generateContent(partes);
    return { texto: resultado.response.text(), fuente: resultado.response.inferenceSource };
  };
  return {
    modo,
    preparar: (onProgreso) => modelo.initializeDeviceModel(onProgreso),
    async leer(bytes) {
      const mimeType = tipoDeImagen(bytes);
      const inicio = ahora();
      const partes = [INSTRUCCION_LECTURA, { type: "inlineData" as const, inlineData: { mimeType, data: bytesABase64(bytes) } }];
      let respuesta: { texto: string; fuente: string | undefined };
      let respaldo: string | undefined;
      try {
        respuesta = await generar(modelo, partes);
      } catch (error: unknown) {
        const deLaNube = error instanceof AIError;
        if (modo !== "local_o_nube" || respaldoNube === undefined || deLaNube) {
          throw new ErrorLector("proveedor_fallo", error instanceof Error ? error.message : "Error desconocido del proveedor");
        }
        respaldo = error instanceof Error ? error.message : "Error desconocido del modelo local";
        try {
          respuesta = await generar(respaldoNube, partes);
        } catch (segundo: unknown) {
          throw new ErrorLector("proveedor_fallo", segundo instanceof Error ? segundo.message : "Error desconocido del proveedor");
        }
      }
      return {
        lectura: interpretarRespuesta(respuesta.texto),
        camino: caminoDe(respuesta.fuente),
        ms: Math.round(ahora() - inicio),
        textoCrudo: respuesta.texto,
        ...(respaldo === undefined ? {} : { respaldoNube: respaldo }),
      };
    },
  };
}
