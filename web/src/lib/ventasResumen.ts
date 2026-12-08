import { GRUPOS_VENDEDOR, type GrupoVendedor, type Vendedor, type VentaEvento } from "./types";

// Cuentas de las ventas de un evento que comparten las estadísticas de la
// pestaña Ventas y el reporte para imprimir (ver ReporteVentasEvento).

export const estaPagada = (v: VentaEvento) => v.pagado > 0 || (v.total === 0 && !!v.metodoPago);
export const paxDe = (v: VentaEvento) => v.adultos + v.menores + v.sinCargo;

export interface TotalesVentas {
  ventas: number;
  conPago: number;
  adultos: number;
  menores: number;
  sinCargo: number;
  comensales: number;
  vendido: number;
  cobrado: number;
  porCobrar: number;
}

export function totalesDe(ventas: VentaEvento[]): TotalesVentas {
  const t = { ventas: ventas.length, conPago: 0, adultos: 0, menores: 0, sinCargo: 0, comensales: 0, vendido: 0, cobrado: 0, porCobrar: 0 };
  for (const v of ventas) {
    if (estaPagada(v)) t.conPago++;
    t.adultos += v.adultos;
    t.menores += v.menores;
    t.sinCargo += v.sinCargo;
    t.vendido += v.total;
    t.cobrado += v.pagado;
    t.porCobrar += Math.max(0, v.total - v.pagado);
  }
  t.comensales = t.adultos + t.menores + t.sinCargo;
  return t;
}

export interface Medio {
  metodo: string;
  pagos: number;
  ventas: number;
  cobrado: number;
}

/** Lo que entró por cada medio de pago: la suma de cada pago con su medio. */
export function porMedio(ventas: VentaEvento[]): Medio[] {
  const m = new Map<string, { pagos: number; ventas: Set<number>; cobrado: number }>();
  for (const v of ventas) {
    for (const p of v.pagos ?? []) {
      const a = m.get(p.metodoPago) ?? { pagos: 0, ventas: new Set<number>(), cobrado: 0 };
      a.pagos++;
      a.ventas.add(v.id);
      a.cobrado += p.monto;
      m.set(p.metodoPago, a);
    }
  }
  return [...m.entries()]
    .map(([metodo, d]) => ({ metodo, pagos: d.pagos, ventas: d.ventas.size, cobrado: d.cobrado }))
    .sort((a, b) => b.cobrado - a.cobrado);
}

export interface Persona {
  id: number;
  nombre: string;
  color: string;
  ventas: number;
  comensales: number;
  vendido: number;
  cobrado: number;
}

export interface Grupo {
  grupo: GrupoVendedor | "sin";
  nombre: string;
  ventas: number;
  comensales: number;
  vendido: number;
  cobrado: number;
  personas: Persona[];
}

/**
 * Ventas por grupo (Recepción, Salón) y, adentro, por persona. Las ventas
 * sin responsable van aparte («Sin asignar»), solo si hay.
 */
export function porGrupo(ventas: VentaEvento[], vendedores: Vendedor[]): Grupo[] {
  const persona = (id: number, nombre: string, color: string): Persona => {
    const vs = ventas.filter((v) => (v.vendedorId ?? 0) === id);
    return {
      id,
      nombre,
      color,
      ventas: vs.length,
      comensales: vs.reduce((t, v) => t + paxDe(v), 0),
      vendido: vs.reduce((t, v) => t + v.total, 0),
      cobrado: vs.reduce((t, v) => t + v.pagado, 0),
    };
  };
  const sumar = (grupo: Grupo["grupo"], nombre: string, personas: Persona[]): Grupo => ({
    grupo,
    nombre,
    ventas: personas.reduce((t, p) => t + p.ventas, 0),
    comensales: personas.reduce((t, p) => t + p.comensales, 0),
    vendido: personas.reduce((t, p) => t + p.vendido, 0),
    cobrado: personas.reduce((t, p) => t + p.cobrado, 0),
    personas: personas.filter((p) => p.ventas > 0).sort((a, b) => b.vendido - a.vendido || b.ventas - a.ventas),
  });
  // Una venta con un responsable que ya no está en la lista cuenta como sin asignar.
  const conocidos = new Set(vendedores.map((x) => x.id));
  const grupos = GRUPOS_VENDEDOR.map(({ grupo, nombre }) =>
    sumar(
      grupo,
      nombre,
      vendedores.filter((x) => x.grupo === grupo).map((x) => persona(x.id, x.nombre, x.color)),
    ),
  );
  const sinAsignar = ventas.filter((v) => v.vendedorId === null || !conocidos.has(v.vendedorId));
  if (sinAsignar.length > 0) {
    const p: Persona = {
      id: 0,
      nombre: "Sin asignar",
      color: "var(--color-tinta-suave)",
      ventas: sinAsignar.length,
      comensales: sinAsignar.reduce((t, v) => t + paxDe(v), 0),
      vendido: sinAsignar.reduce((t, v) => t + v.total, 0),
      cobrado: sinAsignar.reduce((t, v) => t + v.pagado, 0),
    };
    grupos.push(sumar("sin", "Sin asignar", [p]));
  }
  return grupos;
}

export const porcentaje = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : 0);
