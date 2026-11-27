// Demo ledger. Every record is fictitious and carries the DEMO marker (same convention as the original:
// ids start with "DEMO-" and client names with "DEMO "). Due dates are fixed (not relative to today) so the
// bundled sample receipts (dated 2026-11-16) behave the same whenever someone tries the app.

export type EstadoCobro = "pendiente" | "vencido" | "por_confirmar" | "pagado";

export interface Cobro {
  id: string;
  cliente: string;
  concepto: string;
  monto: number;
  saldo: number;
  moneda: "MXN";
  /** YYYY-MM-DD */
  vencimiento: string;
  estado: EstadoCobro;
  demo: true;
}

export function cobrosDemo(): Cobro[] {
  const c = (
    id: string,
    cliente: string,
    concepto: string,
    monto: number,
    vencimiento: string,
    estado: EstadoCobro,
  ): Cobro => ({
    id,
    cliente,
    concepto,
    monto,
    saldo: estado === "pagado" ? 0 : monto,
    moneda: "MXN",
    vencimiento,
    estado,
    demo: true,
  });
  return [
    c("DEMO-001", "DEMO Persona Nube", "Mensualidad de taller", 1307.47, "2026-11-15", "vencido"),
    c("DEMO-002", "DEMO Alma", "Clases de noviembre", 1334.47, "2026-11-14", "vencido"),
    c("DEMO-003", "DEMO Bruno", "Paquete de sesiones", 1361.47, "2026-11-20", "pendiente"),
    c("DEMO-004", "DEMO Cora", "Renta de espacio", 1388.47, "2026-11-18", "pendiente"),
    c("DEMO-005", "DEMO Dario", "Anticipo de proyecto", 2500, "2026-11-05", "vencido"),
    c("DEMO-006", "DEMO Fabio", "Taller de fin de mes", 450, "2026-11-10", "pagado"),
  ];
}

export function formatoMonto(valor: number): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(valor);
}
