// Pure rendering: state in, HTML string out. Every dynamic value goes through esc() (model output is untrusted).
import { formatoMonto, type Cobro } from "../reglas/libro";
import type { Evaluacion, LecturaComprobante } from "../reglas/motor";
import type { Analisis, Estado, EstadoMensaje } from "./estado";
import { CAMINOS, CAMINOS_MENSAJE, EJEMPLOS, MODOS, MOTIVOS, PASOS, TITULOS_VERIFICACION } from "./textos";
import type { ModoIA } from "../lector/lector-hibrido";

export function esc(valor: unknown): string {
  return String(valor)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const base = (import.meta.env.BASE_URL ?? "/").replace(/\/?$/, "/");

function etiquetaEstado(cobro: Cobro, estado: Estado): { texto: string; clase: string } {
  const a = estado.analisis;
  if (a && a.cobroId === cobro.id && !a.aprobado && a.evaluacion?.estado === "por_confirmar") return { texto: "Por confirmar", clase: "pendiente" };
  switch (cobro.estado) {
    case "pagado": return { texto: "Pagado", clase: "ok" };
    case "vencido": return { texto: "Vencido", clase: "alerta" };
    case "por_confirmar": return { texto: "Por confirmar", clase: "pendiente" };
    default: return { texto: "Pendiente", clase: "pendiente" };
  }
}

function pasoActual(estado: Estado): number {
  const a = estado.analisis;
  if (!a) return estado.seleccionado ? 1 : 0;
  if (a.fase === "leyendo") return 2;
  if (a.fase === "error") return 1;
  if (a.aprobado) return 5;
  return a.evaluacion?.estado === "por_confirmar" ? 4 : 3;
}

function vistaPasos(estado: Estado): string {
  const actual = pasoActual(estado);
  return `<ol class="pasos" aria-label="Pasos">${PASOS.map(
    (nombre, i) => `<li class="${i < actual ? "hecho" : i === actual ? "actual" : ""}"${i === actual ? ' aria-current="step"' : ""}><span>${i + 1}</span>${esc(nombre)}</li>`,
  ).join("")}</ol>`;
}

function vistaCobros(estado: Estado): string {
  const ocupado = estado.analisis?.fase === "leyendo";
  return `<section class="tarjeta" aria-labelledby="t-cobros">
    <h2 id="t-cobros">Cobros de la semana <span class="demo">DEMO</span></h2>
    <ul class="cobros">${estado.cobros
      .map((c) => {
        const e = etiquetaEstado(c, estado);
        const sel = estado.seleccionado === c.id;
        return `<li><button class="cobro${sel ? " sel" : ""}" data-accion="seleccionar" data-id="${esc(c.id)}" ${ocupado ? "disabled" : ""} aria-pressed="${sel}">
          <span class="cobro-fila"><strong>${esc(c.cliente)}</strong><span class="monto">${esc(formatoMonto(c.saldo > 0 ? c.saldo : c.monto))}</span></span>
          <span class="cobro-fila chico"><span>${esc(c.concepto)} · vence ${esc(c.vencimiento)}</span><span class="etiqueta ${e.clase}">${esc(e.texto)}</span></span>
          <span class="chico id">${esc(c.id)}</span>
        </button></li>`;
      })
      .join("")}</ul>
  </section>`;
}

function vistaModo(estado: Estado): string {
  const il = estado.iaLocal;
  let estadoLocal = "Aún no preparada.";
  if (il.fase === "preparando") estadoLocal = il.progreso === null ? "Preparando…" : `Preparando… ${Math.round(il.progreso * 100)} %`;
  if (il.fase === "lista") estadoLocal = "Lista (si este equipo la admite).";
  if (il.fase === "error") estadoLocal = `No se pudo preparar: ${il.mensaje}`;
  const ac: Record<Estado["appCheck"], string> = {
    depuracion: "App Check: token de depuración (solo desarrollo)",
    recaptcha: "App Check: reCAPTCHA",
    sin_configurar: "App Check: sin configurar (la nube no responderá)",
    simulado: "SIMULADO · solo desarrollo, sin Firebase",
  };
  return `<section class="tarjeta" aria-labelledby="t-ia">
    <h2 id="t-ia">Cómo se lee</h2>
    <div class="modos" role="radiogroup" aria-label="Modo de inferencia">${(Object.keys(MODOS) as ModoIA[])
      .map((m) => `<label class="modo${estado.modo === m ? " sel" : ""}">
        <input type="radio" name="modo" value="${m}" ${estado.modo === m ? "checked" : ""} data-accion="modo">
        <span><strong>${esc(MODOS[m].titulo)}</strong><small>${esc(MODOS[m].detalle)} <code>${esc(MODOS[m].sdk)}</code></small></span>
      </label>`)
      .join("")}</div>
    <div class="fila-ia">
      <button class="secundario" data-accion="preparar" ${il.fase === "preparando" || estado.errorConfig ? "disabled" : ""}>Preparar IA local</button>
      <span id="ia-estado" class="chico" aria-live="polite">${esc(estadoLocal)}</span>
    </div>
    <p class="chico nota">${esc(ac[estado.appCheck])}</p>
    ${estado.errorConfig ? `<p class="aviso" role="alert">${esc(estado.errorConfig)}</p>` : ""}
  </section>`;
}

function vistaLectura(l: LecturaComprobante, camino: string, ms: number): string {
  const fila = (nombre: string, valor: string | null) =>
    `<tr><th scope="row">${esc(nombre)}</th><td>${valor === null ? '<em class="no-leido">no se leyó</em>' : esc(valor)}</td></tr>`;
  return `<div class="bloque">
    <h3>Lo que leyó la IA <span class="camino">${esc(camino)}</span></h3>
    <table class="lectura"><tbody>
      ${fila("Monto", l.monto === null ? null : formatoMonto(l.monto))}
      ${fila("Fecha", l.fecha)}
      ${fila("Banco", l.banco)}
      ${fila("Clave de rastreo", l.claveRastreo)}
      ${fila("Confianza", l.confianza.toFixed(2))}
    </tbody></table>
    <p class="chico nota">${(ms / 1000).toFixed(1)} s · La IA solo lee; las reglas de abajo deciden.</p>
  </div>`;
}

function vistaReglas(ev: Evaluacion, aprobado: boolean): string {
  const icono = { ok: "✓", falla: "✕", sin_datos: "?" } as const;
  const veredicto =
    ev.estado === "por_confirmar"
      ? `<p class="veredicto ok" role="status">Las reglas no encontraron problemas.${aprobado ? "" : " Falta tu aprobación."}</p>`
      : `<p class="veredicto alerta" role="status">Sospechoso: ${esc(ev.motivo ? MOTIVOS[ev.motivo] : "revisa el comprobante.")} No se puede aprobar.</p>`;
  return `<div class="bloque">
    <h3>Lo que deciden las reglas</h3>
    <ul class="reglas">${ev.verificaciones
      .map((v) => `<li class="${v.estado}"><span class="ico" aria-hidden="true">${icono[v.estado]}</span><span><strong>${esc(TITULOS_VERIFICACION[v.id])}</strong><small>${esc(v.detalle)}</small></span></li>`)
      .join("")}</ul>
    ${veredicto}
  </div>`;
}

function vistaMensaje(m: EstadoMensaje | null, cobro: Cobro | undefined, copiado: boolean): string {
  if (!m || !cobro || m.cobroId !== cobro.id) return "";
  if (m.fase === "redactando") {
    return `<div class="bloque"><h3>Mensaje para tu cliente</h3><p class="chico" aria-live="polite"><span class="giro" aria-hidden="true"></span> Redactando el borrador…</p></div>`;
  }
  const b = m.borrador;
  if (!b) return "";
  return `<div class="bloque">
    <h3>Mensaje para tu cliente <span class="camino">${esc(CAMINOS_MENSAJE[b.origen === "plantilla" ? "no_reportado" : b.camino])}</span></h3>
    <blockquote class="mensaje">${esc(b.texto)}</blockquote>
    ${b.aviso ? `<p class="chico nota">${esc(b.aviso)} Se usó la plantilla fija.</p>` : ""}
    <div class="acciones"><button class="secundario" data-accion="copiar">${copiado ? "Copiado" : "Copiar mensaje"}</button></div>
  </div>`;
}

function vistaAnalisis(a: Analisis, estado: Estado, cobro: Cobro): string {
  let cuerpo = "";
  if (a.fase === "leyendo") {
    cuerpo = `<p class="leyendo" aria-live="polite"><span class="giro" aria-hidden="true"></span> Leyendo el comprobante… la primera lectura con IA local puede tardar un poco.</p>`;
  } else if (a.fase === "error") {
    cuerpo = `<p class="aviso" role="alert">${esc(a.error ?? "No se pudo leer el comprobante.")}</p>
      <div class="acciones"><button class="secundario" data-accion="descartar">Intentar con otro</button></div>`;
  } else if (a.resultado && a.evaluacion) {
    const puede = a.evaluacion.estado === "por_confirmar" && !a.aprobado;
    cuerpo = `${vistaLectura(a.resultado.lectura, CAMINOS[a.resultado.camino], a.resultado.ms)}
      ${vistaReglas(a.evaluacion, a.aprobado)}
      ${a.aprobado ? `<p class="veredicto ok" role="status">Aprobaste este pago. ${esc(cobro.cliente)} queda al corriente.</p>` : ""}
      ${puede ? `<div class="acciones"><button class="primario" data-accion="aprobar">Tú apruebas</button><button class="secundario" data-accion="descartar">Descartar</button></div>` : ""}
      ${!puede && !a.aprobado ? `<div class="acciones"><button class="secundario" data-accion="descartar">Probar con otro comprobante</button></div>` : ""}
      ${vistaMensaje(estado.mensaje, cobro, estado.copiado)}`;
  }
  return `<div class="analisis">
    <figure class="vista-previa"><img src="${esc(a.vistaPrevia)}" alt="Comprobante subido: ${esc(a.nombreArchivo)}"><figcaption class="chico">${esc(a.nombreArchivo)}</figcaption></figure>
    <div class="analisis-cuerpo">${cuerpo}</div>
  </div>`;
}

function vistaEntrada(estado: Estado, cobro: Cobro): string {
  const lectura = estado.errorConfig !== null;
  return `<div class="zona" data-zona>
    <p><strong>Sube la foto del comprobante</strong> de ${esc(cobro.cliente)} (${esc(formatoMonto(cobro.saldo))}).</p>
    <p class="chico">JPEG o PNG, hasta 8 MB. Arrástrala aquí o elige un archivo. Solo comprobantes ficticios.</p>
    <div class="acciones">
      <button class="primario" data-accion="subir" ${lectura ? "disabled" : ""}>Elegir foto</button>
      ${cobro.estado !== "pagado" ? `<button class="secundario" data-accion="recordatorio">Redactar recordatorio</button>` : ""}
    </div>
    <div class="ejemplos"><span class="chico">¿Sin comprobante? Usa uno de ejemplo (ficticio):</span>
      <div class="ejemplos-fila">${EJEMPLOS.map((e) => `<button class="ejemplo" data-accion="ejemplo" data-ejemplo="${e.id}" ${lectura ? "disabled" : ""}><img src="${base}ejemplos/${e.id}.png" alt="" width="40" height="52" loading="lazy"><span><strong>${esc(e.titulo)}</strong><small>${esc(e.nota)}</small></span></button>`).join("")}</div>
    </div>
  </div>`;
}

function vistaTrabajo(estado: Estado): string {
  const cobro = estado.cobros.find((c) => c.id === estado.seleccionado);
  if (!cobro) return `<section class="tarjeta"><h2>Comprobante</h2><p>Elige un cobro de la lista para empezar.</p></section>`;
  const cabecera = `<h2>${esc(cobro.cliente)} <span class="demo">DEMO</span></h2>
    <p class="resumen">${esc(cobro.concepto)} · ${esc(formatoMonto(cobro.monto))} · vence ${esc(cobro.vencimiento)}</p>`;
  if (cobro.estado === "pagado" && !estado.analisis) {
    return `<section class="tarjeta">${cabecera}<p class="veredicto ok">Este cobro ya está pagado.</p>${vistaMensaje(estado.mensaje, cobro, estado.copiado)}</section>`;
  }
  const cuerpo = estado.analisis && estado.analisis.cobroId === cobro.id ? vistaAnalisis(estado.analisis, estado, cobro) : `${vistaEntrada(estado, cobro)}${vistaMensaje(estado.mensaje, cobro, estado.copiado)}`;
  return `<section class="tarjeta" aria-labelledby="t-trabajo">${cabecera.replace("<h2>", '<h2 id="t-trabajo">')}${vistaPasos(estado)}${cuerpo}</section>`;
}

export function vistaApp(estado: Estado): string {
  return `<div class="banda-demo" role="note"><strong>DEMO</strong> · Todos los datos son ficticios. No subas comprobantes reales.</div>
  <header class="cabecera">
    <img class="marca" src="${base}brand/oki-wordmark.png" alt="OKI de AsisT" width="220" height="107">
    <div><h1>Revisa tus comprobantes. <span>Tú apruebas.</span></h1>
    <p>OKI lee el comprobante, aplica reglas fijas y tú decides. La IA solo lee.</p></div>
  </header>
  <main class="rejilla">
    <div class="col-izq">${vistaCobros(estado)}${vistaModo(estado)}</div>
    <div class="col-der">${vistaTrabajo(estado)}</div>
  </main>
  <footer class="pie">
    <details class="ayuda"><summary>Cómo probar en un minuto</summary>
      <ol>
        <li>Pulsa «Preparar IA local» (solo la primera vez; descarga el modelo del navegador).</li>
        <li>Con DEMO-001 elegido, usa «Ejemplo 1»: la IA lee, las reglas dan su veredicto y tú apruebas.</li>
        <li>Prueba «Ejemplo 3» sobre otro cobro: repite la clave de rastreo y las reglas lo frenan.</li>
        <li>Cambia el modo arriba para comparar la lectura local con la de la nube.</li>
      </ol>
      <p class="chico">La IA local requiere Chrome de escritorio 139 o superior. Si tu Chrome no la ofrece, activa la bandera <code>prompt-api-for-gemini-nano-multimodal-input</code> en <code>chrome://flags</code> y reinicia.</p>
    </details>
    <p class="chico">Licencia Apache-2.0. Datos de demostración. <button class="enlace" data-accion="reiniciar">Reiniciar demo</button></p>
  </footer>`;
}
