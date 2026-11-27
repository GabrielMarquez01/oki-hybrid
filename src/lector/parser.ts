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

function fechaReal(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [a, m, d] = texto.split("-").map(Number) as [number, number, number];
  const fecha = new Date(Date.UTC(a, m - 1, d));
  return fecha.getUTCFullYear() === a && fecha.getUTCMonth() === m - 1 && fecha.getUTCDate() === d;
}

const textoONulo = (valor: string): string | null => {
  const limpio = valor.trim();
  return limpio === "" ? null : limpio;
};

/**
 * Expected shape (same keys as the response schema sent to the model):
 * { monto: number >= 0, fecha: string, banco: string, clave_rastreo: string, confianza: number in 0..1 }
 * The model is told to use 0 / "" for what it cannot read; those become `null` here. A date that is not a real
 * YYYY-MM-DD date also becomes `null` (the rules then flag the reading as incomplete) instead of being guessed.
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

  if (typeof monto !== "number" || !Number.isFinite(monto) || monto < 0) throw new ErrorLector("respuesta_invalida");
  if (typeof fecha !== "string" || typeof banco !== "string" || typeof clave !== "string") throw new ErrorLector("respuesta_invalida");
  if (typeof confianza !== "number" || !Number.isFinite(confianza) || confianza < 0 || confianza > 1) throw new ErrorLector("respuesta_invalida");

  const fechaLimpia = textoONulo(fecha);
  return {
    monto: monto === 0 ? null : monto,
    fecha: fechaLimpia !== null && fechaReal(fechaLimpia) ? fechaLimpia : null,
    banco: textoONulo(banco),
    claveRastreo: textoONulo(clave),
    confianza,
  };
}

export const TIPOS_IMAGEN = ["image/jpeg", "image/png"] as const;
export type TipoImagen = (typeof TIPOS_IMAGEN)[number];
export const MAX_BYTES_IMAGEN = 8 * 1024 * 1024;

/** Only JPEG and PNG (what on-device inference supports), decided by the file's magic bytes, up to 8 MB. */
export function tipoDeImagen(bytes: Uint8Array): TipoImagen {
  if (bytes.length === 0 || bytes.length > MAX_BYTES_IMAGEN) throw new ErrorLector("imagen_invalida");
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b);
  if (png) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  throw new ErrorLector("imagen_invalida");
}

export function bytesABase64(bytes: Uint8Array): string {
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

/** Plain-Spanish explanation of a provider failure; the technical text is still shown next to it by the UI. */
export function explicarFallo(mensaje: string): string {
  if (/ONLY_ON_DEVICE|on-device model is not available/i.test(mensaje)) {
    return "El modo privado necesita la IA local y este navegador no la tiene lista. Pulsa «Preparar IA local» o cambia de modo.";
  }
  if (/app ?check|permission[_ ]denied|\b403\b|unauthenticated|\b401\b/i.test(mensaje)) {
    return "El servicio de IA rechazó la solicitud (revisa App Check y la configuración de Firebase).";
  }
  if (/\b429\b|quota|resource[_ ]exhausted|rate limit/i.test(mensaje)) {
    return "El servicio de IA no tiene cuota disponible por ahora. Intenta más tarde.";
  }
  if (/failed to fetch|network|internet_disconnected/i.test(mensaje)) {
    return "No se pudo conectar con el servicio de IA.";
  }
  return "No se pudo completar la lectura.";
}
