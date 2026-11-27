import { describe, expect, it } from "vitest";
import { compararCampos, resumir, type Esperado, type FilaLab } from "./comparar";

const esperado: Esperado = { monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", claveRastreo: "DEMO2026111600000" };
const lectura = (extra = {}) => ({ monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", claveRastreo: "DEMO2026111600000", confianza: 0.9, ...extra });

describe("compararCampos", () => {
  it("marks every field right for an exact reading", () => {
    expect(compararCampos(esperado, lectura())).toEqual({ monto: true, fecha: true, banco: true, clave: true });
  });
  it("ignores case, spaces and float noise, as the rules do", () => {
    expect(compararCampos(esperado, lectura({ monto: 1307.4700001, banco: " banco  EJEMPLO ", claveRastreo: "demo 2026111600000" }))).toEqual({ monto: true, fecha: true, banco: true, clave: true });
  });
  it("marks wrong and unread fields as wrong", () => {
    expect(compararCampos(esperado, lectura({ monto: 1306.47, fecha: "2026-11-15", banco: "Otro", claveRastreo: "X" }))).toEqual({ monto: false, fecha: false, banco: false, clave: false });
    expect(compararCampos(esperado, lectura({ monto: null, fecha: null, banco: null, claveRastreo: null }))).toEqual({ monto: false, fecha: false, banco: false, clave: false });
  });
});

describe("resumir", () => {
  const ok = { monto: true, fecha: true, banco: true, clave: true };
  const filas: FilaLab[] = [
    { id: "a", caso: "buena", camino: "local", ms: 9000, aciertos: ok },
    { id: "b", caso: "buena", camino: "nube", ms: 2000, aciertos: { ...ok, banco: false } },
    { id: "c", caso: "buena", camino: "local", ms: 5000, aciertos: { ...ok, monto: false, clave: false } },
    { id: "d", caso: "buena", error: "App Check" },
  ];
  it("counts reads, errors, per-field accuracy over the images that were read, paths and the median time", () => {
    const r = resumir(filas);
    expect(r.imagenes).toBe(4);
    expect(r.leidas).toBe(3);
    expect(r.conError).toBe(1);
    expect(r.exactitudPorCampo.fecha).toBe(1);
    expect(r.exactitudPorCampo.banco).toBeCloseTo(2 / 3);
    expect(r.exactitudPorCampo.monto).toBeCloseTo(2 / 3);
    expect(r.exactitudPorCampo.clave).toBeCloseTo(2 / 3);
    expect(r.imagenesTodoCorrecto).toBe(1);
    expect(r.porCamino).toEqual({ local: 2, nube: 1, no_reportado: 0 });
    expect(r.medianaMs).toBe(5000);
  });
  it("handles an empty run and an even count", () => {
    expect(resumir([]).exactitudPorCampo.monto).toBeNull();
    expect(resumir([]).medianaMs).toBeNull();
    expect(resumir(filas.slice(0, 2)).medianaMs).toBe(5500);
  });
});
