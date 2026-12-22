using Barrancas.Api.Models;

namespace Barrancas.Api.Dtos;

// Pestaña «Ubicaciones» de un evento (ver UbicacionesEventoController).

// Una mesa tal como se ve en el evento: con el número y la posición del
// turno (si se renombró o se corrió solo para el evento) y los de siempre
// para poder volver atrás. Ocupada: la tiene otra reserva del salón (que no
// es del evento) o un walk-in; no se le puede sentar a nadie del evento.
public record MesaUbicacionDto(
    int Id,
    int SalonId,
    string Codigo,
    string? CodigoOriginal,
    int Capacidad,
    FormaMesa Forma,
    int Rotacion,
    int Orden,
    double? PosX,
    double? PosY,
    double? PosXOriginal,
    double? PosYOriginal,
    bool Movida,
    int? MesaPadreId,
    bool EsTemporal,
    bool Agregada,
    bool Ocupada,
    bool Reducida,
    // Mesa larga (ver Models/UnionMesaTurno.cs): las que la forman, «45 + 46 + 47».
    string? UnidaCon = null,
    // Punteras puestas a mano (ver Mesa.Punteras).
    int Punteras = 0);

public record ReservaUbicacionDto(
    int Id,
    string? Nombre,
    int Pax,
    int Infantiles,
    int Bebes,
    string? HabTel,
    string? Comentarios,
    List<DietaDto> Dieta,
    string? DietaOtra,
    List<int> MesaIds,
    bool PidioMesa);

public record UbicacionEventoDto(
    int EventoId,
    int SalonPrincipal,
    List<int> Salones,
    List<MesaUbicacionDto> Mesas,
    List<ReservaUbicacionDto> Reservas);

public record SalonesEventoRequest(List<int> SalonIds);

public record PosicionMesaRequest(int MesaId, double PosX, double PosY);

public record PosicionesMesaRequest(List<PosicionMesaRequest> Posiciones);

public record RestaurarPlanoRequest(int SalonId);

// Rotacion: 0 (acostada) o 90 (parada). Punteras: puestas a mano, 0 a 2.
public record AgregarMesaEventoRequest(int SalonId, string? Codigo, int Capacidad, FormaMesa Forma, double? PosX, double? PosY, int Rotacion = 0, int Punteras = 0);

public record CambiarMesaEventoRequest(string? Codigo, int? Capacidad, FormaMesa? Forma, int? Rotacion = null, int? Punteras = null);

public record AsignacionMesasRequest(int ReservaId, List<int> MesaIds);

public record AsignacionesRequest(List<AsignacionMesasRequest> Asignaciones);

// Pegar mesas para el evento: MesaIds (la que se arrastró, que puede ser una
// mesa larga) a MesaQuietaId (la que quedó quieta, que pone el número).
// PosX/PosY/Rotacion: dónde queda la mesa larga (0 = acostada, 90 = parada).
public record UnirMesasRequest(int MesaQuietaId, List<int> MesaIds, double PosX, double PosY, int Rotacion);
