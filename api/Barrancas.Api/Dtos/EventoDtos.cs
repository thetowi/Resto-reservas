using Barrancas.Api.Models;

namespace Barrancas.Api.Dtos;

// Eventos con menú especial (ver Models/Evento.cs y EventosController).

// Grupo: "recepcion" o "salon" (ver Models/Vendedor.cs).
public record VendedorDto(int Id, string Nombre, string Color, bool Activo, int Orden, string Grupo);
public record CrearVendedorRequest(string Nombre, string? Color, string? Grupo = null);
public record ActualizarVendedorRequest(string? Nombre, string? Color, bool? Activo, int? Orden, string? Grupo = null);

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

// Un pago de una venta (ver Models/PagoVenta.cs).
public record PagoVentaDto(int Id, decimal Monto, string MetodoPago, DateTime Fecha, string? CreadoPor);

// Total: según los precios del evento. Saldo = Total - Pagado. Pagado es
// la suma de Pagos y MetodoPago, el medio del último.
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
    string? CreadaPor,
    List<PagoVentaDto> Pagos,
    bool Huesped,
    string? Habitacion,
    List<DietaDto>? Dieta = null,
    string? DietaOtra = null,
    // Quién la cargó (Usuario.Id; null en las viejas): un Staff solo edita las suyas.
    int? CreadaPorId = null);

public record VentasEventoDto(EventoDto Evento, List<VentaEventoDto> Ventas, List<VendedorDto> Vendedores);

public record PagoRequest(decimal Monto, string? MetodoPago);

// Al crear todo viene; al editar, null = no tocar.
// Pagos: NuevoPago suma un pago con su medio y QuitarPagos borra pagos por
// id. Pagado/MetodoPago (lo que manda la tabla, y la venta nueva) también
// sirven: si Pagado sube, la diferencia entra como un pago con ese medio;
// si baja, se descuenta de los últimos pagos; con el mismo monto y otro
// medio, se corrige el medio del último pago.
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
    string? Comentarios,
    PagoRequest? NuevoPago = null,
    List<int>? QuitarPagos = null,
    bool? Huesped = null,
    string? Habitacion = null,
    // Restricciones dietarias: la lista completa ([] = ninguna; null = no
    // tocar). Cantidad 0 = «?»; ninguna puede pasar de los comensales.
    List<DietaDto>? Dieta = null,
    string? DietaOtra = null);

// En la planilla, la fila de una venta: el desglose y lo que le falta. A un
// huésped no le faltan factura ni tarjeta: se le entregan al ingresar.
public record VentaEnReservaDto(
    int VentaId,
    int Adultos,
    int Menores,
    int SinCargo,
    decimal Saldo,
    bool FacturaEnviada,
    bool TarjetaEntregada,
    string? Vendedor,
    bool Huesped = false);
