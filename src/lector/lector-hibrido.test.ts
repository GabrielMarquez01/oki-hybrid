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
  crearModeloClave,
  crearModeloLector,
  ESQUEMA_CLAVE,
  ESQUEMA_LECTURA,
  INSTRUCCION_CLAVE,
  INSTRUCCION_LECTURA,
  MODELO_NUBE_PREDETERMINADO,
  MODO_SDK,
  type ModeloIA,
} from "./lector-hibrido";
import { bytesABase64, ErrorLector } from "./parser";
import { cobrosDemo } from "../reglas/libro";
import { evaluarComprobante } from "../reglas/motor";
import { politicaDemo } from "../reglas/politica";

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

// ---- Second, independent reading of the tracking key ----------------------------------------------------------------
const CLAVE = "DEMO2026111600000";
const CLAVE_CON_CERO_DE_MAS = "DEMO20261116000000"; // the measured slip: one extra "0", confidence 0.95
const principal = (clave: string) => JSON.stringify({ monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", clave_rastreo: clave, confianza: 0.95 });
const soloClave = (clave: string) => JSON.stringify({ clave_rastreo: clave });
const imagenParte = { type: "inlineData", inlineData: { mimeType: "image/png", data: bytesABase64(png) } };

describe("crearModeloClave: the key-only model carries the SAME inference mode", () => {
  const ai = {} as AI;
  it("maps each mode exactly like the main reader, and only the schema changes", () => {
    for (const modo of ["local_o_nube", "solo_local", "solo_nube"] as const) {
      crearModeloLector(ai, modo);
      const principalArgs = vi.mocked(getGenerativeModel).mock.lastCall?.[1];
      crearModeloClave(ai, modo);
      const claveArgs = vi.mocked(getGenerativeModel).mock.lastCall?.[1];
      expect(principalArgs).toMatchObject({ mode: MODO_SDK[modo] });
      expect(claveArgs).toMatchObject({ mode: MODO_SDK[modo] });
      expect(claveArgs).toEqual({
        mode: MODO_SDK[modo],
        inCloudParams: { model: MODELO_NUBE_PREDETERMINADO, generationConfig: { responseMimeType: "application/json", responseSchema: ESQUEMA_CLAVE } },
        onDeviceParams: { promptOptions: { responseConstraint: ESQUEMA_CLAVE } },
      });
    }
  });
  it("private mode builds an ONLY_ON_DEVICE key model: it can never fall to the cloud", () => {
    crearModeloClave(ai, "solo_local");
    expect(vi.mocked(getGenerativeModel).mock.lastCall?.[1]).toMatchObject({ mode: "only_on_device" });
  });
  it("the key schema asks for the key alone, as a required string", () => {
    expect(JSON.parse(JSON.stringify(ESQUEMA_CLAVE))).toMatchObject({ type: "object", required: ["clave_rastreo"], properties: { clave_rastreo: { type: "string" } } });
    expect(INSTRUCCION_CLAVE).toContain("clave_rastreo");
    expect(INSTRUCCION_CLAVE).not.toContain("monto");
  });
});

describe("lector.leer: second reading of the tracking key", () => {
  it("makes a second call with the key-only instruction and the same image, on the key model (not the main one)", async () => {
    const principalM = modeloFalso(principal(CLAVE), "on_device");
    const claveM = modeloFalso(soloClave(CLAVE), "on_device");
    const r = await crearLector(principalM.modelo, "local_o_nube", () => 0, undefined, { principal: claveM.modelo }).leer(png);
    expect(principalM.generateContent).toHaveBeenCalledTimes(1);
    expect(claveM.generateContent).toHaveBeenCalledTimes(1);
    expect(claveM.generateContent).toHaveBeenCalledWith([INSTRUCCION_CLAVE, imagenParte]);
    expect(r.lectura.claveRastreo).toBe(CLAVE);
    expect(r.lectura.claveSegunda).toBe(CLAVE);
    expect(r.claveSegundaError).toBeUndefined();
  });
  it("the measured case end to end: an extra zero in the first reading, the key-only reading is right -> the rules do not clear it", async () => {
    const principalM = modeloFalso(principal(CLAVE_CON_CERO_DE_MAS), "on_device");
    const claveM = modeloFalso(soloClave(CLAVE), "on_device");
    const { lectura } = await crearLector(principalM.modelo, "local_o_nube", () => 0, undefined, { principal: claveM.modelo }).leer(png);
    expect(lectura).toMatchObject({ confianza: 0.95, claveRastreo: CLAVE_CON_CERO_DE_MAS, claveSegunda: CLAVE });
    const cobro = cobrosDemo().find((c) => c.id === "DEMO-001")!;
    // the key was already used by an approved receipt: the old single reading let the slip through as a new key
    expect(evaluarComprobante({ ...lectura, claveSegunda: undefined }, cobro, politicaDemo, [CLAVE]).estado).toBe("por_confirmar");
    const r = evaluarComprobante(lectura, cobro, politicaDemo, [CLAVE]);
    expect(r.estado).toBe("sospechoso");
    expect(r.motivo).toBe("clave_por_revisar");
  });
  it("private mode: the second reading is a key-only call on the private model; if it fails the key is to be checked and NOTHING goes to the cloud", async () => {
    const local = modeloFalso(principal(CLAVE), "on_device");
    const claveLocal = modeloFalso(new AIError(AIErrorCode.ERROR, "Inference mode is ONLY_ON_DEVICE, but an on-device model is not available."));
    const nube = modeloFalso(principal(CLAVE), "in_cloud");
    const claveNube = modeloFalso(soloClave(CLAVE), "in_cloud");
    const r = await crearLector(local.modelo, "solo_local", () => 0, nube.modelo, { principal: claveLocal.modelo, respaldoNube: claveNube.modelo }).leer(png);
    expect(claveLocal.generateContent).toHaveBeenCalledTimes(1);
    expect(claveNube.generateContent).not.toHaveBeenCalled();
    expect(nube.generateContent).not.toHaveBeenCalled();
    expect(r.camino).toBe("local");
    expect(r.lectura.claveSegunda).toBeNull();
    expect(r.claveSegundaError).toContain("ONLY_ON_DEVICE");
    const cobro = cobrosDemo().find((c) => c.id === "DEMO-001")!;
    expect(evaluarComprobante(r.lectura, cobro, politicaDemo, []).motivo).toBe("clave_por_revisar");
  });
  it("private mode, second reading answers: it stays on the private key model", async () => {
    const local = modeloFalso(principal(CLAVE), "on_device");
    const claveLocal = modeloFalso(soloClave(CLAVE), "on_device");
    const claveNube = modeloFalso(soloClave("OTRA"), "in_cloud");
    const r = await crearLector(local.modelo, "solo_local", () => 0, undefined, { principal: claveLocal.modelo, respaldoNube: claveNube.modelo }).leer(png);
    expect(r.lectura.claveSegunda).toBe(CLAVE);
    expect(claveNube.generateContent).not.toHaveBeenCalled();
  });
  it("on-device if possible: a failure of the on-device model on the second reading does NOT send the image to the cloud again", async () => {
    const local = modeloFalso(principal(CLAVE), "on_device");
    const claveLocal = modeloFalso(new DOMException("The model failed to run", "NotSupportedError"));
    const nube = modeloFalso(principal(CLAVE), "in_cloud");
    const claveNube = modeloFalso(soloClave(CLAVE), "in_cloud");
    const r = await crearLector(local.modelo, "local_o_nube", () => 0, nube.modelo, { principal: claveLocal.modelo, respaldoNube: claveNube.modelo }).leer(png);
    expect(claveNube.generateContent).not.toHaveBeenCalled();
    expect(nube.generateContent).not.toHaveBeenCalled();
    expect(r.lectura.claveSegunda).toBeNull();
    expect(r.claveSegundaError).toContain("The model failed to run");
  });
  it("when the main reading had to go to the cloud backup, the second one follows it to the cloud", async () => {
    const local = modeloFalso(new DOMException("boom", "NotSupportedError"));
    const nube = modeloFalso(principal(CLAVE), "in_cloud");
    const claveLocal = modeloFalso(soloClave("NO-DEBE-USARSE"), "on_device");
    const claveNube = modeloFalso(soloClave(CLAVE), "in_cloud");
    const r = await crearLector(local.modelo, "local_o_nube", () => 0, nube.modelo, { principal: claveLocal.modelo, respaldoNube: claveNube.modelo }).leer(png);
    expect(claveLocal.generateContent).not.toHaveBeenCalled();
    expect(claveNube.generateContent).toHaveBeenCalledTimes(1);
    expect(r.lectura.claveSegunda).toBe(CLAVE);
    expect(r.respaldoNube).toContain("boom");
  });
  it("an answer to the key question outside the schema counts as a failed second reading, not as the same key", async () => {
    const r = await crearLector(modeloFalso(principal(CLAVE), "in_cloud").modelo, "solo_nube", () => 0, undefined, { principal: modeloFalso("no puedo").modelo }).leer(png);
    expect(r.lectura.claveSegunda).toBeNull();
    expect(r.claveSegundaError).toBe("respuesta_invalida");
  });
  it("an empty key in the second answer is null (not read)", async () => {
    const r = await crearLector(modeloFalso(principal(CLAVE), "in_cloud").modelo, "solo_nube", () => 0, undefined, { principal: modeloFalso(soloClave("  "), "in_cloud").modelo }).leer(png);
    expect(r.lectura.claveSegunda).toBeNull();
    expect(r.claveSegundaError).toBeUndefined();
  });
  it("makes no second call when the first reading found no key (the rules already stop it) or when no key models were given", async () => {
    const claveM = modeloFalso(soloClave(CLAVE));
    const sinClave = await crearLector(modeloFalso(principal("")).modelo, "solo_nube", () => 0, undefined, { principal: claveM.modelo }).leer(png);
    expect(claveM.generateContent).not.toHaveBeenCalled();
    expect(sinClave.lectura.claveRastreo).toBeNull();
    expect("claveSegunda" in sinClave.lectura).toBe(false);
    const sinModelos = await crearLector(modeloFalso(principal(CLAVE)).modelo, "solo_nube", () => 0).leer(png);
    expect("claveSegunda" in sinModelos.lectura).toBe(false);
  });
  it("the elapsed time covers both calls", async () => {
    const tiempos = [1000, 9000];
    const r = await crearLector(modeloFalso(principal(CLAVE), "in_cloud").modelo, "solo_nube", () => tiempos.shift()!, undefined, { principal: modeloFalso(soloClave(CLAVE), "in_cloud").modelo }).leer(png);
    expect(r.ms).toBe(8000);
  });
});
