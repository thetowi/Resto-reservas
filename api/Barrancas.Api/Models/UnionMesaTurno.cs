namespace Barrancas.Api.Models;

/// <summary>
/// Mesas pegadas para un evento grande (pestaña «Ubicaciones»), válido SOLO
/// para una fecha+turno+salón puntual: lo inverso de DivisionMesaTurno.
/// Mientras existe esta fila, ese turno ve UNA mesa larga (MesaUnida, una
/// fila de Mesas con EsTemporal = true, con la suma de los lugares y el
/// número de la mesa que quedó quieta al pegarlas) en vez de las mesas que
/// la forman (Piezas), que se ocultan. Así la planilla, el plano, las
/// punteras y el croquis la ven como una mesa más. «Separar» borra la mesa
/// larga (y esta fila con ella) y vuelven a verse las piezas.
/// </summary>
public class UnionMesaTurno
{
    public int Id { get; set; }
    public DateOnly Fecha { get; set; }
    public Turno Turno { get; set; }
    public int SalonId { get; set; }
    public Salon? Salon { get; set; }

    // La mesa larga que se ve en el turno.
    public int MesaUnidaId { get; set; }
    public Mesa? MesaUnida { get; set; }

    // La que quedó quieta al pegarlas: le da el número a la mesa larga y es
    // la primera de la lista al separar.
    public int MesaPrincipalId { get; set; }
    public Mesa? MesaPrincipal { get; set; }

    public List<PiezaUnionMesa> Piezas { get; set; } = [];

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
