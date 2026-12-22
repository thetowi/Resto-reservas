import { getLlave, getToken, cerrarSesion, setToken } from "./auth";
import type { Dieta } from "./dieta";
import type {
  CalendarioDia,
  Cochera,
  DatosVehiculoCochera,
  DispositivoSesion,
  ChequeoSolicitud,
  DatosRestaurante,
  Dia,
  ElementoPlano,
  Evento,
  FechaCerradaWeb,
  FranjaHoraria,
  HorariosSalon,
  Espera,
  LoginResponse,
  Mesa,
  Meta,
  ReporteMensual,
  Reserva,
  ReservaWeb,
  ResumenReservasWeb,
  Rol,
  Salon,
  Sector,
  Turno,
  TurnoData,
  UbicacionEvento,
  UsuarioCuenta,
  GrupoVendedor,
  Vendedor,
  VentasEvento,
} from "./types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5238";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ---- «Recordarme»: el token de un dispositivo recordado dura 30 min y se
// renueva solo con la llave (POST /api/auth/renovar) un rato antes de vencer
// o cuando la API contesta 401. Si varias llamadas lo piden juntas, se hace
// una sola renovación.
type Renovacion = "ok" | "cerrada" | "sin-red";
let renovando: Promise<Renovacion> | null = null;

function venceEn(token: string): number | null {
  try {
    const parte = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const exp = JSON.parse(atob(parte)).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function renovarSesion(): Promise<Renovacion> {
  const llave = getLlave();
  if (!llave) return Promise.resolve("cerrada");
  if (!renovando) {
    renovando = (async (): Promise<Renovacion> => {
      try {
        const res = await fetch(`${API_URL}/api/auth/renovar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ llave }),
        });
        if (res.status === 401) return "cerrada";
        if (!res.ok) return "sin-red";
        const body = (await res.json()) as LoginResponse;
        setToken(body.token, body.nombre, body.rol);
        return "ok";
      } catch {
        return "sin-red";
      } finally {
        setTimeout(() => (renovando = null), 0);
      }
    })();
  }
  return renovando;
}

// El token para usar ahora: si es de un dispositivo recordado y vence en
// menos de 5 minutos, primero se renueva. Lo usan los pedidos y SignalR.
export async function tokenVigente(): Promise<string | null> {
  const token = getToken();
  if (!token || !getLlave()) return token;
  const vence = venceEn(token);
  if (vence !== null && vence - Date.now() < 5 * 60_000) await renovarSesion();
  return getToken();
}

function irAlLogin() {
  cerrarSesion();
  // Redireccion "dura" a proposito: este modulo no es un componente y no
  // tiene acceso al router de Next; forzamos una recarga completa a
  // /login para garantizar que no quede ningun estado viejo en memoria.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (typeof window !== "undefined") window.location.href = "/login";
}

async function request<T>(path: string, options: RequestInit = {}, reintento = false): Promise<T> {
  const token = await tokenVigente();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });

  // Usuario o contraseña mal en el login: es un 401 pero no hay sesión que cerrar.
  if (res.status === 401 && path !== "/api/auth/login") {
    if (!reintento && getLlave()) {
      const r = await renovarSesion();
      if (r === "ok") return request<T>(path, options, true);
      if (r === "sin-red") throw new ApiError(0, "Sin conexión con el servidor");
    }
    irAlLogin();
    throw new ApiError(401, "Sesión expirada");
  }

  if (!res.ok) {
    let mensaje = `Error ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) mensaje = body.error;
    } catch {
      // el body no era JSON, nos quedamos con el mensaje generico
    }
    throw new ApiError(res.status, mensaje);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function login(username: string, password: string, recordarme = false, dispositivo: string | null = null) {
  return request<LoginResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password, recordarme, dispositivo }),
  });
}

// «Salir»: cierra la sesión recordada de este dispositivo y le saca los
// avisos. Sin login a propósito (puede que el token ya haya vencido).
export async function salirEnServidor(llave: string | null, pushEndpoint: string | null) {
  if (!llave && !pushEndpoint) return;
  try {
    await fetch(`${API_URL}/api/auth/salir`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ llave, pushEndpoint }),
    });
  } catch {
    // sin conexión: la sesión vence sola a los 90 días sin uso
  }
}

// ---- Mis dispositivos
export function getDispositivos() {
  return request<DispositivoSesion[]>("/api/auth/dispositivos");
}

export function quitarDispositivo(tipo: DispositivoSesion["tipo"], id: number) {
  return request<DispositivoSesion[]>(`/api/auth/dispositivos/${tipo}/${id}`, { method: "DELETE" });
}

export function getDispositivosDeUsuario(usuarioId: number) {
  return request<DispositivoSesion[]>(`/api/usuarios/${usuarioId}/dispositivos`);
}

export function quitarDispositivoDeUsuario(usuarioId: number, tipo: DispositivoSesion["tipo"], id: number) {
  return request<DispositivoSesion[]>(`/api/usuarios/${usuarioId}/dispositivos/${tipo}/${id}`, { method: "DELETE" });
}

// ---- Avisos push de reservas web (ver lib/push.ts)
export function getClavePush() {
  return request<{ clave: string }>("/api/push/clave");
}

export function suscribirPush(endpoint: string, p256dh: string, auth: string, dispositivo: string) {
  return request<void>("/api/push/suscripciones", {
    method: "POST",
    body: JSON.stringify({ endpoint, p256dh, auth, dispositivo }),
  });
}

export async function bajaPush(endpoint: string) {
  try {
    await fetch(`${API_URL}/api/push/baja`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    });
  } catch {
    // sin conexión: el servidor la borra cuando el navegador la rechace
  }
}

export function probarPush() {
  return request<{ enviados: number }>("/api/push/prueba", { method: "POST" });
}

export function cambiarPassword(passwordActual: string, passwordNueva: string) {
  return request<void>("/api/auth/cambiar-password", {
    method: "POST",
    body: JSON.stringify({ passwordActual, passwordNueva }),
  });
}

export function getMeta() {
  return request<Meta>("/api/meta");
}

// sembrar=false: solo mirar, sin abrir la planilla del día (ver el resumen
// de salones en app/page.tsx).
export function getDia(fecha: string, salonId: number, sembrar = true) {
  return request<Dia>(`/api/dias/${fecha}?salonId=${salonId}${sembrar ? "" : "&sembrar=false"}`);
}

export function crearReserva(fecha: string, turno: Turno, salonId: number, hora?: string) {
  return request<TurnoData>("/api/reservas", {
    method: "POST",
    body: JSON.stringify({ fecha, turno, salonId, hora: hora ?? null }),
  });
}
export type ActualizarReservaPayload = Partial<{
  hora: string;
  // Reemplaza el conjunto completo de mesas de la reserva. [] = "sin mesas".
  mesaIds: number[];
  pax: number | null;
  // Van dentro de los pax (ver lib/desglose.ts).
  infantiles: number;
  bebes: number;
  nombre: string;
  habTel: string;
  comentarios: string;
  asistio: boolean;
  pidioMesa: boolean;
  retirada: boolean;
  // Restricciones dietarias: la lista completa ([] = ninguna) y el texto de «otra».
  dieta: Dieta[];
  dietaOtra: string | null;
}>;

export function patchReserva(id: number, payload: ActualizarReservaPayload) {
  return request<TurnoData>(`/api/reservas/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function borrarReserva(id: number) {
  return request<TurnoData>(`/api/reservas/${id}`, { method: "DELETE" });
}

// Tachito: borra la reserva pero deja la fila con su horario. Si venia del
// link, devuelve el registro que quedo cancelado (para poder deshacer).
export function vaciarReserva(id: number) {
  return request<{ reservaWebId: number | null }>(`/api/reservas/${id}/vaciar`, { method: "POST" });
}

// Arrastrar una reserva a otra fila vacia del mismo turno (la destino
// conserva su horario). Deshacer = mover de vuelta.
export function moverReserva(id: number, destinoId: number) {
  return request<TurnoData>(`/api/reservas/${id}/mover`, {
    method: "POST",
    body: JSON.stringify({ destinoId }),
  });
}

// "Deshacer" del tachito: vuelve a cargar los datos que tenia la fila.
export function restaurarReserva(r: Reserva, reservaWebId: number | null) {
  return request<TurnoData>(`/api/reservas/${r.id}/restaurar`, {
    method: "POST",
    body: JSON.stringify({
      hora: r.hora,
      pax: r.pax,
      nombre: r.nombre,
      habTel: r.habTel,
      comentarios: r.comentarios,
      asistio: r.asistio,
      pidioMesa: r.pidioMesa,
      retirada: r.retirada,
      mesaIds: r.mesaIds,
      origen: r.origen ?? "staff",
      estado: r.estado ?? "confirmada",
      reservaWebId,
      // Vuelve con su lugar en el orden de llegada.
      recibidaEn: r.recibidaEn ?? null,
      recibidaPor: r.recibidaPor ?? null,
      sectorId: r.sectorId ?? null,
      // Restricciones dietarias que tenía.
      dieta: r.dieta ?? [],
      dietaOtra: r.dietaOtra ?? null,
      // Vuelve a ser de quien la había cargado.
      cargadaPorId: r.cargadaPorId ?? null,
      infantiles: r.infantiles ?? 0,
      bebes: r.bebes ?? 0,
    }),
  });
}

// ---- Reservas por el link (/reservas-web) ----

export function getReservasWeb(dias = 90) {
  return request<ReservaWeb[]>(`/api/reservas-web?dias=${dias}`);
}

// Contador del boton "Reservas web". vistoHasta: lib/avisosWeb.ts.
export function getResumenReservasWeb(vistoHasta?: string | null) {
  const q = vistoHasta ? `?vistoHasta=${encodeURIComponent(vistoHasta)}` : "";
  return request<ResumenReservasWeb>(`/api/reservas-web/resumen${q}`);
}

// Aprueba una solicitud: recién ahí entra a la grilla, con las mesas
// elegidas (opcional, también se asignan después en la grilla).
export function confirmarReservaWeb(id: number, mesaIds?: number[]) {
  return request<ReservaWeb>(`/api/reservas-web/${id}/confirmar`, {
    method: "POST",
    body: JSON.stringify({ mesaIds: mesaIds && mesaIds.length > 0 ? mesaIds : null }),
  });
}

export function rechazarReservaWeb(id: number, motivo: string | null) {
  return request<ReservaWeb>(`/api/reservas-web/${id}/rechazar`, { method: "POST", body: JSON.stringify({ motivo }) });
}

export function getChequeoSolicitud(id: number) {
  return request<ChequeoSolicitud>(`/api/reservas-web/${id}/chequeo`);
}

// Solicitudes sin aprobar de un día (todos los salones y turnos), para la
// franja del panel (components/SolicitudesTurno.tsx).
export function getSolicitudesDelDia(fecha: string) {
  return request<ReservaWeb[]>(`/api/reservas-web/solicitudes?fecha=${fecha}`);
}

// Togglea la marca de walk-in de una mesa desde el panel de mesas
// disponibles: si estaba libre la marca ocupada (sin crear ninguna fila de
// reserva); si ya estaba marcada, la libera. Ver MesasPanel.tsx.
export function toggleWalkIn(fecha: string, turno: Turno, mesaId: number) {
  return request<TurnoData>("/api/walkin/toggle", {
    method: "POST",
    body: JSON.stringify({ fecha, turno, mesaId }),
  });
}
// Cierra o reabre un turno puntual (fecha+turno+salon) para que no se
// tomen reservas nuevas — ver ShiftSection.tsx. Mismo patron toggle que
// toggleWalkIn: si no estaba cerrado, lo cierra (con el motivo, si vino);
// si ya estaba cerrado, lo reabre (el motivo se ignora en ese caso).
// cerrar: el estado que se quiere (si ya está así no se toca; ver
// CierresController). Sin cerrar, es un interruptor.
export function toggleCierre(fecha: string, turno: Turno, salonId: number, motivo?: string, cerrar?: boolean) {
  return request<TurnoData>("/api/cierres/toggle", {
    method: "POST",
    body: JSON.stringify({ fecha, turno, salonId, motivo: motivo ?? null, cerrar: cerrar ?? null }),
  });
}

// Reemplaza el set completo de mesas "reducidas" (deshabilitadas por falta
// de personal) para este turno puntual (ver ShiftSection.tsx, botón
// "Reducir salón"). mesaIds es la lista FINAL de mesas a dejar fuera de
// "Mesas disponibles" — mandar [] vuelve todo a la normalidad.
export function reducirSalonPorTurno(
  fecha: string,
  turno: Turno,
  salonId: number,
  mesaIds: number[],
) {
  return request<TurnoData>("/api/reducciones/set", {
    method: "POST",
    body: JSON.stringify({ fecha, turno, salonId, mesaIds }),
  });
}

// --- Administracion de mesas (/admin/mesas) ---

export function crearMesa(codigo: string, capacidad: number, salonId: number) {
  return request<Mesa[]>("/api/mesas", {
    method: "POST",
    body: JSON.stringify({ codigo, capacidad, salonId }),
  });
}

export function dividirMesa(mesaId: number, codigo: string, capacidad: number) {
  return request<Mesa[]>(`/api/mesas/${mesaId}/dividir`, {
    method: "POST",
    body: JSON.stringify({ codigo, capacidad }),
  });
}

// División rápida desde "Mesas disponibles" (ver MesasPanel.tsx): parte la
// mesa entera en dos mitades nuevas ("11a"/"11b"), sin pedir código ni
// capacidad — a diferencia de dividirMesa/admin/mesas, esta la puede usar
// cualquier rol (Admin o Staff), para no depender de que haya un Admin
// disponible durante el servicio.
export function dividirMesaRapido(mesaId: number) {
  return request<Mesa[]>(`/api/mesas/${mesaId}/dividir-en-dos`, { method: "POST" });
  
}


// División temporal desde "Mesas disponibles" (ver MesasPanel.tsx): a
// diferencia de dividirMesa/dividirMesaRapido (permanentes, definen el
// default del salón), esta división vale solo para fecha+turno — pide
// cuántos pax van a cada mitad.
export function dividirMesaPorTurno(fecha: string, turno: Turno, mesaId: number, paxA: number, paxB: number) {
  return request<void>(`/api/mesas/${mesaId}/dividir-turno`, {
    method: "POST",
    body: JSON.stringify({ fecha, turno, paxA, paxB }),
  });
}

// Deshace una división temporal (ver dividirMesaPorTurno): se pide con el
// Id de la mesa BASE, no de ninguna de las dos mitades.
export function unirMesaPorTurno(fecha: string, turno: Turno, mesaBaseId: number) {
  return request<void>(`/api/mesas/${mesaBaseId}/unir-turno`, {
    method: "POST",
    body: JSON.stringify({ fecha, turno }),
  });
}

// Renombra una mesa SOLO para fecha+turno (ver MesasPanel.tsx): a
// diferencia de patchMesa (permanente, define el default de /admin/mesas),
// esta no toca el código real de la mesa — solo cambia cómo se ve para ESE
// turno (ej: la mesa "55" se corrió junto a la ventana y por esta noche se
// la quiere ver como "48"). Al terminar el turno deja de aplicarse solo.
// Llamarla de nuevo sobre una mesa ya renombrada actualiza el renombre.
export function renombrarMesaPorTurno(fecha: string, turno: Turno, mesaId: number, codigoNuevo: string) {
  return request<void>(`/api/mesas/${mesaId}/renombrar-turno`, {
    method: "POST",
    body: JSON.stringify({ fecha, turno, codigoNuevo }),
  });
}

// Deshace un renombre hecho con renombrarMesaPorTurno antes de que termine
// el turno (si no, igual deja de aplicarse solo al turno siguiente).
export function revertirNombreMesaPorTurno(fecha: string, turno: Turno, mesaId: number) {
  return request<void>(`/api/mesas/${mesaId}/revertir-nombre-turno`, {
    method: "POST",
    body: JSON.stringify({ fecha, turno }),
  });
}

// Guarda (o actualiza) el layout visual "default" de las dos mitades de la
// división temporal activa que contiene a esta mesa (ver dividirMesaPorTurno
// y el botón "Guardar como default" en PlanoSalon.tsx): posición, forma,
// fijada y rotación de cada mitad, tal como están acomodadas ahora mismo.
// La próxima vez que se divida esta misma mesa base (en cualquier turno o
// día), las mitades nuevas nacen ya con este layout. A propósito NO guarda
// el reparto de pax entre las mitades — eso se sigue cargando a mano cada
// vez. Se puede pedir con el Id de cualquiera de las dos mitades.
export function guardarDefaultDivisionMesa(mesaId: number) {
  return request<void>(`/api/mesas/${mesaId}/guardar-default-division`, {
    method: "POST",
  });
}

export function patchMesa(
  mesaId: number,
  payload: Partial<{
    codigo: string;
    capacidad: number;
    posX: number;
    posY: number;
    forma: "redonda" | "cuadrada";
    fijada: boolean;
    rotacion: number;
  }>,
) {
  return request<Mesa[]>(`/api/mesas/${mesaId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function borrarMesa(mesaId: number) {
  return request<Mesa[]>(`/api/mesas/${mesaId}`, { method: "DELETE" });
}

// --- Lista de espera ---

export function getEspera(fecha: string, turno: Turno, salonId: number) {
  return request<Espera[]>(`/api/espera/${fecha}/${turno}?salonId=${salonId}`);
}

export function crearEspera(
  fecha: string,
  turno: Turno,
  salonId: number,
  datos: { nombre?: string; habTel?: string; pax?: number },
) {
  return request<Espera[]>("/api/espera", {
    method: "POST",
    body: JSON.stringify({ fecha, turno, salonId, ...datos }),
  });
}

export function patchEspera(
  id: number,
  payload: Partial<{ nombre: string; habTel: string; pax: number | null; ubicada: boolean }>,
) {
  return request<Espera[]>(`/api/espera/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function borrarEspera(id: number) {
  return request<Espera[]>(`/api/espera/${id}`, { method: "DELETE" });
}

// --- Elementos de referencia del plano (ventana, cocina, bodega, etc.) ---

export function getElementosPlano() {
  return request<ElementoPlano[]>("/api/elementos-plano");
}

// Pieza nueva del plano: sin `pieza` queda un cartel como los de antes.
export function crearElementoPlano(
  etiqueta: string,
  posX: number,
  posY: number,
  salonId: number,
  pieza?: { tipo: string; variante?: string | null; ancho: number; alto: number },
) {
  return request<ElementoPlano[]>("/api/elementos-plano", {
    method: "POST",
    body: JSON.stringify({ etiqueta, posX, posY, salonId, ...pieza }),
  });
}

export function patchElementoPlano(
  id: number,
  payload: Partial<{
    etiqueta: string;
    posX: number;
    posY: number;
    ancho: number;
    alto: number;
    tipo: string;
    variante: string;
    rotacion: number;
  }>,
) {
  return request<ElementoPlano[]>(`/api/elementos-plano/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// Arma el plano de un salón con varias piezas de una vez; con `reemplazar`
// primero quita las que ya tenía (ver «Armar como el modelo» en PlanoSalon).
export interface PiezaLote {
  etiqueta: string;
  posX: number;
  posY: number;
  ancho: number;
  alto: number;
  tipo: string;
  variante?: string | null;
  rotacion?: number;
}

export function crearLoteElementosPlano(salonId: number, reemplazar: boolean, piezas: PiezaLote[]) {
  return request<ElementoPlano[]>("/api/elementos-plano/lote", {
    method: "POST",
    body: JSON.stringify({ salonId, reemplazar, piezas }),
  });
}

export function borrarElementoPlano(id: number) {
  return request<ElementoPlano[]>(`/api/elementos-plano/${id}`, { method: "DELETE" });
}

// --- Administracion de cuentas de login (/admin/usuarios, solo Admin) ---

export function getUsuarios() {
  return request<UsuarioCuenta[]>("/api/usuarios");
}

export function crearUsuario(nombre: string, username: string, password: string, rol: Rol) {
  return request<UsuarioCuenta[]>("/api/usuarios", {
    method: "POST",
    body: JSON.stringify({ nombre, username, password, rol }),
  });
}

export function patchUsuario(
  id: number,
  payload: Partial<{ nombre: string; rol: Rol; activo: boolean; password: string }>,
) {
  return request<UsuarioCuenta[]>(`/api/usuarios/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// --- Reporte mensual de asistencia (/reportes, solo Admin) ---

// salonId es opcional: sin el, el reporte combina todos los salones; con el,
// se limita a uno solo (ver el selector de /reportes).
export function getReporteMensual(anio: number, mes: number, salonId?: number) {
  const query = salonId !== undefined ? `&salonId=${salonId}` : "";
  return request<ReporteMensual>(`/api/reportes/mensual?anio=${anio}&mes=${mes}${query}`);
}

// Cuanta gente hay reservada por dia (todos los salones y turnos), para las
// rayitas del calendario del encabezado (components/DateNav.tsx). Lo puede
// pedir cualquiera del equipo, no solo el Admin.
export function getCalendario(desde: string, hasta: string) {
  return request<CalendarioDia[]>(`/api/calendario?desde=${desde}&hasta=${hasta}`);
}

// --- Salones (/admin/salones, solo Admin para crear/editar/borrar) ---

export function getSalones() {
  return request<Salon[]>("/api/salones");
}

export function crearSalon(nombre: string) {
  return request<Salon[]>("/api/salones", {
    method: "POST",
    body: JSON.stringify({ nombre }),
  });
}

export type CambiosSalon = Partial<Omit<Salon, "id">>;

export function patchSalon(id: number, payload: CambiosSalon) {
  return request<Salon[]>(`/api/salones/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// Orden nuevo de la lista (arrastrando en /admin/salones): todos los ids.
export function ordenarSalones(ids: number[]) {
  return request<Salon[]>("/api/salones/orden", {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
}

export function borrarSalon(id: number) {
  return request<Salon[]>(`/api/salones/${id}`, { method: "DELETE" });
}

// ---- Horarios por salón (/admin/horarios, solo Admin)
export function getHorarios(salonId: number) {
  return request<HorariosSalon>(`/api/horarios?salonId=${salonId}`);
}

export function guardarHorarios(salonId: number, turno: Turno, horarios: FranjaHoraria[]) {
  return request<HorariosSalon>(`/api/horarios/${salonId}/${turno}`, {
    method: "PUT",
    body: JSON.stringify({ horarios }),
  });
}

export function restaurarHorarios(salonId: number, turno: Turno) {
  return request<HorariosSalon>(`/api/horarios/${salonId}/${turno}`, { method: "DELETE" });
}

export { API_URL };

// ---- Fechas sin reservas web (link y, si se elige, el bot) ----

export interface CerrarFechasWebPayload {
  desde: string;
  hasta?: string | null;
  turno: Turno | null;
  motivo: string | null;
  mensajeCliente: string | null;
  incluyeBot: boolean;
}

// De hoy en adelante.
export function getFechasCerradasWeb() {
  return request<FechaCerradaWeb[]>("/api/fechas-bloqueadas-bot");
}

// Crea (o actualiza, si ya estaban) todas las fechas del rango.
export function cerrarFechasWeb(payload: CerrarFechasWebPayload) {
  return request<FechaCerradaWeb[]>("/api/fechas-bloqueadas-bot", { method: "POST", body: JSON.stringify(payload) });
}

export function actualizarFechaCerradaWeb(id: number, payload: Omit<CerrarFechasWebPayload, "desde" | "hasta">) {
  return request<FechaCerradaWeb>(`/api/fechas-bloqueadas-bot/${id}`, { method: "PUT", body: JSON.stringify(payload) });
}

export function abrirFechaWeb(id: number) {
  return request<void>(`/api/fechas-bloqueadas-bot/${id}`, { method: "DELETE" });
}

// ---- Datos del restaurante (/admin/restaurante) ----

export function getDatosRestaurante() {
  return request<DatosRestaurante>("/api/datos-restaurante");
}

export function guardarDatosRestaurante(
  datos: Pick<DatosRestaurante, "direccion" | "googleMapsUrl" | "appleMapsUrl" | "wazeUrl" | "telefono" | "whatsapp">,
) {
  return request<DatosRestaurante>("/api/datos-restaurante", { method: "PUT", body: JSON.stringify(datos) });
}

// ---- Sectores del salón (Bodega, Terraza...) ----

export function crearSector(salonId: number, nombre: string, color?: string) {
  return request<Sector[]>("/api/sectores", { method: "POST", body: JSON.stringify({ salonId, nombre, color: color ?? null }) });
}

export function editarSector(id: number, cambios: { nombre?: string; color?: string }) {
  return request<Sector[]>(`/api/sectores/${id}`, { method: "PATCH", body: JSON.stringify(cambios) });
}

export function borrarSector(id: number) {
  return request<Sector[]>(`/api/sectores/${id}`, { method: "DELETE" });
}

// Pinta mesas con un sector (null = sin sector). Las divisiones van con su mesa.
export function asignarSector(sectorId: number | null, mesaIds: number[]) {
  return request<Mesa[]>("/api/sectores/asignar", { method: "POST", body: JSON.stringify({ sectorId, mesaIds }) });
}

export interface GrupoSector {
  nombre: string;
  pax: number;
  hora: string;
  habTel: string | null;
  comentarios: string | null;
}

export interface SectorEstado {
  sectorId: number;
  estado: "abierto" | "cerrado" | "grupo";
  motivo: string | null;
  grupo: GrupoSector | null;
}

// Estado de los sectores en un turno (modal «Sectores» del panel).
export function setSectoresTurno(fecha: string, turno: Turno, salonId: number, sectores: SectorEstado[]) {
  return request<TurnoData>("/api/sectores/turno", { method: "POST", body: JSON.stringify({ fecha, turno, salonId, sectores }) });
}

// ---- Eventos con menú especial y sus ventas ----

export type GuardarEvento = Omit<Evento, "id" | "ventas" | "vendidos">;

export function getEventos(desde?: string) {
  return request<Evento[]>(`/api/eventos${desde ? `?desde=${desde}` : ""}`);
}

export function crearEvento(datos: GuardarEvento) {
  return request<Evento>("/api/eventos", { method: "POST", body: JSON.stringify(datos) });
}

export function guardarEvento(id: number, datos: GuardarEvento) {
  return request<Evento>(`/api/eventos/${id}`, { method: "PUT", body: JSON.stringify(datos) });
}

export function borrarEvento(id: number) {
  return request<void>(`/api/eventos/${id}`, { method: "DELETE" });
}

export function getVentasEvento(eventoId: number) {
  return request<VentasEvento>(`/api/eventos/${eventoId}/ventas`);
}

// Al editar, lo que no viene no se toca. vendedorId 0 = sin responsable.
// Pagos: nuevoPago suma un pago con su medio y quitarPagos borra pagos por
// id. pagado/metodoPago también sirven (lo que sube entra como un pago con
// ese medio; lo que baja se descuenta de los últimos pagos).
export type CambiosVenta = Partial<{
  nombre: string;
  telefono: string;
  adultos: number;
  menores: number;
  sinCargo: number;
  metodoPago: string;
  pagado: number;
  facturaEnviada: boolean;
  tarjetaEntregada: boolean;
  vendedorId: number;
  comentarios: string;
  nuevoPago: { monto: number; metodoPago: string };
  quitarPagos: number[];
  huesped: boolean;
  habitacion: string;
  // La lista completa ([] = ninguna); cantidad 0 = «?».
  dieta: Dieta[];
  dietaOtra: string | null;
}>;

export function crearVenta(eventoId: number, venta: CambiosVenta) {
  return request<VentasEvento>(`/api/eventos/${eventoId}/ventas`, { method: "POST", body: JSON.stringify(venta) });
}

export function patchVenta(ventaId: number, cambios: CambiosVenta) {
  return request<VentasEvento>(`/api/eventos/ventas/${ventaId}`, { method: "PATCH", body: JSON.stringify(cambios) });
}

export function borrarVenta(ventaId: number) {
  return request<VentasEvento>(`/api/eventos/ventas/${ventaId}`, { method: "DELETE" });
}

export function getVendedores() {
  return request<Vendedor[]>("/api/vendedores");
}

export function crearVendedor(nombre: string, grupo: GrupoVendedor, color?: string) {
  return request<Vendedor[]>("/api/vendedores", { method: "POST", body: JSON.stringify({ nombre, color: color ?? null, grupo }) });
}

export function patchVendedor(id: number, cambios: Partial<Pick<Vendedor, "nombre" | "color" | "activo" | "orden" | "grupo">>) {
  return request<Vendedor[]>(`/api/vendedores/${id}`, { method: "PATCH", body: JSON.stringify(cambios) });
}

export function borrarVendedor(id: number) {
  return request<Vendedor[]>(`/api/vendedores/${id}`, { method: "DELETE" });
}

// ---- Pestaña «Ubicaciones» de un evento (ver UbicacionesEventoController).
// Cada cambio devuelve la ubicación completa ya actualizada.

export function getUbicacion(eventoId: number) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion`);
}

export function asignarUbicacion(eventoId: number, asignaciones: { reservaId: number; mesaIds: number[] }[]) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/asignaciones`, {
    method: "PUT",
    body: JSON.stringify({ asignaciones }),
  });
}

export function salonesUbicacion(eventoId: number, salonIds: number[]) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/salones`, {
    method: "PUT",
    body: JSON.stringify({ salonIds }),
  });
}

export function posicionesUbicacion(eventoId: number, posiciones: { mesaId: number; posX: number; posY: number }[]) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/posiciones`, {
    method: "PUT",
    body: JSON.stringify({ posiciones }),
  });
}

export function restaurarUbicacion(eventoId: number, salonId: number) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/restaurar`, {
    method: "POST",
    body: JSON.stringify({ salonId }),
  });
}

export function agregarMesaUbicacion(
  eventoId: number,
  mesa: {
    salonId: number;
    codigo: string;
    capacidad: number;
    forma: "redonda" | "cuadrada";
    posX: number;
    posY: number;
    rotacion?: 0 | 90;
    punteras?: number;
  },
) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/mesas`, {
    method: "POST",
    body: JSON.stringify(mesa),
  });
}

export function cambiarMesaUbicacion(
  eventoId: number,
  mesaId: number,
  cambios: Partial<{ codigo: string; capacidad: number; forma: "redonda" | "cuadrada"; rotacion: 0 | 90; punteras: number }>,
) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/mesas/${mesaId}`, {
    method: "PATCH",
    body: JSON.stringify(cambios),
  });
}

export function quitarMesaUbicacion(eventoId: number, mesaId: number) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/mesas/${mesaId}`, { method: "DELETE" });
}

// Pegar mesas: mesaIds (la arrastrada) a mesaQuietaId (la que pone el número).
// La mesa larga queda en posX/posY, acostada (0) o parada (90).
export function unirMesasUbicacion(
  eventoId: number,
  union: { mesaQuietaId: number; mesaIds: number[]; posX: number; posY: number; rotacion: 0 | 90 },
) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/uniones`, {
    method: "POST",
    body: JSON.stringify(union),
  });
}

export function separarMesasUbicacion(eventoId: number, mesaId: number) {
  return request<UbicacionEvento>(`/api/eventos/${eventoId}/ubicacion/uniones/${mesaId}`, { method: "DELETE" });
}

// --- Cochera de huéspedes (solo el rol recepcion) ---
// Todas devuelven la cochera entera (vehículos adentro y movimientos de hoy).

export function getCochera() {
  return request<Cochera>("/api/cochera");
}

export function ingresarCochera(datos: DatosVehiculoCochera & { lugar: number; llaveEnTablero: boolean }) {
  return request<Cochera>("/api/cochera/ingresos", { method: "POST", body: JSON.stringify(datos) });
}

export function salidaCochera(vehiculoId: number) {
  return request<Cochera>(`/api/cochera/vehiculos/${vehiculoId}/salida`, { method: "POST" });
}

export function corregirCochera(vehiculoId: number, datos: DatosVehiculoCochera) {
  return request<Cochera>(`/api/cochera/vehiculos/${vehiculoId}/datos`, { method: "PUT", body: JSON.stringify(datos) });
}

export function moverCochera(vehiculoId: number, lugar: number) {
  return request<Cochera>(`/api/cochera/vehiculos/${vehiculoId}/lugar`, { method: "PUT", body: JSON.stringify({ lugar }) });
}

export function llaveCochera(vehiculoId: number, enTablero: boolean) {
  return request<Cochera>(`/api/cochera/vehiculos/${vehiculoId}/llave`, { method: "PUT", body: JSON.stringify({ enTablero }) });
}
