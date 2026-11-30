// Pure rendering: state in, HTML string out. Every dynamic value goes through esc() (model output is untrusted).
import { formatoMonto, type Cobro } from "../reglas/libro";
import type { Evaluacion, LecturaComprobante } from "../reglas/motor";
import type { ModoIA } from "../lector/lector-hibrido";
import { lecturaVigente, type Analisis, type Estado, type EstadoMensaje } from "./estado";
import { esc } from "./esc";
import { TEXTOS, type Idioma, type Textos } from "./textos";

const base = (import.meta.env.BASE_URL ?? "/").replace(/\/?$/, "/");
const SDK_MODO: Record<ModoIA, string> = { local_o_nube: "PREFER_ON_DEVICE", solo_local: "ONLY_ON_DEVICE", solo_nube: "ONLY_IN_CLOUD" };

function etiquetaEstado(cobro: Cobro, estado: Estado, t: Textos): { texto: string; clase: string } {
  const a = estado.analisis;
  if (a && a.cobroId === cobro.id && !a.aprobado && a.evaluacion?.estado === "por_confirmar") return { texto: t.estadoCobro.por_confirmar, clase: "pendiente" };
  switch (cobro.estado) {
    case "pagado": return { texto: t.estadoCobro.pagado, clase: "ok" };
    case "vencido": return { texto: t.estadoCobro.vencido, clase: "alerta" };
    case "por_confirmar": return { texto: t.estadoCobro.por_confirmar, clase: "pendiente" };
    default: return { texto: t.estadoCobro.pendiente, clase: "pendiente" };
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

function vistaPasos(estado: Estado, t: Textos): string {
  const actual = pasoActual(estado);
  return `<ol class="pasos" aria-label="${esc(t.pasosEtiqueta)}">${t.pasos
    .map((nombre, i) => `<li class="${i < actual ? "hecho" : i === actual ? "actual" : ""}"${i === actual ? ' aria-current="step"' : ""}><span>${i + 1}</span>${esc(nombre)}</li>`)
    .join("")}</ol>`;
}

function vistaCobros(estado: Estado, t: Textos): string {
  const ocupado = estado.analisis?.fase === "leyendo";
  return `<section class="tarjeta" aria-labelledby="t-cobros">
    <h2 id="t-cobros">${esc(t.cobrosTitulo)} <span class="demo">DEMO</span></h2>
    <ul class="cobros">${estado.cobros
      .map((c) => {
        const e = etiquetaEstado(c, estado, t);
        const sel = estado.seleccionado === c.id;
        return `<li><button class="cobro${sel ? " sel" : ""}" data-accion="seleccionar" data-id="${esc(c.id)}" ${ocupado ? "disabled" : ""} aria-pressed="${sel}">
          <span class="cobro-fila"><strong>${esc(c.cliente)}</strong><span class="monto">${esc(formatoMonto(c.saldo > 0 ? c.saldo : c.monto))}</span></span>
          <span class="cobro-fila chico"><span>${esc(c.concepto)} · ${esc(t.vence)} ${esc(c.vencimiento)}</span><span class="etiqueta ${e.clase}">${esc(e.texto)}</span></span>
          <span class="chico id">${esc(c.id)}</span>
        </button></li>`;
      })
      .join("")}</ul>
  </section>`;
}

function vistaModo(estado: Estado, t: Textos): string {
  const il = estado.iaLocal;
  let estadoLocal = t.iaSinPreparar;
  if (il.fase === "preparando") estadoLocal = t.iaPreparando(il.progreso === null ? null : Math.round(il.progreso * 100));
  if (il.fase === "lista") estadoLocal = t.iaLista;
  if (il.fase === "error") estadoLocal = t.iaError(il.mensaje);
  return `<section class="tarjeta" aria-labelledby="t-ia">
    <h2 id="t-ia">${esc(t.comoSeLee)}</h2>
    <div class="modos" role="radiogroup" aria-label="${esc(t.modoGrupo)}">${(Object.keys(t.modos) as ModoIA[])
      .map((m) => `<label class="modo${estado.modo === m ? " sel" : ""}">
        <input type="radio" name="modo" value="${m}" ${estado.modo === m ? "checked" : ""} data-accion="modo">
        <span><strong>${esc(t.modos[m].titulo)}</strong><small>${esc(t.modos[m].detalle)} <code>${SDK_MODO[m]}</code></small></span>
      </label>`)
      .join("")}</div>
    <div class="fila-ia">
      <button class="secundario" data-accion="preparar" ${il.fase === "preparando" || estado.errorConfig ? "disabled" : ""}>${esc(t.preparar)}</button>
      <span id="ia-estado" class="chico" aria-live="polite">${esc(estadoLocal)}</span>
    </div>
    <p class="chico nota">${esc(t.appCheck[estado.appCheck])}</p>
    ${estado.errorConfig ? `<p class="aviso" role="alert">${esc(t.faltaConfig(estado.errorConfig))}</p>` : ""}
  </section>`;
}

function mb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function vistaLectura(l: LecturaComprobante, camino: string, ms: number, respaldo: string | undefined, reducida: Analisis["reducida"], t: Textos): string {
  const fila = (nombre: string, valor: string | null) =>
    `<tr><th scope="row">${esc(nombre)}</th><td>${valor === null ? `<em class="no-leido">${esc(t.noSeLeyo)}</em>` : esc(valor)}</td></tr>`;
  return `<div class="bloque">
    <h3>${esc(t.lecturaTitulo)} <span class="camino">${esc(camino)}</span></h3>
    <table class="lectura"><tbody>
      ${fila(t.campos.monto, l.monto === null ? null : formatoMonto(l.monto))}
      ${fila(t.campos.fecha, l.fecha)}
      ${fila(t.campos.banco, l.banco)}
      ${fila(t.campos.clave, l.claveRastreo)}
      ${fila(t.campos.confianza, l.confianza.toFixed(2))}
    </tbody></table>
    <p class="chico nota">${(ms / 1000).toFixed(1)} ${esc(t.segundos)} · ${esc(t.soloLee)}</p>
    ${respaldo === undefined ? "" : `<p class="chico nota">${esc(t.respaldoNube)} <small>${esc(t.detalleTecnico)}: ${esc(respaldo)}</small></p>`}
    ${reducida === undefined ? "" : `<p class="chico nota">${esc(t.fotoReducida(mb(reducida.antes), mb(reducida.despues)))}</p>`}
  </div>`;
}

function vistaReglas(ev: Evaluacion, aprobado: boolean, t: Textos): string {
  const icono = { ok: "✓", falla: "✕", sin_datos: "?" } as const;
  const veredicto =
    ev.estado === "por_confirmar"
      ? `<p class="veredicto ok" role="status">${esc(t.reglasOk + (aprobado ? "" : t.faltaAprobacion))}</p>`
      : ev.motivo === "clave_por_revisar"
        ? `<p class="veredicto alerta" role="status">${esc(t.revisarClave)}</p>`
        : `<p class="veredicto alerta" role="status">${esc(t.sospechoso(ev.motivo ? t.motivos[ev.motivo] : t.revisaComprobante))}</p>`;
  return `<div class="bloque">
    <h3>${esc(t.reglasTitulo)}</h3>
    <ul class="reglas">${ev.verificaciones
      .map((v) => `<li class="${v.estado}"><span class="ico" aria-hidden="true">${icono[v.estado]}</span><span><strong>${esc(t.tituloVerificacion[v.id])}</strong><small>${esc(t.detalle(v.detalle))}</small></span></li>`)
      .join("")}</ul>
    ${veredicto}
    ${aprobado ? "" : vistaRevisarClave(ev, t)}
  </div>`;
}

/** The two readings of the key did not match: show both and let the owner confirm or correct the key (nothing is approvable before). */
function vistaRevisarClave(ev: Evaluacion, t: Textos): string {
  const d = ev.verificaciones.map((v) => v.detalle).find((x) => x.tipo === "clave_por_revisar");
  if (d?.tipo !== "clave_por_revisar") return "";
  return `<div class="revisar-clave" role="group" aria-labelledby="t-revisar-clave">
    <h4 id="t-revisar-clave">${esc(t.claveRevisarTitulo)}</h4>
    <p class="chico">${esc(t.claveRevisarAyuda)}</p>
    <dl class="dos-lecturas">
      <div><dt>${esc(t.clavePrimera)}</dt><dd><code>${esc(d.primera)}</code></dd></div>
      <div><dt>${esc(t.claveSegunda)}</dt><dd>${d.segunda === null ? `<em class="no-leido">${esc(t.noSeLeyo)}</em>` : `<code>${esc(d.segunda)}</code>`}</dd></div>
    </dl>
    <label class="chico" for="clave-confirmada">${esc(t.claveCampo)}</label>
    <div class="acciones"><input id="clave-confirmada" type="text" value="${esc(d.primera)}" maxlength="64" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="primario" data-accion="confirmar_clave">${esc(t.claveConfirmar)}</button></div>
  </div>`;
}

function vistaMensaje(m: EstadoMensaje | null, cobro: Cobro | undefined, copiado: boolean, t: Textos): string {
  if (!m || !cobro || m.cobroId !== cobro.id) return "";
  if (m.fase === "redactando") {
    return `<div class="bloque"><h3>${esc(t.mensajeTitulo)}</h3><p class="chico" aria-live="polite"><span class="giro" aria-hidden="true"></span> ${esc(t.redactando)}</p></div>`;
  }
  const b = m.borrador;
  if (!b) return "";
  return `<div class="bloque">
    <h3>${esc(t.mensajeTitulo)} <span class="camino">${esc(t.caminosMensaje[b.origen === "plantilla" ? "no_reportado" : b.camino])}</span></h3>
    <blockquote class="mensaje" lang="es">${esc(b.texto)}</blockquote>
    <p class="chico nota">${esc(t.mensajeEnEspanol)}${b.aviso ? " " + esc(t.avisoMensaje(b.aviso)) : ""}</p>
    <div class="acciones"><button class="secundario" data-accion="copiar">${esc(copiado ? t.copiado : t.copiar)}</button></div>
  </div>`;
}

function vistaAnalisis(a: Analisis, estado: Estado, cobro: Cobro, t: Textos): string {
  let cuerpo = "";
  if (a.fase === "leyendo") {
    const seg = Math.max(0, Math.floor((performance.now() - a.inicio) / 1000));
    cuerpo = `<div class="leyendo-caja">
      <p class="leyendo" aria-live="polite"><span class="giro" aria-hidden="true"></span> ${esc(t.leyendo)} <strong id="tiempo">${esc(t.tiempo(seg))}</strong></p>
      <p class="chico">${esc(t.leyendoNota)}</p>
      ${a.modo === "local_o_nube" ? `<div class="acciones"><button class="secundario" data-accion="usar_nube">${esc(t.usarNube)}</button><span class="chico">${esc(t.usarNubeNota)}</span></div>` : ""}
    </div>`;
  } else if (a.fase === "error") {
    cuerpo = `<p class="aviso" role="alert">${esc(a.error ?? t.errGenerico)}${a.detalleTecnico ? ` <small>${esc(t.detalleTecnico)}: ${esc(a.detalleTecnico)}</small>` : ""}</p>
      <div class="acciones"><button class="secundario" data-accion="descartar">${esc(t.otro)}</button></div>`;
  } else if (a.resultado && a.evaluacion) {
    const puede = a.evaluacion.estado === "por_confirmar" && !a.aprobado;
    const lectura = lecturaVigente(a) ?? a.resultado.lectura;
    cuerpo = `${vistaLectura(lectura, t.caminos[a.resultado.camino], a.resultado.ms, a.resultado.respaldoNube, a.reducida, t)}
      ${vistaReglas(a.evaluacion, a.aprobado, t)}
      ${a.aprobado ? `<p class="veredicto ok" role="status">${esc(t.aprobo(cobro.cliente))}</p>` : ""}
      ${puede ? `<div class="acciones"><button class="primario" data-accion="aprobar">${esc(t.tuApruebas)}</button><button class="secundario" data-accion="descartar">${esc(t.descartar)}</button></div>` : ""}
      ${!puede && !a.aprobado ? `<div class="acciones"><button class="secundario" data-accion="descartar">${esc(t.probarOtro)}</button></div>` : ""}
      ${vistaMensaje(estado.mensaje, cobro, estado.copiado, t)}`;
  }
  return `<div class="analisis">
    <figure class="vista-previa"><img src="${esc(a.vistaPrevia)}" alt="${esc(t.altComprobante(a.nombreArchivo))}"><figcaption class="chico">${esc(a.nombreArchivo)}</figcaption></figure>
    <div class="analisis-cuerpo">${cuerpo}</div>
  </div>`;
}

function vistaEntrada(estado: Estado, cobro: Cobro, t: Textos): string {
  const sinConfig = estado.errorConfig !== null;
  return `<div class="zona" data-zona>
    <p><strong>${esc(t.suba(cobro.cliente, formatoMonto(cobro.saldo)))}</strong></p>
    <p class="chico">${esc(t.subaNota)}</p>
    <div class="acciones">
      <button class="primario" data-accion="subir" ${sinConfig ? "disabled" : ""}>${esc(t.elegirFoto)}</button>
      ${cobro.estado !== "pagado" ? `<button class="secundario" data-accion="recordatorio">${esc(t.recordatorio)}</button>` : ""}
    </div>
    <div class="ejemplos"><span class="chico">${esc(t.sinComprobante)}</span>
      <div class="ejemplos-fila">${t.ejemplos.map((e) => `<button class="ejemplo" data-accion="ejemplo" data-ejemplo="${e.id}" ${sinConfig ? "disabled" : ""}><img src="${base}ejemplos/${e.id}.png" alt="" width="40" height="52" loading="lazy"><span><strong>${esc(e.titulo)}</strong><small>${esc(e.nota)}</small></span></button>`).join("")}</div>
    </div>
  </div>`;
}

function vistaTrabajo(estado: Estado, t: Textos): string {
  const cobro = estado.cobros.find((c) => c.id === estado.seleccionado);
  if (!cobro) return `<section class="tarjeta"><h2>${esc(t.comprobanteTitulo)}</h2><p>${esc(t.elegirCobro)}</p></section>`;
  const resumen = `<p class="resumen">${esc(cobro.concepto)} · ${esc(formatoMonto(cobro.monto))} · ${esc(t.vence)} ${esc(cobro.vencimiento)}</p>`;
  const cabecera = `<h2 id="t-trabajo">${esc(cobro.cliente)} <span class="demo">DEMO</span></h2>${resumen}`;
  if (cobro.estado === "pagado" && !estado.analisis) {
    return `<section class="tarjeta">${cabecera}<p class="veredicto ok">${esc(t.yaPagado)}</p>${vistaMensaje(estado.mensaje, cobro, estado.copiado, t)}</section>`;
  }
  const cuerpo =
    estado.analisis && estado.analisis.cobroId === cobro.id
      ? vistaAnalisis(estado.analisis, estado, cobro, t)
      : `${vistaEntrada(estado, cobro, t)}${vistaMensaje(estado.mensaje, cobro, estado.copiado, t)}`;
  return `<section class="tarjeta" aria-labelledby="t-trabajo">${cabecera}${vistaPasos(estado, t)}${cuerpo}</section>`;
}

function selectorIdioma(actual: Idioma): string {
  return `<div class="idioma" role="group" aria-label="Language / Idioma">${(["es", "en"] as const)
    .map((i) => `<button class="${i === actual ? "sel" : ""}" data-accion="idioma" data-idioma="${i}" aria-pressed="${i === actual}" lang="${i}">${i.toUpperCase()}</button>`)
    .join("")}</div>`;
}

export function vistaApp(estado: Estado): string {
  const t = TEXTOS[estado.idioma];
  return `<div class="banda-demo" role="note"><strong>DEMO</strong> · ${esc(t.banda)}</div>
  <header class="cabecera">
    <img class="marca" src="${base}brand/oki-wordmark.png" alt="${esc(t.marcaAlt)}" width="220" height="107">
    <div class="cabecera-texto"><h1>${esc(t.titulo1)} <span>${esc(t.titulo2)}</span></h1>
    <p>${esc(t.subtitulo)}</p></div>
    ${selectorIdioma(estado.idioma)}
  </header>
  <main class="rejilla">
    <div class="col-izq">${vistaCobros(estado, t)}${vistaModo(estado, t)}</div>
    <div class="col-der">${vistaTrabajo(estado, t)}</div>
  </main>
  <footer class="pie">
    <details class="ayuda"><summary>${esc(t.ayudaTitulo)}</summary>
      <ol>${t.ayudaPasos.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>
      <p class="chico">${esc(t.ayudaNota)} <code>prompt-api-for-gemini-nano-multimodal-input</code> ${esc(t.ayudaNota2)}</p>
    </details>
    <p class="chico">${esc(t.pie)} <button class="enlace" data-accion="reiniciar">${esc(t.reiniciar)}</button></p>
  </footer>`;
}
