// Contract C2 at test level: the real Firebase AI Logic SDK is imported and called (no mock), with a throw-away config.
// No network is used: building the app, the AI service and the model instance does not send any request.
import { initializeApp } from "firebase/app";
import { getAI, GoogleAIBackend } from "firebase/ai";
import { describe, expect, it } from "vitest";
import { crearModeloLector } from "./lector-hibrido";
import { crearModeloMensaje } from "../ia/mensaje";

const app = initializeApp({ apiKey: "prueba", projectId: "prueba", appId: "1:0:web:0" }, "sdk-real-test");
const ai = getAI(app, { backend: new GoogleAIBackend() });

describe("real firebase/ai SDK", () => {
  it("builds a hybrid model for each mode without calling the network", () => {
    for (const modo of ["local_o_nube", "solo_local", "solo_nube"] as const) {
      const lector = crearModeloLector(ai, modo);
      expect(typeof lector.generateContent).toBe("function");
      expect(typeof lector.initializeDeviceModel).toBe("function");
      const mensaje = crearModeloMensaje(ai, modo);
      expect(typeof mensaje.generateContent).toBe("function");
    }
  });
});
