import { describe, expect, it, vi } from "vitest";
import type { AI } from "firebase/ai";

vi.mock("firebase/ai", async (importOriginal) => {
  const real = await importOriginal<typeof import("firebase/ai")>();
  return { ...real, getGenerativeModel: vi.fn(() => ({})) };
});

import { getGenerativeModel } from "firebase/ai";
import type { ModeloIA } from "../lector/lector-hibrido";
import { cobrosDemo } from "../reglas/libro";
import { crearModeloMensaje, instruccionMensaje, plantillaMensaje, redactarMensaje, textoUtilizable } from "./mensaje";

const cobro = cobrosDemo()[0]!;
const modeloQue = (texto: string | Error, fuente?: string) =>
  ({ generateContent: vi.fn(async () => { if (texto instanceof Error) throw texto; return { response: { text: () => texto, inferenceSource: fuente } }; }) }) as unknown as ModeloIA;

describe("crearModeloMensaje", () => {
  it("asks the cloud first in automatic mode, keeps the private switch on-device, and declares Spanish for the local model", () => {
    const ai = {} as AI;
    crearModeloMensaje(ai, "local_o_nube");
    expect(vi.mocked(getGenerativeModel).mock.lastCall?.[1]).toMatchObject({
      mode: "prefer_in_cloud",
      onDeviceParams: { createOptions: { expectedOutputs: [{ type: "text", languages: ["es"] }] } },
    });
    crearModeloMensaje(ai, "solo_local");
    expect(vi.mocked(getGenerativeModel).mock.lastCall?.[1]).toMatchObject({ mode: "only_on_device" });
    crearModeloMensaje(ai, "solo_nube");
    expect(vi.mocked(getGenerativeModel).mock.lastCall?.[1]).toMatchObject({ mode: "only_in_cloud" });
  });
});

describe("prompt and template", () => {
  it("the prompt carries only the charge facts, never receipt data", () => {
    const p = instruccionMensaje("recordatorio_cobro", cobro);
    expect(p).toContain("DEMO Persona Nube");
    expect(p).toContain("2026-11-15");
    expect(p).not.toMatch(/clave|rastreo|DEMO2026/i);
  });
  it("the fixed template mentions client, concept, and date for reminders", () => {
    const t = plantillaMensaje("recordatorio_cobro", cobro);
    expect(t).toContain("DEMO Persona Nube");
    expect(t).toContain("Mensualidad de taller");
    expect(t).toContain("2026-11-15");
    expect(plantillaMensaje("confirmacion_pago", cobro)).toContain("recibimos tu pago");
  });
});

describe("textoUtilizable", () => {
  it("rejects empty, too long, and texts with claims the product cannot back", () => {
    expect(textoUtilizable("Hola, gracias por tu pago.")).toBe(true);
    expect(textoUtilizable("   ")).toBe(false);
    expect(textoUtilizable("x".repeat(601))).toBe(false);
    expect(textoUtilizable("Pago verificado por el banco")).toBe(false);
    expect(textoUtilizable("Tu dato es 100 % privado")).toBe(false);
  });
});

describe("redactarMensaje", () => {
  it("returns the model's text and the path it reported", async () => {
    const b = await redactarMensaje(modeloQue("Hola, recibimos tu pago. Gracias.", "in_cloud"), "confirmacion_pago", cobro);
    expect(b).toEqual({ texto: "Hola, recibimos tu pago. Gracias.", origen: "modelo", camino: "nube" });
  });
  it("falls back to the template, saying so, when the model fails", async () => {
    const b = await redactarMensaje(modeloQue(new Error("App Check token rechazado")), "recordatorio_cobro", cobro);
    expect(b.origen).toBe("plantilla");
    expect(b.texto).toBe(plantillaMensaje("recordatorio_cobro", cobro));
    expect(b.aviso).toEqual({ tipo: "fallo", detalle: "App Check token rechazado" });
  });
  it("falls back to the template when the model's text is unusable", async () => {
    const b = await redactarMensaje(modeloQue("Pago verificado por el banco, gracias."), "confirmacion_pago", cobro);
    expect(b.origen).toBe("plantilla");
    expect(b.aviso).toEqual({ tipo: "inutilizable" });
  });
});
