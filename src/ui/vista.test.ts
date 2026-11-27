import { describe, expect, it } from "vitest";
import { frasesProhibidasEn } from "../copy/prohibidas";
import { cobrosDemo } from "../reglas/libro";
import { evaluarComprobante, type LecturaComprobante } from "../reglas/motor";
import { politicaDemo } from "../reglas/politica";
import type { Analisis, Estado } from "./estado";
import { vistaApp } from "./vista";

const lectura = (extra: Partial<LecturaComprobante> = {}): LecturaComprobante => ({
  monto: 1307.47, fecha: "2026-11-16", banco: "Banco Ejemplo", claveRastreo: "DEMO2026111600000", confianza: 0.95, ...extra,
});

function estadoCon(idioma: "es" | "en", l: LecturaComprobante | null, extra: Partial<Estado> = {}): Estado {
  const cobros = cobrosDemo();
  const cobro = cobros[0]!;
  const analisis: Analisis | null = l
    ? {
        cobroId: cobro.id,
        nombreArchivo: "spei-1.png",
        vistaPrevia: "blob:x",
        fase: "listo",
        modo: "local_o_nube",
        inicio: 0,
        resultado: { lectura: l, camino: "local", ms: 1200, textoCrudo: "{}" },
        evaluacion: evaluarComprobante(l, cobro, politicaDemo, []),
        aprobado: false,
      }
    : null;
  return { cobros, clavesUsadas: [], seleccionado: cobro.id, modo: "local_o_nube", idioma, errorConfig: null, appCheck: "recaptcha", iaLocal: { fase: "sin_preparar" }, analisis, mensaje: null, copiado: false, ...extra };
}

describe("vistaApp", () => {
  it("escapes what the model returned (it is untrusted input)", () => {
    const html = vistaApp(estadoCon("es", lectura({ banco: '<img src=x onerror="alert(1)">', claveRastreo: "<script>alert(2)</script>" })));
    expect(html).not.toContain("<script>alert(2)");
    expect(html).not.toContain('<img src=x onerror');
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("&lt;script&gt;alert(2)&lt;/script&gt;");
  });
  it("shows which path ran, the five fields, the four checks and the approval button", () => {
    const html = vistaApp(estadoCon("es", lectura()));
    expect(html).toContain("Leído en este equipo");
    for (const campo of ["Monto", "Fecha", "Banco", "Clave de rastreo", "Confianza"]) expect(html).toContain(campo);
    expect(html.match(/class="ico"/g)?.length).toBe(4);
    expect(html).toContain('data-accion="aprobar"');
  });
  it("does not offer approval for a suspicious reading", () => {
    const html = vistaApp(estadoCon("es", lectura({ monto: 1 })));
    expect(html).not.toContain('data-accion="aprobar"');
    expect(html).toContain("No se puede aprobar");
  });
  it("renders in English when asked, with the English button and path label", () => {
    const html = vistaApp(estadoCon("en", lectura(), { mensaje: { cobroId: "DEMO-001", tipo: "confirmacion_pago", fase: "listo", borrador: { texto: "Hola, gracias.", origen: "modelo", camino: "nube" } } }));
    expect(html).toContain("You approve");
    expect(html).toContain("Read on this device");
    expect(html).toContain("Draft written in the cloud");
    expect(html).toContain('<blockquote class="mensaje" lang="es">Hola, gracias.</blockquote>'); // client message stays Spanish
    expect(html).toContain("The client message is drafted in Spanish.");
  });
  it("while reading shows the elapsed counter and, only in the default mode, the button to use the cloud", () => {
    const leyendo = (modo: "local_o_nube" | "solo_local" | "solo_nube", idioma: "es" | "en" = "es"): Estado => {
      const e = estadoCon(idioma, null);
      return { ...e, analisis: { cobroId: "DEMO-001", nombreArchivo: "x.png", vistaPrevia: "blob:x", fase: "leyendo", modo, inicio: performance.now() - 42_000, aprobado: false } };
    };
    const html = vistaApp(leyendo("local_o_nube"));
    expect(html).toContain('id="tiempo">42 s<');
    expect(html).toContain('data-accion="usar_nube"');
    expect(html).toContain("Usar la nube");
    expect(vistaApp(leyendo("solo_local"))).not.toContain("usar_nube");
    expect(vistaApp(leyendo("solo_nube"))).not.toContain("usar_nube");
    expect(vistaApp(leyendo("local_o_nube", "en"))).toContain("Use the cloud");
  });
  it("shows a missing-config warning and disables upload and samples", () => {
    const html = vistaApp(estadoCon("es", null, { errorConfig: ["VITE_FIREBASE_API_KEY"] }));
    expect(html).toContain("VITE_FIREBASE_API_KEY");
    expect(html).toMatch(/data-accion="subir" disabled/);
    expect(html).toMatch(/data-accion="ejemplo" data-ejemplo="spei-1" disabled/);
  });
  it("contains no prohibited claim in either language, in any of the main states", () => {
    for (const idioma of ["es", "en"] as const) {
      for (const l of [null, lectura(), lectura({ monto: 1 }), lectura({ claveRastreo: null })]) {
        expect(frasesProhibidasEn(vistaApp(estadoCon(idioma, l)))).toEqual([]);
      }
    }
  });
});
