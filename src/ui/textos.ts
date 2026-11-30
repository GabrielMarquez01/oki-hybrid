// All user-facing wording, in Spanish (default for Mexican users) and English (for reviewers).
// Both objects have the same shape (`Textos` is derived from `es`, so `en` cannot miss a key).
// Both are scanned by src/copy/copy.test.ts against copy/prohibidas.ts (contract C11).
// Messages DRAFTED FOR THE CLIENT (ia/mensaje.ts) are always Spanish: the demo's clients are Mexican.
import type { Camino, ModoIA } from "../lector/lector-hibrido";
import type { TipoFallo } from "../lector/parser";
import type { Detalle, IdVerificacion, Motivo } from "../reglas/motor";

export type Idioma = "es" | "en";

const es = {
  idioma: "es" as Idioma,
  nombreIdioma: "Español",
  banda: "Todos los datos son ficticios. No subas comprobantes reales.",
  marcaAlt: "OKI de AsisT",
  titulo1: "Revisa tus comprobantes.",
  titulo2: "Tú apruebas.",
  subtitulo: "OKI lee el comprobante, aplica reglas fijas y tú decides. La IA solo lee.",
  cobrosTitulo: "Cobros de la semana",
  vence: "vence",
  estadoCobro: { por_confirmar: "Por confirmar", pagado: "Pagado", vencido: "Vencido", pendiente: "Pendiente" },
  comoSeLee: "Cómo se lee",
  modos: {
    local_o_nube: { titulo: "Local si se puede", detalle: "Usa la IA de este navegador cuando está disponible y, si no, la nube." },
    solo_local: { titulo: "Solo en este equipo (modo privado)", detalle: "Si no hay IA local disponible, no lee: nunca pasa a la nube." },
    solo_nube: { titulo: "Solo nube (para comparar)", detalle: "Fuerza el modelo de la nube, aunque haya IA local." },
  } satisfies Record<ModoIA, { titulo: string; detalle: string }>,
  modoGrupo: "Modo de inferencia",
  preparar: "Preparar IA local",
  iaSinPreparar: "Aún no preparada.",
  iaPreparando: (pct: number | null) => (pct === null ? "Preparando…" : `Preparando… ${pct} %`),
  iaLista: "Lista (si este equipo la admite).",
  iaError: (m: string) => `No se pudo preparar: ${m}`,
  appCheck: {
    depuracion: "App Check: token de depuración (solo desarrollo)",
    recaptcha: "App Check: reCAPTCHA",
    sin_configurar: "App Check: sin configurar (la nube no responderá)",
    simulado: "Modo simulado de desarrollo, sin Firebase",
  },
  faltaConfig: (faltan: string[]) => `Falta configurar Firebase: ${faltan.join(", ")} (ver .env.example).`,
  iniciando: "La app todavía se está iniciando. Intenta de nuevo.",
  lecturaTitulo: "Lo que leyó la IA",
  campos: { monto: "Monto", fecha: "Fecha", banco: "Banco", clave: "Clave de rastreo", confianza: "Confianza" },
  noSeLeyo: "no se leyó",
  soloLee: "La IA solo lee; las reglas de abajo deciden.",
  respaldoNube: "El modelo local falló y esta lectura se hizo en la nube.",
  segundos: "s",
  caminos: { local: "Leído en este equipo", nube: "Leído en la nube", no_reportado: "Camino no reportado por el SDK" } satisfies Record<Camino, string>,
  caminosMensaje: { local: "Borrador escrito en este equipo", nube: "Borrador escrito en la nube", no_reportado: "Borrador de plantilla fija" } satisfies Record<Camino, string>,
  reglasTitulo: "Lo que deciden las reglas",
  tituloVerificacion: { confianza: "Lectura segura", clave: "Clave de rastreo sin usar", fecha: "Fecha dentro de la ventana", monto: "Monto igual al saldo" } satisfies Record<IdVerificacion, string>,
  detalle: (d: Detalle): string => {
    switch (d.tipo) {
      case "confianza": return `Confianza ${d.valor.toFixed(2)} (mínimo ${d.minimo.toFixed(2)}).`;
      case "clave_libre": return d.doble ? "La clave de rastreo se leyó dos veces, las dos coinciden y no se había usado." : "La clave de rastreo no se había usado.";
      case "clave_usada": return `La clave ${d.clave} ya se usó en otro comprobante aprobado.`;
      case "clave_por_revisar":
        return (d.segunda === null
          ? `La segunda lectura de la clave no devolvió nada (primera lectura: ${d.primera}). Compárala con la foto.`
          : `Las dos lecturas de la clave no coinciden: ${d.primera} y ${d.segunda}. Compáralas con la foto.`) +
          (d.coincideUsada ? " Una de las dos ya se usó en otro comprobante aprobado." : "");
      case "clave_confirmada": return `Clave ${d.clave} confirmada por ti.`;
      case "clave_ilegible": return "No se leyó la clave de rastreo: no se puede comprobar que no se haya usado antes.";
      case "fecha": return d.dias <= d.maximo
        ? `Fecha ${d.fecha}: a ${d.dias} día(s) del vencimiento (máximo ${d.maximo}).`
        : `Fecha ${d.fecha}: a ${d.dias} días del vencimiento ${d.vencimiento} (máximo ${d.maximo}).`;
      case "fecha_ilegible": return "No se leyó la fecha del comprobante.";
      case "monto_ok": return "El monto coincide con el saldo del cobro.";
      case "monto_distinto": return `El comprobante dice ${d.leido.toFixed(2)} y el saldo es ${d.saldo.toFixed(2)}.`;
      case "monto_ilegible": return "No se leyó el monto del comprobante.";
      case "sin_saldo": return "Este cobro ya no tiene saldo pendiente.";
    }
  },
  motivos: {
    cobro_sin_saldo: "Este cobro ya está pagado.",
    lectura_incompleta: "No se alcanzó a leer algún dato clave del comprobante.",
    confianza_baja: "La lectura no es lo bastante segura.",
    clave_ya_usada: "Este comprobante ya se usó: tiene la misma clave de rastreo que uno aprobado.",
    clave_por_revisar: "La clave de rastreo se leyó dos veces y no coincide: revísala.",
    fecha_fuera_de_ventana: "La fecha del comprobante no corresponde a este cobro.",
    monto_distinto_al_saldo: "El monto del comprobante no coincide con el saldo del cobro.",
  } satisfies Record<Motivo, string>,
  reglasOk: "Las reglas no encontraron problemas.",
  faltaAprobacion: " Falta tu aprobación.",
  sospechoso: (motivo: string) => `Sospechoso: ${motivo} No se puede aprobar.`,
  revisaComprobante: "revisa el comprobante.",
  revisarClave: "Revisar clave: las dos lecturas no coinciden. Confirma o corrige la clave para poder aprobar.",
  claveRevisarTitulo: "Revisar la clave de rastreo",
  claveRevisarAyuda: "Compárala con la foto. Si hace falta, corrígela; al confirmarla, las reglas se vuelven a aplicar.",
  clavePrimera: "Primera lectura",
  claveSegunda: "Segunda lectura (solo la clave)",
  claveCampo: "Clave de rastreo según la foto",
  claveConfirmar: "Confirmar esta clave",
  pasos: ["Cobro", "Comprobante", "Lectura", "Reglas", "Tú apruebas", "Mensaje"],
  pasosEtiqueta: "Pasos",
  comprobanteTitulo: "Comprobante",
  elegirCobro: "Elige un cobro de la lista para empezar.",
  yaPagado: "Este cobro ya está pagado.",
  suba: (cliente: string, monto: string) => `Sube la foto del comprobante de ${cliente} (${monto}).`,
  subaNota: "JPEG o PNG. Si pesa más de 8 MB, se reduce en este navegador antes de leerla. Arrástrala aquí o elige un archivo. Solo comprobantes ficticios.",
  elegirFoto: "Elegir foto",
  recordatorio: "Redactar recordatorio",
  sinComprobante: "¿Sin comprobante? Usa uno de ejemplo (ficticio):",
  ejemplos: [
    { id: "spei-1", titulo: "Ejemplo 1", nota: "Coincide con DEMO-001" },
    { id: "spei-2", titulo: "Ejemplo 2", nota: "Coincide con DEMO-002" },
    { id: "spei-5", titulo: "Ejemplo 3", nota: "Repite la clave del ejemplo 1" },
    { id: "spei-6", titulo: "Ejemplo 4", nota: "Un peso menos que DEMO-001" },
  ],
  leyendo: "Leyendo el comprobante…",
  leyendoNota: "La IA local puede tardar de unos segundos a varios minutos, según la memoria libre del equipo.",
  tiempo: (seg: number) => `${seg} s`,
  usarNube: "Usar la nube",
  usarNubeNota: "Deja de esperar al modelo local y lee esta foto en la nube.",
  otro: "Intentar con otro",
  aprobo: (cliente: string) => `Aprobaste este pago. ${cliente} queda al corriente.`,
  tuApruebas: "Tú apruebas",
  descartar: "Descartar",
  probarOtro: "Probar con otro comprobante",
  altComprobante: (nombre: string) => `Comprobante subido: ${nombre}`,
  mensajeTitulo: "Mensaje para tu cliente",
  redactando: "Redactando el borrador…",
  copiar: "Copiar mensaje",
  copiado: "Copiado",
  mensajeEnEspanol: "El mensaje al cliente se redacta en español.",
  avisoMensaje: (a: { tipo: "inutilizable" } | { tipo: "fallo"; detalle: string }) =>
    (a.tipo === "inutilizable" ? "La respuesta del modelo no se pudo usar." : `El modelo no respondió (${a.detalle}).`) + " Se usó la plantilla fija.",
  errImagen: "Esa imagen no sirvió: solo JPEG o PNG, y si pesa más de 8 MB tiene que poder reducirse por debajo de ese tamaño.",
  fotoReducida: (antes: string, despues: string) => `La foto pesaba ${antes} MB y se redujo a ${despues} MB en este navegador antes de leerla.`,
  errRespuesta: "La IA no devolvió una lectura válida. Intenta de nuevo con otra foto.",
  errGenerico: "No se pudo leer el comprobante.",
  detalleTecnico: "Detalle técnico",
  fallo: {
    modo_privado: "El modo privado necesita la IA local y este navegador no la tiene lista. Pulsa «Preparar IA local» o cambia de modo.",
    app_check: "El servicio de IA rechazó la solicitud (revisa App Check y la configuración de Firebase).",
    cuota: "El servicio de IA no tiene cuota disponible por ahora. Intenta más tarde.",
    red: "No se pudo conectar con el servicio de IA.",
    otro: "No se pudo completar la lectura.",
  } satisfies Record<TipoFallo, string>,
  ayudaTitulo: "Cómo probar en un minuto",
  ayudaPasos: [
    "Pulsa «Preparar IA local» (solo la primera vez; descarga el modelo del navegador).",
    "Con DEMO-001 elegido, usa «Ejemplo 1»: la IA lee, las reglas dan su veredicto y tú apruebas.",
    "Prueba «Ejemplo 3» sobre otro cobro: repite la clave de rastreo y las reglas lo frenan.",
    "Cambia el modo arriba para comparar la lectura local con la de la nube.",
  ],
  ayudaNota: "La IA local requiere Chrome de escritorio 139 o superior. Si tu Chrome no la ofrece, activa la bandera",
  ayudaNota2: "en chrome://flags y reinicia.",
  pie: "Licencia Apache-2.0. Datos de demostración.",
  reiniciar: "Reiniciar demo",
};

export type Textos = typeof es;

const en: Textos = {
  idioma: "en",
  nombreIdioma: "English",
  banda: "All data is fictitious. Do not upload real receipts.",
  marcaAlt: "OKI by AsisT",
  titulo1: "Check your payment receipts.",
  titulo2: "You approve.",
  subtitulo: "OKI reads the receipt, applies fixed rules, and you decide. The AI only reads.",
  cobrosTitulo: "This week's charges",
  vence: "due",
  estadoCobro: { por_confirmar: "To confirm", pagado: "Paid", vencido: "Overdue", pendiente: "Pending" },
  comoSeLee: "How it reads",
  modos: {
    local_o_nube: { titulo: "On-device if possible", detalle: "Uses this browser's AI when available and falls back to the cloud otherwise." },
    solo_local: { titulo: "This device only (private mode)", detalle: "If no on-device AI is available it does not read: it never falls back to the cloud." },
    solo_nube: { titulo: "Cloud only (to compare)", detalle: "Forces the cloud model even if on-device AI is available." },
  },
  modoGrupo: "Inference mode",
  preparar: "Prepare on-device AI",
  iaSinPreparar: "Not prepared yet.",
  iaPreparando: (pct) => (pct === null ? "Preparing…" : `Preparing… ${pct}%`),
  iaLista: "Ready (if this device supports it).",
  iaError: (m) => `Could not prepare it: ${m}`,
  appCheck: {
    depuracion: "App Check: debug token (development only)",
    recaptcha: "App Check: reCAPTCHA",
    sin_configurar: "App Check: not configured (the cloud will not answer)",
    simulado: "Development simulation mode, no Firebase",
  },
  faltaConfig: (faltan) => `Firebase is not configured: ${faltan.join(", ")} (see .env.example).`,
  iniciando: "The app is still starting. Please try again.",
  lecturaTitulo: "What the AI read",
  campos: { monto: "Amount", fecha: "Date", banco: "Bank", clave: "Tracking key", confianza: "Confidence" },
  noSeLeyo: "not readable",
  soloLee: "The AI only reads; the rules below decide.",
  respaldoNube: "The on-device model failed, so this reading was done in the cloud.",
  segundos: "s",
  caminos: { local: "Read on this device", nube: "Read in the cloud", no_reportado: "Path not reported by the SDK" },
  caminosMensaje: { local: "Draft written on this device", nube: "Draft written in the cloud", no_reportado: "Fixed template draft" },
  reglasTitulo: "What the rules decide",
  tituloVerificacion: { confianza: "Reliable reading", clave: "Tracking key not used before", fecha: "Date within the window", monto: "Amount equals the balance" },
  detalle: (d) => {
    switch (d.tipo) {
      case "confianza": return `Confidence ${d.valor.toFixed(2)} (minimum ${d.minimo.toFixed(2)}).`;
      case "clave_libre": return d.doble ? "The tracking key was read twice, both readings match, and it had not been used." : "The tracking key had not been used.";
      case "clave_usada": return `Key ${d.clave} was already used by another approved receipt.`;
      case "clave_por_revisar":
        return (d.segunda === null
          ? `The second reading of the key returned nothing (first reading: ${d.primera}). Compare it with the photo.`
          : `The two readings of the key do not match: ${d.primera} and ${d.segunda}. Compare them with the photo.`) +
          (d.coincideUsada ? " One of them was already used by another approved receipt." : "");
      case "clave_confirmada": return `Key ${d.clave} confirmed by you.`;
      case "clave_ilegible": return "The tracking key was not readable, so reuse cannot be checked.";
      case "fecha": return d.dias <= d.maximo
        ? `Date ${d.fecha}: ${d.dias} day(s) from the due date (maximum ${d.maximo}).`
        : `Date ${d.fecha}: ${d.dias} days from the due date ${d.vencimiento} (maximum ${d.maximo}).`;
      case "fecha_ilegible": return "The receipt date was not readable.";
      case "monto_ok": return "The amount matches the charge's balance.";
      case "monto_distinto": return `The receipt says ${d.leido.toFixed(2)} and the balance is ${d.saldo.toFixed(2)}.`;
      case "monto_ilegible": return "The receipt amount was not readable.";
      case "sin_saldo": return "This charge has no balance left.";
    }
  },
  motivos: {
    cobro_sin_saldo: "This charge is already paid.",
    lectura_incompleta: "A key field of the receipt could not be read.",
    confianza_baja: "The reading is not reliable enough.",
    clave_ya_usada: "This receipt was already used: same tracking key as an approved one.",
    clave_por_revisar: "The tracking key was read twice and the readings do not match: check it.",
    fecha_fuera_de_ventana: "The receipt date does not match this charge.",
    monto_distinto_al_saldo: "The receipt amount does not match the charge's balance.",
  },
  reglasOk: "The rules found no problems.",
  faltaAprobacion: " Your approval is missing.",
  sospechoso: (motivo) => `Suspicious: ${motivo} It cannot be approved.`,
  revisaComprobante: "check the receipt.",
  revisarClave: "Check the key: the two readings do not match. Confirm or correct the key to be able to approve.",
  claveRevisarTitulo: "Check the tracking key",
  claveRevisarAyuda: "Compare it with the photo. Correct it if needed; once you confirm it, the rules run again.",
  clavePrimera: "First reading",
  claveSegunda: "Second reading (key only)",
  claveCampo: "Tracking key as shown in the photo",
  claveConfirmar: "Confirm this key",
  pasos: ["Charge", "Receipt", "Reading", "Rules", "You approve", "Message"],
  pasosEtiqueta: "Steps",
  comprobanteTitulo: "Receipt",
  elegirCobro: "Pick a charge from the list to start.",
  yaPagado: "This charge is already paid.",
  suba: (cliente, monto) => `Upload the receipt photo from ${cliente} (${monto}).`,
  subaNota: "JPEG or PNG. If it is over 8 MB it is shrunk in this browser before reading. Drag it here or choose a file. Fictitious receipts only.",
  elegirFoto: "Choose photo",
  recordatorio: "Draft a reminder",
  sinComprobante: "No receipt at hand? Use a sample (fictitious):",
  ejemplos: [
    { id: "spei-1", titulo: "Sample 1", nota: "Matches DEMO-001" },
    { id: "spei-2", titulo: "Sample 2", nota: "Matches DEMO-002" },
    { id: "spei-5", titulo: "Sample 3", nota: "Repeats the key of sample 1" },
    { id: "spei-6", titulo: "Sample 4", nota: "One peso less than DEMO-001" },
  ],
  leyendo: "Reading the receipt…",
  leyendoNota: "On-device AI can take from a few seconds to several minutes, depending on the device's free memory.",
  tiempo: (seg) => `${seg} s`,
  usarNube: "Use the cloud",
  usarNubeNota: "Stop waiting for the on-device model and read this photo in the cloud.",
  otro: "Try another one",
  aprobo: (cliente) => `You approved this payment. ${cliente} is up to date.`,
  tuApruebas: "You approve",
  descartar: "Discard",
  probarOtro: "Try another receipt",
  altComprobante: (nombre) => `Uploaded receipt: ${nombre}`,
  mensajeTitulo: "Message for your client",
  redactando: "Drafting the message…",
  copiar: "Copy message",
  copiado: "Copied",
  mensajeEnEspanol: "The client message is drafted in Spanish.",
  avisoMensaje: (a) => (a.tipo === "inutilizable" ? "The model's answer could not be used." : `The model did not answer (${a.detalle}).`) + " The fixed template was used.",
  errImagen: "That image could not be used: only JPEG or PNG, and if it is over 8 MB it has to shrink below that size.",
  fotoReducida: (antes, despues) => `The photo was ${antes} MB and was shrunk to ${despues} MB in this browser before reading.`,
  errRespuesta: "The AI did not return a valid reading. Try again with another photo.",
  errGenerico: "The receipt could not be read.",
  detalleTecnico: "Technical detail",
  fallo: {
    modo_privado: "Private mode needs on-device AI and this browser does not have it ready. Press \"Prepare on-device AI\" or change the mode.",
    app_check: "The AI service rejected the request (check App Check and the Firebase configuration).",
    cuota: "The AI service has no quota available right now. Try again later.",
    red: "Could not reach the AI service.",
    otro: "The reading could not be completed.",
  },
  ayudaTitulo: "How to try it in one minute",
  ayudaPasos: [
    "Press \"Prepare on-device AI\" (first time only; it downloads the browser's model).",
    "With DEMO-001 selected, use \"Sample 1\": the AI reads, the rules give their verdict, and you approve.",
    "Try \"Sample 3\" on another charge: it repeats the tracking key and the rules stop it.",
    "Change the mode above to compare the on-device reading with the cloud one.",
  ],
  ayudaNota: "On-device AI needs desktop Chrome 139 or newer. If your Chrome does not offer it, enable the flag",
  ayudaNota2: "in chrome://flags and restart.",
  pie: "Apache-2.0 license. Demo data.",
  reiniciar: "Reset demo",
};

export const TEXTOS: Record<Idioma, Textos> = { es, en };

/** `?lang=` wins, then the saved choice, then the browser language (Spanish only for es-*; English otherwise). */
export function detectarIdioma(busqueda: string, guardado: string | null, navegador: string): Idioma {
  const pedido = new URLSearchParams(busqueda).get("lang");
  if (pedido === "es" || pedido === "en") return pedido;
  if (guardado === "es" || guardado === "en") return guardado;
  return /^es\b/i.test(navegador) ? "es" : "en";
}
