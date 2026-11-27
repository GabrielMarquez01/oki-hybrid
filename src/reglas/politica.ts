// Ported (simplified) from the OKI "oki-lector" module, commit be090b1 (branch f1/196-oki-pantalla-suscriptor),
// file src/oki-lector/politica.ts. Only the two knobs the receipt rules use are kept.
// See NOTICE for what was and was not ported.

export interface Politica {
  /** Below this reader confidence the receipt is never cleared automatically (0..1). */
  confianzaMinima: number;
  /** Max distance, in days, between the receipt date and the charge due date. */
  ventanaComprobanteDias: number;
}

/** Same demo values as the original (confianzaMinima 0.8, ventanaComprobanteDias 7). */
export const politicaDemo: Politica = { confianzaMinima: 0.8, ventanaComprobanteDias: 7 };
