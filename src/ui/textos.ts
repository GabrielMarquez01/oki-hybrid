// All user-facing wording in one place (Spanish). Checked by src/copy/copy.test.ts against copy/prohibidas.ts.
import type { Camino, ModoIA } from "../lector/lector-hibrido";
import type { IdVerificacion, Motivo } from "../reglas/motor";

export const MODOS: Record<ModoIA, { titulo: string; detalle: string; sdk: string }> = {
  local_o_nube: {
    titulo: "Local si se puede",
    detalle: "Usa la IA de este navegador cuando está disponible y, si no, la nube.",
    sdk: "PREFER_ON_DEVICE",
  },
  solo_local: {
    titulo: "Solo en este equipo (modo privado)",
    detalle: "Si no hay IA local disponible, no lee: nunca pasa a la nube.",
    sdk: "ONLY_ON_DEVICE",
  },
  solo_nube: {
    titulo: "Solo nube (para comparar)",
    detalle: "Fuerza el modelo de la nube, aunque haya IA local.",
    sdk: "ONLY_IN_CLOUD",
  },
};

export const CAMINOS: Record<Camino, string> = {
  local: "Leído en este equipo",
  nube: "Leído en la nube",
  no_reportado: "Camino no reportado por el SDK",
};

export const CAMINOS_MENSAJE: Record<Camino, string> = {
  local: "Borrador escrito en este equipo",
  nube: "Borrador escrito en la nube",
  no_reportado: "Borrador de plantilla fija",
};

export const MOTIVOS: Record<Motivo, string> = {
  cobro_sin_saldo: "Este cobro ya está pagado.",
  lectura_incompleta: "No se alcanzó a leer algún dato clave del comprobante.",
  confianza_baja: "La lectura no es lo bastante segura.",
  clave_ya_usada: "Este comprobante ya se usó: tiene la misma clave de rastreo que uno aprobado.",
  fecha_fuera_de_ventana: "La fecha del comprobante no corresponde a este cobro.",
  monto_distinto_al_saldo: "El monto del comprobante no coincide con el saldo del cobro.",
};

export const TITULOS_VERIFICACION: Record<IdVerificacion, string> = {
  confianza: "Lectura segura",
  clave: "Clave de rastreo sin usar",
  fecha: "Fecha dentro de la ventana",
  monto: "Monto igual al saldo",
};

export const PASOS = ["Cobro", "Comprobante", "Lectura", "Reglas", "Tú apruebas", "Mensaje"] as const;

export const EJEMPLOS = [
  { id: "spei-1", titulo: "Ejemplo 1", nota: "Coincide con DEMO-001" },
  { id: "spei-2", titulo: "Ejemplo 2", nota: "Coincide con DEMO-002" },
  { id: "spei-5", titulo: "Ejemplo 3", nota: "Repite la clave del ejemplo 1" },
  { id: "spei-6", titulo: "Ejemplo 4", nota: "Un peso menos que DEMO-001" },
] as const;
