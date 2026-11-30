// Builds the Firebase AI Logic models (reader + message drafter) from the build-time VITE_* variables.
// Shared by the app and the lab page. Not to be confused with reglas/motor.ts (the deterministic rules).
import { iniciarFirebase, type ResultadoFirebase } from "./firebase";
import { crearModeloMensaje } from "./ia/mensaje";
import { crearLector, crearModeloClave, crearModeloLector, MODELO_NUBE_PREDETERMINADO, type LectorHibrido, type ModeloIA, type ModoIA } from "./lector/lector-hibrido";

export interface Proveedor {
  lector(modo: ModoIA): LectorHibrido;
  modeloMensaje(modo: ModoIA): ModeloIA;
}

export function crearProveedorFirebase(): { proveedor: Proveedor; appCheck: "depuracion" | "recaptcha" | "sin_configurar" } | { faltan: string[] } {
  const env = {
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_RECAPTCHA_SITE_KEY: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
    VITE_APPCHECK_PROVIDER: import.meta.env.VITE_APPCHECK_PROVIDER,
    // The debug token is read only in development: in a production build this branch is removed.
    VITE_APPCHECK_DEBUG_TOKEN: import.meta.env.DEV ? import.meta.env.VITE_APPCHECK_DEBUG_TOKEN : undefined,
  };
  const resultado: ResultadoFirebase = iniciarFirebase(env, import.meta.env.DEV);
  if ("faltan" in resultado) return { faltan: resultado.faltan };
  const { ai } = resultado;
  const modeloNube = (import.meta.env.VITE_CLOUD_MODEL ?? "").trim() || MODELO_NUBE_PREDETERMINADO;
  const lectores = new Map<ModoIA, LectorHibrido>();
  const mensajes = new Map<ModoIA, ModeloIA>();
  return {
    appCheck: resultado.appCheck,
    proveedor: {
      lector(modo) {
        let l = lectores.get(modo);
        if (!l) {
          const respaldo = modo === "local_o_nube" ? crearModeloLector(ai, "solo_nube", modeloNube) : undefined;
          // Second, key-only reading: same inference mode (private mode stays on the device); the cloud model is for the case
          // where the main reading itself had to go to the cloud.
          const claves = {
            principal: crearModeloClave(ai, modo, modeloNube),
            ...(modo === "local_o_nube" ? { respaldoNube: crearModeloClave(ai, "solo_nube", modeloNube) } : {}),
          };
          lectores.set(modo, (l = crearLector(crearModeloLector(ai, modo, modeloNube), modo, undefined, respaldo, claves)));
        }
        return l;
      },
      modeloMensaje(modo) {
        let m = mensajes.get(modo);
        if (!m) mensajes.set(modo, (m = crearModeloMensaje(ai, modo, modeloNube)));
        return m;
      },
    },
  };
}
