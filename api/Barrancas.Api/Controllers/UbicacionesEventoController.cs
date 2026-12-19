using Barrancas.Api.Data;
using Barrancas.Api.Dtos;
using Barrancas.Api.Hubs;
using Barrancas.Api.Models;
using Barrancas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace Barrancas.Api.Controllers;

/// <summary>
/// Pestaña «Ubicaciones» de un evento grande: el plano de los salones del
/// evento (el suyo y los que se le sumen), dónde se sienta cada reserva y
/// los cambios de mesas que valen solo para ese turno.
/// - Sentar a una reserva es lo mismo que elegirle mesa en la planilla
///   (ReservaMesa): se ve igual en las dos pestañas.
/// - Mover una mesa del salón guarda la posición solo para el turno
///   (PosicionMesaTurno); el Mapa del salón no cambia.
/// - Las mesas agregadas para el evento son mesas temporales del turno
///   (MesaAgregadaTurno).
/// - Dividir, unir y renombrar una mesa usan los mismos endpoints «por
///   turno» de MesasController.
/// Mirar lo puede cualquiera del equipo; cambiar, solo un Admin (como las
/// mesas en la planilla).
/// </summary>
[ApiController]
[Authorize]
[Route("api/eventos/{id:int}/ubicacion")]
public class UbicacionesEventoController : ControllerBase
{
    private const int CapacidadMaxima = 30;

    private readonly BarrancasDbContext _db;
    private readonly DiaService _dia;
    private readonly IHubContext<ReservasHub> _hub;

    public UbicacionesEventoController(BarrancasDbContext db, DiaService dia, IHubContext<ReservasHub> hub)
    {
        _db = db;
        _dia = dia;
        _hub = hub;
    }

    [HttpGet]
    public async Task<ActionResult<UbicacionEventoDto>> Ver(int id)
    {
        var e = await _db.Eventos.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        return Ok(await ArmarAsync(e));
    }

    // ---------------------------------------------------------------- reservas

    /// <summary>
    /// Sienta (o levanta) reservas del evento: reemplaza las mesas de cada
    /// reserva indicada. Todas juntas, así un intercambio o «Ubicar
    /// automáticamente» es un solo cambio.
    /// </summary>
    [Authorize(Roles = "Admin")]
    [HttpPut("asignaciones")]
    public async Task<ActionResult<UbicacionEventoDto>> Asignar(int id, AsignacionesRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        if (req.Asignaciones is null || req.Asignaciones.Count == 0) return Ok(await ArmarAsync(e));

        var salones = await SalonesDeAsync(e);
        var reservas = await _db.Reservas
            .Include(r => r.ReservaMesas)
            .Where(r => r.Fecha == e.Fecha && r.Turno == e.Turno && r.SalonId == e.SalonId)
            .ToListAsync();
        var porId = reservas.ToDictionary(r => r.Id);
        var pedidas = req.Asignaciones.GroupBy(a => a.ReservaId).ToDictionary(g => g.Key, g => (g.Last().MesaIds ?? []).Distinct().ToList());

        foreach (var (reservaId, mesaIds) in pedidas)
        {
            if (!porId.TryGetValue(reservaId, out var r)) return BadRequest(new { error = "Una de las reservas no es de este evento." });
            var actuales = r.ReservaMesas.Select(rm => rm.MesaId).OrderBy(x => x).ToList();
            if (r.PidioMesa && !actuales.SequenceEqual(mesaIds.OrderBy(x => x)))
            {
                return BadRequest(new { error = $"{r.Nombre ?? "Una reserva"} tiene mesa pedida: destildá «Pidió mesa» en la planilla para moverla." });
            }
        }

        var todas = pedidas.Values.SelectMany(x => x).Distinct().ToList();
        var mesas = await _db.Mesas.Where(m => todas.Contains(m.Id)).ToDictionaryAsync(m => m.Id);
        if (mesas.Count != todas.Count) return BadRequest(new { error = "Alguna de las mesas ya no existe: actualizá la página." });
        if (mesas.Values.Any(m => !salones.Contains(m.SalonId))) return BadRequest(new { error = "Hay una mesa de un salón que no es del evento." });

        // Ninguna mesa en dos reservas del evento a la vez.
        var queda = reservas.ToDictionary(r => r.Id, r => pedidas.TryGetValue(r.Id, out var p) ? p : r.ReservaMesas.Select(rm => rm.MesaId).ToList());
        var repetida = queda.SelectMany(kv => kv.Value.Select(m => (Mesa: m, Reserva: kv.Key))).GroupBy(x => x.Mesa).FirstOrDefault(g => g.Count() > 1 && g.Any(x => pedidas.ContainsKey(x.Reserva)));
        if (repetida is not null)
        {
            var codigo = mesas.TryGetValue(repetida.Key, out var rep) ? rep.Codigo : (await _db.Mesas.FindAsync(repetida.Key))?.Codigo;
            return Conflict(new { error = $"La mesa {codigo} quedaría en dos reservas a la vez." });
        }

        // Ni en una mesa que ya tiene otra reserva (de otro salón) o un walk-in.
        var otras = await OcupadasPorOtrosAsync(e, salones, reservas.Select(r => r.Id).ToHashSet());
        var choque = todas.FirstOrDefault(x => otras.Contains(x));
        if (choque != 0) return Conflict(new { error = $"La mesa {mesas[choque].Codigo} ya está ocupada por otra reserva del salón." });

        foreach (var (reservaId, mesaIds) in pedidas)
        {
            var r = porId[reservaId];
            _db.ReservaMesas.RemoveRange(r.ReservaMesas);
            _db.ReservaMesas.AddRange(mesaIds.Select(m => new ReservaMesa { ReservaId = r.Id, MesaId = m }));
            r.UpdatedAt = DateTime.UtcNow;
        }
        await _db.SaveChangesAsync();
        await AvisarAsync(e, salones);
        return Ok(await ArmarAsync(e));
    }

    // ---------------------------------------------------------------- salones

    /// <summary>Qué otros salones usa el evento (reemplaza la lista).</summary>
    [Authorize(Roles = "Admin")]
    [HttpPut("salones")]
    public async Task<ActionResult<UbicacionEventoDto>> Salones(int id, SalonesEventoRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var pedidos = (req.SalonIds ?? []).Where(s => s != e.SalonId).Distinct().ToList();
        var validos = await _db.Salones.Where(s => pedidos.Contains(s.Id) && s.Activo).Select(s => s.Id).ToListAsync();
        if (validos.Count != pedidos.Count) return BadRequest(new { error = "Alguno de los salones no existe o no está activo." });

        var antes = await _db.SalonesEvento.Where(x => x.EventoId == id).ToListAsync();
        var sacados = antes.Where(x => !pedidos.Contains(x.SalonId)).ToList();
        _db.SalonesEvento.RemoveRange(sacados);
        foreach (var nuevo in pedidos.Where(p => antes.All(x => x.SalonId != p)))
        {
            _db.SalonesEvento.Add(new SalonEvento { EventoId = id, SalonId = nuevo });
        }

        // Las reservas del evento que estaban sentadas en un salón que se saca
        // vuelven a quedar sin esa mesa.
        var idsSacados = sacados.Select(x => x.SalonId).ToList();
        if (idsSacados.Count > 0)
        {
            var sueltas = await _db.ReservaMesas
                .Where(rm => idsSacados.Contains(rm.Mesa.SalonId)
                    && rm.Reserva.Fecha == e.Fecha && rm.Reserva.Turno == e.Turno && rm.Reserva.SalonId == e.SalonId)
                .ToListAsync();
            _db.ReservaMesas.RemoveRange(sueltas);
        }
        await _db.SaveChangesAsync();
        await AvisarAsync(e, (await SalonesDeAsync(e)).Concat(idsSacados));
        return Ok(await ArmarAsync(e));
    }

    // ---------------------------------------------------------------- mesas

    /// <summary>
    /// Dónde va cada mesa en el evento. Una mesa del salón guarda la posición
    /// solo para este turno; una del turno (mitad o agregada) se mueve directo.
    /// </summary>
    [Authorize(Roles = "Admin")]
    [HttpPut("posiciones")]
    public async Task<ActionResult<UbicacionEventoDto>> Posiciones(int id, PosicionesMesaRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var salones = await SalonesDeAsync(e);
        var pedidas = (req.Posiciones ?? []).GroupBy(p => p.MesaId).Select(g => g.Last()).ToList();
        var ids = pedidas.Select(p => p.MesaId).ToList();
        var mesas = await _db.Mesas.Where(m => ids.Contains(m.Id)).ToDictionaryAsync(m => m.Id);
        if (mesas.Count != ids.Count || mesas.Values.Any(m => !salones.Contains(m.SalonId)))
        {
            return BadRequest(new { error = "Alguna de las mesas no es de los salones del evento." });
        }
        var guardadas = await _db.PosicionesMesaTurno
            .Where(p => p.Fecha == e.Fecha && p.Turno == e.Turno && ids.Contains(p.MesaId))
            .ToDictionaryAsync(p => p.MesaId);
        var conTemporales = new HashSet<int>();
        foreach (var p in pedidas)
        {
            var x = Math.Max(0, Math.Round(p.PosX));
            var y = Math.Max(0, Math.Round(p.PosY));
            var m = mesas[p.MesaId];
            if (m.EsTemporal)
            {
                m.PosX = x;
                m.PosY = y;
                conTemporales.Add(m.SalonId);
            }
            else if (m.PosX == x && m.PosY == y)
            {
                // Volvió a su lugar de siempre: deja de estar movida.
                if (guardadas.TryGetValue(m.Id, out var vieja)) _db.PosicionesMesaTurno.Remove(vieja);
            }
            else if (guardadas.TryGetValue(m.Id, out var g))
            {
                g.PosX = x;
                g.PosY = y;
            }
            else
            {
                _db.PosicionesMesaTurno.Add(new PosicionMesaTurno { Fecha = e.Fecha, Turno = e.Turno, MesaId = m.Id, PosX = x, PosY = y });
            }
        }
        await _db.SaveChangesAsync();
        // El plano del panel también dibuja las mesas del turno.
        if (conTemporales.Count > 0) await AvisarAsync(e, conTemporales);
        return Ok(await ArmarAsync(e));
    }

    /// <summary>
    /// «Restaurar plano»: las mesas de un salón vuelven a su lugar y su número
    /// de siempre en este turno.
    /// </summary>
    [Authorize(Roles = "Admin")]
    [HttpPost("restaurar")]
    public async Task<ActionResult<UbicacionEventoDto>> Restaurar(int id, RestaurarPlanoRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var posiciones = await _db.PosicionesMesaTurno
            .Where(p => p.Fecha == e.Fecha && p.Turno == e.Turno && p.Mesa!.SalonId == req.SalonId)
            .ToListAsync();
        var renombres = await _db.RenombresMesaTurno
            .Where(r => r.Fecha == e.Fecha && r.Turno == e.Turno && r.SalonId == req.SalonId)
            .ToListAsync();
        _db.PosicionesMesaTurno.RemoveRange(posiciones);
        _db.RenombresMesaTurno.RemoveRange(renombres);
        await _db.SaveChangesAsync();
        await AvisarAsync(e, [req.SalonId]);
        return Ok(await ArmarAsync(e));
    }

    /// <summary>Agrega una mesa solo para el evento (alquilada o armada para la ocasión).</summary>
    [Authorize(Roles = "Admin")]
    [HttpPost("mesas")]
    public async Task<ActionResult<UbicacionEventoDto>> AgregarMesa(int id, AgregarMesaEventoRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var salones = await SalonesDeAsync(e);
        if (!salones.Contains(req.SalonId)) return BadRequest(new { error = "Ese salón no es del evento." });
        if (req.Capacidad < 1 || req.Capacidad > CapacidadMaxima) return BadRequest(new { error = $"Una mesa lleva de 1 a {CapacidadMaxima} lugares." });

        var usados = await CodigosDelTurnoAsync(e, req.SalonId);
        var codigo = req.Codigo?.Trim() ?? "";
        if (codigo.Length > 8) return BadRequest(new { error = "El número de mesa puede tener hasta 8 caracteres." });
        if (codigo.Length == 0)
        {
            var n = 1;
            while (usados.Contains($"E{n}")) n++;
            codigo = $"E{n}";
        }
        else if (usados.Contains(codigo))
        {
            return Conflict(new { error = $"Ya hay una mesa {codigo} en este salón." });
        }

        var orden = await _db.Mesas.Where(m => m.SalonId == req.SalonId).Select(m => (int?)m.Orden).MaxAsync() ?? 0;
        var mesa = new Mesa
        {
            Codigo = codigo,
            Capacidad = req.Capacidad,
            Forma = req.Forma,
            SalonId = req.SalonId,
            Orden = orden + 1,
            EsTemporal = true,
            PosX = req.PosX is double x ? Math.Max(0, Math.Round(x)) : null,
            PosY = req.PosY is double y ? Math.Max(0, Math.Round(y)) : null,
        };
        _db.Mesas.Add(mesa);
        await _db.SaveChangesAsync();
        _db.MesasAgregadasTurno.Add(new MesaAgregadaTurno { Fecha = e.Fecha, Turno = e.Turno, SalonId = req.SalonId, MesaId = mesa.Id });
        await _db.SaveChangesAsync();
        await AvisarAsync(e, [req.SalonId]);
        return Ok(await ArmarAsync(e));
    }

    /// <summary>Cambia número, lugares o forma de una mesa agregada para el evento.</summary>
    [Authorize(Roles = "Admin")]
    [HttpPatch("mesas/{mesaId:int}")]
    public async Task<ActionResult<UbicacionEventoDto>> CambiarMesa(int id, int mesaId, CambiarMesaEventoRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var mesa = await MesaAgregadaAsync(e, mesaId);
        if (mesa is null) return NotFound(new { error = "Esa mesa no es una mesa agregada para el evento." });

        if (req.Capacidad is int cap)
        {
            if (cap < 1 || cap > CapacidadMaxima) return BadRequest(new { error = $"Una mesa lleva de 1 a {CapacidadMaxima} lugares." });
            mesa.Capacidad = cap;
        }
        if (req.Forma is FormaMesa forma) mesa.Forma = forma;
        if (req.Codigo is not null)
        {
            var codigo = req.Codigo.Trim();
            if (codigo.Length == 0 || codigo.Length > 8) return BadRequest(new { error = "El número de mesa lleva de 1 a 8 caracteres." });
            var usados = await CodigosDelTurnoAsync(e, mesa.SalonId, mesa.Id);
            if (usados.Contains(codigo)) return Conflict(new { error = $"Ya hay una mesa {codigo} en este salón." });
            mesa.Codigo = codigo;
        }
        await _db.SaveChangesAsync();
        await AvisarAsync(e, [mesa.SalonId]);
        return Ok(await ArmarAsync(e));
    }

    /// <summary>Saca una mesa agregada (si tenía una reserva, la reserva queda sin esa mesa).</summary>
    [Authorize(Roles = "Admin")]
    [HttpDelete("mesas/{mesaId:int}")]
    public async Task<ActionResult<UbicacionEventoDto>> QuitarMesa(int id, int mesaId)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var mesa = await MesaAgregadaAsync(e, mesaId);
        if (mesa is null) return NotFound(new { error = "Esa mesa no es una mesa agregada para el evento." });

        _db.ReservaMesas.RemoveRange(await _db.ReservaMesas.Where(rm => rm.MesaId == mesaId).ToListAsync());
        _db.WalkIns.RemoveRange(await _db.WalkIns.Where(w => w.MesaId == mesaId).ToListAsync());
        _db.Mesas.Remove(mesa);
        await _db.SaveChangesAsync();
        await AvisarAsync(e, (await SalonesDeAsync(e)).Append(mesa.SalonId));
        return Ok(await ArmarAsync(e));
    }

    // ---------------------------------------------------------------- armar

    private async Task<List<int>> SalonesDeAsync(Evento e)
    {
        var extra = await _db.SalonesEvento
            .Where(x => x.EventoId == e.Id && x.Salon!.Activo)
            .OrderBy(x => x.Salon!.Orden)
            .Select(x => x.SalonId)
            .ToListAsync();
        return [e.SalonId, .. extra.Where(s => s != e.SalonId)];
    }

    private async Task<Mesa?> MesaAgregadaAsync(Evento e, int mesaId)
    {
        var salones = await SalonesDeAsync(e);
        var esAgregada = await _db.MesasAgregadasTurno.AnyAsync(a =>
            a.MesaId == mesaId && a.Fecha == e.Fecha && a.Turno == e.Turno && salones.Contains(a.SalonId));
        return esAgregada ? await _db.Mesas.FirstOrDefaultAsync(m => m.Id == mesaId) : null;
    }

    // Los números que ya se ven en ese salón en el turno (renombres incluidos).
    private async Task<HashSet<string>> CodigosDelTurnoAsync(Evento e, int salonId, int? salvo = null)
    {
        var t = await _dia.GetTurnoAsync(e.Fecha, e.Turno, salonId, sembrar: false);
        return t.Mesas.Where(m => m.Id != salvo).Select(m => m.Codigo).ToHashSet(StringComparer.OrdinalIgnoreCase);
    }

    // Mesas de los salones del evento que tiene alguien que no es del evento:
    // otra reserva (de la planilla de ese salón) o un walk-in.
    private async Task<HashSet<int>> OcupadasPorOtrosAsync(Evento e, List<int> salones, HashSet<int> reservasEvento)
    {
        var deReservas = await _db.ReservaMesas
            .Where(rm => salones.Contains(rm.Mesa.SalonId) && rm.Reserva.Fecha == e.Fecha && rm.Reserva.Turno == e.Turno
                && !rm.Reserva.Retirada && !reservasEvento.Contains(rm.ReservaId))
            .Select(rm => rm.MesaId)
            .ToListAsync();
        var walkIns = await _db.WalkIns
            .Where(w => w.Fecha == e.Fecha && w.Turno == e.Turno && salones.Contains(w.SalonId))
            .Select(w => w.MesaId)
            .ToListAsync();
        return deReservas.Concat(walkIns).ToHashSet();
    }

    private async Task<UbicacionEventoDto> ArmarAsync(Evento e)
    {
        var salones = await SalonesDeAsync(e);
        var filas = await _db.Reservas
            .AsNoTracking()
            .Where(r => r.Fecha == e.Fecha && r.Turno == e.Turno && r.SalonId == e.SalonId)
            .OrderBy(r => r.Orden)
            .Select(r => new
            {
                r.Id, r.Nombre, r.Pax, r.Infantiles, r.Bebes, r.HabTel, r.Comentarios, r.Dieta, r.DietaOtra, r.PidioMesa,
                MesaIds = r.ReservaMesas.Select(rm => rm.MesaId).ToList(),
            })
            .ToListAsync();
        var reservas = filas
            .Where(r => (r.Pax ?? 0) > 0 || !string.IsNullOrWhiteSpace(r.Nombre))
            .Select(r => new ReservaUbicacionDto(
                r.Id, r.Nombre, r.Pax ?? 0, r.Infantiles, r.Bebes, r.HabTel, r.Comentarios,
                DietaReserva.Leer(r.Dieta), r.DietaOtra, r.MesaIds, r.PidioMesa))
            .ToList();

        var otras = await OcupadasPorOtrosAsync(e, salones, filas.Select(r => r.Id).ToHashSet());
        var posiciones = await _db.PosicionesMesaTurno
            .AsNoTracking()
            .Where(p => p.Fecha == e.Fecha && p.Turno == e.Turno)
            .ToDictionaryAsync(p => p.MesaId);
        var agregadas = (await _db.MesasAgregadasTurno
            .Where(a => a.Fecha == e.Fecha && a.Turno == e.Turno)
            .Select(a => a.MesaId)
            .ToListAsync()).ToHashSet();

        var mesas = new List<MesaUbicacionDto>();
        foreach (var salonId in salones)
        {
            var t = await _dia.GetTurnoAsync(e.Fecha, e.Turno, salonId, sembrar: false);
            foreach (var m in t.Mesas.Where(x => x.Capacidad > 0))
            {
                var p = m.EsTemporal ? null : posiciones.GetValueOrDefault(m.Id);
                mesas.Add(new MesaUbicacionDto(
                    m.Id, m.SalonId, m.Codigo, m.CodigoOriginal, m.Capacidad, m.Forma, m.Rotacion, m.Orden,
                    p?.PosX ?? m.PosX, p?.PosY ?? m.PosY,
                    m.EsTemporal ? null : m.PosX, m.EsTemporal ? null : m.PosY,
                    p is not null,
                    m.MesaPadreId, m.EsTemporal, agregadas.Contains(m.Id), otras.Contains(m.Id), m.Reducida));
            }
        }
        return new UbicacionEventoDto(e.Id, e.SalonId, salones, mesas, reservas);
    }

    private async Task AvisarAsync(Evento e, IEnumerable<int> salones)
    {
        ReservaOnlineService.InvalidarCache();
        foreach (var salonId in salones.Distinct())
        {
            var data = await _dia.GetTurnoAsync(e.Fecha, e.Turno, salonId, sembrar: false);
            var grupo = ReservasHub.GrupoDe(e.Fecha.ToString("yyyy-MM-dd"), e.Turno.ToString().ToLowerInvariant(), salonId);
            await _hub.Clients.Group(grupo).SendAsync("TurnoActualizado", data);
        }
    }
}
