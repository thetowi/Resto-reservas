import type { Mesa } from "./types";

// Croquis de ubicación (impresión, ver components/ReporteCroquis.tsx): ordena
// las mesas del Mapa del salón en una grilla chica, respetando dónde está
// cada una (filas de arriba a abajo, columnas de izquierda a derecha), para
// que entren todas en media hoja con su número legible. No es a escala.

export interface CeldaCroquis {
  mesa: Mesa;
  col: number;
  fila: number;
}

export interface GrillaCroquis {
  celdas: CeldaCroquis[];
  columnas: number;
  filas: number;
}

// Mismo tamaño que dibuja PlanoSalon (ladoDeCapacidad / mesas cuadradas de
// cuadrados de 2 pegados), para tomar el centro de cada mesa.
function medidas(m: Mesa) {
  if (m.forma === "cuadrada" && m.capacidad > 2) {
    const n = Math.ceil(m.capacidad / 2);
    const largo = n * 46 + (n - 1) * 4;
    return m.rotacion === 90 || m.rotacion === 270 ? { ancho: 46, alto: largo } : { ancho: largo, alto: 46 };
  }
  const lado = Math.min(84, Math.max(46, 30 + m.capacidad * 5));
  return { ancho: lado, alto: lado };
}

/**
 * La mesa en el lugar donde quedó para el evento de ese turno (Ubicaciones,
 * posXTurno/posYTurno), si se corrió; si no, la misma mesa.
 */
export function lugarDelTurno(m: Mesa): Mesa {
  return m.posXTurno != null && m.posYTurno != null ? { ...m, posX: m.posXTurno, posY: m.posYTurno } : m;
}

function centro(mesa: Mesa) {
  const m = lugarDelTurno(mesa);
  // Sin posición en el plano: la misma grilla que usa PlanoSalon de arranque.
  const x = m.posX ?? 40 + (m.orden % 8) * 110;
  const y = m.posY ?? 40 + Math.floor(m.orden / 8) * 110;
  const d = medidas(m);
  return { x: x + d.ancho / 2, y: y + d.alto / 2 };
}

// Agrupa valores cercanos: un grupo nuevo cuando el salto con el anterior
// pasa el umbral. Devuelve el índice de grupo de cada valor (en su orden).
function agrupar(valores: number[], umbral: number) {
  const orden = valores.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const grupo = new Array<number>(valores.length);
  let g = 0;
  orden.forEach((x, k) => {
    if (k > 0 && x.v - orden[k - 1].v > umbral) g++;
    grupo[x.i] = g;
  });
  return grupo;
}

export function grillaCroquis(mesas: Mesa[]): GrillaCroquis {
  const visibles = mesas.filter((m) => m.capacidad > 0);
  if (visibles.length === 0) return { celdas: [], columnas: 0, filas: 0 };
  const centros = visibles.map(centro);
  const filas = agrupar(
    centros.map((c) => c.y),
    34,
  );
  const cols = agrupar(
    centros.map((c) => c.x),
    40,
  );

  // Si dos mesas caen en la misma celda, la segunda se corre a la derecha.
  const ocupadas = new Set<string>();
  const celdas: CeldaCroquis[] = [];
  const porPosicion = visibles.map((m, i) => ({ m, i })).sort((a, b) => filas[a.i] - filas[b.i] || centros[a.i].x - centros[b.i].x);
  for (const { m, i } of porPosicion) {
    let col = cols[i];
    while (ocupadas.has(`${col}:${filas[i]}`)) col++;
    ocupadas.add(`${col}:${filas[i]}`);
    celdas.push({ mesa: m, col, fila: filas[i] });
  }
  return {
    celdas,
    columnas: Math.max(...celdas.map((c) => c.col)) + 1,
    filas: Math.max(...celdas.map((c) => c.fila)) + 1,
  };
}

/** «12» antes que «12B» y que «13»; «L2» antes que «L10». */
export const compararCodigos = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });

/** Número de habitación si Hab / Tel empieza con «Hab» («Hab 214 · 11 5555…» → «214»). */
export function habitacionDe(habTel: string | null | undefined): string | null {
  const m = habTel?.match(/^\s*hab(?:itaci[oó]n)?\.?\s*([\w-]+)/i);
  return m ? m[1] : null;
}
