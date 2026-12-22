namespace Barrancas.Api.Models;

/// <summary>
/// Una de las mesas que forman una mesa larga (ver UnionMesaTurno),
/// principal incluida. Mientras la unión existe, esta mesa no se ve en ese
/// turno.
/// </summary>
public class PiezaUnionMesa
{
    public int Id { get; set; }

    public int UnionMesaTurnoId { get; set; }
    public UnionMesaTurno? Union { get; set; }

    public int MesaId { get; set; }
    public Mesa? Mesa { get; set; }
}
