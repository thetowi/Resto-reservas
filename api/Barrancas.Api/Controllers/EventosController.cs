using Barrancas.Api.Data;
using Barrancas.Api.Dtos;
using Barrancas.Api.Models;
using Barrancas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Barrancas.Api.Controllers;

/// <summary>
/// Eventos con menú especial (ver Models/Evento.cs) y sus ventas. Armar,
/// editar y borrar eventos es solo para Admin; vender (la pestaña Ventas del
/// panel) lo puede hacer cualquiera del equipo.
/// </summary>
[ApiController]
[Authorize]
[Route("api/eventos")]
public class EventosController : ControllerBase
{
    private readonly BarrancasDbContext _db;
    private readonly EventosService _eventos;

    public EventosController(BarrancasDbContext db, EventosService eventos)
    {
        _db = db;
        _eventos = eventos;
    }

    private ActionResult Error(EventosService.ErrorEventos e) =>
        e.Choque ? Conflict(new { error = e.Message }) : BadRequest(new { error = e.Message });

    // desde: por defecto, los de hoy en adelante y los del último mes.
    [HttpGet]
    public async Task<ActionResult<List<EventoDto>>> Listar([FromQuery] DateOnly? desde)
    {
        var limite = desde ?? ReservaOnlineService.HoyLocal().AddDays(-31);
        var eventos = await _db.Eventos.Where(e => e.Fecha >= limite).OrderBy(e => e.Fecha).ThenBy(e => e.Turno).ToListAsync();
        var ids = eventos.Select(e => e.Id).ToList();
        var ventas = await _db.VentasEvento.Where(v => ids.Contains(v.EventoId)).ToListAsync();
        return Ok(eventos.Select(e => EventosService.ADto(e, ventas.Where(v => v.EventoId == e.Id).ToList())).ToList());
    }

    [Authorize(Roles = "Admin")]
    [HttpPost]
    public async Task<ActionResult<EventoDto>> Crear(GuardarEventoRequest req)
    {
        var e = new Evento { CreadoPor = ReservaWebService.Usuario(User) };
        try
        {
            await _eventos.AplicarAsync(e, req);
        }
        catch (EventosService.ErrorEventos ex)
        {
            return Error(ex);
        }
        _db.Eventos.Add(e);
        await _db.SaveChangesAsync();
        await _eventos.PrepararTurnoAsync(e);
        await _eventos.AvisarAsync(e);
        return Ok(await _eventos.ADtoAsync(e));
    }

    [Authorize(Roles = "Admin")]
    [HttpPut("{id:int}")]
    public async Task<ActionResult<EventoDto>> Actualizar(int id, GuardarEventoRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var antes = (e.Fecha, e.Turno, e.SalonId);
        try
        {
            await _eventos.AplicarAsync(e, req);
        }
        catch (EventosService.ErrorEventos ex)
        {
            return Error(ex);
        }
        await _db.SaveChangesAsync();

        // Sin ventas se puede mudar de día: la planilla de antes vuelve a la normal.
        if (antes != (e.Fecha, e.Turno, e.SalonId))
        {
            await _eventos.DespuesDeBorrarAsync(antes.Fecha, antes.Turno, antes.SalonId);
            await _eventos.AvisarTurnoAsync(antes.Fecha, antes.Turno, antes.SalonId);
        }
        // Hora de inicio, edades o precios nuevos: las filas de las ventas al día.
        foreach (var v in await _db.VentasEvento.Where(v => v.EventoId == e.Id).ToListAsync())
        {
            await _eventos.SincronizarAsync(v, e);
        }
        await _eventos.PrepararTurnoAsync(e);
        await _eventos.AvisarAsync(e);
        return Ok(await _eventos.ADtoAsync(e));
    }

    // Solo sin ventas: hay que borrarlas antes (no se pierden pagos por error).
    [Authorize(Roles = "Admin")]
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Borrar(int id)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var ventas = await _db.VentasEvento.CountAsync(v => v.EventoId == id);
        if (ventas > 0)
        {
            return Conflict(new { error = $"Este evento tiene {ventas} {(ventas == 1 ? "venta" : "ventas")}: borralas antes desde la pestaña Ventas." });
        }
        // Lo que se armó en «Ubicaciones» solo para este evento: las mesas
        // agregadas (sin reservas encima) y las posiciones del turno.
        var salones = await _db.SalonesEvento.Where(x => x.EventoId == id).Select(x => x.SalonId).ToListAsync();
        salones.Add(e.SalonId);
        // Las mesas pegadas se separan (sus reservas quedan en las piezas).
        var uniones = await UnionesMesa.DelTurnoAsync(_db, e.Fecha, e.Turno, salones);
        foreach (var u in uniones) await UnionesMesa.SepararAsync(_db, u);
        if (uniones.Count > 0) await _db.SaveChangesAsync();
        var agregadas = await _db.MesasAgregadasTurno
            .Where(a => a.Fecha == e.Fecha && a.Turno == e.Turno && salones.Contains(a.SalonId))
            .Select(a => a.MesaId)
            .ToListAsync();
        var conReserva = await _db.ReservaMesas.Where(rm => agregadas.Contains(rm.MesaId)).Select(rm => rm.MesaId).ToListAsync();
        _db.Mesas.RemoveRange(await _db.Mesas.Where(m => agregadas.Contains(m.Id) && !conReserva.Contains(m.Id)).ToListAsync());
        _db.PosicionesMesaTurno.RemoveRange(await _db.PosicionesMesaTurno
            .Where(p => p.Fecha == e.Fecha && p.Turno == e.Turno && salones.Contains(p.Mesa!.SalonId))
            .ToListAsync());
        _db.Eventos.Remove(e);
        await _db.SaveChangesAsync();
        await _eventos.DespuesDeBorrarAsync(e.Fecha, e.Turno, e.SalonId);
        await _eventos.AvisarTurnoAsync(e.Fecha, e.Turno, e.SalonId);
        return NoContent();
    }

    // ---------------------------------------------------------------- ventas

    // Un Staff ve todas las ventas y carga nuevas, pero solo edita o borra
    // las que cargó él (VentaEvento.CreadaPorId). Admin y Recepción (desde
    // el 22/12/2026) cambian, cobran y borran cualquiera; en la planilla de
    // reservas Recepción sigue limitada como Staff.
    private const string ErrorVentaAjena = "Esta venta la cargó otro usuario: solo un administrador o recepción la pueden cambiar.";

    private bool PuedeCambiar(VentaEvento v) =>
        User.IsInRole(nameof(Rol.Admin))
        || User.IsInRole(nameof(Rol.Recepcion))
        || (v.CreadaPorId is int id && id == ReservaWebService.UsuarioId(User));

    [HttpGet("{id:int}/ventas")]
    public async Task<ActionResult<VentasEventoDto>> Ventas(int id)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        return Ok(await _eventos.VentasAsync(e));
    }

    [HttpPost("{id:int}/ventas")]
    public async Task<ActionResult<VentasEventoDto>> CrearVenta(int id, GuardarVentaRequest req)
    {
        var e = await _db.Eventos.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "No existe ese evento." });
        var v = new VentaEvento { EventoId = e.Id, CreadaPor = ReservaWebService.Usuario(User), CreadaPorId = ReservaWebService.UsuarioId(User) };
        try
        {
            await _eventos.AplicarVentaAsync(v, e, req, nueva: true, ReservaWebService.Usuario(User));
        }
        catch (EventosService.ErrorEventos ex)
        {
            return Error(ex);
        }
        _db.VentasEvento.Add(v);
        await _db.SaveChangesAsync();
        await _eventos.SincronizarAsync(v, e);
        await _eventos.AvisarAsync(e);
        return Ok(await _eventos.VentasAsync(e));
    }

    [HttpPatch("ventas/{ventaId:int}")]
    public async Task<ActionResult<VentasEventoDto>> ActualizarVenta(int ventaId, GuardarVentaRequest req)
    {
        var v = await _db.VentasEvento.Include(x => x.Pagos).FirstOrDefaultAsync(x => x.Id == ventaId);
        if (v is null) return NotFound(new { error = "No existe esa venta." });
        if (!PuedeCambiar(v)) return StatusCode(StatusCodes.Status403Forbidden, new { error = ErrorVentaAjena });
        var e = await _db.Eventos.FirstAsync(x => x.Id == v.EventoId);
        try
        {
            await _eventos.AplicarVentaAsync(v, e, req, nueva: false, ReservaWebService.Usuario(User));
        }
        catch (EventosService.ErrorEventos ex)
        {
            return Error(ex);
        }
        await _db.SaveChangesAsync();
        await _eventos.SincronizarAsync(v, e);
        await _eventos.AvisarAsync(e);
        return Ok(await _eventos.VentasAsync(e));
    }

    [HttpDelete("ventas/{ventaId:int}")]
    public async Task<ActionResult<VentasEventoDto>> BorrarVenta(int ventaId)
    {
        var v = await _db.VentasEvento.FirstOrDefaultAsync(x => x.Id == ventaId);
        if (v is null) return NotFound(new { error = "No existe esa venta." });
        if (!PuedeCambiar(v)) return StatusCode(StatusCodes.Status403Forbidden, new { error = ErrorVentaAjena });
        var e = await _db.Eventos.FirstAsync(x => x.Id == v.EventoId);
        await _eventos.SacarDeLaPlanillaAsync(v);
        _db.VentasEvento.Remove(v);
        await _db.SaveChangesAsync();
        await _eventos.AvisarAsync(e);
        return Ok(await _eventos.VentasAsync(e));
    }
}
