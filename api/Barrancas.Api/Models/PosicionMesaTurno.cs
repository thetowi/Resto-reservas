namespace Barrancas.Api.Models;

/// <summary>
/// Dónde va una mesa del salón SOLO para una fecha+turno puntual (pestaña
/// «Ubicaciones» de un evento): se corrió para armar el evento, pero su
/// lugar de siempre (Mesa.PosX/PosY, el Mapa del salón) no cambia. Las
/// mesas que ya son del turno (mitades de una división, mesas agregadas)
/// no usan esto: se mueven directo, porque no tienen un lugar de siempre.
/// </summary>
public class PosicionMesaTurno
{
    public int Id { get; set; }
    public DateOnly Fecha { get; set; }
    public Turno Turno { get; set; }

    public int MesaId { get; set; }
    public Mesa? Mesa { get; set; }

    public double PosX { get; set; }
    public double PosY { get; set; }
}
