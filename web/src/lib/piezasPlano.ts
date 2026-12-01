import type { ElementoPlano } from "@/lib/types";

// Piezas del plano del salón (paredes, ventanas, ingresos, pisos, muebles,
// pileta…): cada ElementoPlano es un rectángulo del lienzo y su `tipo` dice
// cómo se dibuja (ver components/PiezaPlano.tsx). Los carteles viejos no
// tienen tipo: se deduce por la etiqueta (ver tipoDe).
// Mockup: "Claude outputs/capax-plano-salon.html" (estilo Corporativo).

export type TipoPieza =
  | "pared"
  | "ventana"
  | "puerta"
  | "ingreso"
  | "columna"
  | "escalon"
  | "piso"
  | "pasillo"
  | "barra"
  | "isla"
  | "aparador"
  | "cava"
  | "mueble"
  | "planta"
  | "banqueta"
  | "ruta"
  | "cocina"
  | "banos"
  | "hall"
  | "jardin"
  | "pileta"
  | "arbol"
  | "reposera"
  | "sombrilla"
  | "cerco"
  | "cartel";

export type GrupoPieza = "estructura" | "pisos" | "muebles" | "zonas" | "exterior";

export const GRUPOS: { grupo: GrupoPieza; nombre: string }[] = [
  { grupo: "estructura", nombre: "Estructura" },
  { grupo: "pisos", nombre: "Pisos" },
  { grupo: "muebles", nombre: "Muebles" },
  { grupo: "zonas", nombre: "Zonas" },
  { grupo: "exterior", nombre: "Exterior" },
];

export const MATERIALES_PISO = [
  { valor: "madera", nombre: "Madera" },
  { valor: "porcelanato", nombre: "Porcelanato" },
  { valor: "ceramico", nombre: "Cerámico" },
  { valor: "piedra", nombre: "Piedra" },
  { valor: "deck", nombre: "Deck" },
  { valor: "cesped", nombre: "Césped" },
  { valor: "alfombra", nombre: "Alfombra" },
] as const;

const VARIANTES: Partial<Record<TipoPieza, { valor: string; nombre: string }[]>> = {
  piso: [...MATERIALES_PISO],
  columna: [
    { valor: "hormigon", nombre: "Lisa" },
    { valor: "madera", nombre: "Revestida en madera" },
  ],
  puerta: [
    { valor: "simple", nombre: "Una hoja" },
    { valor: "doble", nombre: "Dos hojas" },
  ],
  banqueta: [
    { valor: "comun", nombre: "Común" },
    { valor: "agua", nombre: "En el agua" },
  ],
};

interface InfoTipo {
  nombre: string;
  // Lleva nombre visible (Cocina, Barra…); paredes, ventanas o pisos no.
  conNombre: boolean;
  // Tiene sentido "Girar" (para qué lado abre o apunta).
  gira: boolean;
  // Orden de dibujo: primero los pisos y las zonas, arriba la estructura.
  capa: number;
  // Las áreas grandes (pisos, zonas) se seleccionan con un toque antes de
  // poder arrastrarlas, para no moverlas sin querer al acomodar mesas.
  area: boolean;
}

const TIPOS: Record<TipoPieza, InfoTipo> = {
  piso: { nombre: "Piso", conNombre: false, gira: false, capa: 0, area: true },
  jardin: { nombre: "Jardín", conNombre: true, gira: false, capa: 1, area: true },
  hall: { nombre: "Hall", conNombre: true, gira: false, capa: 1, area: true },
  cocina: { nombre: "Cocina", conNombre: true, gira: false, capa: 1, area: true },
  banos: { nombre: "Baños", conNombre: true, gira: false, capa: 1, area: true },
  pileta: { nombre: "Pileta", conNombre: true, gira: false, capa: 2, area: true },
  pasillo: { nombre: "Pasillo", conNombre: false, gira: true, capa: 3, area: false },
  ruta: { nombre: "Ruta de servicio", conNombre: true, gira: true, capa: 3, area: false },
  cartel: { nombre: "Cartel", conNombre: true, gira: false, capa: 4, area: false },
  mueble: { nombre: "Mueble", conNombre: true, gira: false, capa: 4, area: false },
  barra: { nombre: "Barra", conNombre: true, gira: false, capa: 4, area: false },
  isla: { nombre: "Isla", conNombre: true, gira: false, capa: 4, area: false },
  aparador: { nombre: "Aparador", conNombre: true, gira: false, capa: 4, area: false },
  cava: { nombre: "Cava", conNombre: true, gira: false, capa: 4, area: false },
  planta: { nombre: "Planta", conNombre: false, gira: false, capa: 4, area: false },
  banqueta: { nombre: "Banqueta", conNombre: false, gira: false, capa: 5, area: false },
  reposera: { nombre: "Reposera", conNombre: false, gira: false, capa: 4, area: false },
  sombrilla: { nombre: "Sombrilla", conNombre: false, gira: false, capa: 5, area: false },
  arbol: { nombre: "Árbol", conNombre: false, gira: false, capa: 5, area: false },
  escalon: { nombre: "Escalón", conNombre: false, gira: true, capa: 6, area: false },
  cerco: { nombre: "Cerco", conNombre: false, gira: false, capa: 6, area: false },
  pared: { nombre: "Pared", conNombre: false, gira: false, capa: 7, area: false },
  columna: { nombre: "Columna", conNombre: false, gira: false, capa: 7, area: false },
  ventana: { nombre: "Ventana", conNombre: false, gira: false, capa: 8, area: false },
  puerta: { nombre: "Puerta", conNombre: false, gira: true, capa: 8, area: false },
  ingreso: { nombre: "Ingreso", conNombre: true, gira: true, capa: 8, area: false },
};

export function infoTipo(tipo: TipoPieza): InfoTipo {
  return TIPOS[tipo];
}

export function variantesDe(tipo: TipoPieza) {
  return VARIANTES[tipo] ?? null;
}

/** Una pieza de la paleta de «Agregar al plano». */
export interface PiezaPaleta {
  clave: string;
  tipo: TipoPieza;
  grupo: GrupoPieza;
  nombre: string;
  etiqueta: string;
  variante?: string;
  ancho: number;
  alto: number;
}

const p = (
  grupo: GrupoPieza,
  tipo: TipoPieza,
  nombre: string,
  ancho: number,
  alto: number,
  etiqueta = "",
  variante?: string,
): PiezaPaleta => ({ clave: variante ? `${tipo}-${variante}` : tipo, tipo, grupo, nombre, etiqueta, variante, ancho, alto });

export const PALETA: PiezaPaleta[] = [
  p("estructura", "pared", "Pared", 300, 10),
  p("estructura", "ventana", "Ventana", 200, 10),
  p("estructura", "puerta", "Puerta", 40, 10, "", "simple"),
  p("estructura", "ingreso", "Ingreso", 60, 10, "Ingreso"),
  p("estructura", "columna", "Columna", 30, 30),
  p("estructura", "escalon", "Escalón", 80, 30),
  ...MATERIALES_PISO.map((m) => p("pisos", "piso", m.nombre, 300, 200, "", m.valor)),
  p("muebles", "barra", "Barra", 60, 240, "Barra"),
  p("muebles", "isla", "Isla", 70, 110, "Isla"),
  p("muebles", "aparador", "Aparador", 260, 40, "Aparador"),
  p("muebles", "cava", "Cava", 100, 220, "Cava"),
  p("muebles", "mueble", "Mueble", 90, 50, "Mueble"),
  p("muebles", "planta", "Planta", 30, 30),
  p("muebles", "banqueta", "Banqueta", 12, 12, "", "comun"),
  p("zonas", "cocina", "Cocina", 280, 140, "Cocina"),
  p("zonas", "banos", "Baños", 120, 100, "Baños"),
  p("zonas", "hall", "Hall", 200, 300, "Hall"),
  p("zonas", "pasillo", "Pasillo", 40, 240),
  p("zonas", "ruta", "Ruta", 10, 200, "ruta de cocina"),
  p("zonas", "cartel", "Cartel", 90, 60, "Nuevo"),
  p("exterior", "pileta", "Pileta", 260, 400, "Pileta"),
  p("exterior", "jardin", "Jardín", 220, 380, "Jardín"),
  p("exterior", "arbol", "Árbol", 56, 56),
  p("exterior", "reposera", "Reposera", 14, 32),
  p("exterior", "sombrilla", "Sombrilla", 34, 34),
  p("exterior", "cerco", "Cerco", 280, 6),
];

function normalizar(texto: string) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

/** Tipo de un cartel viejo (sin tipo) según lo que dice su etiqueta. */
export function inferirTipo(etiqueta: string): TipoPieza {
  const t = normalizar(etiqueta);
  if (/hotel|hall|lobby|recepcion/.test(t)) return "hall";
  if (t.startsWith("ventan") || t.startsWith("ventanal")) return "ventana";
  if (/^(entrada|ingreso|acceso)/.test(t)) return "ingreso";
  if (t.startsWith("puerta")) return "puerta";
  if (t.startsWith("columna")) return "columna";
  if (t.startsWith("isla")) return "isla";
  if (t.startsWith("mueble") || t.startsWith("aparador")) return "aparador";
  if (t.startsWith("cocina")) return "cocina";
  if (t.startsWith("bodega") || t.startsWith("cava")) return "cava";
  if (t.startsWith("barra")) return "barra";
  if (/jardin|cesped|parque/.test(t)) return "jardin";
  if (/pileta|piscina/.test(t)) return "pileta";
  if (t.startsWith("bano")) return "banos";
  if (t.startsWith("pared")) return "pared";
  if (t.startsWith("pasillo")) return "pasillo";
  if (/escalon|escalera/.test(t)) return "escalon";
  return "cartel";
}

export function tipoDe(elemento: Pick<ElementoPlano, "tipo" | "etiqueta">): TipoPieza {
  const tipo = elemento.tipo as TipoPieza | null | undefined;
  if (tipo && tipo in TIPOS) return tipo;
  return inferirTipo(elemento.etiqueta);
}

/** Las piezas de un salón en el orden en que se dibujan (de abajo hacia arriba). */
export function ordenarPiezas<T extends ElementoPlano>(elementos: T[]): T[] {
  return [...elementos].sort((a, b) => TIPOS[tipoDe(a)].capa - TIPOS[tipoDe(b)].capa || a.id - b.id);
}
