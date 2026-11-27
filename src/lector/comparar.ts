// Field-by-field comparison of a reading against what a fictitious receipt really shows (used by the lab page).
import { normalizarClave, type LecturaComprobante } from "../reglas/motor";

export interface Esperado {
  monto: number;
  fecha: string;
  banco: string;
  claveRastreo: string;
}

export type Campo = "monto" | "fecha" | "banco" | "clave";
export const CAMPOS: readonly Campo[] = ["monto", "fecha", "banco", "clave"];

const limpiar = (t: string): string => t.trim().replace(/\s+/g, " ").toLowerCase();

export function compararCampos(esperado: Esperado, lectura: LecturaComprobante): Record<Campo, boolean> {
  return {
    monto: lectura.monto !== null && Math.round(lectura.monto * 100) === Math.round(esperado.monto * 100),
    fecha: lectura.fecha === esperado.fecha,
    banco: lectura.banco !== null && limpiar(lectura.banco) === limpiar(esperado.banco),
    clave: lectura.claveRastreo !== null && normalizarClave(lectura.claveRastreo) === normalizarClave(esperado.claveRastreo),
  };
}

export interface FilaLab {
  id: string;
  caso: string;
  camino?: "local" | "nube" | "no_reportado";
  ms?: number;
  respaldoNube?: boolean;
  aciertos?: Record<Campo, boolean>;
  error?: string;
}

export interface ResumenLab {
  imagenes: number;
  leidas: number;
  conError: number;
  exactitudPorCampo: Record<Campo, number | null>;
  imagenesTodoCorrecto: number;
  porCamino: Record<"local" | "nube" | "no_reportado", number>;
  medianaMs: number | null;
}

export function resumir(filas: readonly FilaLab[]): ResumenLab {
  const leidas = filas.filter((f) => f.aciertos !== undefined);
  const exactitud = (c: Campo): number | null => (leidas.length === 0 ? null : leidas.filter((f) => f.aciertos?.[c]).length / leidas.length);
  const tiempos = leidas.map((f) => f.ms ?? 0).sort((a, b) => a - b);
  const mitad = Math.floor(tiempos.length / 2);
  const mediana = tiempos.length === 0 ? null : tiempos.length % 2 === 1 ? tiempos[mitad]! : (tiempos[mitad - 1]! + tiempos[mitad]!) / 2;
  const porCamino = { local: 0, nube: 0, no_reportado: 0 };
  for (const f of leidas) porCamino[f.camino ?? "no_reportado"]++;
  return {
    imagenes: filas.length,
    leidas: leidas.length,
    conError: filas.length - leidas.length,
    exactitudPorCampo: { monto: exactitud("monto"), fecha: exactitud("fecha"), banco: exactitud("banco"), clave: exactitud("clave") },
    imagenesTodoCorrecto: leidas.filter((f) => CAMPOS.every((c) => f.aciertos?.[c])).length,
    porCamino,
    medianaMs: mediana,
  };
}
