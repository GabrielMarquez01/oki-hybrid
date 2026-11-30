// Deterministic receipt rules. THE RULES DECIDE; the model only reads (contract C6).
//
// Ported from the OKI "oki-lector" module, commit be090b1 (branch f1/196-oki-pantalla-suscriptor),
// src/oki-lector/comprobantes/empatar.ts (`empatarComprobante`) and the amount check of
// `LectorComprobanteReal.conciliar` in lector-real.ts. Rule order is the original one:
// confidence -> tracking key already used -> date window -> amount. See NOTICE for the differences.

import type { Cobro } from "./libro";
import type { Politica } from "./politica";

/** What the reader extracted. `null` means "not readable in the image" (never guessed). */
export interface LecturaComprobante {
  monto: number | null;
  /** YYYY-MM-DD */
  fecha: string | null;
  banco: string | null;
  claveRastreo: string | null;
  /**
   * Independent second reading of the tracking key (a separate model call that asks for the key only).
   * `undefined`: no second reading was made. `null`: it was attempted and gave nothing (empty answer or failed call).
   */
  claveSegunda?: string | null;
  /** True when the OWNER confirmed or corrected the key by hand after the two readings did not match. */
  claveConfirmada?: boolean;
  /** 0..1, self-reported by the model. */
  confianza: number;
}

export type Motivo =
  | "cobro_sin_saldo"
  | "lectura_incompleta"
  | "confianza_baja"
  | "clave_ya_usada"
  | "clave_por_revisar"
  | "fecha_fuera_de_ventana"
  | "monto_distinto_al_saldo";

export type IdVerificacion = "confianza" | "clave" | "fecha" | "monto";

/** Language-neutral explanation of one check; the UI turns it into text in the user's language. */
export type Detalle =
  | { tipo: "confianza"; valor: number; minimo: number }
  | { tipo: "clave_libre"; doble?: true }
  | { tipo: "clave_usada"; clave: string }
  | { tipo: "clave_por_revisar"; primera: string; segunda: string | null; coincideUsada: boolean }
  | { tipo: "clave_confirmada"; clave: string }
  | { tipo: "clave_ilegible" }
  | { tipo: "fecha"; fecha: string; dias: number; maximo: number; vencimiento: string }
  | { tipo: "fecha_ilegible" }
  | { tipo: "monto_ok" }
  | { tipo: "monto_distinto"; leido: number; saldo: number }
  | { tipo: "monto_ilegible" }
  | { tipo: "sin_saldo" };

export interface Verificacion {
  id: IdVerificacion;
  estado: "ok" | "falla" | "sin_datos";
  detalle: Detalle;
}

export interface Evaluacion {
  estado: "por_confirmar" | "sospechoso";
  motivo?: Motivo;
  verificaciones: Verificacion[];
}

/** Tracking keys are compared without spaces and case: "abc 123" and "ABC123" are the same key. */
export function normalizarClave(clave: string): string {
  return clave.replace(/\s+/g, "").toUpperCase();
}

const centavos = (valor: number): number => Math.round(valor * 100);

function diasEntre(a: string, b: string): number {
  return Math.abs((Date.parse(a) - Date.parse(b)) / 86_400_000);
}

const MOTIVO_POR_VERIFICACION: Record<IdVerificacion, Motivo> = {
  confianza: "confianza_baja",
  clave: "clave_ya_usada",
  fecha: "fecha_fuera_de_ventana",
  monto: "monto_distinto_al_saldo",
};

/**
 * The tracking-key check. The key is read TWICE (second call asks for the key only) and the two readings must agree:
 * a one-character slip (measured: an extra "0", confidence 0.95) would otherwise look like a brand-new key and the
 * double-use rule could not see it. Order: key already used -> readings differ (or the second one failed) ->
 * confirmed by the owner -> ok. A key the owner confirmed or corrected counts as ONE reading, still checked for reuse.
 */
function verificarClave(lectura: LecturaComprobante, clavesUsadas: readonly string[]): Verificacion {
  if (lectura.claveRastreo === null) return { id: "clave", estado: "sin_datos", detalle: { tipo: "clave_ilegible" } };
  const usadas = new Set(clavesUsadas.map(normalizarClave));
  const primera = normalizarClave(lectura.claveRastreo);
  if (usadas.has(primera)) return { id: "clave", estado: "falla", detalle: { tipo: "clave_usada", clave: lectura.claveRastreo } };
  if (lectura.claveConfirmada === true) return { id: "clave", estado: "ok", detalle: { tipo: "clave_confirmada", clave: lectura.claveRastreo } };
  const segunda = lectura.claveSegunda;
  if (segunda === undefined) return { id: "clave", estado: "ok", detalle: { tipo: "clave_libre" } };
  if (segunda === null || normalizarClave(segunda) !== primera) {
    return {
      id: "clave",
      estado: "falla",
      detalle: { tipo: "clave_por_revisar", primera: lectura.claveRastreo, segunda, coincideUsada: segunda !== null && usadas.has(normalizarClave(segunda)) },
    };
  }
  return { id: "clave", estado: "ok", detalle: { tipo: "clave_libre", doble: true } };
}

/** The reading after the owner confirmed or corrected the key: the typed key becomes the only reading. */
export function conClaveConfirmada(lectura: LecturaComprobante, clave: string): LecturaComprobante {
  const { claveSegunda: _descartada, ...resto } = lectura;
  return { ...resto, claveRastreo: clave, claveConfirmada: true };
}

/**
 * Evaluates one receipt reading against one charge.
 * `clavesUsadas` = tracking keys of receipts the owner already approved (normalized or not).
 * Every check is always computed (so the screen can show all of them); `motivo` is the first one
 * that does not pass, in the original order.
 */
export function evaluarComprobante(
  lectura: LecturaComprobante,
  cobro: Cobro,
  politica: Politica,
  clavesUsadas: readonly string[] = [],
): Evaluacion {
  if (cobro.estado === "pagado" || cobro.saldo <= 0) {
    return {
      estado: "sospechoso",
      motivo: "cobro_sin_saldo",
      verificaciones: [{ id: "monto", estado: "falla", detalle: { tipo: "sin_saldo" } }],
    };
  }

  const verificaciones: Verificacion[] = [];

  verificaciones.push({
    id: "confianza",
    estado: lectura.confianza >= politica.confianzaMinima ? "ok" : "falla",
    detalle: { tipo: "confianza", valor: lectura.confianza, minimo: politica.confianzaMinima },
  });

  verificaciones.push(verificarClave(lectura, clavesUsadas));

  if (lectura.fecha === null || Number.isNaN(Date.parse(lectura.fecha))) {
    verificaciones.push({ id: "fecha", estado: "sin_datos", detalle: { tipo: "fecha_ilegible" } });
  } else {
    const dias = diasEntre(lectura.fecha, cobro.vencimiento);
    verificaciones.push({
      id: "fecha",
      estado: dias <= politica.ventanaComprobanteDias ? "ok" : "falla",
      detalle: { tipo: "fecha", fecha: lectura.fecha, dias, maximo: politica.ventanaComprobanteDias, vencimiento: cobro.vencimiento },
    });
  }

  if (lectura.monto === null) {
    verificaciones.push({ id: "monto", estado: "sin_datos", detalle: { tipo: "monto_ilegible" } });
  } else {
    verificaciones.push(
      centavos(lectura.monto) === centavos(cobro.saldo)
        ? { id: "monto", estado: "ok", detalle: { tipo: "monto_ok" } }
        : { id: "monto", estado: "falla", detalle: { tipo: "monto_distinto", leido: lectura.monto, saldo: cobro.saldo } },
    );
  }

  const primera = verificaciones.find((v) => v.estado !== "ok");
  if (!primera) return { estado: "por_confirmar", verificaciones };
  return {
    estado: "sospechoso",
    motivo: primera.estado === "sin_datos" ? "lectura_incompleta" : primera.detalle.tipo === "clave_por_revisar" ? "clave_por_revisar" : MOTIVO_POR_VERIFICACION[primera.id],
    verificaciones,
  };
}

export class ErrorAprobacion extends Error {
  constructor(readonly motivo: Motivo | "no_aprobable") {
    super(motivo);
    this.name = "ErrorAprobacion";
  }
}

/**
 * The owner approves ("Tú apruebas"). Only a receipt the rules cleared (`por_confirmar`) can be approved, and the
 * double-use check is run again at approval time, because another receipt may have been approved in between.
 * Returns the updated charge and the normalized tracking key to register as used.
 */
export function aprobarPago(
  cobro: Cobro,
  lectura: LecturaComprobante,
  politica: Politica,
  clavesUsadas: readonly string[],
): { cobro: Cobro; claveUsada: string } {
  const evaluacion = evaluarComprobante(lectura, cobro, politica, clavesUsadas);
  if (evaluacion.estado !== "por_confirmar" || lectura.claveRastreo === null) {
    throw new ErrorAprobacion(evaluacion.motivo ?? "no_aprobable");
  }
  return {
    cobro: { ...cobro, estado: "pagado", saldo: 0 },
    claveUsada: normalizarClave(lectura.claveRastreo),
  };
}
