// Hybrid receipt reader on Firebase AI Logic. API names taken from the official docs
// (https://firebase.google.com/docs/ai-logic/hybrid/web/get-started, .../configuration-options,
// .../generate-structured-output, read 2026-11-27) and checked against @firebase/ai 3.1.0 (firebase 13.4.0) types.
import {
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

export const ESQUEMA_LECTURA = Schema.object({
  properties: {
    monto: Schema.number({ minimum: 0, description: "Amount paid in MXN as a plain number, 0 if not readable" }),
    fecha: Schema.string({ description: "Receipt date as YYYY-MM-DD, empty string if not readable" }),
    banco: Schema.string({ description: "Sending bank name, empty string if not visible" }),
    clave_rastreo: Schema.string({ description: "Tracking key (clave de rastreo) exactly as printed, empty string if not visible" }),
    confianza: Schema.number({ minimum: 0, maximum: 1, description: "Confidence from 0 to 1 that all fields are correct" }),
  },
  propertyOrdering: ["monto", "fecha", "banco", "clave_rastreo", "confianza"],
});

/** The same schema as plain JSON (what `toJSON()` sends to the cloud): `required` is explicit, no class instance involved. */
export const ESQUEMA_LECTURA_JSON: object = JSON.parse(JSON.stringify(ESQUEMA_LECTURA));

export const INSTRUCCION_LECTURA =
  "You are reading a photo or screenshot of a Mexican bank transfer receipt (SPEI) from a small-business demo. " +
  "Return ONLY a JSON object with these keys: " +
  "monto (amount paid in MXN, plain number, no currency symbol or thousands separators, 0 if you cannot read it), " +
  "fecha (receipt date as YYYY-MM-DD, empty string if you cannot read it), " +
  "banco (name of the sending bank, empty string if not visible), " +
  "clave_rastreo (the tracking key, called 'clave de rastreo', exactly as printed, empty string if not visible), " +
  "confianza (your confidence from 0 to 1 that every field above is correct). " +
  "Never guess: if a field is not clearly visible, leave it empty (or 0) and lower confianza.";

export function crearModeloLector(ai: AI, modo: ModoIA, modeloNube: string = MODELO_NUBE_PREDETERMINADO): GenerativeModel {
  return getGenerativeModel(ai, {
    mode: MODO_SDK[modo],
    // Cloud-hosted model: JSON mime type + response schema.
    inCloudParams: {
      model: modeloNube,
      generationConfig: { responseMimeType: "application/json", responseSchema: ESQUEMA_LECTURA },
    },
    // On-device model: the same schema as the response constraint (docs: "For on-device models, pass the schema";
    // both a Schema helper object and a plain JSON schema are documented, the plain one avoids depending on toJSON()).
    onDeviceParams: { promptOptions: { responseConstraint: ESQUEMA_LECTURA_JSON } },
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
}

export interface LectorHibrido {
  modo: ModoIA;
  /** Must be called from a user gesture (Chrome requirement). Resolves when the local model is ready, if any. */
  preparar(onProgreso?: (fraccion: number) => void): Promise<void>;
  leer(bytes: Uint8Array): Promise<ResultadoLectura>;
}

export function crearLector(modelo: ModeloIA, modo: ModoIA, ahora: () => number = () => performance.now()): LectorHibrido {
  return {
    modo,
    preparar: (onProgreso) => modelo.initializeDeviceModel(onProgreso),
    async leer(bytes) {
      const mimeType = tipoDeImagen(bytes);
      const inicio = ahora();
      let textoCrudo: string;
      let fuente: string | undefined;
      try {
        const resultado = await modelo.generateContent([
          INSTRUCCION_LECTURA,
          { type: "inlineData", inlineData: { mimeType, data: bytesABase64(bytes) } },
        ]);
        textoCrudo = resultado.response.text();
        fuente = resultado.response.inferenceSource;
      } catch (error: unknown) {
        throw new ErrorLector("proveedor_fallo", error instanceof Error ? error.message : "Error desconocido del proveedor");
      }
      return { lectura: interpretarRespuesta(textoCrudo), camino: caminoDe(fuente), ms: Math.round(ahora() - inicio), textoCrudo };
    },
  };
}
