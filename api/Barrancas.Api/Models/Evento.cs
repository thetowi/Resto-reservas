namespace Barrancas.Api.Models;

/// <summary>
/// Un evento con menú especial pagado por adelantado (ej. «Cena de
/// Nochebuena»): una fecha y un turno de un salón. Mientras exista:
/// - la planilla de ese turno no trae filas vacías: se arma sola con las
///   ventas pagadas (ver VentaEvento y EventosService), todas a HoraInicio;
/// - el link de reservas y el bot no toman ese turno (se reserva por
///   WhatsApp, como con «Cerrar reservas web»);
/// - el panel muestra la pestaña «Ventas».
/// El total de cada venta sale de los precios: adultos, menú infantil
/// (menores de EdadMenuInfantil) y sin cargo (menores de EdadSinCargo).
/// </summary>
public class Evento
{
    public int Id { get; set; }
    public string Nombre { get; set; } = string.Empty;

    public DateOnly Fecha { get; set; }
    public Turno Turno { get; set; }
    public int SalonId { get; set; }
    public Salon? Salon { get; set; }

    // "HH:mm": la hora de todas las reservas del evento.
    public string HoraInicio { get; set; } = "21:00";

    // Comensales que se pueden vender (null = sin límite).
    public int? Cupo { get; set; }

    public decimal PrecioAdulto { get; set; }
    public decimal PrecioMenor { get; set; }
    public int EdadMenuInfantil { get; set; } = 10;
    public int EdadSinCargo { get; set; } = 3;

    // Métodos de pago que se pueden elegir en las ventas, separados por «|».
    public string MetodosPago { get; set; } = string.Empty;

    // Lo ve el cliente en el link junto al botón de WhatsApp (opcional).
    public string? MensajeCliente { get; set; }

    public DateTime CreadoEn { get; set; } = DateTime.UtcNow;
    public string? CreadoPor { get; set; }

    public List<VentaEvento> Ventas { get; set; } = new();

    public static readonly string[] MetodosPorDefecto =
        ["Efectivo", "Transferencia", "Tarjeta de crédito", "Tarjeta de débito", "Mercado Pago", "Cargo a habitación"];

    public List<string> ListaMetodos() =>
        MetodosPago.Split('|', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();

    public decimal TotalDe(int adultos, int menores) => adultos * PrecioAdulto + menores * PrecioMenor;
}
