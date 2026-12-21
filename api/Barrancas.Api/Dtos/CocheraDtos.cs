using Barrancas.Api.Models;

namespace Barrancas.Api.Dtos;

// Cochera de huéspedes (ver Controllers/CocheraController.cs).

public record VehiculoCocheraDto(
    int Id,
    int Lugar,
    string Patente,
    TipoVehiculo Tipo,
    string Color,
    string? Modelo,
    string Habitacion,
    string? Huesped,
    DateOnly? CheckOut,
    bool LlaveEnTablero,
    DateTime Ingreso);

public record MovimientoCocheraDto(
    int Id,
    DateTime Fecha,
    TipoMovimientoCochera Tipo,
    int EstadiaId,
    string Patente,
    string Habitacion,
    int Lugar,
    int? LugarAnterior,
    bool LlaveEnTablero,
    string? Usuario);

// Lugares: cuántos tiene la cochera (numerados del 1 en adelante; la web
// dibuja la disposición). Vehiculos: los que están adentro. Movimientos: los
// de hoy, del más nuevo al más viejo. Hoy: la fecha local (para «Sale hoy»).
public record CocheraDto(
    int Lugares,
    DateOnly Hoy,
    List<VehiculoCocheraDto> Vehiculos,
    List<MovimientoCocheraDto> Movimientos);

// Alta de un vehículo que entra. LlaveEnTablero: la deja en recepción.
public record IngresoCocheraRequest(
    int Lugar,
    string Patente,
    TipoVehiculo Tipo,
    string Color,
    string? Modelo,
    string Habitacion,
    string? Huesped,
    DateOnly? CheckOut,
    bool LlaveEnTablero);

// Corregir los datos de un vehículo que ya está adentro (todos juntos: lo
// que venga vacío queda vacío).
public record DatosVehiculoRequest(
    string Patente,
    TipoVehiculo Tipo,
    string Color,
    string? Modelo,
    string Habitacion,
    string? Huesped,
    DateOnly? CheckOut);

public record MoverVehiculoRequest(int Lugar);

public record LlaveVehiculoRequest(bool EnTablero);
