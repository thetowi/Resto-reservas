// Montos en pesos para mostrar: «$ 85.000» (sin centavos si es redondo).
export function plata(n: number): string {
  const redondo = Math.abs(n - Math.round(n)) < 0.005;
  return (
    "$ " +
    n.toLocaleString("es-AR", { minimumFractionDigits: redondo ? 0 : 2, maximumFractionDigits: redondo ? 0 : 2 })
  );
}

// Lo que escribe el usuario («85.000», «85000,50», «$ 85 000») a número.
export function leerPlata(texto: string): number | null {
  const limpio = texto.replace(/[$\s.]/g, "").replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
