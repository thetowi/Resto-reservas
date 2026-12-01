import type { Turno } from "./types";

// Modo claro / oscuro (ver :root[data-theme="dark"] en globals.css).
// «auto» (lo de siempre): sigue al turno que se está mirando — almuerzo y
// merienda en claro (todavía hay sol), cena en oscuro. Fuera del panel, el
// turno de la hora. Se puede fijar a mano en la barra lateral, por
// dispositivo.
export type ModoTema = "auto" | "claro" | "oscuro";
export type Tema = "light" | "dark";

const CLAVE = "capax-modo";
export const EVENTO_MODO = "capax:modo";

// Mismo corte que lib/turno.ts (antes de las 18: almuerzo o merienda).
export const SCRIPT_TEMA_INICIAL = `
(function () {
  try {
    var modo = localStorage.getItem("${CLAVE}");
    var tema = modo === "oscuro" ? "dark" : modo === "claro" ? "light" : (new Date().getHours() < 18 ? "light" : "dark");
    if (location.pathname.indexOf("/reservar") === 0) tema = "light";
    document.documentElement.dataset.theme = tema;
  } catch (e) {}
})();
`;

export function leerModo(): ModoTema {
  try {
    const m = localStorage.getItem(CLAVE);
    return m === "claro" || m === "oscuro" ? m : "auto";
  } catch {
    return "auto";
  }
}

export function guardarModo(modo: ModoTema) {
  try {
    if (modo === "auto") localStorage.removeItem(CLAVE);
    else localStorage.setItem(CLAVE, modo);
  } catch {
    // sin almacenamiento: vale para esta visita
  }
  window.dispatchEvent(new CustomEvent(EVENTO_MODO, { detail: modo }));
}

export const temaDeTurno = (turno: Turno): Tema => (turno === "cena" ? "dark" : "light");

export function temaActual(): Tema {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

type ConTransicion = Document & { startViewTransition?: (cb: () => void) => unknown };

/**
 * Pasa al tema indicado. Con `desde` (un elemento, ej. el selector de
 * turno) el modo nuevo se abre en círculo desde ahí, como un amanecer o
 * atardecer (View Transitions; sin soporte o con «reducir movimiento»,
 * cambia directo).
 */
export function aplicarTema(tema: Tema, desde?: Element | null) {
  const raiz = document.documentElement;
  if (raiz.dataset.theme === tema) return;
  const doc = document as ConTransicion;
  const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!desde || !doc.startViewTransition || quieto) {
    raiz.dataset.theme = tema;
    return;
  }
  const r = desde.getBoundingClientRect();
  raiz.style.setProperty("--tema-x", `${r.left + r.width / 2}px`);
  raiz.style.setProperty("--tema-y", `${r.top + r.height / 2}px`);
  raiz.classList.add("tema-circulo");
  const t = doc.startViewTransition(() => {
    raiz.dataset.theme = tema;
  }) as { finished?: Promise<unknown> } | undefined;
  t?.finished?.finally(() => raiz.classList.remove("tema-circulo"));
}

/** El tema que corresponde con este modo y este turno. */
export function temaPara(modo: ModoTema, turno: Turno): Tema {
  return modo === "claro" ? "light" : modo === "oscuro" ? "dark" : temaDeTurno(turno);
}
