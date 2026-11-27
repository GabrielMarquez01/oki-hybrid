import { describe, expect, it, vi } from "vitest";
import { AIError, AIErrorCode, type AI } from "firebase/ai";

vi.mock("firebase/ai", async (importOriginal) => {
  const real = await importOriginal<typeof import("firebase/ai")>();
  return { ...real, getGenerativeModel: vi.fn(() => ({ generateContent: vi.fn(), initializeDeviceModel: vi.fn() })) };
});

import { getGenerativeModel } from "firebase/ai";
import {
  caminoDe,
  crearLector,
  crearModeloLector,
  ESQUEMA_LECTURA,
  INSTRUCCION_LECTURA,
  MODELO_NUBE_PREDETERMINADO,
  MODO_SDK,
  type ModeloIA,
} from "./lector-hibrido";
import { bytesABase64, ErrorLector } from "./parser";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const respuestaBuena = JSON.stringify({ monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", clave_rastreo: "DEMO2026111600000", confianza: 0.9 });

function modeloFalso(texto: string | Error, fuente?: string) {
  const generateContent = vi.fn(async () => {
    if (texto instanceof Error) throw texto;
    return { response: { text: () => texto, inferenceSource: fuente } };
  });
  const initializeDeviceModel = vi.fn(async (cb?: (p: number) => void) => {
    cb?.(0.5);
    cb?.(1);
  });
  return { modelo: { generateContent, initializeDeviceModel } as unknown as ModeloIA, generateContent, initializeDeviceModel };
}

describe("crearModeloLector: how Firebase AI Logic is called", () => {
  const ai = {} as AI;
  it("uses PREFER_ON_DEVICE by default, the documented cloud model, JSON mime type and the schema on both paths", () => {
    crearModeloLector(ai, "local_o_nube");
    expect(getGenerativeModel).toHaveBeenLastCalledWith(ai, {
      mode: "prefer_on_device",
      inCloudParams: { model: MODELO_NUBE_PREDETERMINADO, generationConfig: { responseMimeType: "application/json", responseSchema: ESQUEMA_LECTURA } },
      onDeviceParams: { promptOptions: { responseConstraint: ESQUEMA_LECTURA } },
    });
  });
  it("maps the private switch to ONLY_ON_DEVICE and the comparison mode to ONLY_IN_CLOUD", () => {
    expect(MODO_SDK).toEqual({ local_o_nube: "prefer_on_device", solo_local: "only_on_device", solo_nube: "only_in_cloud" });
    crearModeloLector(ai, "solo_local");
    expect(vi.mocked(getGenerativeModel).mock.lastCall?.[1]).toMatchObject({ mode: "only_on_device" });
    crearModeloLector(ai, "solo_nube");
    expect(vi.mocked(getGenerativeModel).mock.lastCall?.[1]).toMatchObject({ mode: "only_in_cloud" });
  });
  it("lets the cloud model be overridden", () => {
    crearModeloLector(ai, "local_o_nube", "otro-modelo");
    expect(vi.mocked(getGenerativeModel).mock.lastCall?.[1]).toMatchObject({ inCloudParams: { model: "otro-modelo" } });
  });
  it("the schema asks for exactly the five fields, all required", () => {
    expect(JSON.parse(JSON.stringify(ESQUEMA_LECTURA))).toMatchObject({
      type: "object",
      required: ["monto", "fecha", "banco", "clave_rastreo", "confianza"],
      // amount and date are asked "as printed" (strings, the shape measured on the real device); only confidence is a number
      properties: { monto: { type: "string" }, fecha: { type: "string" }, banco: { type: "string" }, clave_rastreo: { type: "string" }, confianza: { type: "number" } },
    });
  });
});

describe("caminoDe: which path ran", () => {
  it("maps the SDK's inferenceSource", () => {
    expect(caminoDe("on_device")).toBe("local");
    expect(caminoDe("in_cloud")).toBe("nube");
    expect(caminoDe(undefined)).toBe("no_reportado");
    expect(caminoDe("otra-cosa")).toBe("no_reportado");
  });
});

describe("lector.leer (simulated model)", () => {
  it("sends the instruction and the image as inline data, and returns the reading with the path", async () => {
    const { modelo, generateContent } = modeloFalso(respuestaBuena, "on_device");
    const r = await crearLector(modelo, "local_o_nube", () => 0).leer(png);
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent).toHaveBeenCalledWith([INSTRUCCION_LECTURA, { type: "inlineData", inlineData: { mimeType: "image/png", data: bytesABase64(png) } }]);
    expect(r.camino).toBe("local");
    expect(r.lectura).toEqual({ monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", claveRastreo: "DEMO2026111600000", confianza: 0.9 });
  });
  it("reports the cloud path and the elapsed time", async () => {
    const tiempos = [1000, 3500];
    const r = await crearLector(modeloFalso(respuestaBuena, "in_cloud").modelo, "solo_nube", () => tiempos.shift()!).leer(png);
    expect(r.camino).toBe("nube");
    expect(r.ms).toBe(2500);
  });
  it("says the path was not reported instead of inventing one", async () => {
    expect((await crearLector(modeloFalso(respuestaBuena).modelo, "local_o_nube").leer(png)).camino).toBe("no_reportado");
  });
  it("rejects a non-JPEG/PNG file before calling the model", async () => {
    const { modelo, generateContent } = modeloFalso(respuestaBuena);
    await expect(crearLector(modelo, "local_o_nube").leer(new Uint8Array([71, 73, 70, 56]))).rejects.toMatchObject({ codigo: "imagen_invalida" });
    expect(generateContent).not.toHaveBeenCalled();
  });
  it("turns a model answer outside the schema into respuesta_invalida", async () => {
    await expect(crearLector(modeloFalso("lo siento, no puedo").modelo, "local_o_nube").leer(png)).rejects.toMatchObject({ codigo: "respuesta_invalida" });
  });
  it("turns a provider failure (for example the private mode without local AI) into proveedor_fallo with its message", async () => {
    const p = crearLector(modeloFalso(new Error("Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.")).modelo, "solo_local").leer(png);
    await expect(p).rejects.toBeInstanceOf(ErrorLector);
    await expect(p).rejects.toMatchObject({ codigo: "proveedor_fallo", message: expect.stringContaining("ONLY_ON_DEVICE") });
  });
  it("prepares the local model by delegating to initializeDeviceModel with the progress callback", async () => {
    const { modelo, initializeDeviceModel } = modeloFalso(respuestaBuena);
    const avance: number[] = [];
    await crearLector(modelo, "local_o_nube").preparar((p) => avance.push(p));
    expect(initializeDeviceModel).toHaveBeenCalledTimes(1);
    expect(avance).toEqual([0.5, 1]);
  });
});

describe("lector.leer: cloud backup when the on-device model throws", () => {
  const instruccionYImagen = (llamadas: unknown[][]) => llamadas[0]?.[0];

  it("retries once on the cloud model after an on-device error (not from Firebase), and says so", async () => {
    const local = modeloFalso(new DOMException("The model failed to run", "NotSupportedError"));
    const nube = modeloFalso(respuestaBuena, "in_cloud");
    const r = await crearLector(local.modelo, "local_o_nube", () => 0, nube.modelo).leer(png);
    expect(local.generateContent).toHaveBeenCalledTimes(1);
    expect(nube.generateContent).toHaveBeenCalledTimes(1);
    expect(instruccionYImagen(nube.generateContent.mock.calls)).toEqual(instruccionYImagen(local.generateContent.mock.calls));
    expect(r.camino).toBe("nube");
    expect(r.respaldoNube).toContain("The model failed to run");
    expect(r.lectura.monto).toBe(1307.47);
  });
  it("never retries an AIError (cloud, App Check, network): nothing is sent twice", async () => {
    const local = modeloFalso(new AIError(AIErrorCode.FETCH_ERROR, "Failed to fetch"));
    const nube = modeloFalso(respuestaBuena, "in_cloud");
    await expect(crearLector(local.modelo, "local_o_nube", () => 0, nube.modelo).leer(png)).rejects.toMatchObject({ codigo: "proveedor_fallo" });
    expect(nube.generateContent).not.toHaveBeenCalled();
  });
  it("never falls back to the cloud in private mode, even with a backup model available", async () => {
    const local = modeloFalso(new DOMException("boom", "NotSupportedError"));
    const nube = modeloFalso(respuestaBuena, "in_cloud");
    await expect(crearLector(local.modelo, "solo_local", () => 0, nube.modelo).leer(png)).rejects.toMatchObject({ codigo: "proveedor_fallo" });
    expect(nube.generateContent).not.toHaveBeenCalled();
  });
  it("does not retry in cloud-only mode", async () => {
    const nubePrimaria = modeloFalso(new Error("raro"));
    const respaldo = modeloFalso(respuestaBuena);
    await expect(crearLector(nubePrimaria.modelo, "solo_nube", () => 0, respaldo.modelo).leer(png)).rejects.toMatchObject({ codigo: "proveedor_fallo" });
    expect(respaldo.generateContent).not.toHaveBeenCalled();
  });
  it("reports the failure when the backup also fails", async () => {
    const local = modeloFalso(new DOMException("boom", "NotSupportedError"));
    const nube = modeloFalso(new AIError(AIErrorCode.FETCH_ERROR, "Failed to fetch"));
    await expect(crearLector(local.modelo, "local_o_nube", () => 0, nube.modelo).leer(png)).rejects.toMatchObject({ codigo: "proveedor_fallo", message: expect.stringContaining("Failed to fetch") });
  });
  it("without a backup model, an on-device error is reported as it is", async () => {
    const local = modeloFalso(new DOMException("boom", "NotSupportedError"));
    await expect(crearLector(local.modelo, "local_o_nube", () => 0).leer(png)).rejects.toMatchObject({ codigo: "proveedor_fallo", message: expect.stringContaining("boom") });
  });
});
