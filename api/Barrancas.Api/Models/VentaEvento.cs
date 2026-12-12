namespace Barrancas.Api.Models;

/// <summary>
/// Una venta de un evento (ver Evento): quién compró, cuántos (adultos, menú
/// infantil y menores sin cargo), cuánto pagó y cómo, si ya se le mandó la
/// factura y se le entregó la tarjeta, y quién la vendió.
///
/// Apenas tiene algo pagado (seña o total) pasa a la planilla del turno como
/// una reserva (ReservaId) para asignarle mesa; mientras le falte la
/// factura, la tarjeta o el saldo, la fila lo avisa. Si se la deja sin pago
/// o se borra la venta, su fila sale de la planilla.
///
/// Los pagos van uno por uno en Pagos (ver PagoVenta), cada uno con su
/// medio. Pagado y MetodoPago son un resumen que se mantiene al día: la
/// suma de los pagos y el medio del último.
/// </summary>
public class VentaEvento
{
    public int Id { get; set; }

    public int EventoId { get; set; }
    public Evento? Evento { get; set; }

    public string Nombre { get; set; } = string.Empty;
    public string? Telefono { get; set; }

    public int Adultos { get; set; }
    public int Menores { get; set; }
    public int SinCargo { get; set; }

    // El medio del último pago (en un evento sin costo, el que se eligió).
    public string? MetodoPago { get; set; }
    // Lo que ya pagó: la suma de Pagos. El saldo es Total - Pagado.
    public decimal Pagado { get; set; }

    public List<PagoVenta> Pagos { get; set; } = new();

    public bool FacturaEnviada { get; set; }
    public bool TarjetaEntregada { get; set; }

    // Se aloja en el hotel: la factura y la tarjeta se le entregan al hacer
    // el ingreso, así que no quedan como pendientes.
    public bool Huesped { get; set; }
    // La habitación, si ya se sabe (en general recién al hacer el ingreso):
    // se carga en la venta o desde la planilla, en la columna Hab / Tel.
    public string? Habitacion { get; set; }

    public int? VendedorId { get; set; }
    public Vendedor? Vendedor { get; set; }

    public string? Comentarios { get; set; }

    // Restricciones dietarias de la mesa (mismo formato que Reserva.Dieta,
    // ver DietaReserva). Se guardan aunque todavía no haya pagado; al pasar
    // a la planilla la fila las copia, y si se cambian en la fila vuelven acá.
    public string? Dieta { get; set; }
    public string? DietaOtra { get; set; }

    // La fila de la planilla, cuando ya pasó a Reservas.
    public int? ReservaId { get; set; }

    public DateTime CreadaEn { get; set; } = DateTime.UtcNow;
    public string? CreadaPor { get; set; }
    // Quién la cargó (Usuario.Id): un Staff solo edita o borra las suyas.
    // Null en las de antes de esto (cuentan como de un administrador).
    public int? CreadaPorId { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public int Pax => Adultos + Menores + SinCargo;
}
