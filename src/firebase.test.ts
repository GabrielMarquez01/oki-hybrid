import { describe, expect, it } from "vitest";
import { leerConfigFirebase } from "./firebase";

const completo = {
  VITE_FIREBASE_API_KEY: "k",
  VITE_FIREBASE_AUTH_DOMAIN: "d",
  VITE_FIREBASE_PROJECT_ID: "p",
  VITE_FIREBASE_STORAGE_BUCKET: "b",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "m",
  VITE_FIREBASE_APP_ID: "a",
};

describe("leerConfigFirebase", () => {
  it("maps the six VITE_FIREBASE_* variables to the web config", () => {
    expect(leerConfigFirebase(completo)).toEqual({
      config: { apiKey: "k", authDomain: "d", projectId: "p", storageBucket: "b", messagingSenderId: "m", appId: "a" },
    });
  });
  it("lists the NAMES of missing or blank variables, never their values", () => {
    const r = leerConfigFirebase({ ...completo, VITE_FIREBASE_API_KEY: "  ", VITE_FIREBASE_APP_ID: undefined });
    expect(r).toEqual({ faltan: ["VITE_FIREBASE_API_KEY", "VITE_FIREBASE_APP_ID"] });
  });
  it("treats an empty environment as everything missing", () => {
    expect("faltan" in leerConfigFirebase({}) && (leerConfigFirebase({}) as { faltan: string[] }).faltan.length).toBe(6);
  });
});
