using Barrancas.Api.Models;

namespace Barrancas.Api.Dtos;

// Eventos con menú especial (ver Models/Evento.cs y EventosController).

public record VendedorDto(int Id, string Nombre, string Color, bool Activo, int Orden);
public record CrearVendedorRequest(string Nombre, string? Color);
public record ActualizarVendedorRequest(string? Nombre, string? Color, bool? Activo, int? Orden);

// Vendidos: comensales con algo pagado; Ventas: cantidad de ventas cargadas.
public record EventoDto(
    int Id,
    string Nombre,
    DateOnly Fecha,
    Turno Turno,
    int SalonId,
    string HoraInicio,
    int? Cupo,
    decimal PrecioAdulto,
    decimal PrecioMenor,
    int EdadMenuInfantil,
    int EdadSinCargo,
    List<string> MetodosPago,
    string? MensajeCliente,
    int Ventas,
    int Vendidos);

public record GuardarEventoRequest(
    string Nombre,
    DateOnly Fecha,
    Turno Turno,
    int SalonId,
    string HoraInicio,
    int? Cupo,
    decimal PrecioAdulto,
    decimal PrecioMenor,
    int EdadMenuInfantil,
    int EdadSinCargo,
    List<string>? MetodosPago,
    string? MensajeCliente);

// Lo que el panel necesita del evento de un turno (ver TurnoDataDto.Evento).
public record EventoTurnoDto(
    int Id,
    string Nombre,
    string HoraInicio,
    int? Cupo,
    decimal PrecioAdulto,
    decimal PrecioMenor,
    int EdadMenuInfantil,
    int EdadSinCargo);

// Total: según los precios del evento. Saldo = Total - Pagado.
public record VentaEventoDto(
    int Id,
    int EventoId,
    string Nombre,
    string? Telefono,
    int Adultos,
    int Menores,
    int SinCargo,
    decimal Total,
    string? MetodoPago,
    decimal Pagado,
    decimal Saldo,
    bool FacturaEnviada,
    bool TarjetaEntregada,
    int? VendedorId,
    string? Vendedor,
    string? Comentarios,
    int? ReservaId,
    DateTime CreadaEn,
    string? CreadaPor);

public record VentasEventoDto(EventoDto Evento, List<VentaEventoDto> Ventas, List<VendedorDto> Vendedores);

// Al crear todo viene; al editar, null = no tocar.
public record GuardarVentaRequest(
    string? Nombre,
    string? Telefono,
    int? Adultos,
    int? Menores,
    int? SinCargo,
    string? MetodoPago,
    decimal? Pagado,
    bool? FacturaEnviada,
    bool? TarjetaEntregada,
    int? VendedorId,
    string? Comentarios);

// En la planilla, la fila de una venta: el desglose y lo que le falta.
public record VentaEnReservaDto(
    int VentaId,
    int Adultos,
    int Menores,
    int SinCargo,
    decimal Saldo,
    bool FacturaEnviada,
    bool TarjetaEntregada,
    string? Vendedor);
