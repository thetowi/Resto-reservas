using Barrancas.Api.Data;
using Barrancas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Barrancas.Api.Services;

/// <summary>
/// Mesas pegadas para un evento (ver Models/UnionMesaTurno.cs): lo que
/// comparten la pestaña Ubicaciones (separar, «Restaurar plano») y el
/// borrado de un evento.
/// </summary>
public static class UnionesMesa
{
    public static Task<List<UnionMesaTurno>> DelTurnoAsync(BarrancasDbContext db, DateOnly fecha, Turno turno, IEnumerable<int> salones)
    {
        var ids = salones.ToList();
        return db.UnionesMesaTurno
            .Include(u => u.Piezas)
            .Where(u => u.Fecha == fecha && u.Turno == turno && ids.Contains(u.SalonId))
            .ToListAsync();
    }

    /// <summary>
    /// Pieza → mesa larga, de todas las mesas pegadas de ese turno (de
    /// cualquier salón). Una reserva que quedó en una pieza (la eligió una
    /// pantalla que todavía no se había enterado de la unión, por ejemplo la
    /// planilla en otra tablet) en realidad está en la mesa larga: así se la
    /// muestra y así se guarda (ver ConMesaLarga).
    /// </summary>
    public static async Task<Dictionary<int, int>> PiezaAUnidaAsync(BarrancasDbContext db, DateOnly fecha, Turno turno)
    {
        var piezas = await db.PiezasUnionMesa
            .AsNoTracking()
            .Where(p => p.Union!.Fecha == fecha && p.Union.Turno == turno)
            .Select(p => new { p.MesaId, p.Union!.MesaUnidaId })
            .ToListAsync();
        return piezas.GroupBy(p => p.MesaId).ToDictionary(g => g.Key, g => g.First().MesaUnidaId);
    }

    /// <summary>Las mesas, con cada pieza cambiada por su mesa larga y sin repetir (en el mismo orden).</summary>
    public static List<int> ConMesaLarga(IEnumerable<int> mesaIds, IReadOnlyDictionary<int, int> piezaAUnida) =>
        mesaIds.Select(id => piezaAUnida.TryGetValue(id, out var unida) ? unida : id).Distinct().ToList();

    /// <summary>Las piezas de una mesa larga, la principal primero.</summary>
    public static List<int> PiezasEnOrden(UnionMesaTurno u) =>
        u.Piezas.OrderBy(p => p.MesaId == u.MesaPrincipalId ? 0 : 1).ThenBy(p => p.Id).Select(p => p.MesaId).ToList();

    /// <summary>
    /// Separa una mesa larga: la reserva sentada ahí queda en todas sus
    /// piezas (así no pierde lugar), un walk-in pasa a la principal y se
    /// borra la mesa larga con su unión. No guarda: lo hace quien llama.
    /// </summary>
    public static async Task SepararAsync(BarrancasDbContext db, UnionMesaTurno u)
    {
        var piezas = PiezasEnOrden(u);
        var sentadas = await db.ReservaMesas.Where(rm => rm.MesaId == u.MesaUnidaId).ToListAsync();
        foreach (var rm in sentadas)
        {
            var ya = await db.ReservaMesas.Where(x => x.ReservaId == rm.ReservaId).Select(x => x.MesaId).ToListAsync();
            db.ReservaMesas.Remove(rm);
            foreach (var p in piezas.Where(p => !ya.Contains(p)))
            {
                db.ReservaMesas.Add(new ReservaMesa { ReservaId = rm.ReservaId, MesaId = p });
            }
        }
        foreach (var w in await db.WalkIns.Where(w => w.MesaId == u.MesaUnidaId).ToListAsync())
        {
            w.MesaId = u.MesaPrincipalId;
        }
        db.PiezasUnionMesa.RemoveRange(u.Piezas);
        db.UnionesMesaTurno.Remove(u);
        var mesa = await db.Mesas.FirstOrDefaultAsync(m => m.Id == u.MesaUnidaId);
        if (mesa is not null) db.Mesas.Remove(mesa);
    }
}
