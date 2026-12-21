namespace Barrancas.Api.Models;

/// <summary>
/// Un vehículo de un huésped en la cochera, desde que entra hasta que sale
/// (ver CocheraController). Mientras Egreso es null ocupa su Lugar (del 1 al
/// CocheraController.Lugares); un lugar tiene a lo sumo un vehículo adentro.
/// No hay sensores: lo que se ve es lo que registra Recepción.
/// </summary>
public class EstadiaCochera
{
    public int Id { get; set; }
    public int Lugar { get; set; }
    // En mayúsculas y con un espacio entre grupos («AE 482 KM», «OPK 512»).
    public string Patente { get; set; } = string.Empty;
    public TipoVehiculo Tipo { get; set; } = TipoVehiculo.Sedan;
    // Id del color de la paleta de la web (blanco, plata, gris, negro, rojo,
    // bordo, azul, verde, beige).
    public string Color { get; set; } = "blanco";
    public string? Modelo { get; set; }
    public string Habitacion { get; set; } = string.Empty;
    public string? Huesped { get; set; }
    public DateOnly? CheckOut { get; set; }
    // true: la llave está colgada en el gancho del lugar, en recepción;
    // false: la tiene el huésped.
    public bool LlaveEnTablero { get; set; }
    public DateTime Ingreso { get; set; }
    public DateTime? Egreso { get; set; }
    public int? IngresoPorId { get; set; }
    public int? EgresoPorId { get; set; }
}
