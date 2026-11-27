// Firebase initialisation from VITE_FIREBASE_* variables (see .env.example). No value is hard-coded here.
import { initializeApp, type FirebaseOptions } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider } from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

export type EntornoFirebase = Record<string, string | boolean | undefined>;

const CLAVES = [
  ["apiKey", "VITE_FIREBASE_API_KEY"],
  ["authDomain", "VITE_FIREBASE_AUTH_DOMAIN"],
  ["projectId", "VITE_FIREBASE_PROJECT_ID"],
  ["storageBucket", "VITE_FIREBASE_STORAGE_BUCKET"],
  ["messagingSenderId", "VITE_FIREBASE_MESSAGING_SENDER_ID"],
  ["appId", "VITE_FIREBASE_APP_ID"],
] as const;

const texto = (valor: string | boolean | undefined): string => (typeof valor === "string" ? valor.trim() : "");

/** Returns the config, or the list of missing variable names (never their values). */
export function leerConfigFirebase(env: EntornoFirebase): { config: FirebaseOptions } | { faltan: string[] } {
  const faltan = CLAVES.filter(([, nombre]) => texto(env[nombre]) === "").map(([, nombre]) => nombre);
  if (faltan.length > 0) return { faltan };
  const config: Record<string, string> = {};
  for (const [campo, nombre] of CLAVES) config[campo] = texto(env[nombre]);
  return { config };
}

export type ResultadoFirebase = { ai: AI; appCheck: "depuracion" | "recaptcha" | "sin_configurar" } | { faltan: string[] };

export function iniciarFirebase(env: EntornoFirebase, desarrollo: boolean): ResultadoFirebase {
  const leido = leerConfigFirebase(env);
  if ("faltan" in leido) return { faltan: leido.faltan };
  const app = initializeApp(leido.config);

  // App Check is enforced for Firebase AI Logic. The debug provider is for local development ONLY: it is honoured
  // just when `desarrollo` is true (so a debug token can never leak into a production bundle), the token comes from
  // .env.local (never from the repository), and in `npm run dev` without a token Firebase prints a new one in the console.
  const tokenDepuracion = desarrollo ? texto(env["VITE_APPCHECK_DEBUG_TOKEN"]) : "";
  const claveSitio = texto(env["VITE_RECAPTCHA_SITE_KEY"]);
  let appCheck: "depuracion" | "recaptcha" | "sin_configurar" = "sin_configurar";
  if (desarrollo) {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      tokenDepuracion !== "" ? tokenDepuracion : true;
    appCheck = "depuracion";
  } else if (claveSitio !== "") {
    appCheck = "recaptcha";
  }
  if (appCheck !== "sin_configurar") {
    // Debug mode uses the v3 provider with a placeholder key: the combination measured working on Chrome 158 (the debug
    // token bypasses attestation). Hosted builds use the provider named in VITE_APPCHECK_PROVIDER (default: enterprise).
    const proveedor =
      appCheck === "depuracion" || texto(env["VITE_APPCHECK_PROVIDER"]) === "v3"
        ? new ReCaptchaV3Provider(claveSitio || "debug-sin-sitekey")
        : new ReCaptchaEnterpriseProvider(claveSitio);
    initializeAppCheck(app, { provider: proveedor, isTokenAutoRefreshEnabled: true });
  }
  return { ai: getAI(app, { backend: new GoogleAIBackend() }), appCheck };
}
