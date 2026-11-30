// DEVELOPMENT ONLY (`npm run dev` with `?simulado` in the URL). It replaces the model with canned answers for the four
// bundled sample receipts so the UI flow can be checked without a Firebase project. It is behind `import.meta.env.DEV`
// in main.ts, so it is not part of the production build (scripts/verificar-dist.mjs checks that).
import type { LectorHibrido, ModeloIA, ModoIA, Camino } from "../lector/lector-hibrido";
import { interpretarRespuesta, tipoDeImagen } from "../lector/parser";
import { plantillaMensaje } from "../ia/mensaje";
import { cobrosDemo } from "../reglas/libro";

const RESPUESTAS: Record<string, { monto: number; fecha: string; banco: string; clave_rastreo: string; confianza: number }> = {
  a2f497c7: { monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", clave_rastreo: "DEMO2026111600000", confianza: 0.95 },
  "888f9cce": { monto: 1334.47, fecha: "2026-11-16", banco: "Banco Demo del Valle", clave_rastreo: "DEMO2026111600001", confianza: 0.95 },
  "668b24dd": { monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", clave_rastreo: "DEMO2026111600000", confianza: 0.95 },
  "01565149": { monto: 1306.47, fecha: "2026-11-16", banco: "Banco Demo del Valle", clave_rastreo: "DEMO2026111600005", confianza: 0.95 },
};

async function huella(bytes: Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 8);
}

/**
 * `lentoMs`: pretend the on-device reading is slow (as measured: 25 to 185 s on a memory-starved machine).
 * `doble`: simulate the second reading of the key (`?doble=coincide|difiere|no_leida`). "difiere" reproduces the measured
 * slip: the main reading has an extra "0" and the key-only reading is right.
 */
export function lectorSimulado(modo: ModoIA, camino: Camino, lentoMs = 0, doble?: "coincide" | "difiere" | "no_leida"): LectorHibrido {
  const enNube = modo === "solo_nube";
  return {
    modo,
    preparar: async (onProgreso) => {
      for (const p of [0.25, 0.6, 1]) {
        await new Promise((r) => setTimeout(r, 250));
        onProgreso?.(p);
      }
    },
    async leer(bytes) {
      tipoDeImagen(bytes); // same input check as the real reader
      const inicio = performance.now();
      await new Promise((r) => setTimeout(r, enNube ? 700 : Math.max(700, lentoMs)));
      const respuesta = RESPUESTAS[await huella(bytes)] ?? { monto: 0, fecha: "", banco: "", clave_rastreo: "", confianza: 0.2 };
      let lectura = interpretarRespuesta(JSON.stringify(respuesta));
      if (doble !== undefined && lectura.claveRastreo !== null) {
        const correcta = lectura.claveRastreo;
        if (doble === "difiere") lectura = { ...lectura, claveRastreo: correcta + "0", claveSegunda: correcta };
        else lectura = { ...lectura, claveSegunda: doble === "coincide" ? correcta : null };
      }
      return { lectura, camino: enNube ? "nube" : camino, ms: Math.round(performance.now() - inicio), textoCrudo: JSON.stringify(respuesta) };
    },
  };
}

export function mensajeSimulado(): ModeloIA {
  const demo = cobrosDemo()[0]!;
  return {
    initializeDeviceModel: async () => undefined,
    generateContent: async () => ({
      response: {
        text: () => `${plantillaMensaje("confirmacion_pago", demo)} (texto simulado)`,
        inferenceSource: undefined,
      },
    }),
  } as unknown as ModeloIA;
}
