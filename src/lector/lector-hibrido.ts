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
import { bytesABase64, ErrorLector, interpretarClave, interpretarRespuesta, tipoDeImagen } from "./parser";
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

// Second reading of the tracking key only. A model call keeps ONE response constraint for its whole life (the on-device
// one is fixed when the model object is created), so the key-only question has its own model object, built with the SAME
// inference mode as the main reading (see `crearModeloClave`).
export const ESQUEMA_CLAVE = Schema.object({
  properties: {
    clave_rastreo: Schema.string({ description: "Tracking key (clave de rastreo) exactly as printed. Empty string if not visible" }),
  },
});

export const INSTRUCCION_CLAVE =
  "You are reading a photo or screenshot of a Mexican bank transfer receipt (SPEI) from a small-business demo. " +
  "Return ONLY a JSON object with one key: " +
  "clave_rastreo (the tracking key, called 'clave de rastreo', copied character by character exactly as printed; empty string if not clearly visible). " +
  "Do not read or return anything else. Never guess: if the key is not clearly visible, leave it empty.";

/** Same inference mode and cloud model as `crearModeloLector`; the only difference is the response schema (the key alone). */
export function crearModeloClave(ai: AI, modo: ModoIA, modeloNube: string = MODELO_NUBE_PREDETERMINADO): GenerativeModel {
  return getGenerativeModel(ai, {
    mode: MODO_SDK[modo],
    inCloudParams: {
      model: modeloNube,
      generationConfig: { responseMimeType: "application/json", responseSchema: ESQUEMA_CLAVE },
    },
    onDeviceParams: { promptOptions: { responseConstraint: ESQUEMA_CLAVE } },
  });
}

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
  /** Set when the second reading of the key failed (provider error or an answer outside the schema): `lectura.claveSegunda` is then null. */
  claveSegundaError?: string;
}

/**
 * Models for the second, key-only reading, built with the same modes as the main ones. `respaldoNube` (cloud only, only in
 * "on-device if possible" mode) is used when the main reading itself had to go to the cloud backup.
 */
export interface ModelosClave {
  principal: ModeloIA;
  respaldoNube?: ModeloIA;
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
 *
 * `claves` (the key-only models) turns on the SECOND, independent reading of the tracking key: after the main reading,
 * when it found a key, the same image goes once more with a prompt that asks for the key alone, in the same inference
 * mode (private mode stays on the device: the key models carry the same mode, and nothing here forces the cloud). The
 * result goes in `lectura.claveSegunda`; the rules compare the two. If the second reading fails it is `null` and the
 * rules ask the owner to check the key: a failed second reading is never taken as "same".
 */
export function crearLector(
  modelo: ModeloIA,
  modo: ModoIA,
  ahora: () => number = () => performance.now(),
  respaldoNube?: ModeloIA,
  claves?: ModelosClave,
): LectorHibrido {
  const generar = async (m: ModeloIA, partes: Parameters<ModeloIA["generateContent"]>[0]) => {
    const resultado = await m.generateContent(partes);
    return { texto: resultado.response.text(), fuente: resultado.response.inferenceSource };
  };
  const mensajeDe = (error: unknown, vacio: string): string => (error instanceof Error ? error.message : vacio);
  /** One call on `principal`; in "on-device if possible" mode, one retry on `nube` if the failure came from the on-device model. */
  const conRespaldo = async (principal: ModeloIA, nube: ModeloIA | undefined, partes: Parameters<ModeloIA["generateContent"]>[0]) => {
    try {
      return { ...(await generar(principal, partes)), respaldo: undefined as string | undefined };
    } catch (error: unknown) {
      const deLaNube = error instanceof AIError;
      if (modo !== "local_o_nube" || nube === undefined || deLaNube) {
        throw new ErrorLector("proveedor_fallo", mensajeDe(error, "Error desconocido del proveedor"));
      }
      const respaldo = mensajeDe(error, "Error desconocido del modelo local");
      try {
        return { ...(await generar(nube, partes)), respaldo };
      } catch (segundo: unknown) {
        throw new ErrorLector("proveedor_fallo", mensajeDe(segundo, "Error desconocido del proveedor"));
      }
    }
  };
  return {
    modo,
    preparar: (onProgreso) => modelo.initializeDeviceModel(onProgreso),
    async leer(bytes) {
      const mimeType = tipoDeImagen(bytes);
      const inicio = ahora();
      const imagen = { type: "inlineData" as const, inlineData: { mimeType, data: bytesABase64(bytes) } };
      const primera = await conRespaldo(modelo, respaldoNube, [INSTRUCCION_LECTURA, imagen]);
      let lectura = interpretarRespuesta(primera.texto);
      let claveSegundaError: string | undefined;
      if (claves !== undefined && lectura.claveRastreo !== null) {
        // Same path as the main reading: its inference mode, or the cloud if that reading had to go to the cloud because the
        // on-device model threw. The second reading never adds a cloud retry of its own: if it fails, the key is "to check".
        const m = primera.respaldo === undefined ? claves.principal : claves.respaldoNube;
        try {
          if (m === undefined) throw new ErrorLector("proveedor_fallo", "No hay modelo para la segunda lectura de la clave");
          const segunda = await generar(m, [INSTRUCCION_CLAVE, imagen]);
          lectura = { ...lectura, claveSegunda: interpretarClave(segunda.texto) };
        } catch (error: unknown) {
          claveSegundaError = mensajeDe(error, "Error desconocido en la segunda lectura de la clave");
          lectura = { ...lectura, claveSegunda: null };
        }
      }
      return {
        lectura,
        camino: caminoDe(primera.fuente),
        ms: Math.round(ahora() - inicio),
        textoCrudo: primera.texto,
        ...(primera.respaldo === undefined ? {} : { respaldoNube: primera.respaldo }),
        ...(claveSegundaError === undefined ? {} : { claveSegundaError }),
      };
    },
  };
}
