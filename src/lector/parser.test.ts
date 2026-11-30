import { describe, expect, it } from "vitest";
import { bytesABase64, ErrorLector, fechaDeTexto, interpretarClave, interpretarRespuesta, MAX_BYTES_IMAGEN, montoDeTexto, quitarValla, tipoDeImagen, tipoPorFirma } from "./parser";

const buena = { monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", clave_rastreo: "DEMO2026111600000", confianza: 0.93 };
const rechaza = (texto: string) => expect(() => interpretarRespuesta(texto)).toThrowError(expect.objectContaining({ codigo: "respuesta_invalida" }));

describe("interpretarRespuesta (simulated model answers)", () => {
  it("maps a valid answer to the reading", () => {
    expect(interpretarRespuesta(JSON.stringify(buena))).toEqual({
      monto: 1307.47,
      fecha: "2026-11-16",
      banco: "Banco Ejemplo",
      claveRastreo: "DEMO2026111600000",
      confianza: 0.93,
    });
  });
  it("accepts an answer wrapped in one ```json fence", () => {
    expect(interpretarRespuesta("```json\n" + JSON.stringify(buena) + "\n```").monto).toBe(1307.47);
  });
  it("turns what the model could not read (0 and empty strings) into null, never into a guess", () => {
    const r = interpretarRespuesta(JSON.stringify({ monto: 0, fecha: "", banco: "  ", clave_rastreo: "", confianza: 0.2 }));
    expect(r).toEqual({ monto: null, fecha: null, banco: null, claveRastreo: null, confianza: 0.2 });
  });
  it("turns a date that does not exist or is in an unsupported shape into null", () => {
    for (const fecha of ["2026-13-45", "2026-02-30", "mañana", "2026-11-16T10:00:00Z", "11/27/2026", "16/11/26", "16 nov 2026", "31/02/2026"]) {
      expect(interpretarRespuesta(JSON.stringify({ ...buena, fecha })).fecha, fecha).toBeNull();
    }
  });
  it("normalises the amount and date exactly as the on-device model returned them in the real run", () => {
    const r = interpretarRespuesta(JSON.stringify({ monto: "$1,250.00 MXN", fecha: "27/11/2026", banco: "Banco Ejemplo", clave_rastreo: "DEMO2026112700123", confianza: 0.9 }));
    expect(r.monto).toBe(1250);
    expect(r.fecha).toBe("2026-11-27");
  });
  it("trims text fields", () => {
    const r = interpretarRespuesta(JSON.stringify({ ...buena, banco: "  Banco Ejemplo ", clave_rastreo: " X1 " }));
    expect([r.banco, r.claveRastreo]).toEqual(["Banco Ejemplo", "X1"]);
  });
  it("ignores extra keys", () => {
    expect(interpretarRespuesta(JSON.stringify({ ...buena, extra: 1 })).monto).toBe(1307.47);
  });
  it("rejects what is not valid JSON, not an object, or wrongly typed", () => {
    rechaza("no es json");
    rechaza("");
    rechaza("[]");
    rechaza("null");
    rechaza('"texto"');
    rechaza(JSON.stringify({ ...buena, monto: -5 }));
    rechaza(JSON.stringify({ ...buena, monto: null }));
    rechaza(JSON.stringify({ ...buena, monto: true }));
    rechaza(JSON.stringify({ ...buena, fecha: 20261116 }));
    rechaza(JSON.stringify({ ...buena, banco: null }));
    rechaza(JSON.stringify({ ...buena, clave_rastreo: 123 }));
    rechaza(JSON.stringify({ ...buena, confianza: 1.2 }));
    rechaza(JSON.stringify({ ...buena, confianza: -0.1 }));
    rechaza(JSON.stringify({ ...buena, confianza: "alta" }));
  });
  it("rejects a missing key", () => {
    const { confianza: _omitida, ...sinConfianza } = buena;
    rechaza(JSON.stringify(sinConfianza));
    const { clave_rastreo: _omitida2, ...sinClave } = buena;
    rechaza(JSON.stringify(sinClave));
  });
  it("rejects JSON hidden among other text", () => {
    rechaza("Aquí está: " + JSON.stringify(buena));
    rechaza(JSON.stringify(buena) + " listo");
  });
});

describe("quitarValla (ported from the original reader)", () => {
  it("removes one fence only", () => {
    expect(quitarValla("```json\n{\"a\":1}\n```")).toBe('{"a":1}');
    expect(quitarValla("```\n{\"a\":1}\n```")).toBe('{"a":1}');
    expect(quitarValla('```json{"a":1}```')).toBe('{"a":1}');
  });
  it("leaves everything else untouched", () => {
    for (const t of ["```jsonBASURA\n{}\n```", "```JSON\n{}\n```", "texto ```json\n{}\n```", "```json\n{}\n``` despues", "```json\n{}\n```\n```json\n{}\n```", "```json\n{}"]) {
      expect(quitarValla(t)).toBe(t.trim());
    }
  });
});

describe("tipoDeImagen (JPEG/PNG only, decided by magic bytes)", () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
  const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16]);
  it("accepts PNG and JPEG", () => {
    expect(tipoDeImagen(png)).toBe("image/png");
    expect(tipoDeImagen(jpeg)).toBe("image/jpeg");
  });
  it("rejects GIF, WebP, PDF, text, empty and oversized files", () => {
    const rechazar = (b: Uint8Array) => expect(() => tipoDeImagen(b)).toThrowError(expect.objectContaining({ codigo: "imagen_invalida" }));
    rechazar(new Uint8Array([71, 73, 70, 56, 57, 97]));
    rechazar(new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]));
    rechazar(new Uint8Array([37, 80, 68, 70, 45]));
    rechazar(new TextEncoder().encode("hola"));
    rechazar(new Uint8Array(0));
    const grande = new Uint8Array(MAX_BYTES_IMAGEN + 1);
    grande.set(png);
    rechazar(grande);
  });
  it("is an ErrorLector", () => {
    expect(() => tipoDeImagen(new Uint8Array([1, 2, 3]))).toThrow(ErrorLector);
  });
});

describe("bytesABase64", () => {
  it("round-trips, including buffers larger than the chunk size", () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 7) % 256);
    expect(new Uint8Array(Buffer.from(bytesABase64(bytes), "base64"))).toEqual(bytes);
  });
});

import { clasificarFallo } from "./parser";
describe("clasificarFallo", () => {
  it("classifies the common provider failures", () => {
    expect(clasificarFallo("Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.")).toBe("modo_privado");
    expect(clasificarFallo("AI: Firebase App Check token is invalid. (AI/fetch-error)")).toBe("app_check");
    expect(clasificarFallo("[403] The caller does not have permission")).toBe("app_check");
    expect(clasificarFallo("[429] Resource has been exhausted (quota)")).toBe("cuota");
    expect(clasificarFallo("Failed to fetch")).toBe("red");
    expect(clasificarFallo("algo raro")).toBe("otro");
  });
});

describe("montoDeTexto (amount as printed)", () => {
  it("reads Mexican-format amounts", () => {
    expect(montoDeTexto("$1,250.00 MXN")).toBe(1250);
    expect(montoDeTexto("$ 1 307.47")).toBe(1307.47);
    expect(montoDeTexto("1307.47")).toBe(1307.47);
    expect(montoDeTexto("1,307,450.5 MN")).toBe(1307450.5);
    expect(montoDeTexto("450 pesos")).toBe(450);
    expect(montoDeTexto("$0.99")).toBe(0.99);
  });
  it("does not guess: a comma as decimal mark, thousands in odd places, text, zero and empty are not read", () => {
    for (const t of ["1,25", "1.250,00", "12,34,567", "mil pesos", "N/A", "", "0", "0.00", "-5", "1250.123", "$$"]) {
      expect(montoDeTexto(t), t).toBeNull();
    }
  });
});

describe("fechaDeTexto (date as printed)", () => {
  it("reads ISO and day-first dates", () => {
    expect(fechaDeTexto("2026-11-27")).toBe("2026-11-27");
    expect(fechaDeTexto("27/11/2026")).toBe("2026-11-27");
    expect(fechaDeTexto("5-1-2026")).toBe("2026-01-05"); // day first, the Mexican convention
    expect(fechaDeTexto(" 05/11/2026 ")).toBe("2026-11-05");
  });
  it("rejects what does not exist or is ambiguous in shape", () => {
    for (const t of ["", "11/27/2026", "2026/11/27", "27.11.2026", "27/11/26", "00/00/0000", "2026-00-10"]) {
      expect(fechaDeTexto(t), t).toBeNull();
    }
  });
});

describe("interpretarClave (the key-only second reading)", () => {
  it("reads the key, trimmed", () => {
    expect(interpretarClave(JSON.stringify({ clave_rastreo: " DEMO2026111600000 " }))).toBe("DEMO2026111600000");
    expect(interpretarClave("```json\n" + JSON.stringify({ clave_rastreo: "X1" }) + "\n```")).toBe("X1");
  });
  it("an empty or blank key is not read (null), never a guess", () => {
    expect(interpretarClave(JSON.stringify({ clave_rastreo: "" }))).toBeNull();
    expect(interpretarClave(JSON.stringify({ clave_rastreo: "   " }))).toBeNull();
  });
  it("ignores extra keys but rejects anything outside the shape", () => {
    expect(interpretarClave(JSON.stringify({ clave_rastreo: "X1", monto: 5 }))).toBe("X1");
    for (const malo of ["no es json", "", "[]", "null", '"texto"', "{}", JSON.stringify({ clave_rastreo: 123 }), JSON.stringify({ clave_rastreo: null }), JSON.stringify({ clave: "X" })]) {
      expect(() => interpretarClave(malo), malo).toThrowError(expect.objectContaining({ codigo: "respuesta_invalida" }));
    }
  });
});

describe("tipoPorFirma (type by magic bytes, no size limit)", () => {
  it("recognises PNG and JPEG whatever the size, and rejects anything else", () => {
    const png = new Uint8Array(MAX_BYTES_IMAGEN + 10);
    png.set([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(tipoPorFirma(png)).toBe("image/png");
    expect(tipoPorFirma(new Uint8Array([255, 216, 255, 224]))).toBe("image/jpeg");
    expect(() => tipoPorFirma(new Uint8Array([71, 73, 70, 56]))).toThrowError(expect.objectContaining({ codigo: "imagen_invalida" }));
    expect(() => tipoPorFirma(new Uint8Array(0))).toThrow(ErrorLector);
  });
});
