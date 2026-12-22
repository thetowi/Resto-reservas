import type { Mesa, Reserva } from "./types";

// Punteras: una silla de más en la punta de una mesa. Una mesa armada
// tiene dos puntas, así que lleva hasta 2: una de 4 pasa a 5 o 6. Una mesa
// larga (mesas pegadas en Ubicaciones, o las varias mesas de una misma
// reserva, que se juntan) también lleva hasta 2, por más mesas que tenga.
//
// Una mesa agregada para un evento puede traer punteras puestas a mano
// (Mesa.punteras, «fijas»): cuentan como lugares desde el principio y
// ocupan puntas, así que las automáticas completan hasta 2 como mucho.
//
// Las automáticas no se cargan ni se guardan: salen solas de cómo está sentado el turno
// (opción A del mockup «Claude outputs/capax-punteras.html», «Se agregan
// solas»). Si a una reserva le faltan 1 o 2 lugares, su mesa lleva las
// punteras que hagan falta y la reserva entra. Si ni con 2 punteras
// alcanza, no se agrega ninguna y queda el aviso de siempre (⚠ en la
// planilla, «Faltan lugares» en Ubicaciones). Cuando la reserva se va de la
// mesa (o baja el pax), la puntera desaparece sola.

export const MAX_PUNTERAS = 2;

/**
 * Cuántas punteras lleva cada mesa (mismo orden que `capacidades`) para que
 * entren `pax` personas, o null si ni con punteras alcanza. Incluye las
 * puestas a mano (`fijas`, que ya cuentan). Las mesas de una reserva forman
 * una sola mesa armada con dos puntas: la primera puntera automática va en
 * la primera mesa y la segunda en la última; con una sola mesa, las dos van
 * en ella. Una mesa en 0 lugares (base dividida) no lleva.
 */
export function repartirPunteras(pax: number | null | undefined, capacidades: number[], fijas: number[] = []): number[] | null {
  const punteras = capacidades.map((_, i) => fijas[i] ?? 0);
  const yaPuestas = punteras.reduce((a, n) => a + n, 0);
  const falta = (pax ?? 0) - capacidades.reduce((a, c) => a + c, 0) - yaPuestas;
  if (falta <= 0) return punteras;
  const reales = capacidades.flatMap((c, i) => (c > 0 ? [i] : []));
  if (reales.length === 0 || falta > MAX_PUNTERAS - Math.min(yaPuestas, MAX_PUNTERAS)) return null;
  // Las puntas libres de la mesa armada: la primera y la última mesa, si
  // todavía no tienen dos punteras.
  const puntas = [reales[0], reales[reales.length - 1]];
  let quedan = falta;
  for (const i of puntas) {
    if (quedan > 0 && punteras[i] < MAX_PUNTERAS) {
      punteras[i]++;
      quedan--;
    }
  }
  for (const i of puntas) {
    if (quedan > 0 && punteras[i] < MAX_PUNTERAS) {
      punteras[i]++;
      quedan--;
    }
  }
  return quedan > 0 ? null : punteras;
}

/** ¿Entran `pax` personas en estas mesas, contando las punteras? */
export function alcanza(pax: number | null | undefined, capacidades: number[], fijas: number[] = []): boolean {
  return capacidades.length > 0 && repartirPunteras(pax, capacidades, fijas) !== null;
}

export function totalPunteras(punteras: number[] | null): number {
  return punteras ? punteras.reduce((a, n) => a + n, 0) : 0;
}

/**
 * Punteras de cada mesa a partir de las reservas sentadas, más las puestas a
 * mano (`fijasDe`, que se ven aunque la mesa esté libre). Si una mesa figura
 * en más de una reserva, gana la que necesita más. Una reserva con alguna
 * mesa que no está en la lista (la de otro salón) no suma: no se conoce su
 * capacidad.
 */
export function punterasPorMesa<K>(
  sentadas: Iterable<{ pax: number | null; mesas: K[] }>,
  capacidadDe: (id: K) => number | undefined,
  fijasDe: Map<K, number> = new Map(),
): Map<K, number> {
  const mapa = new Map<K, number>();
  for (const [id, n] of fijasDe) if (n > 0) mapa.set(id, n);
  for (const { pax, mesas } of sentadas) {
    if (mesas.length === 0) continue;
    const caps = mesas.map(capacidadDe);
    if (caps.some((c) => c === undefined)) continue;
    const reparto = repartirPunteras(pax, caps as number[], mesas.map((id) => fijasDe.get(id) ?? 0));
    reparto?.forEach((n, i) => {
      if (n > 0) mapa.set(mesas[i], Math.max(mapa.get(mesas[i]) ?? 0, n));
    });
  }
  return mapa;
}

/** Punteras de cada mesa en un turno de la planilla (las retiradas no cuentan: su mesa ya está libre). */
export function punterasDelTurno(reservas: Reserva[], mesas: Mesa[]): Map<number, number> {
  const capacidad = new Map(mesas.map((m) => [m.id, m.capacidad]));
  return punterasPorMesa(
    reservas.filter((r) => !r.retirada).map((r) => ({ pax: r.pax, mesas: r.mesaIds })),
    (id) => capacidad.get(id),
    fijasDeMesas(mesas),
  );
}

/** Punteras puestas a mano de cada mesa que tiene alguna. */
export function fijasDeMesas<K, M extends { id: K; punteras?: number | null }>(mesas: M[]): Map<K, number> {
  return new Map(mesas.filter((m) => (m.punteras ?? 0) > 0).map((m) => [m.id, m.punteras ?? 0]));
}

export type LadoPuntera = "izq" | "der";

/**
 * De qué punta va la puntera de una mesa que lleva una sola y es parte de
 * una reserva con varias mesas: del lado de afuera del grupo (si no, en dos
 * mesas puestas una al lado de la otra quedaría en la unión). `donde` da el
 * centro de cada mesa en el plano y su rotación; el lado es el de la mesa
 * («izq» es su punta izquierda antes de rotarla).
 */
export function ladosPunteras<K>(
  sentadas: Iterable<{ mesas: K[] }>,
  punteras: Map<K, number>,
  donde: (id: K) => { x: number; y: number; rotacion: number } | undefined,
): Map<K, LadoPuntera> {
  const lados = new Map<K, LadoPuntera>();
  for (const { mesas } of sentadas) {
    if (mesas.length < 2 || !mesas.some((id) => punteras.get(id) === 1)) continue;
    const pos = mesas.map(donde);
    if (pos.some((p) => !p)) continue;
    const cx = pos.reduce((t, p) => t + p!.x, 0) / pos.length;
    const cy = pos.reduce((t, p) => t + p!.y, 0) / pos.length;
    mesas.forEach((id, i) => {
      if (punteras.get(id) !== 1) return;
      const p = pos[i]!;
      const r = (-p.rotacion * Math.PI) / 180;
      const afuera = (p.x - cx) * Math.cos(r) - (p.y - cy) * Math.sin(r);
      lados.set(id, afuera > 0 ? "der" : "izq");
    });
  }
  return lados;
}

export function sumaPunteras(mapa: Map<unknown, number>): number {
  let t = 0;
  for (const n of mapa.values()) t += n;
  return t;
}

/** «4p» o, con punteras, «4+1». */
export const etiquetaLugares = (capacidad: number, punteras = 0) => (punteras > 0 ? `${capacidad}+${punteras}` : `${capacidad}p`);

/** «1 puntera» / «2 punteras». */
export const textoPunteras = (n: number) => (n === 1 ? "1 puntera" : `${n} punteras`);

/** Aviso al sumar punteras: «Se agregó 1 puntera a la 12» / «Se agregaron 2 punteras a la 12 + 14». */
export function avisoPunteras(n: number, codigos: string[]): string {
  return `${n === 1 ? "Se agregó" : "Se agregaron"} ${textoPunteras(n)} a la ${codigos.join(" + ")}`;
}
