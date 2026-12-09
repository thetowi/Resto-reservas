// Restricciones dietarias de una reserva (columna «Dieta» de la planilla,
// mockup "Claude outputs/capax-restricciones-dietarias-v2.html"). Mismos
// tipos que la API (Models/DietaReserva.cs); «otra» lleva un texto corto.

export type TipoDieta = "celiaco" | "diabetico" | "lactosa" | "vegano" | "vegetariano" | "frutos_secos" | "sin_sal" | "otra";

export interface Dieta {
  tipo: TipoDieta;
  // Personas de la mesa con esa restricción; 0 = «?», no se sabe cuántos.
  cantidad: number;
}

export const DIETAS: { tipo: TipoDieta; nombre: string; detalle: string }[] = [
  { tipo: "celiaco", nombre: "Celíaco", detalle: "Sin TACC" },
  { tipo: "diabetico", nombre: "Diabético", detalle: "Sin azúcar" },
  { tipo: "lactosa", nombre: "Sin lactosa", detalle: "Intolerante a la lactosa" },
  { tipo: "vegano", nombre: "Vegano", detalle: "Nada de origen animal" },
  { tipo: "vegetariano", nombre: "Vegetariano", detalle: "Sin carne ni pescado" },
  { tipo: "frutos_secos", nombre: "Frutos secos", detalle: "Alergia a frutos secos" },
  { tipo: "sin_sal", nombre: "Sin sal", detalle: "Hipertenso" },
  { tipo: "otra", nombre: "Otra", detalle: "" },
];

export const MAX_POR_DIETA = 99;

/** Nombre para mostrar: el de la lista o, en «otra», el texto que cargaron. */
export function nombreDieta(tipo: TipoDieta, otra?: string | null) {
  if (tipo === "otra" && otra?.trim()) return otra.trim();
  return DIETAS.find((d) => d.tipo === tipo)?.nombre ?? tipo;
}

/** «Celíaco ×2, Sin lactosa»: para títulos, la impresión y lectores de pantalla. */
export function textoDieta(dieta: Dieta[] | null | undefined, otra?: string | null) {
  return (dieta ?? []).map((d) => `${nombreDieta(d.tipo, otra)}${d.cantidad === 0 ? " ×?" : d.cantidad > 1 ? ` ×${d.cantidad}` : ""}`).join(", ");
}

export interface TotalDieta {
  tipo: TipoDieta;
  // Las personas que se saben; sinCantidad: alguna reserva la marcó con «?».
  personas: number;
  sinCantidad: boolean;
  mesas: string[];
}

/** «3», «3+?» o «?» (si ninguna reserva dijo cuántos). */
export function cantidadTotal(t: TotalDieta) {
  if (!t.sinCantidad) return String(t.personas);
  return t.personas > 0 ? `${t.personas}+?` : "?";
}

/** Total del turno por restricción y en qué mesas (para la cocina). */
export function totalesDieta(reservas: { dieta?: Dieta[] | null; mesaCodigos: string[]; nombre: string | null }[]): TotalDieta[] {
  const m = new Map<TipoDieta, TotalDieta>();
  for (const r of reservas) {
    for (const d of r.dieta ?? []) {
      const t = m.get(d.tipo) ?? { tipo: d.tipo, personas: 0, sinCantidad: false, mesas: [] };
      t.personas += d.cantidad;
      if (d.cantidad === 0) t.sinCantidad = true;
      t.mesas.push(r.mesaCodigos.length ? r.mesaCodigos.join("+") : (r.nombre?.split(",")[0]?.trim() || "sin mesa"));
      m.set(d.tipo, t);
    }
  }
  return DIETAS.map((d) => m.get(d.tipo)).filter((t): t is TotalDieta => !!t);
}
