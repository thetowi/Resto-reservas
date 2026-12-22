import { useSyncExternalStore } from "react";
import { esAdmin, esRecepcion, getUsuarioId } from "./auth";
import type { Reserva } from "./types";

// Permisos del rol Staff en la planilla (mockup «Claude outputs/
// capax-permisos-staff.html», opciones B + C): carga reservas en filas
// vacías (pax, nombre, hab / tel, dieta, comentarios) y cambia o vacía solo
// las que cargó él (Reserva.cargadaPorId). Una reserva de otro usuario queda
// bloqueada entera, aunque tenga campos vacíos (pedido del 12/12). Mesas,
// hora, tildes, filas, walk-ins y lista de espera son de un Admin. El servidor
// controla lo mismo (ReservasController): esto es para que la pantalla no
// ofrezca lo que después rechazaría.

export interface Permisos {
  admin: boolean;
  // Ventas de los eventos: Admin y Recepción (desde el 22/12/2026) cambian,
  // cobran y borran cualquiera; Staff, solo las que cargó. En la planilla de
  // reservas Recepción sigue limitada como Staff (admin = false).
  todasLasVentas: boolean;
  usuarioId: number | null;
}

// La sesión vive en localStorage: se lee como un "store" externo (sin
// suscripción: cambia solo al entrar o salir, que recarga la pantalla).
const nada = () => () => {};
const leer = () => `${esAdmin() ? "1" : "0"}|${esRecepcion() ? "1" : "0"}|${getUsuarioId() ?? ""}`;
// En el servidor (prerender) no hay sesión: como Admin, que es lo que
// muestra todo; en el navegador se corrige al montar.
const leerServidor = () => "1|0|";

export function usePermisos(): Permisos {
  const clave = useSyncExternalStore(nada, leer, leerServidor);
  const [admin, recepcion, id] = clave.split("|");
  return { admin: admin === "1", todasLasVentas: admin === "1" || recepcion === "1", usuarioId: id ? Number(id) : null };
}

// La fila no tiene una reserva (mismo criterio que el servidor: sin datos
// ni mesas). Una fila vacía es de quien la empiece a cargar.
export function filaVacia(r: Reserva) {
  return r.pax == null && !r.nombre?.trim() && !r.habTel?.trim() && !r.comentarios?.trim() && !r.dieta?.length && r.mesaIds.length === 0;
}

// ¿La cargó este usuario?
export function esMia(r: Reserva, p: Permisos) {
  return r.cargadaPorId != null && r.cargadaPorId === p.usuarioId;
}

// ¿Puede cambiar los datos (pax, nombre, hab / tel, dieta, comentarios) de
// esta fila sin restricción? Un Admin siempre; un Staff si es suya o está vacía.
export function puedeEditarFila(r: Reserva, p: Permisos) {
  return p.admin || filaVacia(r) || esMia(r, p);
}

// Un campo puntual: lo mismo que la fila (una reserva ajena se bloquea entera,
// también sus campos vacíos).
export function puedeEditarCampo(r: Reserva, p: Permisos) {
  return puedeEditarFila(r, p);
}

export const MOTIVO_BLOQUEO = "Esta reserva la cargó otro usuario: solo un administrador la puede cambiar.";
export const MOTIVO_SOLO_ADMIN = "Mesas, horarios y tildes los maneja un administrador.";
