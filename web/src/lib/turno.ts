import type { Salon, Turno } from "./types";

// Antes de las 16hs se considera "Almuerzo"; de 16 a 18 "Merienda" (turno
// intermedio del lobby bar — ver Salon.permiteMerienda); de ahi en mas
// "Cena". Regla unica compartida por la pantalla principal (app/page.tsx) y
// el plano (app/plano/page.tsx), para que las dos sigan siempre el mismo
// horario de corte sin poder desincronizarse entre sí.
//
// Esta funcion es agnostica del salon elegido (no sabe si permite merienda o
// no): el caller es quien decide si el resultado "merienda" es valido para
// el salon actual, y si no, cae a turnoPorDefectoSinMerienda.
export function turnoPorDefecto(): Turno {
  const hora = new Date().getHours();
  if (hora < 16) return "almuerzo";
  if (hora < 18) return "merienda";
  return "cena";
}

// Mismo horario de corte de siempre (solo almuerzo/cena), para salones que
// no ofrecen merienda: evita que a esos salones se les proponga por
// default un turno que ni siquiera pueden elegir.
export function turnoPorDefectoSinMerienda(): Turno {
  return new Date().getHours() < 16 ? "almuerzo" : "cena";
}

// Los turnos que ofrece un salón (para los selectores de turno).
export function turnosDelSalon(salon: Salon | null | undefined): Turno[] {
  if (!salon) return ["almuerzo", "cena"];
  const t: Turno[] = [];
  if (salon.ofreceAlmuerzo !== false) t.push("almuerzo");
  if (salon.permiteMerienda) t.push("merienda");
  if (salon.ofreceCena !== false) t.push("cena");
  return t.length > 0 ? t : ["almuerzo", "cena"];
}

// Días de la semana de cada turno de un salón (ver lib/diasSemana.ts:
// bits lunes = 1 … domingo = 64; sin dato = todos).
function diasDe(salon: Salon, turno: Turno): number {
  const d = turno === "almuerzo" ? salon.diasAlmuerzo : turno === "merienda" ? salon.diasMerienda : salon.diasCena;
  return d ?? 127;
}

// Lunes = 0 … domingo = 6 (como los bits de arriba).
function indiceDia(fechaISO: string): number {
  const [y, m, d] = fechaISO.split("-").map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}

/** Los turnos que el salón abre ESE día (los que ofrece y abren ese día de la semana). */
export function turnosDelDia(salon: Salon | null | undefined, fechaISO: string): Turno[] {
  if (!salon) return ["almuerzo", "cena"];
  const i = indiceDia(fechaISO);
  return turnosDelSalon(salon).filter((t) => (diasDe(salon, t) & (1 << i)) !== 0);
}

/** Si el salón abre algún turno ese día. */
export function salonAbreElDia(salon: Salon, fechaISO: string): boolean {
  return turnosDelDia(salon, fechaISO).length > 0;
}
