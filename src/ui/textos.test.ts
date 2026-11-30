import { describe, expect, it } from "vitest";
import { frasesProhibidasEn } from "../copy/prohibidas";
import type { Detalle } from "../reglas/motor";
import { detectarIdioma, TEXTOS } from "./textos";

type Forma = string | Forma[] | { [clave: string]: Forma };
/** Shape of an object: same keys at every depth; functions and strings are leaves. */
const forma = (v: unknown): Forma =>
  typeof v === "function" || typeof v === "string"
    ? "hoja"
    : Array.isArray(v)
      ? v.map(forma)
      : Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, forma(x)]));

describe("textos: Spanish and English", () => {
  it("have exactly the same keys and list lengths", () => {
    expect(forma(TEXTOS.en)).toEqual(forma(TEXTOS.es));
  });
  it("sample receipts keep the same ids in both languages", () => {
    expect(TEXTOS.en.ejemplos.map((e) => e.id)).toEqual(TEXTOS.es.ejemplos.map((e) => e.id));
  });
  it("describe every kind of check detail in both languages, with no prohibited claim", () => {
    const detalles: Detalle[] = [
      { tipo: "confianza", valor: 0.91, minimo: 0.8 },
      { tipo: "clave_libre" },
      { tipo: "clave_libre", doble: true },
      { tipo: "clave_por_revisar", primera: "ABC1230", segunda: "ABC123", coincideUsada: false },
      { tipo: "clave_por_revisar", primera: "ABC1230", segunda: "ABC123", coincideUsada: true },
      { tipo: "clave_por_revisar", primera: "ABC123", segunda: null, coincideUsada: false },
      { tipo: "clave_confirmada", clave: "ABC123" },
      { tipo: "clave_usada", clave: "ABC123" },
      { tipo: "clave_ilegible" },
      { tipo: "fecha", fecha: "2026-11-16", dias: 1, maximo: 7, vencimiento: "2026-11-15" },
      { tipo: "fecha", fecha: "2026-11-30", dias: 15, maximo: 7, vencimiento: "2026-11-15" },
      { tipo: "fecha_ilegible" },
      { tipo: "monto_ok" },
      { tipo: "monto_distinto", leido: 1306.47, saldo: 1307.47 },
      { tipo: "monto_ilegible" },
      { tipo: "sin_saldo" },
    ];
    for (const idioma of ["es", "en"] as const) {
      for (const d of detalles) {
        const texto = TEXTOS[idioma].detalle(d);
        expect(texto.length, `${idioma} ${d.tipo}`).toBeGreaterThan(10);
        expect(frasesProhibidasEn(texto)).toEqual([]);
      }
    }
    expect(TEXTOS.es.detalle({ tipo: "clave_usada", clave: "ABC123" })).toContain("ABC123");
    for (const idioma of ["es", "en"] as const) {
      const t = TEXTOS[idioma].detalle({ tipo: "clave_por_revisar", primera: "ABC1230", segunda: "ABC123", coincideUsada: false });
      expect(t).toContain("ABC1230");
      expect(t).toContain("ABC123");
      expect(TEXTOS[idioma].detalle({ tipo: "clave_por_revisar", primera: "ABC1230", segunda: "ABC123", coincideUsada: true }).length).toBeGreaterThan(t.length);
    }
    expect(TEXTOS.en.detalle({ tipo: "monto_distinto", leido: 1306.47, saldo: 1307.47 })).toContain("1306.47");
  });
  it("the central button reads «Tú apruebas» / «You approve»", () => {
    expect(TEXTOS.es.tuApruebas).toBe("Tú apruebas");
    expect(TEXTOS.en.tuApruebas).toBe("You approve");
  });
});

describe("detectarIdioma", () => {
  it("?lang wins, then the saved choice, then the browser language", () => {
    expect(detectarIdioma("?lang=en", "es", "es-MX")).toBe("en");
    expect(detectarIdioma("?lang=es", "en", "en-US")).toBe("es");
    expect(detectarIdioma("", "en", "es-MX")).toBe("en");
    expect(detectarIdioma("", null, "es-MX")).toBe("es");
    expect(detectarIdioma("", null, "es")).toBe("es");
    expect(detectarIdioma("", null, "en-US")).toBe("en");
    expect(detectarIdioma("", null, "pt-BR")).toBe("en");
  });
  it("ignores unknown values", () => {
    expect(detectarIdioma("?lang=fr", "xx", "es-MX")).toBe("es");
    expect(detectarIdioma("?lang=fr", null, "fr-FR")).toBe("en");
  });
});
