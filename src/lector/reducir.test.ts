import { describe, expect, it, vi } from "vitest";
import { ErrorLector, MAX_BYTES_IMAGEN } from "./parser";
import { ESCALERA, MAX_BYTES_ORIGINAL, reducirImagen, tamanoEscalado, type Lienzo } from "./reducir";

const MB = 1024 * 1024;
const conFirma = (bytes: number, firma: number[]): Uint8Array => {
  const a = new Uint8Array(bytes);
  a.set(firma);
  return a;
};
const png = (bytes: number) => conFirma(bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = (bytes: number) => conFirma(bytes, [255, 216, 255, 224]);

/** A fake decoded image: `pesos` gives the size in bytes each export attempt (in ESCALERA order) will have. */
function falso(ancho: number, alto: number, pesos: number[] | ((n: number) => number)) {
  const exportar = vi.fn(async (_a: number, _h: number, _q: number) => {
    const peso = typeof pesos === "function" ? pesos(exportar.mock.calls.length) : (pesos[exportar.mock.calls.length - 1] ?? 999 * MB);
    return new Uint8Array(peso);
  });
  const liberar = vi.fn();
  const lienzo: Lienzo = { ancho, alto, exportar, liberar };
  const decodificar = vi.fn(async () => lienzo);
  return { decodificar, exportar, liberar };
}

describe("tamanoEscalado", () => {
  it("brings the long side down to the limit and keeps the aspect ratio", () => {
    expect(tamanoEscalado(4000, 3000, 2048)).toEqual({ ancho: 2048, alto: 1536 });
    expect(tamanoEscalado(3000, 4000, 2048)).toEqual({ ancho: 1536, alto: 2048 });
    expect(tamanoEscalado(1080, 2400, 2048)).toEqual({ ancho: 922, alto: 2048 });
  });
  it("never enlarges and never reaches zero", () => {
    expect(tamanoEscalado(800, 600, 2048)).toEqual({ ancho: 800, alto: 600 });
    expect(tamanoEscalado(10000, 1, 2048)).toEqual({ ancho: 2048, alto: 1 });
  });
});

describe("reducirImagen: photos up to the limit are left alone", () => {
  it("returns the same bytes, without decoding, up to exactly 8 MB", async () => {
    const f = falso(100, 100, [1]);
    const original = png(MAX_BYTES_IMAGEN);
    const r = await reducirImagen(original, f.decodificar);
    expect(r).toEqual({ bytes: original, reducida: false, antes: MAX_BYTES_IMAGEN, despues: MAX_BYTES_IMAGEN });
    expect(r.bytes).toBe(original);
    expect(f.decodificar).not.toHaveBeenCalled();
  });
});

describe("reducirImagen: photos over 8 MB are shrunk, not rejected", () => {
  it("uses the gentlest step that fits and reports before and after", async () => {
    const f = falso(4000, 3000, [900_000]);
    const r = await reducirImagen(jpeg(12 * MB), f.decodificar);
    expect(r.reducida).toBe(true);
    expect([r.antes, r.despues]).toEqual([12 * MB, 900_000]);
    expect(r.bytes.length).toBe(900_000);
    expect(f.exportar).toHaveBeenCalledTimes(1);
    expect(f.exportar).toHaveBeenCalledWith(2048, 1536, ESCALERA[0]!.calidad);
    expect(f.liberar).toHaveBeenCalledTimes(1);
  });
  it("hands the decoder the real type of the file (PNG stays PNG on the way in)", async () => {
    const f = falso(3000, 3000, [500_000]);
    await reducirImagen(png(9 * MB), f.decodificar);
    expect(f.decodificar).toHaveBeenCalledWith(expect.any(Uint8Array), "image/png");
  });
  it("goes down the ladder (smaller side, lower quality) only while the result is still over 8 MB", async () => {
    const f = falso(8000, 6000, [9 * MB, 8 * MB + 1, 3 * MB]);
    const r = await reducirImagen(jpeg(30 * MB), f.decodificar);
    expect(f.exportar.mock.calls.map(([a, h, q]) => [a, h, q])).toEqual(ESCALERA.map(({ lado, calidad }) => [lado, Math.round((6000 * lado) / 8000), calidad]));
    expect(r.despues).toBe(3 * MB);
    expect(f.decodificar).toHaveBeenCalledTimes(1); // decoded once, exported up to three times
  });
  it("accepts a result of exactly 8 MB", async () => {
    const r = await reducirImagen(jpeg(20 * MB), falso(4000, 3000, [MAX_BYTES_IMAGEN]).decodificar);
    expect(r.despues).toBe(MAX_BYTES_IMAGEN);
  });
});

describe("reducirImagen: it rejects only what does not serve even after shrinking", () => {
  const rechaza = (p: Promise<unknown>) => expect(p).rejects.toSatisfy((e) => e instanceof ErrorLector && e.codigo === "imagen_invalida");

  it("when even the harshest step is still over 8 MB (all attempts tried, then released)", async () => {
    const f = falso(9000, 9000, () => 9 * MB);
    await rechaza(reducirImagen(jpeg(30 * MB), f.decodificar));
    expect(f.exportar).toHaveBeenCalledTimes(ESCALERA.length);
    expect(f.liberar).toHaveBeenCalledTimes(1);
  });
  it("when the export comes back empty", async () => {
    await rechaza(reducirImagen(jpeg(10 * MB), falso(4000, 3000, () => 0).decodificar));
  });
  it("when the browser cannot decode the image", async () => {
    await rechaza(reducirImagen(jpeg(10 * MB), vi.fn(async () => { throw new Error("The source image cannot be decoded"); })));
  });
  it("when the browser cannot encode it", async () => {
    const lienzo: Lienzo = { ancho: 10, alto: 10, exportar: async () => { throw new Error("toBlob null"); }, liberar: vi.fn() };
    await rechaza(reducirImagen(jpeg(10 * MB), async () => lienzo));
    expect(lienzo.liberar).toHaveBeenCalledTimes(1);
  });
  it("above the absolute ceiling, without even trying to decode", async () => {
    const f = falso(100, 100, [1]);
    await rechaza(reducirImagen(jpeg(MAX_BYTES_ORIGINAL + 1), f.decodificar));
    expect(f.decodificar).not.toHaveBeenCalled();
  });
  it("a file that is not a JPEG/PNG (even a small one), and an empty file", async () => {
    const f = falso(100, 100, [1]);
    await rechaza(reducirImagen(conFirma(12 * MB, [71, 73, 70, 56]), f.decodificar));
    await rechaza(reducirImagen(conFirma(100, [71, 73, 70, 56]), f.decodificar));
    await rechaza(reducirImagen(new Uint8Array(0), f.decodificar));
    expect(f.decodificar).not.toHaveBeenCalled();
  });
});
