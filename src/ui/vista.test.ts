import { describe, expect, it } from "vitest";
import { frasesProhibidasEn } from "../copy/prohibidas";
import { cobrosDemo } from "../reglas/libro";
import { evaluarComprobante, type LecturaComprobante } from "../reglas/motor";
import { politicaDemo } from "../reglas/politica";
import { lecturaVigente, type Analisis, type Estado } from "./estado";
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

/** A reading whose second, key-only reading disagrees (the measured slip: an extra "0") or is missing. */
const lecturaDudosa = (extra: Partial<LecturaComprobante> = {}): LecturaComprobante => lectura({ claveRastreo: "DEMO20261116000000", claveSegunda: "DEMO2026111600000", ...extra });

/** `estadoCon` + what main.ts does after the owner confirms the key: the rules run on the reading the owner confirmed. */
function estadoConfirmado(idioma: "es" | "en", l: LecturaComprobante, clave: string): Estado {
  const e = estadoCon(idioma, l);
  const cobro = e.cobros[0]!;
  const a = { ...e.analisis!, claveConfirmada: clave };
  return { ...e, analisis: { ...a, evaluacion: evaluarComprobante(lecturaVigente(a)!, cobro, politicaDemo, []) } };
}

describe("vistaApp: key read twice", () => {
  it("two readings that differ: no approve button, both readings shown (escaped), the key to confirm, and the «check the key» verdict", () => {
    const html = vistaApp(estadoCon("es", lecturaDudosa({ claveSegunda: '<b onmouseover="x">DEMO2026111600000' })));
    expect(html).not.toContain('data-accion="aprobar"');
    expect(html).toContain('data-accion="confirmar_clave"');
    expect(html).toContain('id="clave-confirmada"');
    expect(html).toContain("Revisar clave");
    expect(html).toContain("Primera lectura");
    expect(html).toContain("Segunda lectura");
    expect(html).toContain("<code>DEMO20261116000000</code>");
    expect(html).not.toContain("<b onmouseover");
    expect(html).toContain("&lt;b onmouseover=&quot;x&quot;&gt;");
    expect(html).toContain('value="DEMO20261116000000"');
    expect(html).not.toContain("Sospechoso");
  });
  it("a second reading that returned nothing is shown as «not read» and also blocks approval", () => {
    const html = vistaApp(estadoCon("es", lecturaDudosa({ claveSegunda: null })));
    expect(html).not.toContain('data-accion="aprobar"');
    expect(html).toContain('data-accion="confirmar_clave"');
    expect(html).toContain('<em class="no-leido">no se leyó</em>');
  });
  it("in English as well", () => {
    const html = vistaApp(estadoCon("en", lecturaDudosa()));
    expect(html).not.toContain('data-accion="aprobar"');
    expect(html).toContain("Check the key");
    expect(html).toContain("First reading");
    expect(html).toContain("Confirm this key");
  });
  it("two readings that match: the key is cleared, approval is offered and there is no key form", () => {
    const html = vistaApp(estadoCon("es", lectura({ claveSegunda: "DEMO2026111600000" })));
    expect(html).toContain('data-accion="aprobar"');
    expect(html).not.toContain("confirmar_clave");
    expect(html).toContain("se leyó dos veces");
  });
  it("after the owner confirms the key, the approve button is offered and shows the owner's key", () => {
    const html = vistaApp(estadoConfirmado("es", lecturaDudosa(), "DEMO2026111600000"));
    expect(html).toContain('data-accion="aprobar"');
    expect(html).not.toContain("confirmar_clave");
    expect(html).toContain("confirmada por ti");
    expect(html).toContain("<td>DEMO2026111600000</td>"); // the table shows the confirmed key, not the model's first reading
    expect(html).not.toContain("DEMO20261116000000");
  });
  it("lecturaVigente: the model's reading until the owner confirms, then the owner's key", () => {
    const base = estadoCon("es", lecturaDudosa()).analisis!;
    expect(lecturaVigente(base)).toBe(base.resultado!.lectura);
    expect(lecturaVigente({ ...base, claveConfirmada: "ABC" })).toMatchObject({ claveRastreo: "ABC", claveConfirmada: true });
    expect(lecturaVigente({ ...base, resultado: undefined })).toBeNull();
  });
  it("no prohibited claim in the key-review screens, in either language", () => {
    for (const idioma of ["es", "en"] as const) {
      for (const l of [lecturaDudosa(), lecturaDudosa({ claveSegunda: null })]) expect(frasesProhibidasEn(vistaApp(estadoCon(idioma, l)))).toEqual([]);
      expect(frasesProhibidasEn(vistaApp(estadoConfirmado(idioma, lecturaDudosa(), "DEMO2026111600000")))).toEqual([]);
    }
  });
});

describe("vistaApp: photo shrunk before reading", () => {
  it("says so, with both sizes in MB, in each language; says nothing when the photo was not shrunk", () => {
    const con = (idioma: "es" | "en") => {
      const e = estadoCon(idioma, lectura());
      return { ...e, analisis: { ...e.analisis!, reducida: { antes: 12.4 * 1024 * 1024, despues: 0.9 * 1024 * 1024 } } };
    };
    expect(vistaApp(con("es"))).toContain("La foto pesaba 12.4 MB y se redujo a 0.9 MB en este navegador antes de leerla.");
    expect(vistaApp(con("en"))).toContain("The photo was 12.4 MB and was shrunk to 0.9 MB in this browser before reading.");
    expect(vistaApp(estadoCon("es", lectura()))).not.toContain("se redujo");
  });
  it("the upload hint no longer promises a hard 8 MB limit", () => {
    expect(vistaApp(estadoCon("es", null))).toContain("Si pesa más de 8 MB, se reduce en este navegador antes de leerla.");
    expect(vistaApp(estadoCon("en", null))).toContain("If it is over 8 MB it is shrunk in this browser before reading.");
  });
});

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
