using Barrancas.Api.Models;

namespace Barrancas.Api.Dtos;

public record ReservaDto(
    int Id,
    DateOnly Fecha,
    Turno Turno,
    int Orden,
    string? Hora,
    // Antes era una sola mesa (MesaId); ahora puede ser mas de una para
    // grupos grandes. Vienen ordenadas por Mesa.Orden.
    List<int> MesaIds,
    List<string> MesaCodigos,
    int? Pax,
    string? Nombre,
    string? HabTel,
    string? Comentarios,
    bool Asistio,
    bool PidioMesa,
    // Se tildo cuando esta reserva ya vino, comio y se fue: sus mesas (mas
    // arriba, MesaIds/MesaCodigos) se siguen mostrando como historial, pero
    // dejan de contar como ocupadas (ver TurnoDataDto.MesasOcupadas /
    // DiaService) — quedan libres para un walk-in u otra reserva.
    bool Retirada,
    DateTime UpdatedAt,
    // De donde vino esta reserva y, si vino del chatbot de WhatsApp, si la
    // pudo confirmar sola o quedo pendiente de que el staff la resuelva a
    // mano (ver Models/OrigenReserva.cs / Models/EstadoReserva.cs). En una
    // reserva cargada por el staff (el caso de siempre) estos vienen en sus
    // defaults — Staff / Confirmada — y no significan nada especial.
    OrigenReserva Origen,
    EstadoReserva Estado,
    // Orden de llegada (ver Models/Reserva.cs): cuándo entró (UTC) y quién
    // la cargó. Null en las filas vacías y en las cargadas a mano antes de
    // que existiera este dato.
    DateTime? RecibidaEn = null,
    string? RecibidaPor = null,
    // Reserva de un grupo que ocupa un sector completo (ver
    // Models/SectorTurno.cs): el sector. Null en las comunes.
    int? SectorId = null,
    // Fila de una venta de un evento (ver Models/VentaEvento.cs): el
    // desglose de comensales y lo que le falta. Null en las demás.
    VentaEnReservaDto? Venta = null,
    // Restricciones dietarias (ver Models/DietaReserva.cs): cuáles y para
    // cuántas personas, y el texto de «otra».
    List<DietaDto>? Dieta = null,
    string? DietaOtra = null,
    // Usuario (Id) que la cargó en la fila vacía (ver Reserva.CargadaPorId):
    // el panel de un Staff marca las suyas y bloquea lo de los demás.
    int? CargadaPorId = null,
    // De los Pax, cuántos son infantiles y cuántos bebés con silla alta
    // (ver Reserva.Infantiles); el resto son adultos.
    int Infantiles = 0,
    int Bebes = 0
);

// Una restricción dietaria de una reserva: Tipo (ver DietaReserva.Tipos) y
// para cuántas personas de la mesa (0 = «?», todavía no se sabe cuántos).
public record DietaDto(string Tipo, int Cantidad);

// después
public record TurnoDataDto(
    DateOnly Fecha,
    Turno Turno,
    int SalonId,
    List<ReservaDto> Reservas,
    int TotalPax,
    int TotalAsistio,
    List<int> MesasOcupadas,
    List<int> MesasPedidas,
    List<int> MesasWalkIn,
    bool EstaCerrado,
    string? MotivoCierre,
    List<MesaDto> Mesas,
    // Sectores del salón y su estado en este turno (vacío si el salón no
    // tiene sectores). Ver Models/SectorTurno.cs.
    List<SectorTurnoDto>? Sectores = null,
    // Si ese turno es un evento con menú especial (ver Models/Evento.cs).
    EventoTurnoDto? Evento = null,
    // Cerrado porque el salón no abre ese turno ese día (Admin → Salones),
    // no porque alguien lo cerró a mano.
    bool CerradoPorSalon = false
);

// Merienda viene null para los salones que no la ofrecen (ver
// Salon.PermiteMerienda / DiaService.GetDiaAsync): ese turno ni siquiera se
// calcula para ellos, para no generar reservas "fantasma" en un salon que
// nunca usa ese horario.
public record DiaDto(DateOnly Fecha, TurnoDataDto Almuerzo, TurnoDataDto Cena, TurnoDataDto? Merienda);

// después
// CodigoOriginal viene null salvo en TurnoDataDto.Mesas cuando esta mesa
// tiene un renombre por turno activo (ver DiaService / RenombreMesaTurno):
// ahi Codigo ya es el nuevo numero para mostrar, y CodigoOriginal guarda el
// numero real de /admin/mesas, para poder ofrecer "revertir" en el frontend.
// Reducida viene en false salvo en TurnoDataDto.Mesas cuando esta mesa fue
// deshabilitada con "Reducir salón" para ESE turno puntual (ver DiaService /
// MesaReducida): el frontend la saca de "Mesas disponibles" sin tocar el
// resto (sigue en Meta.mesas y en el plano normalmente).
// SectorId: el sector del salón en el que está la mesa (ver Models/Sector.cs).
public record MesaDto(int Id, string Codigo, int Capacidad, int? MesaPadreId, int Orden, double? PosX, double? PosY, int SalonId, bool EsTemporal, FormaMesa Forma, bool Fijada, int Rotacion, string? CodigoOriginal = null, bool Reducida = false, int? SectorId = null)
{
    // Van como propiedades y no en el constructor: las proyecciones de EF
    // (Select(m => new MesaDto(...))) no pueden omitir argumentos opcionales.

    // Si es una mesa larga de un evento (ver Models/UnionMesaTurno.cs): las
    // mesas que la forman, «45 + 46 + 47».
    public string? UnidaCon { get; init; }

    // Punteras puestas a mano (ver Mesa.Punteras): ya cuentan como lugares.
    public int Punteras { get; init; }

    // Dónde quedó la mesa para el evento de ese turno, si se corrió en
    // Ubicaciones (ver Models/PosicionMesaTurno.cs). PosX/PosY siguen siendo
    // su lugar de siempre: el Mapa del día dibuja la mesa acá, y el editor
    // del Mapa del salón, allá.
    public double? PosXTurno { get; init; }
    public double? PosYTurno { get; init; }
}

// Trae TODAS las mesas de TODOS los salones (no solo el elegido en
// pantalla): el frontend las filtra por SalonId donde haga falta, igual
// criterio que ya usaba para ocultar mesas "totalmente divididas" — evita
// tener que volver a pedir /api/meta cada vez que se cambia de salon.
// Salones es la lista completa para el selector.
// Sectores: los de todos los salones activos (ver Models/Sector.cs).
public record MetaDto(List<MesaDto> Mesas, List<SalonDto> Salones, List<SectorDto>? Sectores = null);

public record CrearReservaRequest(DateOnly Fecha, Turno Turno, int SalonId, string? Hora);

// Togglear la marca de walk-in de una mesa desde el panel de mesas
// disponibles: si no estaba marcada, la marca (y valida que no tenga ya una
// reserva real asignada); si ya estaba marcada, la saca (libera la mesa). No
// hace falta mandar SalonId: se deriva de la mesa (ver WalkInController).
public record ToggleWalkInRequest(DateOnly Fecha, Turno Turno, int MesaId);

// Convencion de este DTO para PATCH parcial: en Hora/Nombre/HabTel/Comentarios
// un valor null significa "no tocar este campo" (el frontend, al editar un
// input de texto, siempre manda "" para vaciarlo, nunca null). MesaId y Pax
// en cambio necesitan poder "vaciarse" de verdad (desasignar mesa, borrar la
// cantidad de pax), por eso usan OptionalInt: IsSet=false = no vino en el
// body: no tocar. IsSet=true,Value=null = vino explicitamente en null:
// limpiar el campo.
public record ActualizarReservaRequest(
    string? Hora,
    List<int>? MesaIds,
    OptionalInt Pax,
    string? Nombre,
    string? HabTel,
    string? Comentarios,
    bool? Asistio,
    bool? PidioMesa,
    bool? Retirada,
    // Restricciones dietarias: la lista completa (vacía = sin ninguna); null
    // = no tocar. DietaOtra solo cuenta si viene «otra».
    List<DietaDto>? Dieta = null,
    string? DietaOtra = null,
    // De los Pax, cuántos infantiles y bebés (null = no tocar). Tienen que
    // entrar en los Pax; si bajan los Pax se ajustan solos.
    int? Infantiles = null,
    int? Bebes = null
);
