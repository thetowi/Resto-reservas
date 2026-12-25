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

[ApiController]
[Authorize]
[Route("api/reservas")]
public class ReservasController : ControllerBase
{
    private readonly BarrancasDbContext _db;
    private readonly IHubContext<ReservasHub> _hub;
    private readonly DiaService _diaService;
    private readonly ReservaWebService _reservasWeb;
    private readonly EventosService _eventos;

    public ReservasController(BarrancasDbContext db, IHubContext<ReservasHub> hub, DiaService diaService, ReservaWebService reservasWeb, EventosService eventos)
    {
        _db = db;
        _hub = hub;
        _diaService = diaService;
        _reservasWeb = reservasWeb;
        _eventos = eventos;
    }

    // Permisos del rol Staff (mockup «Claude outputs/capax-permisos-staff.html»):
    // carga reservas en filas vacías (pax, nombre, hab / tel, dieta,
    // comentarios) y cambia o vacía solo las que cargó él (Reserva.CargadaPorId).
    // Una reserva con datos de otro usuario queda bloqueada entera, aunque
    // tenga campos vacíos (pedido del 12/12). Mesas, hora, tildes y filas los
    // maneja un Admin.
    private bool EsAdmin => User.IsInRole(nameof(Rol.Admin));
    private int? UsuarioId => ReservaWebService.UsuarioId(User);

    private const string ErrorSoloAdmin = "Eso lo hace un administrador: tu usuario solo completa datos vacíos y edita sus propias reservas.";
    private const string ErrorDatoAjeno = "Esta reserva la cargó otro usuario: solo un administrador la puede cambiar.";
    private const string ErrorVaciarAjena = "Solo podés vaciar las reservas que cargaste vos.";

    private ObjectResult Prohibido(string error) => StatusCode(StatusCodes.Status403Forbidden, new { error });

    [HttpPost]
    public async Task<ActionResult<TurnoDataDto>> Crear(CrearReservaRequest req)
    {
        if (!EsAdmin) return Prohibido(ErrorSoloAdmin);
        if (!await _db.Salones.AnyAsync(s => s.Id == req.SalonId))
        {
            return BadRequest(new { error = "el salón indicado no existe" });
        }
        if (await _diaService.TurnoCerradoAsync(req.Fecha, req.Turno, req.SalonId))
        {
            return BadRequest(new { error = "este turno está cerrado: no se pueden cargar reservas nuevas" });
        }

        var maxOrden = await _db.Reservas
            .Where(r => r.Fecha == req.Fecha && r.Turno == req.Turno && r.SalonId == req.SalonId)
            .Select(r => (int?)r.Orden)
            .MaxAsync() ?? -1;

        var reserva = new Reserva
        {
            Fecha = req.Fecha,
            Turno = req.Turno,
            SalonId = req.SalonId,
            Orden = maxOrden + 1,
            Hora = req.Hora,
            Asistio = false,
        };

        _db.Reservas.Add(reserva);
        await _db.SaveChangesAsync();

        var data = await BroadcastTurnoAsync(req.Fecha, req.Turno, req.SalonId);
        return CreatedAtAction(nameof(Crear), new { id = reserva.Id }, data);
    }

    [HttpPatch("{id:int}")]
    public async Task<ActionResult<TurnoDataDto>> Actualizar(int id, ActualizarReservaRequest req)
    {
        var reserva = await _db.Reservas.FirstOrDefaultAsync(r => r.Id == id);
        if (reserva is null) return NotFound(new { error = "no encontrada" });

        var cerrado = await _diaService.TurnoCerradoAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);
        if (cerrado)
        {
            return BadRequest(new { error = "este turno está cerrado: no se pueden editar sus reservas" });
        }

        // ¿La fila ya tenía una reserva antes de este cambio? (para el orden
        // de llegada, más abajo).
        var teniaMesas = await _db.ReservaMesas.AnyAsync(rm => rm.ReservaId == reserva.Id);
        var teniaReserva = TieneDatos(reserva) || teniaMesas;

        if (!EsAdmin)
        {
            if (req.Hora is not null || req.MesaIds is not null || req.Asistio.HasValue || req.PidioMesa.HasValue || req.Retirada.HasValue)
            {
                return Prohibido(ErrorSoloAdmin);
            }
            // Una reserva de otro usuario no se toca (ni sus campos vacíos):
            // solo una fila vacía o una reserva suya.
            var suya = !teniaReserva || (reserva.CargadaPorId is int duenio && duenio == UsuarioId);
            var tocaDatos = req.Pax.IsSet || req.Infantiles.HasValue || req.Bebes.HasValue || req.Nombre is not null || req.HabTel is not null || req.Comentarios is not null || req.Dieta is not null;
            if (!suya && tocaDatos) return Prohibido(ErrorDatoAjeno);
        }

        // La fila de una venta de un evento: sus datos (hora, nombre, pax,
        // comentarios) se editan en la pestaña Ventas; acá solo mesas,
        // tildes y la columna Hab / Tel, que va a la venta: a un huésped se
        // le carga la habitación (en general la sabe recién al ingresar) y a
        // los demás, el teléfono.
        var esVenta = await EsVentaAsync(reserva.Id);
        VentaEvento? ventaTocada = null;
        if (esVenta && req.HabTel is not null)
        {
            ventaTocada = await _db.VentasEvento.FirstAsync(v => v.ReservaId == reserva.Id);
            if (ventaTocada.Huesped)
            {
                ventaTocada.Habitacion = EventosService.NormalizarHabitacion(req.HabTel);
            }
            else
            {
                var tel = req.HabTel.Trim();
                ventaTocada.Telefono = tel.Length == 0 ? null : tel.Length > 30 ? tel[..30] : tel;
            }
            ventaTocada.UpdatedAt = DateTime.UtcNow;
            reserva.HabTel = EventosService.HabTelDeFila(ventaTocada);
        }
        if (!esVenta)
        {
            if (req.Hora is not null) reserva.Hora = req.Hora;
            if (req.Nombre is not null) reserva.Nombre = req.Nombre;
            if (req.HabTel is not null) reserva.HabTel = req.HabTel;
            if (req.Comentarios is not null) reserva.Comentarios = req.Comentarios;
            if (req.Pax.IsSet) reserva.Pax = req.Pax.Value;
            // Infantiles y bebés: van dentro de los pax.
            if (req.Infantiles.HasValue || req.Bebes.HasValue)
            {
                var inf = req.Infantiles ?? reserva.Infantiles;
                var beb = req.Bebes ?? reserva.Bebes;
                if (inf < 0 || beb < 0) return BadRequest(new { error = ErrorDesglose });
                if (inf + beb > (reserva.Pax ?? 0)) return BadRequest(new { error = ErrorDesglose });
                reserva.Infantiles = inf;
                reserva.Bebes = beb;
            }
            reserva.AjustarDesglose();
        }
        if (req.Asistio.HasValue) reserva.Asistio = req.Asistio.Value;

        // Restricciones dietarias: también en la fila de una venta, y ahí
        // vuelven a la venta (se ven en la pestaña Ventas).
        if (req.Dieta is not null)
        {
            var error = AplicarDieta(reserva, req.Dieta, req.DietaOtra);
            if (error is not null) return BadRequest(new { error });
            if (esVenta)
            {
                ventaTocada ??= await _db.VentasEvento.FirstAsync(v => v.ReservaId == reserva.Id);
                ventaTocada.Dieta = reserva.Dieta;
                ventaTocada.DietaOtra = reserva.DietaOtra;
                ventaTocada.UpdatedAt = DateTime.UtcNow;
            }
        }

        if (req.MesaIds is not null)
        {
            // Con "Pidio mesa" tildado el conjunto de mesas queda bloqueado:
            // hay que destildarlo para poder reasignarlas. Mismo criterio
            // que antes con una sola mesa: se mira el valor YA guardado
            // (reserva.PidioMesa, de antes de este PATCH), no el que
            // quedaria despues, para poder elegir mesa(s) Y tildar "Pidio
            // mesa" en el mismo request. Se valida aca ademas de en el
            // frontend para que no se pueda saltear con un PATCH directo.
            var siguesBloqueada = reserva.PidioMesa && req.PidioMesa != false;
            if (siguesBloqueada)
            {
                return BadRequest(new { error = "esta reserva tiene mesa pedida: destildá \"Pidió mesa\" para poder cambiarla" });
            }

            // Una mesa que esa noche está dentro de una mesa larga de un evento
            // (la eligió una pantalla desactualizada) se guarda como la mesa
            // larga: si no, la reserva quedaba en una mesa que no se ve.
            var idsUnicos = UnionesMesa.ConMesaLarga(req.MesaIds, await UnionesMesa.PiezaAUnidaAsync(_db, reserva.Fecha, reserva.Turno));
            if (idsUnicos.Count > 0)
            {
                var cantidadExistente = await _db.Mesas.CountAsync(m => idsUnicos.Contains(m.Id));
                if (cantidadExistente != idsUnicos.Count)
                {
                    return BadRequest(new { error = "alguna de las mesas indicadas no existe" });
                }
            }

            // Reemplaza el conjunto completo: se borran las ReservaMesa que
            // ya tenia y se cargan de nuevo desde cero, mas simple y menos
            // propenso a errores que calcular la diferencia contra lo que
            // ya tenia.
            var actuales = await _db.ReservaMesas.Where(rm => rm.ReservaId == reserva.Id).ToListAsync();
            _db.ReservaMesas.RemoveRange(actuales);
            _db.ReservaMesas.AddRange(idsUnicos.Select(mesaId => new ReservaMesa { ReservaId = reserva.Id, MesaId = mesaId }));
        }

        if (req.PidioMesa.HasValue) reserva.PidioMesa = req.PidioMesa.Value;
        // Independiente de Asistio a proposito (ver Models/Reserva.cs): no
        // se auto-tilda ni se auto-destilda entre si. Se puede volver a
        // destildar sin restricciones si fue un error — si en el medio esa
        // mesa ya la tomó otro walk-in u otra reserva, quedan las dos
        // marcándola (caso raro, se resuelve a mano reasignando mesa).
        if (req.Retirada.HasValue) reserva.Retirada = req.Retirada.Value;

        // Orden de llegada: se anota cuando la fila vacía recibe su primer
        // dato (y quién la cargó). Editarla después no lo cambia, y una
        // reserva cargada antes de esta función sigue sin hora (no se sabe
        // cuándo entró). Si a mano le borran todo, vuelve a quedar sin hora:
        // la próxima reserva que se cargue ahí cuenta como nueva.
        var tieneMesas = req.MesaIds is not null ? req.MesaIds.Count > 0 : teniaMesas;
        if (!TieneDatos(reserva) && !tieneMesas)
        {
            reserva.RecibidaEn = null;
            reserva.RecibidaPor = null;
            reserva.CargadaPorId = null;
        }
        else if (!teniaReserva)
        {
            reserva.RecibidaEn = DateTime.UtcNow;
            reserva.RecibidaPor = reserva.Origen == OrigenReserva.Staff ? ReservaWebService.Usuario(User) : null;
            reserva.CargadaPorId = reserva.Origen == OrigenReserva.Staff ? UsuarioId : null;
        }

        reserva.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();

        // La pestaña Ventas también se entera de la habitación o la dieta nueva.
        if (ventaTocada is not null)
        {
            var evento = await _db.Eventos.FirstAsync(e => e.Id == ventaTocada.EventoId);
            await _eventos.AvisarAsync(evento);
        }

        var data = await BroadcastTurnoAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);
        return Ok(data);
    }

    private Task<bool> EsVentaAsync(int reservaId) => _db.VentasEvento.AnyAsync(v => v.ReservaId == reservaId);

    private const string ErrorDesglose = "los infantiles y bebés no pueden ser más que los pax";

    private const string ErrorVenta = "es una venta del evento: se cambia o se borra desde la pestaña Ventas";

    [HttpDelete("{id:int}")]
    public async Task<ActionResult<TurnoDataDto>> Borrar(int id)
    {
        if (!EsAdmin) return Prohibido(ErrorSoloAdmin);
        var reserva = await _db.Reservas.FirstOrDefaultAsync(r => r.Id == id);
        if (reserva is null) return NotFound(new { error = "no encontrada" });
        if (await EsVentaAsync(id)) return Conflict(new { error = ErrorVenta });

        // Si era una reserva del link, su registro queda como cancelada
        // (no se borra con la fila).
        await _reservasWeb.CancelarDeFilaAsync(reserva.Id, ReservaWebService.Usuario(User));
        var eraGrupo = await SoltarSectorAsync(reserva);
        _db.Reservas.Remove(reserva);
        await _db.SaveChangesAsync();
        if (eraGrupo) await _diaService.AjustarFilasAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);

        var data = await BroadcastTurnoAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);
        return Ok(data);
    }

    // Tachito: borra la reserva pero deja la fila (con su horario de la
    // planilla) para cargar otra. Vacia todos los datos, libera sus mesas y
    // la fila vuelve a ser una fila comun del staff. Si venia del link, su
    // registro queda como cancelada (ver ReservaWebService).
    [HttpPost("{id:int}/vaciar")]
    public async Task<ActionResult<VaciarReservaResultado>> Vaciar(int id)
    {
        var reserva = await _db.Reservas.FirstOrDefaultAsync(r => r.Id == id);
        if (reserva is null) return NotFound(new { error = "no encontrada" });
        if (await EsVentaAsync(id)) return Conflict(new { error = ErrorVenta });
        if (!EsAdmin && (reserva.CargadaPorId is null || reserva.CargadaPorId != UsuarioId)) return Prohibido(ErrorVaciarAjena);
        if (await TurnoCerradoAsync(reserva))
        {
            return BadRequest(new { error = "este turno está cerrado: no se pueden editar sus reservas" });
        }

        var registro = await _reservasWeb.CancelarDeFilaAsync(reserva.Id, ReservaWebService.Usuario(User));

        reserva.Pax = null;
        reserva.Infantiles = 0;
        reserva.Bebes = 0;
        reserva.Nombre = null;
        reserva.HabTel = null;
        reserva.Comentarios = null;
        reserva.Dieta = null;
        reserva.DietaOtra = null;
        reserva.Asistio = false;
        reserva.PidioMesa = false;
        reserva.Retirada = false;
        reserva.Origen = OrigenReserva.Staff;
        reserva.Estado = EstadoReserva.Confirmada;
        reserva.RecibidaEn = null;
        reserva.RecibidaPor = null;
        reserva.CargadaPorId = null;
        var eraGrupo = await SoltarSectorAsync(reserva);
        reserva.SectorId = null;
        reserva.UpdatedAt = DateTime.UtcNow;
        var mesas = await _db.ReservaMesas.Where(rm => rm.ReservaId == reserva.Id).ToListAsync();
        _db.ReservaMesas.RemoveRange(mesas);
        await _db.SaveChangesAsync();
        // El sector del grupo vuelve a estar abierto: la planilla recupera filas.
        if (eraGrupo) await _diaService.AjustarFilasAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);

        await BroadcastTurnoAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);
        return Ok(new VaciarReservaResultado(registro?.Id));
    }

    // "Deshacer" del tachito. Solo si la fila sigue vacia (si alguien ya
    // cargo otra reserva en ese lugar, no la pisa).
    [HttpPost("{id:int}/restaurar")]
    public async Task<ActionResult<TurnoDataDto>> Restaurar(int id, RestaurarReservaRequest req)
    {
        var reserva = await _db.Reservas.FirstOrDefaultAsync(r => r.Id == id);
        if (reserva is null) return NotFound(new { error = "no encontrada" });
        if (await TurnoCerradoAsync(reserva))
        {
            return BadRequest(new { error = "este turno está cerrado: no se pueden editar sus reservas" });
        }
        var ocupada = !string.IsNullOrWhiteSpace(reserva.Nombre) || reserva.Pax is not null
            || await _db.ReservaMesas.AnyAsync(rm => rm.ReservaId == reserva.Id);
        if (ocupada)
        {
            return Conflict(new { error = "esa fila ya se volvió a usar: no se puede deshacer" });
        }

        // Un Staff solo deshace lo suyo, y vuelve sin mesas, tildes ni hora
        // nueva (eso lo maneja un administrador).
        if (!EsAdmin)
        {
            if (req.CargadaPorId is null || req.CargadaPorId != UsuarioId) return Prohibido(ErrorVaciarAjena);
            req = req with
            {
                Hora = null, MesaIds = null, Asistio = false, PidioMesa = false, Retirada = false,
                Origen = OrigenReserva.Staff, Estado = EstadoReserva.Confirmada, ReservaWebId = null, SectorId = null,
            };
        }

        // Si su mesa quedó dentro de una mesa larga de un evento, vuelve a la mesa larga.
        var idsMesas = UnionesMesa.ConMesaLarga(req.MesaIds ?? new List<int>(), await UnionesMesa.PiezaAUnidaAsync(_db, reserva.Fecha, reserva.Turno));
        if (idsMesas.Count > 0 && await _db.Mesas.CountAsync(m => idsMesas.Contains(m.Id)) != idsMesas.Count)
        {
            return BadRequest(new { error = "alguna de las mesas indicadas no existe" });
        }

        if (req.Hora is not null) reserva.Hora = req.Hora;
        reserva.Pax = req.Pax;
        reserva.Infantiles = req.Infantiles;
        reserva.Bebes = req.Bebes;
        reserva.AjustarDesglose();
        reserva.Nombre = req.Nombre;
        reserva.HabTel = req.HabTel;
        reserva.Comentarios = req.Comentarios;
        if (req.Dieta is not null && AplicarDieta(reserva, req.Dieta, req.DietaOtra) is { } errorDieta)
        {
            return BadRequest(new { error = errorDieta });
        }
        reserva.Asistio = req.Asistio;
        reserva.PidioMesa = req.PidioMesa;
        reserva.Retirada = req.Retirada;
        reserva.Origen = req.Origen;
        reserva.Estado = req.Estado;
        // Vuelve con el lugar que tenía en el orden de llegada.
        var conDatos = TieneDatos(reserva) || idsMesas.Count > 0;
        reserva.RecibidaEn = !conDatos ? null : req.RecibidaEn ?? DateTime.UtcNow;
        reserva.RecibidaPor = !conDatos ? null
            : req.RecibidaEn is not null ? req.RecibidaPor
            : req.Origen == OrigenReserva.Staff ? ReservaWebService.Usuario(User) : null;
        reserva.CargadaPorId = !conDatos ? null : req.CargadaPorId;
        reserva.UpdatedAt = DateTime.UtcNow;
        _db.ReservaMesas.AddRange(idsMesas.Select(mesaId => new ReservaMesa { ReservaId = reserva.Id, MesaId = mesaId }));

        if (req.ReservaWebId is int webId)
        {
            var registro = await _db.ReservasWeb.FirstOrDefaultAsync(w => w.Id == webId);
            if (registro is not null && registro.Estado == EstadoReservaWeb.Cancelada && registro.ReservaId is null)
            {
                registro.ReservaId = reserva.Id;
                registro.Estado = req.Estado == EstadoReserva.PendienteBot ? EstadoReservaWeb.Pendiente : EstadoReservaWeb.Confirmada;
                registro.CanceladaEn = null;
                registro.CanceladaPor = null;
            }
        }

        // Si era el grupo de un sector completo, el sector vuelve a quedar
        // ocupado por el grupo (si nadie lo cambió mientras tanto).
        var volvioGrupo = false;
        if (req.SectorId is int sectorId
            && await _db.Sectores.AnyAsync(s => s.Id == sectorId && s.SalonId == reserva.SalonId)
            && !await _db.SectoresTurno.AnyAsync(x => x.Fecha == reserva.Fecha && x.Turno == reserva.Turno && x.SectorId == sectorId))
        {
            reserva.SectorId = sectorId;
            _db.SectoresTurno.Add(new SectorTurno
            {
                Fecha = reserva.Fecha,
                Turno = reserva.Turno,
                SalonId = reserva.SalonId,
                SectorId = sectorId,
                Estado = EstadoSector.Grupo,
                ReservaId = reserva.Id,
                CreadoPor = ReservaWebService.Usuario(User),
            });
            volvioGrupo = true;
        }

        await _db.SaveChangesAsync();
        if (volvioGrupo) await _diaService.AjustarFilasAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);
        var data = await BroadcastTurnoAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);
        return Ok(data);
    }

    // Arrastrar una reserva a otra fila vacia del mismo turno (cambio de
    // horario sin volver a cargar los datos): todos los datos, tildes, mesas,
    // origen y estado pasan a la fila destino, que conserva SU horario; la
    // fila de origen queda vacia con el suyo (como despues del tachito). Si
    // venia del link, su registro pasa a apuntar a la fila nueva. "Deshacer"
    // es mover de vuelta (la de origen quedo vacia).
    [HttpPost("{id:int}/mover")]
    public async Task<ActionResult<TurnoDataDto>> Mover(int id, MoverReservaRequest req)
    {
        if (!EsAdmin) return Prohibido(ErrorSoloAdmin);
        if (req.DestinoId == id) return BadRequest(new { error = "elegí otra fila" });
        var origen = await _db.Reservas.FirstOrDefaultAsync(r => r.Id == id);
        var destino = await _db.Reservas.FirstOrDefaultAsync(r => r.Id == req.DestinoId);
        if (origen is null || destino is null) return NotFound(new { error = "no encontrada" });
        if (await EsVentaAsync(origen.Id)) return Conflict(new { error = ErrorVenta });
        if (origen.Fecha != destino.Fecha || origen.Turno != destino.Turno || origen.SalonId != destino.SalonId)
        {
            return BadRequest(new { error = "solo se puede mover dentro del mismo turno y salón" });
        }
        if (await TurnoCerradoAsync(origen))
        {
            return BadRequest(new { error = "este turno está cerrado: no se pueden editar sus reservas" });
        }
        var mesasOrigen = await _db.ReservaMesas.Where(rm => rm.ReservaId == origen.Id).ToListAsync();
        var destinoOcupado = !string.IsNullOrWhiteSpace(destino.Nombre) || destino.Pax is not null
            || !string.IsNullOrWhiteSpace(destino.HabTel) || !string.IsNullOrWhiteSpace(destino.Comentarios)
            || !string.IsNullOrWhiteSpace(destino.Dieta)
            || await _db.ReservaMesas.AnyAsync(rm => rm.ReservaId == destino.Id);
        if (destinoOcupado)
        {
            return Conflict(new { error = "esa fila ya tiene una reserva: soltala en una fila vacía" });
        }

        destino.Pax = origen.Pax;
        destino.Infantiles = origen.Infantiles;
        destino.Bebes = origen.Bebes;
        destino.Nombre = origen.Nombre;
        destino.HabTel = origen.HabTel;
        destino.Comentarios = origen.Comentarios;
        destino.Dieta = origen.Dieta;
        destino.DietaOtra = origen.DietaOtra;
        destino.Asistio = origen.Asistio;
        destino.PidioMesa = origen.PidioMesa;
        destino.Retirada = origen.Retirada;
        destino.Origen = origen.Origen;
        destino.Estado = origen.Estado;
        // Es la misma reserva: conserva su lugar en el orden de llegada.
        destino.RecibidaEn = origen.RecibidaEn;
        destino.RecibidaPor = origen.RecibidaPor;
        destino.CargadaPorId = origen.CargadaPorId;
        destino.SectorId = origen.SectorId;
        destino.UpdatedAt = DateTime.UtcNow;
        _db.ReservaMesas.RemoveRange(mesasOrigen);
        _db.ReservaMesas.AddRange(mesasOrigen.Select(rm => new ReservaMesa { ReservaId = destino.Id, MesaId = rm.MesaId }));

        origen.Pax = null;
        origen.Infantiles = 0;
        origen.Bebes = 0;
        origen.Nombre = null;
        origen.HabTel = null;
        origen.Comentarios = null;
        origen.Dieta = null;
        origen.DietaOtra = null;
        origen.Asistio = false;
        origen.PidioMesa = false;
        origen.Retirada = false;
        origen.Origen = OrigenReserva.Staff;
        origen.Estado = EstadoReserva.Confirmada;
        origen.RecibidaEn = null;
        origen.RecibidaPor = null;
        origen.CargadaPorId = null;
        origen.SectorId = null;
        var gruposSector = await _db.SectoresTurno.Where(x => x.ReservaId == origen.Id).ToListAsync();
        foreach (var g in gruposSector) g.ReservaId = destino.Id;
        origen.UpdatedAt = DateTime.UtcNow;

        var registros = await _db.ReservasWeb
            .Where(w => w.ReservaId == origen.Id && w.Estado != EstadoReservaWeb.Cancelada)
            .ToListAsync();
        foreach (var w in registros) w.ReservaId = destino.Id;

        await _db.SaveChangesAsync();
        var data = await BroadcastTurnoAsync(origen.Fecha, origen.Turno, origen.SalonId);
        return Ok(data);
    }

    // Si la reserva era el grupo de un sector completo, el sector vuelve a
    // quedar abierto (se borra su estado del turno). No guarda.
    private async Task<bool> SoltarSectorAsync(Reserva reserva)
    {
        if (reserva.SectorId is null) return false;
        var estados = await _db.SectoresTurno.Where(x => x.ReservaId == reserva.Id).ToListAsync();
        _db.SectoresTurno.RemoveRange(estados);
        return true;
    }

    // ¿La fila tiene una reserva cargada? (sin contar mesas ni tildes).
    private static bool TieneDatos(Reserva r) =>
        r.Pax is not null || !string.IsNullOrWhiteSpace(r.Nombre)
        || !string.IsNullOrWhiteSpace(r.HabTel) || !string.IsNullOrWhiteSpace(r.Comentarios)
        || !string.IsNullOrWhiteSpace(r.Dieta);

    /// <summary>Valida y guarda las restricciones dietarias en la fila (no guarda en la base). Devuelve el error, si hay.</summary>
    private static string? AplicarDieta(Reserva reserva, List<DietaDto> dieta, string? otra)
    {
        var (guardado, error) = DietaReserva.Armar(dieta);
        if (error is not null) return error;
        reserva.Dieta = guardado;
        var texto = otra?.Trim() ?? "";
        reserva.DietaOtra = dieta.Any(d => d.Tipo == DietaReserva.Otra) && texto.Length > 0
            ? (texto.Length > 40 ? texto[..40] : texto)
            : null;
        return null;
    }

    private Task<bool> TurnoCerradoAsync(Reserva reserva) =>
        _diaService.TurnoCerradoAsync(reserva.Fecha, reserva.Turno, reserva.SalonId);

    private async Task<TurnoDataDto> BroadcastTurnoAsync(DateOnly fecha, Turno turno, int salonId)
    {
        var data = await _diaService.GetTurnoAsync(fecha, turno, salonId);
        var grupo = ReservasHub.GrupoDe(fecha.ToString("yyyy-MM-dd"), turno.ToString().ToLowerInvariant(), salonId);
        await _hub.Clients.Group(grupo).SendAsync("TurnoActualizado", data);
        return data;
    }
}