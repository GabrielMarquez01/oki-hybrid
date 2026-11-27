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
  /** 0..1, self-reported by the model. */
  confianza: number;
}

export type Motivo =
  | "cobro_sin_saldo"
  | "lectura_incompleta"
  | "confianza_baja"
  | "clave_ya_usada"
  | "fecha_fuera_de_ventana"
  | "monto_distinto_al_saldo";

export type IdVerificacion = "confianza" | "clave" | "fecha" | "monto";

export interface Verificacion {
  id: IdVerificacion;
  estado: "ok" | "falla" | "sin_datos";
  detalle: string;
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
      verificaciones: [{ id: "monto", estado: "falla", detalle: "Este cobro ya no tiene saldo pendiente." }],
    };
  }

  const verificaciones: Verificacion[] = [];

  verificaciones.push(
    lectura.confianza >= politica.confianzaMinima
      ? { id: "confianza", estado: "ok", detalle: `Confianza ${lectura.confianza.toFixed(2)} (mínimo ${politica.confianzaMinima.toFixed(2)}).` }
      : { id: "confianza", estado: "falla", detalle: `Confianza ${lectura.confianza.toFixed(2)}, menor al mínimo de ${politica.confianzaMinima.toFixed(2)}.` },
  );

  if (lectura.claveRastreo === null) {
    verificaciones.push({ id: "clave", estado: "sin_datos", detalle: "No se leyó la clave de rastreo: no se puede comprobar que no se haya usado antes." });
  } else {
    const usadas = new Set(clavesUsadas.map(normalizarClave));
    verificaciones.push(
      usadas.has(normalizarClave(lectura.claveRastreo))
        ? { id: "clave", estado: "falla", detalle: `La clave ${lectura.claveRastreo} ya se usó en otro comprobante aprobado.` }
        : { id: "clave", estado: "ok", detalle: "La clave de rastreo no se había usado." },
    );
  }

  if (lectura.fecha === null || Number.isNaN(Date.parse(lectura.fecha))) {
    verificaciones.push({ id: "fecha", estado: "sin_datos", detalle: "No se leyó la fecha del comprobante." });
  } else {
    const dias = diasEntre(lectura.fecha, cobro.vencimiento);
    verificaciones.push(
      dias <= politica.ventanaComprobanteDias
        ? { id: "fecha", estado: "ok", detalle: `Fecha ${lectura.fecha}: a ${dias} día(s) del vencimiento (máximo ${politica.ventanaComprobanteDias}).` }
        : { id: "fecha", estado: "falla", detalle: `Fecha ${lectura.fecha}: a ${dias} días del vencimiento ${cobro.vencimiento} (máximo ${politica.ventanaComprobanteDias}).` },
    );
  }

  if (lectura.monto === null) {
    verificaciones.push({ id: "monto", estado: "sin_datos", detalle: "No se leyó el monto del comprobante." });
  } else {
    verificaciones.push(
      centavos(lectura.monto) === centavos(cobro.saldo)
        ? { id: "monto", estado: "ok", detalle: `El monto coincide con el saldo del cobro.` }
        : { id: "monto", estado: "falla", detalle: `El comprobante dice ${lectura.monto.toFixed(2)} y el saldo es ${cobro.saldo.toFixed(2)}.` },
    );
  }

  const primera = verificaciones.find((v) => v.estado !== "ok");
  if (!primera) return { estado: "por_confirmar", verificaciones };
  return {
    estado: "sospechoso",
    motivo: primera.estado === "sin_datos" ? "lectura_incompleta" : MOTIVO_POR_VERIFICACION[primera.id],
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
