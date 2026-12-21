namespace Barrancas.Api.Models;

public enum TipoMovimientoCochera
{
    Ingreso = 0,
    Salida = 1,
    // La llave pasa del tablero al huésped, o vuelve al tablero.
    LlaveEntregada = 2,
    LlaveRecibida = 3,
    // El vehículo se corrió a otro lugar (LugarAnterior → Lugar).
    Mudanza = 4,
}

/// <summary>
/// Lo que pasó en la cochera, para «Movimientos de hoy». Guarda la patente,
/// la habitación y quién lo hizo tal como estaban en ese momento.
/// </summary>
public class MovimientoCochera
{
    public int Id { get; set; }
    public DateTime Fecha { get; set; }
    public TipoMovimientoCochera Tipo { get; set; }
    public int EstadiaCocheraId { get; set; }
    public EstadiaCochera? EstadiaCochera { get; set; }
    public string Patente { get; set; } = string.Empty;
    public string Habitacion { get; set; } = string.Empty;
    public int Lugar { get; set; }
    public int? LugarAnterior { get; set; }
    // Dónde quedó la llave después del movimiento.
    public bool LlaveEnTablero { get; set; }
    public int? UsuarioId { get; set; }
    public string? UsuarioNombre { get; set; }
}
