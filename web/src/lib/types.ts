import type { Dieta } from "./dieta";
// "merienda" es un turno intermedio (16:00 a 18:00, cada 30 min) pensado
// para el lobby bar: solo aparece como opción elegible en los salones que
// lo tienen habilitado (ver Salon.permiteMerienda más abajo).
export type Turno = "almuerzo" | "cena" | "merienda";

// admin: administra mesas/plano y cuentas de login, y ve los reportes.
// staff: carga reservas, lista de espera, y ve el plano en modo lectura.
// recepcion: lo mismo que staff y además la Cochera de huéspedes, que es solo
// suya (ver api/Models/Rol.cs).
export type Rol = "admin" | "staff" | "recepcion";

// Un salón del restaurante (Restaurant, Bar, Aqua Bar, etc): una sección con
// sus propias mesas, plano y reservas independientes. Ver el selector en
// SalonSelector.tsx y la administración en /admin/salones.
export interface Salon {
  id: number;
  nombre: string;
  orden: number;
  // Si este salón ofrece el turno Merienda (ver el comentario de Turno más
  // arriba) — pensado para el lobby bar, no para el salón principal.
  permiteMerienda: boolean;
  // Si este salón aparece en el selector de uso diario (pantalla principal,
  // /plano, /admin/mesas) — ver /lib/api.ts getMeta(), que solo trae los
  // activos. Un salón inactivo sigue existiendo con toda su data (mesas,
  // reservas, historial); solo /admin/salones lo sigue mostrando, para
  // poder reactivarlo.
  activo: boolean;
  // Configuración del salón (ficha en /admin/salones). Viene siempre de la
  // API; opcional acá solo para no romper datos viejos en caché.
  // Color: "#rrggbb" o "" (sin color: el punto en las pestañas no se ve).
  color?: string;
  ofreceAlmuerzo?: boolean;
  ofreceCena?: boolean;
  // Días de la semana en que abre cada turno: bits lunes = 1 ... domingo = 64
  // (127 = todos). Ver lib/diasSemana.ts.
  diasAlmuerzo?: number;
  diasMerienda?: number;
  diasCena?: number;
  // Link de reservas (/reservar).
  mostrarEnLink?: boolean;
  confirmacion?: ConfirmacionWeb;
  confirmaHastaPax?: number;
  paxMaximoWeb?: number;
  anticipacionMinutos?: number;
  diasAdelante?: number;
  // Minutos después de la hora reservada para el aviso «todavía no llegó»
  // (0 = sin aviso). Ver lib/tolerancia.ts.
  toleranciaMinutos?: number;
}

// Cómo confirma el link las reservas de un salón: al instante siempre, solo
// con menos de confirmaHastaPax personas, o nunca (todas quedan como
// solicitud que aprueba el equipo).
export type ConfirmacionWeb = "siempre" | "hastaPax" | "nunca";

// después
export interface Mesa {
  id: number;
  codigo: string;
  capacidad: number;
  mesaPadreId: number | null;
  orden: number;
  posX: number | null;
  posY: number | null;
  salonId: number;
  // true = mesa hija temporal creada por una división "por turno" (ver
  // MesasPanel.tsx). false = mesa estructural del plano permanente, la
  // que se administra desde /admin/mesas.
  esTemporal: boolean;
  // Forma visual en el mapa del salón (ver PlanoSalon.tsx): se elige a mano
  // por mesa, no depende de la capacidad. Una mesa cuadrada de 4 pax se
  // dibuja como dos cuadrados de 2 pax pegados (así son las mesas reales del
  // salón), el resto de las cuadradas y todas las redondas se dibujan como
  // una sola forma.
  forma: "redonda" | "cuadrada";
  // Si está "fijada" en el mapa del salón (ver PlanoSalon.tsx): bloquea el
  // arrastre, para que no se mueva por un click accidental en medio del
  // servicio. Se activa/desactiva desde el mismo selector donde se elige
  // la forma.
  fijada: boolean;
  // Rotación del dibujo de la mesa (mesa + sillitas) en el plano visual, en
  // grados absolutos: 0/90/180/270 (ver PlanoSalon.tsx, botón "Rotar" en el
  // mismo selector donde se elige forma/fijada). No afecta el ancho/alto ni
  // el "hitbox" de arrastre de la mesa, solo cómo se ve dibujada — útil para
  // acomodarla visualmente contra una pared o en un rincón.
  rotacion: number;
  // Solo viene seteado (no null) cuando esta mesa tiene un renombre por
  // turno activo (ver renombrarMesaPorTurno en api.ts): ahí codigo ya es el
  // número nuevo a mostrar, y codigoOriginal guarda el número real de
  // /admin/mesas, para poder ofrecer "volver a llamarla codigoOriginal".
  codigoOriginal: string | null;
  // true cuando esta mesa fue deshabilitada con "Reducir salón" para ESTE
  // turno puntual (ver ShiftSection.tsx): sigue existiendo normalmente en el
  // plano y en Meta.mesas, pero MesasPanel.tsx la saca de "Mesas disponibles"
  // y ShiftSection.tsx no la cuenta en la capacidad del salón, hasta que
  // termine el turno (o se la vuelva a tildar en el mismo modal).
  reducida: boolean;
  // Mesa larga de un evento (mesas pegadas en Ubicaciones, solo para ese
  // turno): las mesas que la forman, «45 + 46 + 47». No se divide.
  unidaCon?: string | null;
  // Punteras puestas a mano (0 a 2; hoy solo en mesas agregadas para un
  // evento): ya cuentan como lugares. Ver lib/punteras.ts.
  punteras?: number;
  // Sector del salón en el que está (Bodega, Terraza...), ver Sector.
  sectorId?: number | null;
  // Dónde quedó para el evento de ese turno, si se corrió en Ubicaciones
  // (solo en las mesas de un turno, TurnoData.mesas). posX/posY siguen
  // siendo su lugar de siempre: el Mapa del día la dibuja acá, y el editor
  // del Mapa del salón, allá. Ver lugarDelTurno en lib/croquis.ts.
  posXTurno?: number | null;
  posYTurno?: number | null;
}

// Una parte de un salón (en Barrancas: Bodega y Terraza). Se arma en
// Administrar mesas → Sectores.
export interface Sector {
  id: number;
  salonId: number;
  nombre: string;
  color: string;
  orden: number;
}

// Cómo está un sector en un turno: abierto, cerrado (con motivo) u ocupado
// por un grupo (reservaId: la fila del grupo). mesaIds: sus mesas en este
// turno.
export interface SectorTurno {
  sectorId: number;
  nombre: string;
  color: string;
  estado: "abierto" | "cerrado" | "grupo";
  motivo: string | null;
  reservaId: number | null;
  mesaIds: number[];
}

export interface Meta {
  mesas: Mesa[];
  // Lista completa de salones (no depende del que esté elegido en
  // pantalla): alimenta el selector de salón en todas las pantallas.
  salones: Salon[];
  sectores?: Sector[];
}

export interface Reserva {
  id: number;
  fecha: string;
  turno: Turno;
  orden: number;
  hora: string | null;
  mesaIds: number[];
  mesaCodigos: string[];
  pax: number | null;
  // De esos pax, cuántos son infantiles (3 a 12) y bebés con silla alta
  // (0 a 2); el resto, adultos (ver lib/desglose.ts). 0 = todos adultos.
  infantiles?: number;
  bebes?: number;
  nombre: string | null;
  habTel: string | null;
  comentarios: string | null;
  asistio: boolean;
  pidioMesa: boolean;
  // Se tildó cuando la reserva ya vino, comió y se fue (ver ReservaRow.tsx,
  // checkbox "Se fue"): a partir de ahí sus mesas (mesaIds/mesaCodigos, acá
  // arriba) dejan de contar como ocupadas para el panel de mesas y el plano
  // — quedan libres para un walk-in u otra reserva — pero NO se borran de
  // la fila: siguen mostrando en qué mesa(s) estuvo sentada esta reserva
  // (historial), solo que atenuadas. Independiente de "asistio": no se
  // auto-tildan ni destildan entre sí.
  retirada: boolean;
  updatedAt: string;
  // De dónde vino (la cargó el staff, el bot de WhatsApp o el cliente desde
  // el link /reservar) y si una de esas dos últimas quedó a confirmar por el
  // equipo. Opcionales para no romper filas armadas en el cliente.
  origen?: "staff" | "bot" | "web" | "evento";
  estado?: "confirmada" | "pendienteBot";
  // Orden de llegada (ver lib/llegada.ts): cuándo entró la reserva (ISO,
  // UTC) y quién la cargó (usuario del panel; null en las del link y del
  // bot). Null en las filas vacías y en las cargadas antes de este dato.
  recibidaEn?: string | null;
  recibidaPor?: string | null;
  // Usuario (Id) que la cargó en la fila vacía: un Staff solo cambia o vacía
  // las suyas (ver lib/permisos.ts). Null en las del link, bot, eventos y viejas.
  cargadaPorId?: number | null;
  // Grupo que ocupa un sector completo: el sector (ver SectorTurno).
  sectorId?: number | null;
  // Fila de una venta de un evento (ver VentaEvento): el desglose y lo que
  // le falta. Sus datos se editan en la pestaña Ventas.
  venta?: VentaEnReserva | null;
  // Restricciones dietarias (ver lib/dieta.ts): cuáles y para cuántas
  // personas; dietaOtra es el texto de «otra».
  dieta?: Dieta[] | null;
  dietaOtra?: string | null;
}

export interface VentaEnReserva {
  ventaId: number;
  adultos: number;
  menores: number;
  sinCargo: number;
  saldo: number;
  facturaEnviada: boolean;
  tarjetaEntregada: boolean;
  vendedor: string | null;
  // Huésped del hotel: factura y tarjeta al ingresar.
  huesped?: boolean;
}

// ---- Eventos con menú especial (Configuración → Eventos, pestaña Ventas)

// Grupo de cada responsable de venta: el reporte y las estadísticas de
// ventas suman por grupo (y por nombre adentro de cada uno).
export type GrupoVendedor = "recepcion" | "salon";

export const GRUPOS_VENDEDOR: { grupo: GrupoVendedor; nombre: string }[] = [
  { grupo: "recepcion", nombre: "Recepción" },
  { grupo: "salon", nombre: "Salón" },
];

export interface Vendedor {
  id: number;
  nombre: string;
  color: string;
  activo: boolean;
  orden: number;
  grupo: GrupoVendedor;
}

export interface Evento {
  id: number;
  nombre: string;
  fecha: string;
  turno: Turno;
  salonId: number;
  horaInicio: string;
  cupo: number | null;
  precioAdulto: number;
  precioMenor: number;
  edadMenuInfantil: number;
  edadSinCargo: number;
  metodosPago: string[];
  mensajeCliente: string | null;
  // Ventas cargadas y comensales ya pagados (seña o total).
  ventas: number;
  vendidos: number;
}

// Lo que el panel necesita del evento del turno (TurnoData.evento).
export interface EventoTurno {
  id: number;
  nombre: string;
  horaInicio: string;
  cupo: number | null;
  precioAdulto: number;
  precioMenor: number;
  edadMenuInfantil: number;
  edadSinCargo: number;
}

export interface VentaEvento {
  id: number;
  eventoId: number;
  nombre: string;
  telefono: string | null;
  adultos: number;
  menores: number;
  sinCargo: number;
  total: number;
  metodoPago: string | null;
  pagado: number;
  saldo: number;
  facturaEnviada: boolean;
  tarjetaEntregada: boolean;
  vendedorId: number | null;
  vendedor: string | null;
  comentarios: string | null;
  // La fila de la planilla, cuando ya está pagada (seña o total).
  reservaId: number | null;
  creadaEn: string;
  creadaPor: string | null;
  // Cada pago con su medio (seña, saldo…). pagado es la suma y metodoPago,
  // el medio del último.
  pagos: PagoVenta[];
  // Se aloja en el hotel: factura y tarjeta se le entregan al ingresar (no
  // quedan como pendientes). La habitación se carga cuando se sabe.
  huesped: boolean;
  habitacion: string | null;
  // Restricciones dietarias de la mesa (pasan a su fila de la planilla).
  dieta?: Dieta[] | null;
  dietaOtra?: string | null;
  // Quién la cargó (Usuario.Id; null en las viejas): un Staff edita solo las suyas.
  creadaPorId?: number | null;
}

export interface PagoVenta {
  id: number;
  monto: number;
  metodoPago: string;
  fecha: string;
  creadoPor: string | null;
}

export interface VentasEvento {
  evento: Evento;
  ventas: VentaEvento[];
  vendedores: Vendedor[];
}

// Una entrada en la lista de espera (gente sin reserva, esperando mesa).
// Orden = orden de llegada: la app siempre la muestra ordenada por este
// campo, así que el primero en llegar aparece primero.
export interface Espera {
  id: number;
  fecha: string;
  turno: Turno;
  orden: number;
  nombre: string | null;
  habTel: string | null;
  pax: number | null;
  // Se tilda cuando ya se la sentó en una mesa: sigue en la lista (no se
  // pierde el dato de que esperó), pero se muestra distinto porque ya no
  // está esperando.
  ubicada: boolean;
  createdAt: string;
}

export interface TurnoData {
  fecha: string;
  turno: Turno;
  // A qué salón pertenece este turno (ver Salon arriba): cada salón tiene su
  // propia lista de reservas/mesas ocupadas independiente.
  salonId: number;
  reservas: Reserva[];
  totalPax: number;
  totalAsistio: number;
  mesasOcupadas: number[];
  // Subconjunto de mesasOcupadas cuya reserva tiene "Pidió mesa" tildado:
  // se resaltan distinto en el panel de mesas (referencia visual de que esa
  // mesa fue pedida puntualmente, para no reasignarla por error).
  mesasPedidas: number[];
  // Mesas marcadas como ocupadas por un walk-in (ver toggleWalkIn en api.ts):
  // a propósito NUNCA se solapa con mesasOcupadas ni genera una fila en
  // `reservas` — un walk-in no es una reserva, solo pinta la mesa de otro
  // color en el panel.
  mesasWalkIn: number[];
  // Si este turno esta cerrado para este salon: no se pueden cargar
  // reservas nuevas ni editar las existentes hasta reabrirlo (ver
  // ShiftSection.tsx). motivoCierre es el texto opcional cargado al cerrarlo.
  // después
  estaCerrado: boolean;
  motivoCierre: string | null;
  // Mesas que ve ESTE turno puntual: si hubo una división por turno, acá
  // aparecen las dos mitades temporales en vez de la mesa base entera.
  // Reemplaza a la lista global de Meta.mesas para pintar el panel
  // "Mesas disponibles" (ver MesasPanel.tsx / page.tsx).
  mesas: Mesa[];
  // Sectores del salón y su estado en este turno (vacío si no tiene).
  sectores?: SectorTurno[];
  // Si el turno es un evento con menú especial (ver Evento).
  evento?: EventoTurno | null;
  // Cerrado porque el salón no abre ese turno ese día (Admin → Salones), no
  // porque alguien lo cerró a mano.
  cerradoPorSalon?: boolean;
}

// Elemento de referencia del plano visual (no es una mesa): un cartel de
// texto libre para marcar cosas como "Cocina", "Ventana", "Bodega", "Isla",
// "Mueble", etc. Se arrastra y redimensiona igual que una mesa.
export interface ElementoPlano {
  id: number;
  etiqueta: string;
  posX: number;
  posY: number;
  ancho: number;
  alto: number;
  // A qué salón pertenece este cartel (ver Salon arriba): el plano de cada
  // salón tiene sus propios carteles de referencia.
  salonId: number;
  // Qué pieza del plano es (pared, ventana, ingreso, piso, barra, pileta…,
  // ver lib/piezasPlano.ts). Null en los carteles viejos: se deduce por la
  // etiqueta.
  tipo?: string | null;
  // Material de un piso, o detalle de la pieza (ver piezasPlano.ts).
  variante?: string | null;
  // Para qué lado abre una puerta o apunta un ingreso/pasillo: 0 abajo,
  // 90 izquierda, 180 arriba, 270 derecha.
  rotacion?: number;
}

export interface Dia {
  fecha: string;
  almuerzo: TurnoData;
  cena: TurnoData;
  // null para los salones que no ofrecen Merienda (ver Salon.permiteMerienda):
  // el backend ni siquiera calcula ese turno para ellos.
  merienda: TurnoData | null;
}

export interface LoginResponse {
  token: string;
  usuarioId: number;
  nombre: string;
  rol: Rol;
  debeCambiarPassword: boolean;
  // Solo al entrar con «Recordarme» (ver lib/auth.ts).
  llave?: string | null;
  sesionId?: number | null;
}

// Una fila de «Mis dispositivos»: "sesion" = entró con «Recordarme»;
// "avisos" = solo tiene los avisos de reservas web prendidos.
export interface DispositivoSesion {
  tipo: "sesion" | "avisos";
  id: number;
  nombre: string;
  desde: string;
  ultimoUso: string;
  recordado: boolean;
  conAvisos: boolean;
  esEste: boolean;
}

// Cuenta de login (solo la administra un Admin, /admin/usuarios): quién
// puede entrar a la app y con qué rol.
export interface UsuarioCuenta {
  id: number;
  nombre: string;
  username: string;
  rol: Rol;
  activo: boolean;
  orden: number;
}

export interface ReporteDia {
  fecha: string;
  turno: Turno;
  cantidadReservas: number;
  totalPax: number;
  totalAsistio: number;
  porcentajeAsistencia: number;
}

// GET /api/calendario (ver CalendarioController): un dia con reservas.
export interface CalendarioDia {
  fecha: string;
  reservas: number;
  pax: number;
}

export interface ReporteMensual {
  anio: number;
  mes: number;
  totalReservas: number;
  totalPax: number;
  totalAsistio: number;
  porcentajeAsistencia: number;
  porDiaYTurno: ReporteDia[];
}

// Una reserva hecha por el cliente desde el link publico (/reservar), para
// la pagina "Reservas por el link" (/reservas-web). Es un registro aparte de
// la fila de la grilla: queda aunque la fila se vacie o se quite, asi se ven
// tambien las canceladas. reservaId es la fila mientras siga siendo esta
// reserva (null si se cancelo).
// GET /api/reservas-web/resumen (ver ReservaWebService.ResumenAsync).
export interface ResumenReservasWeb {
  aConfirmar: number;
  nuevas: number;
  avisos: number; // reservas distintas que piden atencion
  ultimaCreadaEn: string | null;
}

// pendiente: solicitud sin aprobar (no está en la grilla). vencida: una
// solicitud que nadie respondió y ya pasó la fecha. rechazada: la rechazó
// el equipo desde Reservas web.
export type EstadoReservaWeb = "pendiente" | "confirmada" | "asistio" | "novino" | "cancelada" | "rechazada" | "vencida";

export interface ReservaWeb {
  id: number;
  codigo: string;
  creadaEn: string;
  fecha: string;
  turno: Turno;
  hora: string;
  salonId: number;
  salon: string;
  pax: number;
  // De esos pax, cuántos infantiles y bebés marcó el cliente (lib/desglose.ts).
  infantiles?: number;
  bebes?: number;
  nombre: string;
  telefono: string;
  habitacion: string | null;
  pedido: string | null;
  estado: EstadoReservaWeb;
  reservaId: number | null;
  confirmadaEn: string | null;
  confirmadaPor: string | null;
  canceladaEn: string | null;
  canceladaPor: string | null;
  rechazadaEn?: string | null;
  rechazadaPor?: string | null;
  motivoRechazo?: string | null;
  // Restricciones dietarias (las que marcó el cliente, o las de la fila).
  dieta?: Dieta[] | null;
  dietaOtra?: string | null;
}

// Chequeo de lugar de una solicitud (GET /api/reservas-web/{id}/chequeo).
export interface ChequeoSolicitud {
  estado: "ok" | "justo" | "sin_lugar" | "cerrado";
  mesasLibres: number;
  lugaresLibres: number;
  reservasALaHora: number;
  cupoHora: number;
  sugeridas: number[];
  libres: { id: number; codigo: string; capacidad: number }[];
}

// Fecha sin reservas web (ver FechasBloqueadasBotController): ese dia (o
// solo ese turno, si turno no es null) el link no toma reservas y le muestra
// al cliente mensajeCliente con el boton de WhatsApp. incluyeBot: el bot de
// WhatsApp tampoco reserva solo. El equipo sigue cargando reservas a mano.
// Datos del restaurante para el link (/admin/restaurante, solo Admin): la
// ubicacion de "Cómo llegar". Ver DatosRestauranteController en la API.
export interface DatosRestaurante {
  direccion: string | null;
  googleMapsUrl: string | null;
  appleMapsUrl: string | null;
  wazeUrl: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
  // Contacto que ve el cliente en el link (WhatsApp: solo números, con código de país).
  telefono?: string | null;
  whatsapp?: string | null;
}

export interface FechaCerradaWeb {
  id: number;
  fecha: string;
  turno: Turno | null;
  motivo: string | null;
  mensajeCliente: string | null;
  incluyeBot: boolean;
  createdAt: string;
}

// Horarios de cada turno por salón (/admin/horarios): cada horario con
// cuántas filas trae la planilla. personalizado = false → el salón usa los
// horarios de siempre para ese turno.
export interface FranjaHoraria {
  hora: string;
  filas: number;
}

export interface HorariosTurno {
  turno: Turno;
  personalizado: boolean;
  horarios: FranjaHoraria[];
}

export interface HorariosSalon {
  salonId: number;
  turnos: HorariosTurno[];
  // Al guardar o restaurar: cuántos días ya abiertos (de hoy en adelante)
  // se rearmaron con los horarios nuevos.
  diasActualizados?: number;
}

// Pestaña «Ubicaciones» de un evento (GET /api/eventos/{id}/ubicacion, ver
// components/UbicacionesEvento.tsx). Una mesa con el número y la posición
// del turno (si se renombró o se corrió solo para el evento) y los de
// siempre. ocupada: la tiene alguien que no es del evento (otra reserva del
// salón o un walk-in).
export interface MesaUbicacion {
  id: number;
  salonId: number;
  codigo: string;
  codigoOriginal: string | null;
  capacidad: number;
  forma: "redonda" | "cuadrada";
  rotacion: number;
  orden: number;
  posX: number | null;
  posY: number | null;
  posXOriginal: number | null;
  posYOriginal: number | null;
  movida: boolean;
  mesaPadreId: number | null;
  esTemporal: boolean;
  agregada: boolean;
  ocupada: boolean;
  reducida: boolean;
  // Mesa larga (mesas pegadas para el evento): las que la forman, «45 + 46 + 47».
  unidaCon?: string | null;
  // Punteras puestas a mano (ver Mesa.punteras).
  punteras?: number;
}

export interface ReservaUbicacion {
  id: number;
  nombre: string | null;
  pax: number;
  infantiles: number;
  bebes: number;
  habTel: string | null;
  comentarios: string | null;
  dieta: Dieta[];
  dietaOtra: string | null;
  mesaIds: number[];
  pidioMesa: boolean;
}

export interface UbicacionEvento {
  eventoId: number;
  salonPrincipal: number;
  salones: number[];
  mesas: MesaUbicacion[];
  reservas: ReservaUbicacion[];
}

// ---- Cochera de huéspedes (solo el rol recepcion; api/Controllers/CocheraController.cs)
export type TipoVehiculo = "hatchback" | "sedan" | "suv" | "pickup" | "moto";

export interface VehiculoCochera {
  id: number;
  lugar: number;
  patente: string;
  tipo: TipoVehiculo;
  color: string; // id de lib/cochera/disposicion.ts → COLORES
  modelo: string | null;
  habitacion: string;
  huesped: string | null;
  checkOut: string | null; // yyyy-mm-dd
  // true: la llave está en el tablero de recepción; false: la tiene el huésped.
  llaveEnTablero: boolean;
  ingreso: string; // ISO (UTC)
}

export type TipoMovimientoCochera = "ingreso" | "salida" | "llaveEntregada" | "llaveRecibida" | "mudanza";

export interface MovimientoCochera {
  id: number;
  fecha: string; // ISO (UTC)
  tipo: TipoMovimientoCochera;
  estadiaId: number;
  patente: string;
  habitacion: string;
  lugar: number;
  lugarAnterior: number | null;
  llaveEnTablero: boolean;
  usuario: string | null;
}

export interface Cochera {
  lugares: number;
  hoy: string; // yyyy-mm-dd, hora de Argentina
  vehiculos: VehiculoCochera[];
  movimientos: MovimientoCochera[]; // los de hoy, el más nuevo primero
}

export interface DatosVehiculoCochera {
  patente: string;
  tipo: TipoVehiculo;
  color: string;
  modelo: string | null;
  habitacion: string;
  huesped: string | null;
  checkOut: string | null;
}
