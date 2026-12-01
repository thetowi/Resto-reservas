import type { PiezaLote } from "@/lib/api";

// Planos «modelo» de los tres salones de Barrancas, tal cual el mockup
// aprobado ("Claude outputs/capax-plano-salon.html", estilo Corporativo):
// paredes, ventanas, ingresos, pisos, pasillos, muebles, pileta… en las
// coordenadas del mockup. Como el mockup se dibujó sobre capturas del plano
// real, para pasarlo al lienzo se usan las mesas como referencia: se busca
// la escala y el corrimiento que mejor llevan el centro de cada mesa del
// mockup al centro de esa misma mesa (por código) en el plano de verdad
// (ver ajustarModelo). Así las piezas caen alrededor de las mesas aunque el
// lienzo tenga otra escala.

interface PiezaModelo {
  tipo: string;
  x: number;
  y: number;
  w: number;
  h: number;
  etiqueta?: string;
  variante?: string;
  rot?: number;
}

export interface PlanoModelo {
  nombre: string;
  // Centro de cada mesa en el mockup, por código.
  mesas: Record<string, [number, number]>;
  piezas: PiezaModelo[];
}

const z = (tipo: string, x: number, y: number, w: number, h: number, o: Partial<PiezaModelo> = {}): PiezaModelo => ({
  tipo,
  x,
  y,
  w,
  h,
  ...o,
});

const RESTAURANT: PlanoModelo = {
  nombre: "Restaurant",
  mesas: {
    "14": [83, 68], "24": [193, 64], "13": [53, 150], "12": [53, 222], "11": [53, 308],
    "23": [150, 150], "22": [150, 222], "21": [150, 308], "33": [240, 150], "32": [240, 222], "31": [240, 308],
    "44": [337, 107], "45": [430, 65], "46": [523, 65], "47": [580, 65], "60": [665, 65],
    "43": [423, 135], "53": [523, 135], "54": [595, 135], "55": [666, 135],
    "42": [440, 222], "52": [555, 222], "41": [440, 308], "51": [555, 308], "40": [440, 393], "50": [555, 393],
  },
  piezas: [
    z("piso", 12, 10, 716, 533, { variante: "madera" }),
    z("piso", 292, 10, 96, 84, { variante: "porcelanato" }),
    z("hall", 296, 430, 432, 113, { etiqueta: "Hall" }),
    z("cocina", 12, 425, 283, 118, { etiqueta: "Cocina" }),
    z("pasillo", 330, 14, 18, 76, { rot: 0 }),
    z("pasillo", 281, 92, 18, 328, { rot: 0 }),
    z("pasillo", 381, 92, 18, 328, { rot: 0 }),
    z("pasillo", 300, 413, 418, 18, { rot: 270 }),
    z("ruta", 297, 250, 8, 160, { etiqueta: "ruta de cocina", rot: 180 }),
    z("aparador", 20, 363, 267, 42, { etiqueta: "Aparador" }),
    z("isla", 306, 192, 68, 106, { etiqueta: "Isla" }),
    z("cava", 622, 178, 100, 230, { etiqueta: "Cava" }),
    z("columna", 329, 144, 22, 22),
    z("columna", 329, 327, 22, 22),
    z("pared", 4, 2, 732, 8),
    z("pared", 4, 543, 732, 8),
    z("pared", 4, 10, 8, 533),
    z("pared", 728, 10, 8, 533),
    z("ventana", 22, 2, 291, 8),
    z("ventana", 365, 2, 351, 8),
    z("ingreso", 320, 2, 38, 8, { etiqueta: "Ingreso principal", rot: 0 }),
    z("puerta", 242, 424, 38, 6, { variante: "doble", rot: 0 }),
    z("puerta", 619, 262, 6, 34, { variante: "simple", rot: 90 }),
  ],
};

const LOBBY: PlanoModelo = {
  nombre: "Lobby bar",
  mesas: {
    L14: [354, 66], L23: [484, 58], L33: [569, 62], L34: [655, 62], L43: [741, 62],
    L22: [484, 128], L12: [355, 153], L32: [572, 166], L42: [685, 161],
    L11: [355, 236], L21: [481, 223], L31: [571, 249], L41: [690, 246],
    L20: [481, 317], L10: [357, 349], L30: [571, 347], L40: [690, 344],
  },
  piezas: [
    z("piso", 205, 6, 601, 434, { variante: "madera" }),
    z("hall", 806, 6, 224, 464, { etiqueta: "Hall del hotel" }),
    z("pasillo", 300, 22, 18, 378, { rot: 180 }),
    z("pasillo", 405, 22, 18, 378, { rot: 180 }),
    z("pasillo", 516, 22, 18, 378, { rot: 180 }),
    z("pasillo", 621, 22, 18, 378, { rot: 180 }),
    z("pasillo", 300, 400, 560, 20, { rot: 90 }),
    z("ruta", 293, 40, 8, 340, { etiqueta: "ruta de la barra", rot: 180 }),
    z("aparador", 207, 16, 26, 408, { etiqueta: "Contrabarra" }),
    z("mueble", 209, 96, 22, 20, { etiqueta: "" }),
    z("mueble", 208, 330, 24, 26, { etiqueta: "" }),
    z("mueble", 208, 358, 24, 26, { etiqueta: "" }),
    z("barra", 262, 12, 28, 398, { etiqueta: "Barra" }),
    z("columna", 459, 153, 49, 47, { variante: "madera" }),
    z("columna", 747, 138, 50, 49, { variante: "madera" }),
    z("columna", 454, 344, 52, 54, { variante: "madera" }),
    z("columna", 740, 334, 50, 55, { variante: "madera" }),
    z("mueble", 984, 96, 38, 202, { etiqueta: "Recepción" }),
    z("pared", 197, -2, 841, 8),
    z("pared", 197, 6, 8, 442),
    z("pared", 197, 440, 617, 8),
    z("pared", 1030, 6, 8, 464),
    z("ventana", 311, -2, 464, 8),
    z("ingreso", 801, 270, 10, 60, { etiqueta: "Ingreso", rot: 90 }),
  ],
};

const banquetasBarra: PiezaModelo[] = [
  ...Array.from({ length: 9 }, (_, k) => z("banqueta", 363 + k * 21.25, 514, 10, 10)),
  ...[552, 574, 596].flatMap((y) => [z("banqueta", 335, y - 5, 10, 10), z("banqueta", 561, y - 5, 10, 10)]),
];

const PILETA: PlanoModelo = {
  nombre: "Pileta",
  mesas: {
    P22: [305, 82], P21: [305, 185], P20: [305, 288],
    P05: [443, 47], P13: [443, 116], P12: [443, 220], P11: [443, 323], P10: [443, 427],
    P04: [541, 47], P03: [541, 116], P02: [541, 220], P01: [541, 358],
  },
  piezas: [
    z("piso", 12, 6, 854, 626, { variante: "piedra" }),
    z("jardin", 22, 10, 214, 412, { etiqueta: "Jardín" }),
    z("piso", 574, 30, 284, 428, { variante: "deck" }),
    z("pileta", 596, 74, 250, 378, { etiqueta: "Pileta" }),
    z("pasillo", 364, 24, 18, 452, { rot: 180 }),
    z("pasillo", 491, 24, 18, 452, { rot: 180 }),
    z("pasillo", 290, 467, 276, 18, { rot: 270 }),
    z("pasillo", 281, 485, 18, 143, { rot: 180 }),
    z("ruta", 449, 488, 8, 22, { etiqueta: "", rot: 180 }),
    ...[[62, 58, 32], [176, 42, 24], [70, 196, 26], [196, 150, 20], [118, 334, 34], [210, 394, 18]].map(([x, y, r]) =>
      z("arbol", x - r, y - r, r * 2, r * 2),
    ),
    ...Array.from({ length: 11 }, (_, k) => z("reposera", 609 + k * 22, 38, 10, 25)),
    ...[150, 230, 310].map((y) => z("reposera", 579, y, 10, 25)),
    z("sombrilla", 655, 36, 28, 28),
    z("sombrilla", 765, 36, 28, 28),
    ...[[614, 394], [617, 412], [630, 424], [648, 428], [667, 426]].map(([x, y]) =>
      z("banqueta", x - 4.5, y - 4.5, 9, 9, { variante: "agua" }),
    ),
    z("barra", 352, 530, 202, 88, { etiqueta: "Acqua Bar" }),
    ...banquetasBarra,
    z("cerco", 570, 22, 292, 4),
    z("cerco", 860, 24, 4, 438),
    z("cerco", 570, 460, 292, 4),
    z("ingreso", 276, 628, 28, 8, { etiqueta: "Acceso", rot: 180 }),
  ],
};

const MODELOS = [RESTAURANT, LOBBY, PILETA];

function normalizar(t: string) {
  return t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** El plano modelo que corresponde a un salón, por su nombre. */
export function modeloDeSalon(nombre: string | undefined): PlanoModelo | null {
  if (!nombre) return null;
  const n = normalizar(nombre);
  if (n.includes("lobby")) return LOBBY;
  if (n.includes("pileta") || n.includes("aqua") || n.includes("acqua") || n.includes("piscina")) return PILETA;
  if (n.includes("restaurant") || n.includes("restaurante")) return RESTAURANT;
  return MODELOS.find((m) => normalizar(m.nombre) === n) ?? null;
}

interface CentroMesa {
  codigo: string;
  cx: number;
  cy: number;
}

/**
 * Pasa el modelo al lienzo de este salón: escala y corrimiento (mínimos
 * cuadrados sobre las mesas que coinciden por código). Null si coinciden
 * menos de 3 mesas.
 */
export function ajustarModelo(modelo: PlanoModelo, mesas: CentroMesa[]): { piezas: PiezaLote[]; coinciden: number } | null {
  const pares = mesas
    .map((m) => ({ q: m, p: modelo.mesas[m.codigo.toUpperCase()] ?? modelo.mesas[m.codigo] }))
    .filter((x): x is { q: CentroMesa; p: [number, number] } => !!x.p);
  if (pares.length < 3) return null;
  const n = pares.length;
  const px = pares.reduce((a, x) => a + x.p[0], 0) / n;
  const py = pares.reduce((a, x) => a + x.p[1], 0) / n;
  const qx = pares.reduce((a, x) => a + x.q.cx, 0) / n;
  const qy = pares.reduce((a, x) => a + x.q.cy, 0) / n;
  let num = 0;
  let den = 0;
  for (const { p, q } of pares) {
    num += (p[0] - px) * (q.cx - qx) + (p[1] - py) * (q.cy - qy);
    den += (p[0] - px) ** 2 + (p[1] - py) ** 2;
  }
  const s = den > 0 ? num / den : 1;
  if (!(s > 0.2 && s < 5)) return null;
  const tx = qx - s * px;
  const ty = qy - s * py;
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    coinciden: n,
    piezas: modelo.piezas.map((pz) => ({
      etiqueta: pz.etiqueta ?? "",
      posX: r(tx + s * pz.x),
      posY: r(ty + s * pz.y),
      ancho: r(s * pz.w),
      alto: r(s * pz.h),
      tipo: pz.tipo,
      variante: pz.variante ?? null,
      rotacion: pz.rot ?? 0,
    })),
  };
}
