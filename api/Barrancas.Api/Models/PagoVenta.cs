namespace Barrancas.Api.Models;

/// <summary>
/// Un pago de una venta de evento (ver VentaEvento): cuánto entró, por qué
/// medio y cuándo. Una venta puede tener varios (la seña por transferencia y
/// el saldo en efectivo, por ejemplo); lo pagado de la venta es la suma. Así
/// cada medio de pago acumula lo que entró de verdad por él (el reporte de
/// ventas y las estadísticas suman por medio).
/// </summary>
public class PagoVenta
{
    public int Id { get; set; }

    public int VentaEventoId { get; set; }
    public VentaEvento? VentaEvento { get; set; }

    public decimal Monto { get; set; }
    public string MetodoPago { get; set; } = string.Empty;

    public DateTime Fecha { get; set; } = DateTime.UtcNow;
    public string? CreadoPor { get; set; }
}
