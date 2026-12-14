// Desglose de los pax de una reserva (mockup capax-pax-desglose-v3, B1):
// infantiles (3 a 12 años) y bebés con silla alta (0 a 2) van DENTRO del
// total; el resto son adultos. Mismo criterio que Reserva.AjustarDesglose
// en la API: sin pax no hay desglose y, si bajan los pax, primero se
// quedan los bebés (la silla alta) y después los infantiles.

export interface Desglose {
  pax: number | null;
  infantiles: number;
  bebes: number;
}

export const EDADES_INFANTIL = "De 3 a 12 años";
export const EDADES_BEBE = "De 0 a 2, con silla alta";

export function desgloseDe(r: { pax: number | null; infantiles?: number; bebes?: number }): Desglose {
  return ajustar({ pax: r.pax, infantiles: r.infantiles ?? 0, bebes: r.bebes ?? 0 });
}

export function ajustar(d: Desglose): Desglose {
  const pax = d.pax == null || d.pax <= 0 ? null : d.pax;
  const total = pax ?? 0;
  const bebes = Math.min(Math.max(0, d.bebes), total);
  const infantiles = Math.min(Math.max(0, d.infantiles), total - bebes);
  return { pax, infantiles, bebes };
}

export const adultosDe = (d: Desglose) => Math.max(0, (d.pax ?? 0) - d.infantiles - d.bebes);

// Un paso de los contadores (− y +). Sumar un infantil o un bebé suma un
// pax; sacarlo, lo resta. Los adultos cambian solo el total.
export function pasoDesglose(d: Desglose, que: "adultos" | "infantiles" | "bebes", delta: 1 | -1): Desglose {
  const pax = d.pax ?? 0;
  if (que === "adultos") {
    const adultos = adultosDe(d) + delta;
    if (adultos < 0) return d;
    return ajustar({ ...d, pax: adultos + d.infantiles + d.bebes });
  }
  const actual = d[que] + delta;
  if (actual < 0) return d;
  return ajustar({ ...d, [que]: actual, pax: pax + delta });
}

// Texto corto para títulos y avisos: «4 pax · 1 infantil · 1 bebé».
export function textoDesglose(d: Desglose, conPax = true) {
  const partes: string[] = [];
  if (conPax && d.pax != null) partes.push(`${d.pax} pax`);
  if (d.infantiles) partes.push(`${d.infantiles} ${d.infantiles === 1 ? "infantil" : "infantiles"}`);
  if (d.bebes) partes.push(`${d.bebes} ${d.bebes === 1 ? "bebé" : "bebés"} (silla alta)`);
  return partes.join(" · ");
}

// Sumas del turno: total, infantiles y bebés.
export function totalesDesglose(reservas: { pax: number | null; infantiles?: number; bebes?: number }[]) {
  return reservas.reduce<{ pax: number; infantiles: number; bebes: number }>(
    (t, r) => {
      const d = desgloseDe(r);
      return { pax: t.pax + (d.pax ?? 0), infantiles: t.infantiles + d.infantiles, bebes: t.bebes + d.bebes };
    },
    { pax: 0, infantiles: 0, bebes: 0 },
  );
}
