namespace Barrancas.Api.Models;

/// <summary>
/// Otro salón que usa un evento grande además del suyo (pestaña
/// «Ubicaciones» del evento): sus mesas aparecen en el plano del evento y
/// las reservas del evento se pueden sentar ahí (ReservaMesa con una mesa de
/// otro salón). Mientras el salón está sumado, sus mesas ocupadas por el
/// evento se ven ocupadas también en la planilla de ese salón (ver
/// DiaService.GetTurnoAsync).
/// </summary>
public class SalonEvento
{
    public int Id { get; set; }

    public int EventoId { get; set; }
    public Evento? Evento { get; set; }

    public int SalonId { get; set; }
    public Salon? Salon { get; set; }
}
