// "Draft the message to the client" step. Text only; no receipt data is sent in this prompt.
// Automatic mode asks the cloud first (PREFER_IN_CLOUD) because this text has no receipt data and Spanish
// quality is better there; the private switch keeps it on the device (ONLY_ON_DEVICE); "only cloud" forces the cloud.
import { getGenerativeModel, InferenceMode, type AI, type GenerativeModel } from "firebase/ai";
import { frasesProhibidasEn } from "../copy/prohibidas";
import { caminoDe, MODELO_NUBE_PREDETERMINADO, type Camino, type ModeloIA, type ModoIA } from "../lector/lector-hibrido";
import { formatoMonto, type Cobro } from "../reglas/libro";

export type TipoMensaje = "confirmacion_pago" | "recordatorio_cobro";

const MODO_MENSAJE: Record<ModoIA, InferenceMode> = {
  local_o_nube: InferenceMode.PREFER_IN_CLOUD,
  solo_local: InferenceMode.ONLY_ON_DEVICE,
  solo_nube: InferenceMode.ONLY_IN_CLOUD,
};

export function crearModeloMensaje(ai: AI, modo: ModoIA, modeloNube: string = MODELO_NUBE_PREDETERMINADO): GenerativeModel {
  return getGenerativeModel(ai, {
    mode: MODO_MENSAJE[modo],
    inCloudParams: { model: modeloNube },
    // The text is Spanish: tell the on-device model so (the SDK default is English text in/out).
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: "text", languages: ["es"] }],
        expectedOutputs: [{ type: "text", languages: ["es"] }],
      },
    },
  });
}

export function plantillaMensaje(tipo: TipoMensaje, cobro: Cobro): string {
  const monto = formatoMonto(cobro.monto);
  if (tipo === "confirmacion_pago") {
    return `Hola ${cobro.cliente}, recibimos tu pago de ${monto} por «${cobro.concepto}». Gracias.`;
  }
  return `Hola ${cobro.cliente}, te recordamos el pago de ${monto} por «${cobro.concepto}», con vencimiento el ${cobro.vencimiento}. Si ya lo hiciste, envíanos tu comprobante. Gracias.`;
}

export function instruccionMensaje(tipo: TipoMensaje, cobro: Cobro): string {
  const objetivo =
    tipo === "confirmacion_pago"
      ? "confirm that the payment was received and thank the client"
      : "politely remind the client about the pending payment and ask them to send the receipt if they already paid";
  return (
    "Write a short WhatsApp message in Mexican Spanish, warm and respectful, at most 3 sentences, no emojis, to " +
    objetivo +
    ". Use ONLY these facts and do not add any other data: " +
    `client name: ${cobro.cliente}; concept: ${cobro.concepto}; amount: ${formatoMonto(cobro.monto)}; due date: ${cobro.vencimiento}. ` +
    "Return only the message text."
  );
}

export interface Borrador {
  texto: string;
  /** `plantilla` = the fixed template, used when the model did not answer or answered something unusable. */
  origen: "modelo" | "plantilla";
  camino: Camino;
  /** Why the template was used instead of the model (the UI turns it into text). */
  aviso?: { tipo: "inutilizable" } | { tipo: "fallo"; detalle: string };
}

/** Model text is accepted only if it is non-empty, short, and free of the claims in copy/prohibidas.ts. */
export function textoUtilizable(texto: string): boolean {
  const limpio = texto.trim();
  return limpio.length > 0 && limpio.length <= 600 && frasesProhibidasEn(limpio).length === 0;
}

export async function redactarMensaje(modelo: ModeloIA, tipo: TipoMensaje, cobro: Cobro): Promise<Borrador> {
  try {
    const resultado = await modelo.generateContent(instruccionMensaje(tipo, cobro));
    const texto = resultado.response.text().trim();
    const camino = caminoDe(resultado.response.inferenceSource);
    if (textoUtilizable(texto)) return { texto, origen: "modelo", camino };
    return { texto: plantillaMensaje(tipo, cobro), origen: "plantilla", camino: "no_reportado", aviso: { tipo: "inutilizable" } };
  } catch (error: unknown) {
    const detalle = error instanceof Error ? error.message : "unknown error";
    return { texto: plantillaMensaje(tipo, cobro), origen: "plantilla", camino: "no_reportado", aviso: { tipo: "fallo", detalle } };
  }
}
