// Shrinks a photo that is too big BEFORE it is read, so a phone photo of 10 or 20 MB does not have to be rejected.
// Pure logic with the browser part injected (`Decodificador`): the canvas implementation is in reducir-navegador.ts, and
// the tests drive this file with a fake one. What it decides: leave small photos alone, shrink the long side step by step
// (and lower the JPEG quality a little) until the result fits the reader's limit, and reject only if nothing fits.
import { ErrorLector, MAX_BYTES_IMAGEN, tipoPorFirma, type TipoImagen } from "./parser";

/** An absolute ceiling on what is even attempted: decoding something far bigger can exhaust the tab's memory. */
export const MAX_BYTES_ORIGINAL = 40 * 1024 * 1024;

/** Long side (pixels) and JPEG quality per attempt, from the gentlest to the harshest. The first attempt that fits wins. */
export const ESCALERA: readonly { lado: number; calidad: number }[] = [
  { lado: 2048, calidad: 0.9 },
  { lado: 1600, calidad: 0.85 },
  { lado: 1280, calidad: 0.8 },
];

/** A decoded image that can be exported at a given size (a canvas in the browser, a fake in the tests). */
export interface Lienzo {
  ancho: number;
  alto: number;
  /** JPEG bytes of the image drawn at `ancho` x `alto` (on a white background) with the given quality (0..1). */
  exportar(ancho: number, alto: number, calidad: number): Promise<Uint8Array>;
  liberar(): void;
}
export type Decodificador = (bytes: Uint8Array, tipo: TipoImagen) => Promise<Lienzo>;

export interface ResultadoReduccion {
  bytes: Uint8Array;
  /** False when the photo was small enough and is returned untouched. */
  reducida: boolean;
  antes: number;
  despues: number;
}

/** Size after scaling so the long side is at most `lado`; never enlarges, keeps the aspect ratio, at least 1 px per side. */
export function tamanoEscalado(ancho: number, alto: number, lado: number): { ancho: number; alto: number } {
  const factor = Math.min(1, lado / Math.max(ancho, alto));
  return { ancho: Math.max(1, Math.round(ancho * factor)), alto: Math.max(1, Math.round(alto * factor)) };
}

/**
 * Returns the bytes to send to the reader. Up to 8 MB they are returned as they came. Above that the photo is decoded,
 * shrunk (`ESCALERA`) and re-encoded as JPEG, and the first result that fits 8 MB is used. Rejected with
 * `imagen_invalida` only when: the file is not a JPEG/PNG, it is above `MAX_BYTES_ORIGINAL`, it cannot be decoded, or
 * even the harshest step does not fit.
 */
export async function reducirImagen(bytes: Uint8Array, decodificar: Decodificador): Promise<ResultadoReduccion> {
  if (bytes.length === 0) throw new ErrorLector("imagen_invalida");
  const tipo = tipoPorFirma(bytes);
  if (bytes.length <= MAX_BYTES_IMAGEN) return { bytes, reducida: false, antes: bytes.length, despues: bytes.length };
  if (bytes.length > MAX_BYTES_ORIGINAL) throw new ErrorLector("imagen_invalida");

  let lienzo: Lienzo;
  try {
    lienzo = await decodificar(bytes, tipo);
  } catch {
    throw new ErrorLector("imagen_invalida");
  }
  try {
    for (const { lado, calidad } of ESCALERA) {
      const { ancho, alto } = tamanoEscalado(lienzo.ancho, lienzo.alto, lado);
      let salida: Uint8Array;
      try {
        salida = await lienzo.exportar(ancho, alto, calidad);
      } catch {
        throw new ErrorLector("imagen_invalida");
      }
      if (salida.length > 0 && salida.length <= MAX_BYTES_IMAGEN) return { bytes: salida, reducida: true, antes: bytes.length, despues: salida.length };
    }
    throw new ErrorLector("imagen_invalida");
  } finally {
    lienzo.liberar();
  }
}
