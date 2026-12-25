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
/// - Pegar mesas arma una mesa larga solo para el turno (UnionMesaTurno),
///   con el número de la que quedó quieta.
/// Mirar lo puede cualquiera del equipo; cambiar, solo un Admin (como las
/// mesas en la planilla).
/// </summary>
[ApiController]
[Authorize]
[Route("api/eventos/{id:int}/ubicacion")]
public class UbicacionesEventoController : ControllerBase
{
    private const int CapacidadMaxima = 30;
    private const int LugaresMaximosUnion = 80;
    private const int MaxPunteras = 2;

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
        // Una pieza de una mesa larga (una pantalla desactualizada) se guarda como la mesa larga.
        var piezaAUnida = await UnionesMesa.PiezaAUnidaAsync(_db, e.Fecha, e.Turno);
        var pedidas = req.Asignaciones.GroupBy(a => a.ReservaId).ToDictionary(g => g.Key, g => UnionesMesa.ConMesaLarga(g.Last().MesaIds ?? [], piezaAUnida));

        foreach (var (reservaId, mesaIds) in pedidas)
        {
            if (!porId.TryGetValue(reservaId, out var r)) return BadRequest(new { error = "Una de las reservas no es de este evento." });
            var actuales = UnionesMesa.ConMesaLarga(r.ReservaMesas.Select(rm => rm.MesaId), piezaAUnida).OrderBy(x => x).ToList();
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
        var queda = reservas.ToDictionary(r => r.Id, r => pedidas.TryGetValue(r.Id, out var p) ? p : UnionesMesa.ConMesaLarga(r.ReservaMesas.Select(rm => rm.MesaId), piezaAUnida));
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
        foreach (var p in pedidas)
        {
            var x = Math.Max(0, Math.Round(p.PosX));
            var y = Math.Max(0, Math.Round(p.PosY));
            var m = mesas[p.MesaId];
            if (m.EsTemporal)
            {
                // Una mesa del turno parada (rotada) se guarda como la acostada
                // girada sobre su centro: su x/y pueden quedar negativos.
                m.PosX = Math.Round(p.PosX);
                m.PosY = Math.Round(p.PosY);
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
        // El Mapa del día dibuja las mesas donde quedaron para el evento.
        await AvisarAsync(e, mesas.Values.Select(m => m.SalonId));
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
        // También separa las mesas pegadas de ese salón.
        foreach (var u in await UnionesMesa.DelTurnoAsync(_db, e.Fecha, e.Turno, [req.SalonId]))
        {
            await UnionesMesa.SepararAsync(_db, u);
        }
        await _db.SaveChangesAsync();
        await AvisarAsync(e, [req.SalonId]);
        return Ok(await ArmarAsync(e));
    }

    /// <summary>
    /// Pega mesas para el evento: las de MesaIds (la que se arrastró; puede
    /// ser una mesa larga) a MesaQuietaId (la que quedó quieta y pone el
    /// número). Quedan como una mesa larga con la suma de los lugares, solo
    /// para este turno. Si alguna tenía una reserva sentada, la de la mesa
    /// quieta (o, si no tenía, la de la arrastrada) queda en la mesa larga;
    /// otra reserva que estuviera en la arrastrada vuelve a la lista.
    /// </summary>
    [Authorize(Roles = "Admin")]
    [HttpPost("uniones")]
    public async Task<ActionResult<UbicacionEventoDto>> Unir(int id, UnirMesasRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var arrastradas = (req.MesaIds ?? []).Distinct().Where(m => m != req.MesaQuietaId).ToList();
        if (arrastradas.Count == 0) return BadRequest(new { error = "Falta la mesa que se pega." });
        if (req.Rotacion is not (0 or 90)) return BadRequest(new { error = "La mesa larga va acostada (0) o parada (90)." });

        var salones = await SalonesDeAsync(e);
        var quieta = await _db.Mesas.FirstOrDefaultAsync(m => m.Id == req.MesaQuietaId);
        if (quieta is null || !salones.Contains(quieta.SalonId)) return BadRequest(new { error = "Esa mesa no es de los salones del evento." });
        var t = await _dia.GetTurnoAsync(e.Fecha, e.Turno, quieta.SalonId, sembrar: false);
        var visibles = t.Mesas.ToDictionary(m => m.Id);
        var ids = arrastradas.Append(quieta.Id).ToList();
        if (ids.Any(x => !visibles.ContainsKey(x)))
        {
            return BadRequest(new { error = "Las mesas tienen que ser del mismo salón y verse en el evento: actualizá la página." });
        }
        foreach (var m in ids.Select(x => visibles[x]))
        {
            // Las mitades de una mesa dividida sí se pegan (ver UnirPorTurno en
            // MesasController: mientras una esté unida, no se vuelve a armar la mesa).
            if (m.Forma == FormaMesa.Redonda) return BadRequest(new { error = $"La mesa {m.Codigo} es redonda: las redondas no se unen." });
        }
        var reservasEvento = (await _db.Reservas
            .Where(r => r.Fecha == e.Fecha && r.Turno == e.Turno && r.SalonId == e.SalonId)
            .Select(r => r.Id)
            .ToListAsync()).ToHashSet();
        var otras = await OcupadasPorOtrosAsync(e, salones, reservasEvento);
        var ocupada = ids.FirstOrDefault(x => otras.Contains(x));
        if (ocupada != 0) return Conflict(new { error = $"La mesa {visibles[ocupada].Codigo} la tiene otra reserva del salón o un walk-in." });
        var total = ids.Sum(x => visibles[x].Capacidad);
        if (total > LugaresMaximosUnion) return BadRequest(new { error = $"Una mesa unida lleva hasta {LugaresMaximosUnion} lugares." });

        var uniones = (await UnionesMesa.DelTurnoAsync(_db, e.Fecha, e.Turno, [quieta.SalonId])).ToDictionary(u => u.MesaUnidaId);
        var destino = uniones.GetValueOrDefault(quieta.Id);
        var absorbidas = arrastradas.Where(x => uniones.ContainsKey(x)).Select(x => uniones[x]).ToList();
        var piezasNuevas = arrastradas.Where(x => !uniones.ContainsKey(x))
            .Concat(absorbidas.SelectMany(u => UnionesMesa.PiezasEnOrden(u)))
            .ToList();

        // Reservas sentadas en esas mesas: una sola queda en la mesa larga.
        // También cuentan las que quedaron en una pieza de esas mesas largas
        // (ver UnionesMesa.PiezaAUnidaAsync): están sentadas en la mesa larga.
        var piezasQuieta = destino?.Piezas.Select(p => p.MesaId).ToHashSet() ?? [];
        var conPiezas = ids.Concat(piezasQuieta).Concat(absorbidas.SelectMany(u => u.Piezas.Select(p => p.MesaId))).Distinct().ToList();
        var filas = await _db.ReservaMesas
            .Include(rm => rm.Reserva)
            .Where(rm => conPiezas.Contains(rm.MesaId) && rm.Reserva.Fecha == e.Fecha && rm.Reserva.Turno == e.Turno)
            .ToListAsync();
        var duenio = filas.Where(rm => (rm.MesaId == quieta.Id || piezasQuieta.Contains(rm.MesaId)) && !rm.Reserva.Retirada).Select(rm => rm.Reserva).FirstOrDefault()
            ?? filas.Where(rm => !rm.Reserva.Retirada).OrderBy(rm => rm.Reserva.Orden).Select(rm => rm.Reserva).FirstOrDefault();
        var pierden = filas.Select(rm => rm.Reserva).Where(r => r.Id != duenio?.Id).DistinctBy(r => r.Id).ToList();
        var pedida = pierden.FirstOrDefault(r => r.PidioMesa);
        if (pedida is not null)
        {
            return BadRequest(new { error = $"{pedida.Nombre ?? "Una reserva"} tiene mesa pedida: destildá «Pidió mesa» en la planilla para moverla." });
        }
        var conservar = duenio is not null && destino is not null
            ? filas.FirstOrDefault(rm => rm.ReservaId == duenio.Id && rm.MesaId == destino.MesaUnidaId)
            : null;
        _db.ReservaMesas.RemoveRange(filas.Where(rm => rm != conservar));
        foreach (var r in pierden) r.UpdatedAt = DateTime.UtcNow;

        // Las mesas largas que se arrastraron se deshacen: sus piezas pasan a la nueva.
        foreach (var u in absorbidas)
        {
            _db.PiezasUnionMesa.RemoveRange(u.Piezas);
            _db.UnionesMesaTurno.Remove(u);
            _db.Mesas.Remove(await _db.Mesas.FirstAsync(m => m.Id == u.MesaUnidaId));
        }

        Mesa unida;
        if (destino is not null)
        {
            unida = await _db.Mesas.FirstAsync(m => m.Id == destino.MesaUnidaId);
            foreach (var p in piezasNuevas) destino.Piezas.Add(new PiezaUnionMesa { MesaId = p });
        }
        else
        {
            unida = new Mesa
            {
                Codigo = visibles[quieta.Id].Codigo,
                Forma = FormaMesa.Cuadrada,
                SalonId = quieta.SalonId,
                SectorId = quieta.SectorId,
                Orden = quieta.Orden,
                EsTemporal = true,
            };
            _db.Mesas.Add(unida);
            _db.UnionesMesaTurno.Add(new UnionMesaTurno
            {
                Fecha = e.Fecha,
                Turno = e.Turno,
                SalonId = quieta.SalonId,
                MesaUnida = unida,
                MesaPrincipalId = quieta.Id,
                Piezas = [new PiezaUnionMesa { MesaId = quieta.Id }, .. piezasNuevas.Select(p => new PiezaUnionMesa { MesaId = p })],
            });
        }
        unida.Capacidad = total;
        unida.Rotacion = req.Rotacion;
        // Sin tope en 0: una mesa larga parada se guarda como la acostada
        // girada sobre su centro, así que su x puede quedar negativa.
        unida.PosX = Math.Round(req.PosX);
        unida.PosY = Math.Round(req.PosY);
        if (duenio is not null && conservar is null)
        {
            _db.ReservaMesas.Add(new ReservaMesa { ReservaId = duenio.Id, Mesa = unida });
            duenio.UpdatedAt = DateTime.UtcNow;
        }
        await _db.SaveChangesAsync();
        await AvisarAsync(e, [quieta.SalonId]);
        return Ok(await ArmarAsync(e));
    }

    /// <summary>
    /// Separa una mesa larga: vuelven a verse las mesas que la forman, cada
    /// una en su lugar de antes. La reserva sentada queda en todas ellas.
    /// </summary>
    [Authorize(Roles = "Admin")]
    [HttpDelete("uniones/{mesaId:int}")]
    public async Task<ActionResult<UbicacionEventoDto>> Separar(int id, int mesaId)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var salones = await SalonesDeAsync(e);
        var u = (await UnionesMesa.DelTurnoAsync(_db, e.Fecha, e.Turno, salones)).FirstOrDefault(x => x.MesaUnidaId == mesaId);
        if (u is null) return NotFound(new { error = "Esa mesa no es una mesa unida del evento." });
        await UnionesMesa.SepararAsync(_db, u);
        await _db.SaveChangesAsync();
        await AvisarAsync(e, [u.SalonId]);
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
        if (req.Rotacion is not (0 or 90)) return BadRequest(new { error = "La mesa va acostada (0) o parada (90)." });
        if (req.Punteras is < 0 or > MaxPunteras) return BadRequest(new { error = $"Una mesa lleva hasta {MaxPunteras} punteras." });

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
            Rotacion = req.Forma == FormaMesa.Redonda ? 0 : req.Rotacion,
            Punteras = req.Punteras,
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

    /// <summary>Cambia número, lugares, forma, posición (acostada/parada) o punteras de una mesa agregada para el evento.</summary>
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
        if (req.Rotacion is int rot)
        {
            if (rot is not (0 or 90)) return BadRequest(new { error = "La mesa va acostada (0) o parada (90)." });
            mesa.Rotacion = rot;
        }
        if (mesa.Forma == FormaMesa.Redonda) mesa.Rotacion = 0;
        if (req.Punteras is int punteras)
        {
            if (punteras is < 0 or > MaxPunteras) return BadRequest(new { error = $"Una mesa lleva hasta {MaxPunteras} punteras." });
            mesa.Punteras = punteras;
        }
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
        // Las mesas que están dentro de una mesa larga no se ven, pero vuelven al separarla.
        var ocultas = await _db.PiezasUnionMesa
            .Where(p => p.Union!.Fecha == e.Fecha && p.Union.Turno == e.Turno && p.Union.SalonId == salonId)
            .Select(p => p.Mesa!.Codigo)
            .ToListAsync();
        return t.Mesas.Where(m => m.Id != salvo).Select(m => m.Codigo).Concat(ocultas).ToHashSet(StringComparer.OrdinalIgnoreCase);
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
        // Ocupar una pieza de una mesa larga es ocupar la mesa larga.
        var piezaAUnida = await UnionesMesa.PiezaAUnidaAsync(_db, e.Fecha, e.Turno);
        var ocupadas = deReservas.Concat(walkIns).ToList();
        return ocupadas.Concat(UnionesMesa.ConMesaLarga(ocupadas, piezaAUnida)).ToHashSet();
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
        // Una reserva que quedó en una pieza de una mesa larga está sentada en la mesa larga.
        var piezaAUnida = await UnionesMesa.PiezaAUnidaAsync(_db, e.Fecha, e.Turno);
        var reservas = filas
            .Where(r => (r.Pax ?? 0) > 0 || !string.IsNullOrWhiteSpace(r.Nombre))
            .Select(r => new ReservaUbicacionDto(
                r.Id, r.Nombre, r.Pax ?? 0, r.Infantiles, r.Bebes, r.HabTel, r.Comentarios,
                DietaReserva.Leer(r.Dieta), r.DietaOtra, UnionesMesa.ConMesaLarga(r.MesaIds, piezaAUnida), r.PidioMesa))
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
                    m.MesaPadreId, m.EsTemporal, agregadas.Contains(m.Id), otras.Contains(m.Id), m.Reducida, m.UnidaCon, m.Punteras));
            }
        }
        return new UbicacionEventoDto(e.Id, e.SalonId, salones, mesas, reservas);
    }

    // Siempre avisa también a la planilla del evento: sus reservas pueden
    // estar sentadas en las mesas que cambiaron aunque sean de otro salón.
    private async Task AvisarAsync(Evento e, IEnumerable<int> salones)
    {
        ReservaOnlineService.InvalidarCache();
        foreach (var salonId in salones.Prepend(e.SalonId).Distinct())
        {
            var data = await _dia.GetTurnoAsync(e.Fecha, e.Turno, salonId, sembrar: false);
            var grupo = ReservasHub.GrupoDe(e.Fecha.ToString("yyyy-MM-dd"), e.Turno.ToString().ToLowerInvariant(), salonId);
            await _hub.Clients.Group(grupo).SendAsync("TurnoActualizado", data);
        }
    }
}
