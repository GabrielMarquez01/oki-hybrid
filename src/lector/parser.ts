// Parses and validates what the model returned for a receipt. The model's text is NEVER trusted as-is:
// anything outside the schema is rejected as `respuesta_invalida`.
// `quitarValla` is ported from the OKI "oki-lector" module (commit be090b1, comprobantes/lector-real.ts).

import type { LecturaComprobante } from "../reglas/motor";

export class ErrorLector extends Error {
  constructor(
    readonly codigo: "imagen_invalida" | "respuesta_invalida" | "proveedor_fallo" | "sin_configuracion",
    mensaje?: string,
  ) {
    super(mensaje ?? codigo);
    this.name = "ErrorLector";
  }
}

/** If the model wraps the whole answer in ONE ```json fence, remove it; anything else is returned untouched. */
export function quitarValla(texto: string): string {
  const limpio = texto.trim();
  const valla = /^```(?:json)?[ \t]*(?:\r?\n|(?=\{))([\s\S]*?)[ \t\r\n]*```$/.exec(limpio);
  const dentro = valla?.[1];
  return dentro !== undefined && !dentro.includes("```") ? dentro.trim() : limpio;
}

function fechaReal(a: number, m: number, d: number): boolean {
  const fecha = new Date(Date.UTC(a, m - 1, d));
  return fecha.getUTCFullYear() === a && fecha.getUTCMonth() === m - 1 && fecha.getUTCDate() === d;
}

const dos = (n: number): string => String(n).padStart(2, "0");

/**
 * Receipts print dates as they like and the on-device model copies them as printed (measured 2026-11-27: "27/11/2026").
 * Accepted: YYYY-MM-DD, and DAY-first D/M/YYYY or D-M-YYYY (the Mexican convention). Anything else, or a date that does
 * not exist, is "not read" (null): the rules then flag the reading as incomplete instead of guessing.
 */
export function fechaDeTexto(texto: string): string | null {
  const t = texto.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t);
  const [a, m, d] = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : dmy ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])] : [0, 0, 0];
  return a > 0 && fechaReal(a, m, d) ? `${a}-${dos(m)}-${dos(d)}` : null;
}

/**
 * Amount as printed, e.g. "$1,250.00 MXN" or "1250.5". Thousands separators are commas and the decimal mark is a point
 * (Mexican format). A comma used as decimal mark ("1,25") or any other shape is "not read" (null), never guessed.
 */
export function montoDeTexto(texto: string): number | null {
  const limpio = texto.replace(/\s+/g, "").replace(/\$/g, "").replace(/(M\.?N\.?|MXN|pesos?)/gi, "");
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(limpio)) return Number(limpio.replace(/,/g, "")) || null;
  if (/^\d+(\.\d{1,2})?$/.test(limpio)) return Number(limpio) || null;
  return null;
}

const textoONulo = (valor: string): string | null => {
  const limpio = valor.trim();
  return limpio === "" ? null : limpio;
};

/**
 * Expected shape (same keys as the response schema sent to the model):
 * { monto: string as printed (a plain number is accepted too), fecha: string, banco: string, clave_rastreo: string,
 *   confianza: number in 0..1 }
 * What the model could not read comes back empty (or 0) and becomes `null`. Amount and date text are normalised by
 * `montoDeTexto` / `fechaDeTexto`; unparseable text becomes `null`, never a guess.
 */
export function interpretarRespuesta(texto: string): LecturaComprobante {
  let crudo: unknown;
  try {
    crudo = JSON.parse(quitarValla(texto));
  } catch {
    throw new ErrorLector("respuesta_invalida");
  }
  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) throw new ErrorLector("respuesta_invalida");
  const o = crudo as Record<string, unknown>;
  const { monto, fecha, banco, clave_rastreo: clave, confianza } = o;

  let montoLeido: number | null;
  if (typeof monto === "number") {
    if (!Number.isFinite(monto) || monto < 0) throw new ErrorLector("respuesta_invalida");
    montoLeido = monto === 0 ? null : monto;
  } else if (typeof monto === "string") {
    montoLeido = montoDeTexto(monto);
  } else {
    throw new ErrorLector("respuesta_invalida");
  }
  if (typeof fecha !== "string" || typeof banco !== "string" || typeof clave !== "string") throw new ErrorLector("respuesta_invalida");
  if (typeof confianza !== "number" || !Number.isFinite(confianza) || confianza < 0 || confianza > 1) throw new ErrorLector("respuesta_invalida");

  return {
    monto: montoLeido,
    fecha: fechaDeTexto(fecha),
    banco: textoONulo(banco),
    claveRastreo: textoONulo(clave),
    confianza,
  };
}

/**
 * The second, independent reading of the tracking key (a call that asks for the key only): `{ clave_rastreo: string }`.
 * Empty string = not read = null. Anything outside that shape is `respuesta_invalida`, like the main reading.
 */
export function interpretarClave(texto: string): string | null {
  let crudo: unknown;
  try {
    crudo = JSON.parse(quitarValla(texto));
  } catch {
    throw new ErrorLector("respuesta_invalida");
  }
  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) throw new ErrorLector("respuesta_invalida");
  const clave = (crudo as Record<string, unknown>)["clave_rastreo"];
  if (typeof clave !== "string") throw new ErrorLector("respuesta_invalida");
  return textoONulo(clave);
}

export const TIPOS_IMAGEN = ["image/jpeg", "image/png"] as const;
export type TipoImagen = (typeof TIPOS_IMAGEN)[number];
/** What is sent to the model: bigger photos are shrunk in the browser first (see reducir.ts). */
export const MAX_BYTES_IMAGEN = 8 * 1024 * 1024;

/** JPEG or PNG, decided by the file's magic bytes only (no size check). */
export function tipoPorFirma(bytes: Uint8Array): TipoImagen {
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b);
  if (png) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  throw new ErrorLector("imagen_invalida");
}

/** Only JPEG and PNG (what on-device inference supports), decided by the file's magic bytes, up to 8 MB. */
export function tipoDeImagen(bytes: Uint8Array): TipoImagen {
  if (bytes.length === 0 || bytes.length > MAX_BYTES_IMAGEN) throw new ErrorLector("imagen_invalida");
  return tipoPorFirma(bytes);
}

export function bytesABase64(bytes: Uint8Array): string {
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

export type TipoFallo = "modo_privado" | "app_check" | "cuota" | "red" | "otro";

/** Classifies a provider failure message so the UI can explain it in the user's language. */
export function clasificarFallo(mensaje: string): TipoFallo {
  if (/ONLY_ON_DEVICE|on-device model is not available/i.test(mensaje)) return "modo_privado";
  if (/app ?check|permission[_ ]denied|\b403\b|unauthenticated|\b401\b/i.test(mensaje)) return "app_check";
  if (/\b429\b|quota|resource[_ ]exhausted|rate limit/i.test(mensaje)) return "cuota";
  if (/failed to fetch|network|internet_disconnected/i.test(mensaje)) return "red";
  return "otro";
}
