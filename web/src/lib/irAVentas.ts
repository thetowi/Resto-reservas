// Abrir la pestaña Ventas de un evento desde la página Eventos del Staff
// (app/eventos): el link lleva ?fecha=&turno=&salonId=&ventas=1 (o
// ventas=nueva, para abrir además la hoja de una venta nueva). app/page.tsx
// lo deja pedido acá al leer la URL y ShiftSection lo toma una sola vez,
// cuando ya cargó el evento de ese turno.

type Pedido = { clave: string; nueva: boolean };

let pedido: Pedido | null = null;

export const claveTurnoVentas = (fecha: string, turno: string, salonId: number | null) => `${fecha}-${turno}-${salonId}`;

export function linkVentas(fecha: string, turno: string, salonId: number, nueva = false) {
  return `/?fecha=${fecha}&turno=${turno}&salonId=${salonId}&ventas=${nueva ? "nueva" : "1"}`;
}

export function pedirVentas(clave: string, nueva: boolean) {
  pedido = { clave, nueva };
}

export function tomarPedidoVentas(clave: string): { nueva: boolean } | null {
  if (!pedido || pedido.clave !== clave) return null;
  const p = pedido;
  pedido = null;
  return { nueva: p.nueva };
}
