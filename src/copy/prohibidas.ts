// Contract C11: wording this product must never claim, because it has not been demonstrated.
// Used (1) to filter text drafted by the model before showing it and (2) by a test that scans the app's own copy.
export const FRASES_PROHIBIDAS: readonly RegExp[] = [
  /off-?line/i,
  /100\s?%\s*(privad|private|seguro|secure)/i,
  /(totalmente|completamente|fully)\s+(privad|private)/i,
  /verificad[oa]s?\s+por\s+(el\s+)?banco/i,
  /verified\s+by\s+(the\s+)?bank/i,
  /hecho\s+con\s+(ia|inteligencia\s+artificial)/i,
  /sin\s+(ia|inteligencia\s+artificial)/i,
  /made\s+with\s+(ai|artificial\s+intelligence)/i,
  /without\s+(any\s+)?(ai|artificial\s+intelligence)\b/i,
];

export function frasesProhibidasEn(texto: string): string[] {
  return FRASES_PROHIBIDAS.filter((patron) => patron.test(texto)).map((patron) => patron.source);
}
