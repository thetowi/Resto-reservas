namespace Barrancas.Api.Models;

/// <summary>
/// Mesa que existe SOLO para una fecha+turno+salón puntual: la que se agrega
/// para un evento grande (alquilada o armada para la ocasión) desde la
/// pestaña «Ubicaciones». La mesa en sí es una fila de Mesas con
/// EsTemporal = true (como las mitades de DivisionMesaTurno); esta fila dice
/// a qué turno pertenece, para que DiaService la muestre solo ahí. Al borrar
/// la mesa se borra esta fila con ella.
/// </summary>
public class MesaAgregadaTurno
{
    public int Id { get; set; }
    public DateOnly Fecha { get; set; }
    public Turno Turno { get; set; }
    public int SalonId { get; set; }
    public Salon? Salon { get; set; }

    public int MesaId { get; set; }
    public Mesa? Mesa { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
