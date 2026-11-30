import { describe, expect, it } from "vitest";
import { cobrosDemo, type Cobro } from "./libro";
import { aprobarPago, conClaveConfirmada, ErrorAprobacion, evaluarComprobante, normalizarClave, type LecturaComprobante } from "./motor";
import { politicaDemo } from "./politica";

const cobro001 = (): Cobro => cobrosDemo().find((c) => c.id === "DEMO-001")!; // 1307.47, vence 2026-11-15
const lectura = (extra: Partial<LecturaComprobante> = {}): LecturaComprobante => ({
  monto: 1307.47,
  fecha: "2026-11-16",
  banco: "Banco Ejemplo",
  claveRastreo: "DEMO2026111600000",
  confianza: 0.95,
  ...extra,
});
const evaluar = (extra: Partial<LecturaComprobante> = {}, usadas: string[] = [], cobro = cobro001()) =>
  evaluarComprobante(lectura(extra), cobro, politicaDemo, usadas);

describe("evaluarComprobante: camino feliz", () => {
  it("clears a reading that matches the charge, with all four checks ok", () => {
    const r = evaluar();
    expect(r.estado).toBe("por_confirmar");
    expect(r.motivo).toBeUndefined();
    expect(r.verificaciones.map((v) => [v.id, v.estado])).toEqual([
      ["confianza", "ok"],
      ["clave", "ok"],
      ["fecha", "ok"],
      ["monto", "ok"],
    ]);
  });
});

describe("regla: confianza mínima", () => {
  it("rejects just under the minimum and accepts exactly the minimum", () => {
    expect(evaluar({ confianza: 0.79 }).motivo).toBe("confianza_baja");
    expect(evaluar({ confianza: 0.8 }).estado).toBe("por_confirmar");
  });
});

describe("regla: doble uso de la clave de rastreo", () => {
  it("rejects a key already used by an approved receipt", () => {
    const r = evaluar({}, ["DEMO2026111600000"]);
    expect(r.estado).toBe("sospechoso");
    expect(r.motivo).toBe("clave_ya_usada");
  });
  it("compares keys ignoring spaces and case", () => {
    expect(normalizarClave(" demo 2026111600000 ")).toBe("DEMO2026111600000");
    expect(evaluar({ claveRastreo: "demo2026111600000" }, ["DEMO 2026111600000"]).motivo).toBe("clave_ya_usada");
  });
  it("accepts a different key", () => {
    expect(evaluar({ claveRastreo: "DEMO2026111600001" }, ["DEMO2026111600000"]).estado).toBe("por_confirmar");
  });
  it("flags an unreadable key as incomplete: double use cannot be checked without it", () => {
    const r = evaluar({ claveRastreo: null });
    expect(r.estado).toBe("sospechoso");
    expect(r.motivo).toBe("lectura_incompleta");
    expect(r.verificaciones.find((v) => v.id === "clave")?.estado).toBe("sin_datos");
  });
});

describe("regla: doble lectura de la clave de rastreo", () => {
  const CLAVE = "DEMO2026111600000";
  const CLAVE_CON_CERO_DE_MAS = "DEMO20261116000000"; // the slip measured on the real device: one extra "0", confidence 0.95
  const detalleClave = (r: ReturnType<typeof evaluar>) => r.verificaciones.find((v) => v.id === "clave")!;

  it("clears the key when both readings match, and says it was read twice", () => {
    const r = evaluar({ claveSegunda: CLAVE });
    expect(r.estado).toBe("por_confirmar");
    expect(detalleClave(r)).toMatchObject({ estado: "ok", detalle: { tipo: "clave_libre", doble: true } });
  });
  it("compares the two readings ignoring spaces and case, like the double-use check", () => {
    expect(evaluar({ claveSegunda: " demo 2026111600000 " }).estado).toBe("por_confirmar");
  });
  it("the measured case: an extra zero in the first reading is NOT cleared, and no approval is possible", () => {
    const r = evaluar({ claveRastreo: CLAVE_CON_CERO_DE_MAS, claveSegunda: CLAVE });
    expect(r.estado).toBe("sospechoso");
    expect(r.motivo).toBe("clave_por_revisar");
    expect(detalleClave(r)).toMatchObject({ estado: "falla", detalle: { tipo: "clave_por_revisar", primera: CLAVE_CON_CERO_DE_MAS, segunda: CLAVE, coincideUsada: false } });
  });
  it("shows why the old rule was blind: without the second reading the same slip passes as a new key", () => {
    expect(evaluar({ claveRastreo: CLAVE_CON_CERO_DE_MAS }, [CLAVE]).estado).toBe("por_confirmar");
  });
  it("with the second reading, the same slip against an already-used key is caught and says one reading matches a used key", () => {
    const r = evaluar({ claveRastreo: CLAVE_CON_CERO_DE_MAS, claveSegunda: CLAVE }, [CLAVE]);
    expect(r.motivo).toBe("clave_por_revisar");
    expect(detalleClave(r).detalle).toMatchObject({ tipo: "clave_por_revisar", coincideUsada: true });
  });
  it("a second reading that returned nothing (null) is to be checked too: a failed check is never a pass", () => {
    const r = evaluar({ claveSegunda: null });
    expect(r.motivo).toBe("clave_por_revisar");
    expect(detalleClave(r).detalle).toMatchObject({ tipo: "clave_por_revisar", segunda: null, coincideUsada: false });
  });
  it("a single different character is enough", () => {
    expect(evaluar({ claveSegunda: "DEMO2026111600001" }).motivo).toBe("clave_por_revisar");
  });
  it("a key used before is still reported as used (that check goes first)", () => {
    expect(evaluar({ claveSegunda: CLAVE }, [CLAVE]).motivo).toBe("clave_ya_usada");
    expect(evaluar({ claveSegunda: "OTRA" }, [CLAVE]).motivo).toBe("clave_ya_usada");
  });
  it("without a first key there is nothing to compare: it stays incomplete", () => {
    expect(evaluar({ claveRastreo: null, claveSegunda: CLAVE }).motivo).toBe("lectura_incompleta");
  });
  it("confidence is still reported first, then the key to check", () => {
    expect(evaluar({ confianza: 0.1, claveSegunda: "OTRA" }).motivo).toBe("confianza_baja");
    expect(evaluar({ fecha: "2026-01-01", claveSegunda: "OTRA" }).motivo).toBe("clave_por_revisar");
  });
  it("after the owner confirms or corrects the key, it is checked as a single reading and can be cleared", () => {
    const dudosa = lectura({ claveRastreo: CLAVE_CON_CERO_DE_MAS, claveSegunda: CLAVE });
    const confirmada = conClaveConfirmada(dudosa, CLAVE);
    expect(confirmada).toMatchObject({ claveRastreo: CLAVE, claveConfirmada: true });
    expect("claveSegunda" in confirmada).toBe(false);
    const r = evaluarComprobante(confirmada, cobro001(), politicaDemo, []);
    expect(r.estado).toBe("por_confirmar");
    expect(r.verificaciones.find((v) => v.id === "clave")?.detalle).toEqual({ tipo: "clave_confirmada", clave: CLAVE });
  });
  it("the confirmed key is still checked against the keys already used", () => {
    const confirmada = conClaveConfirmada(lectura({ claveSegunda: "OTRA" }), CLAVE);
    expect(evaluarComprobante(confirmada, cobro001(), politicaDemo, [CLAVE]).motivo).toBe("clave_ya_usada");
  });
  it("aprobarPago refuses a key to check, even if the screen were bypassed", () => {
    expect(() => aprobarPago(cobro001(), lectura({ claveRastreo: CLAVE_CON_CERO_DE_MAS, claveSegunda: CLAVE }), politicaDemo, [])).toThrowError(expect.objectContaining({ motivo: "clave_por_revisar" }));
  });
  it("aprobarPago accepts the owner's key and registers THAT key (normalized) as used", () => {
    const confirmada = conClaveConfirmada(lectura({ claveRastreo: CLAVE_CON_CERO_DE_MAS, claveSegunda: CLAVE }), "demo 2026111600000");
    expect(aprobarPago(cobro001(), confirmada, politicaDemo, []).claveUsada).toBe(CLAVE);
  });
});

describe("regla: ventana de fecha", () => {
  it("accepts up to 7 days from the due date, before or after", () => {
    expect(evaluar({ fecha: "2026-11-22" }).estado).toBe("por_confirmar"); // +7
    expect(evaluar({ fecha: "2026-11-08" }).estado).toBe("por_confirmar"); // -7
  });
  it("rejects 8 days away, before or after", () => {
    expect(evaluar({ fecha: "2026-11-23" }).motivo).toBe("fecha_fuera_de_ventana");
    expect(evaluar({ fecha: "2026-11-07" }).motivo).toBe("fecha_fuera_de_ventana");
  });
  it("flags a missing date as incomplete", () => {
    expect(evaluar({ fecha: null }).motivo).toBe("lectura_incompleta");
  });
});

describe("regla: monto igual al saldo", () => {
  it("rejects a different amount, lower or higher", () => {
    expect(evaluar({ monto: 1306.47 }).motivo).toBe("monto_distinto_al_saldo");
    expect(evaluar({ monto: 1308.47 }).motivo).toBe("monto_distinto_al_saldo");
  });
  it("compares in cents, so float noise does not matter", () => {
    expect(evaluar({ monto: 1307.4700000000001 }).estado).toBe("por_confirmar");
    expect(evaluar({ monto: 1307.469 }).estado).toBe("por_confirmar");
    expect(evaluar({ monto: 1307.46 }).motivo).toBe("monto_distinto_al_saldo");
  });
  it("flags a missing amount as incomplete", () => {
    expect(evaluar({ monto: null }).motivo).toBe("lectura_incompleta");
  });
  it("refuses a receipt for a charge that is already paid", () => {
    const pagado = cobrosDemo().find((c) => c.id === "DEMO-006")!;
    const r = evaluarComprobante(lectura({ monto: 450 }), pagado, politicaDemo, []);
    expect(r.estado).toBe("sospechoso");
    expect(r.motivo).toBe("cobro_sin_saldo");
  });
});

describe("orden de los motivos (el del motor original)", () => {
  it("reports confidence first, then key, then date, then amount", () => {
    const todoMal = { confianza: 0.1, fecha: "2026-01-01", monto: 1 };
    expect(evaluar(todoMal, ["DEMO2026111600000"]).motivo).toBe("confianza_baja");
    expect(evaluar({ ...todoMal, confianza: 0.9 }, ["DEMO2026111600000"]).motivo).toBe("clave_ya_usada");
    expect(evaluar({ ...todoMal, confianza: 0.9 }).motivo).toBe("fecha_fuera_de_ventana");
    expect(evaluar({ ...todoMal, confianza: 0.9, fecha: "2026-11-16" }).motivo).toBe("monto_distinto_al_saldo");
  });
  it("still computes every check so the screen can show them all", () => {
    const r = evaluar({ confianza: 0.1, fecha: "2026-01-01", monto: 1 }, ["DEMO2026111600000"]);
    expect(r.verificaciones.map((v) => v.estado)).toEqual(["falla", "falla", "falla", "falla"]);
  });
});

describe("aprobarPago (Tú apruebas)", () => {
  it("marks the charge paid, zeroes the balance, returns the normalized key, and does not mutate the input", () => {
    const original = cobro001();
    const r = aprobarPago(original, lectura(), politicaDemo, []);
    expect(r.cobro.estado).toBe("pagado");
    expect(r.cobro.saldo).toBe(0);
    expect(r.claveUsada).toBe("DEMO2026111600000");
    expect(original.estado).toBe("vencido");
    expect(original.saldo).toBe(1307.47);
  });
  it("refuses a receipt the rules did not clear", () => {
    expect(() => aprobarPago(cobro001(), lectura({ monto: 1 }), politicaDemo, [])).toThrow(ErrorAprobacion);
  });
  it("re-checks double use at approval time (the key may have been approved in between)", () => {
    expect(() => aprobarPago(cobro001(), lectura(), politicaDemo, ["demo2026111600000"])).toThrowError(expect.objectContaining({ motivo: "clave_ya_usada" }));
  });
});

describe("escenario con los comprobantes de ejemplo incluidos (public/ejemplos)", () => {
  const ejemplo1 = lectura(); // spei-1: 1307.47, DEMO2026111600000
  const ejemplo2 = lectura({ monto: 1334.47, banco: "Banco Demo del Valle", claveRastreo: "DEMO2026111600001" }); // spei-2
  const ejemplo3 = lectura(); // spei-5: repeats the key of spei-1
  const ejemplo4 = lectura({ monto: 1306.47, banco: "Banco Demo del Valle", claveRastreo: "DEMO2026111600005" }); // spei-6
  const cobros = cobrosDemo();
  const por = (id: string) => cobros.find((c) => c.id === id)!;

  it("each sample behaves as documented in the UI", () => {
    expect(evaluarComprobante(ejemplo1, por("DEMO-001"), politicaDemo, []).estado).toBe("por_confirmar");
    expect(evaluarComprobante(ejemplo2, por("DEMO-002"), politicaDemo, []).estado).toBe("por_confirmar");
    const tras = aprobarPago(por("DEMO-001"), ejemplo1, politicaDemo, []).claveUsada;
    expect(evaluarComprobante(ejemplo3, por("DEMO-001"), politicaDemo, [tras]).motivo).toBe("clave_ya_usada");
    expect(evaluarComprobante(ejemplo4, por("DEMO-001"), politicaDemo, []).motivo).toBe("monto_distinto_al_saldo");
    // the 2,500 charge due 2026-11-05 is outside the 7-day window of a 2026-11-16 receipt
    expect(evaluarComprobante(ejemplo1, por("DEMO-005"), politicaDemo, []).motivo).toBe("fecha_fuera_de_ventana");
  });
});
