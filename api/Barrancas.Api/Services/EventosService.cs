using System.Text.RegularExpressions;
using Barrancas.Api.Data;
using Barrancas.Api.Dtos;
using Barrancas.Api.Hubs;
using Barrancas.Api.Models;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace Barrancas.Api.Services;

/// <summary>
/// Eventos con menú especial (ver Models/Evento.cs) y sus ventas
/// (Models/VentaEvento.cs). Lo central es que la planilla del turno se arme
/// sola con las ventas: apenas una venta tiene algo pagado entra como una
/// fila a la hora de inicio del evento; si queda sin pago o se borra, sale.
/// </summary>
public class EventosService
{
    private readonly BarrancasDbContext _db;
    private readonly DiaService _dia;
    private readonly IHubContext<ReservasHub> _hub;

    public EventosService(BarrancasDbContext db, DiaService dia, IHubContext<ReservasHub> hub)
    {
        _db = db;
        _dia = dia;
        _hub = hub;
    }

    /// <summary>Un pedido que no se puede cumplir (400, o 409 si choca con algo).</summary>
    public class ErrorEventos(string mensaje, bool choque = false) : Exception(mensaje)
    {
        public bool Choque { get; } = choque;
    }

    public static Task<Evento?> DelTurnoAsync(BarrancasDbContext db, DateOnly fecha, Turno turno, int salonId) =>
        db.Eventos.AsNoTracking().FirstOrDefaultAsync(e => e.Fecha == fecha && e.Turno == turno && e.SalonId == salonId);

    public static Task<bool> HayEventoAsync(BarrancasDbContext db, DateOnly fecha, Turno turno, int salonId) =>
        db.Eventos.AnyAsync(e => e.Fecha == fecha && e.Turno == turno && e.SalonId == salonId);

    // Una venta entra a la planilla apenas tiene algo pagado (o, si el
    // evento es gratis, apenas tiene método de pago).
    public static bool EstaPagada(VentaEvento v, decimal total) =>
        v.Pagado > 0 || (total == 0 && !string.IsNullOrWhiteSpace(v.MetodoPago));

    public static EventoTurnoDto ATurno(Evento e) =>
        new(e.Id, e.Nombre, e.HoraInicio, e.Cupo, e.PrecioAdulto, e.PrecioMenor, e.EdadMenuInfantil, e.EdadSinCargo);

    public static VentaEventoDto ADto(VentaEvento v, Evento e)
    {
        var total = e.TotalDe(v.Adultos, v.Menores);
        return new VentaEventoDto(
            v.Id, v.EventoId, v.Nombre, v.Telefono, v.Adultos, v.Menores, v.SinCargo, total,
            v.MetodoPago, v.Pagado, Math.Max(0, total - v.Pagado), v.FacturaEnviada, v.TarjetaEntregada,
            v.VendedorId, v.Vendedor?.Nombre, v.Comentarios, v.ReservaId, v.CreadaEn, v.CreadaPor);
    }

    public async Task<EventoDto> ADtoAsync(Evento e)
    {
        var ventas = await _db.VentasEvento.Where(v => v.EventoId == e.Id).ToListAsync();
        return ADto(e, ventas);
    }

    public static EventoDto ADto(Evento e, List<VentaEvento> ventas) =>
        new(e.Id, e.Nombre, e.Fecha, e.Turno, e.SalonId, e.HoraInicio, e.Cupo, e.PrecioAdulto, e.PrecioMenor,
            e.EdadMenuInfantil, e.EdadSinCargo, e.ListaMetodos(), e.MensajeCliente,
            ventas.Count, ventas.Where(v => EstaPagada(v, e.TotalDe(v.Adultos, v.Menores))).Sum(v => v.Pax));

    // ---------------------------------------------------------------- eventos

    private static readonly Regex Hora = new("^([01][0-9]|2[0-3]):[0-5][0-9]$");

    /// <summary>Valida y copia los datos del pedido al evento (no guarda).</summary>
    public async Task AplicarAsync(Evento e, GuardarEventoRequest req)
    {
        var nombre = req.Nombre?.Trim() ?? "";
        if (nombre.Length < 2) throw new ErrorEventos("Poné el nombre del evento.");
        if (nombre.Length > 80) nombre = nombre[..80];
        if (!await _db.Salones.AnyAsync(s => s.Id == req.SalonId)) throw new ErrorEventos("Ese salón no existe.");
        var hora = req.HoraInicio?.Trim() ?? "";
        if (!Hora.IsMatch(hora)) throw new ErrorEventos("Elegí la hora de inicio (hh:mm).");
        if (req.Cupo is < 1 or > 5000) throw new ErrorEventos("Revisá el cupo.");
        if (req.PrecioAdulto < 0 || req.PrecioMenor < 0) throw new ErrorEventos("Los precios no pueden ser negativos.");
        if (req.EdadSinCargo < 0 || req.EdadMenuInfantil > 18 || req.EdadSinCargo >= req.EdadMenuInfantil)
        {
            throw new ErrorEventos("Revisá las edades: «sin cargo» tiene que ser menor que «menú infantil».");
        }
        var metodos = (req.MetodosPago ?? [])
            .Select(m => m.Trim().Replace("|", "/"))
            .Where(m => m.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (metodos.Count == 0) throw new ErrorEventos("Elegí al menos un método de pago.");

        // Cambiar el día, el turno o el salón de un evento que ya vendió
        // movería las reservas de lugar: no se puede.
        var mueve = e.Id != 0 && (e.Fecha != req.Fecha || e.Turno != req.Turno || e.SalonId != req.SalonId);
        if (mueve && await _db.VentasEvento.AnyAsync(v => v.EventoId == e.Id))
        {
            throw new ErrorEventos("Este evento ya tiene ventas: no se le puede cambiar el día, el turno ni el salón.", choque: true);
        }
        if (await _db.Eventos.AnyAsync(x => x.Id != e.Id && x.Fecha == req.Fecha && x.Turno == req.Turno && x.SalonId == req.SalonId))
        {
            throw new ErrorEventos("Ya hay un evento ese día en ese turno y salón.", choque: true);
        }

        e.Nombre = nombre;
        e.Fecha = req.Fecha;
        e.Turno = req.Turno;
        e.SalonId = req.SalonId;
        e.HoraInicio = hora;
        e.Cupo = req.Cupo;
        e.PrecioAdulto = Math.Round(req.PrecioAdulto, 2);
        e.PrecioMenor = Math.Round(req.PrecioMenor, 2);
        e.EdadMenuInfantil = req.EdadMenuInfantil;
        e.EdadSinCargo = req.EdadSinCargo;
        e.MetodosPago = string.Join('|', metodos);
        var mensaje = req.MensajeCliente?.Trim();
        e.MensajeCliente = string.IsNullOrEmpty(mensaje) ? null : mensaje.Length > 300 ? mensaje[..300] : mensaje;
    }

    /// <summary>
    /// Deja la planilla del turno lista para el evento: saca las filas vacías
    /// (las reservas que ya hubiera quedan como están) y pone las del evento a
    /// su hora de inicio. Guarda.
    /// </summary>
    public async Task PrepararTurnoAsync(Evento e)
    {
        var filas = await _db.Reservas
            .Include(r => r.ReservaMesas)
            .Where(r => r.Fecha == e.Fecha && r.Turno == e.Turno && r.SalonId == e.SalonId)
            .ToListAsync();
        _db.Reservas.RemoveRange(filas.Where(r => !HorariosTurnoService.TieneDatos(r)));

        var deVentas = await _db.VentasEvento
            .Where(v => v.EventoId == e.Id && v.ReservaId != null)
            .Select(v => v.ReservaId!.Value)
            .ToListAsync();
        foreach (var r in filas.Where(r => deVentas.Contains(r.Id))) r.Hora = e.HoraInicio;
        await _db.SaveChangesAsync();
    }

    /// <summary>
    /// Al borrar un evento (sin ventas): la planilla vuelve a la de siempre
    /// la próxima vez que se abra; si ya tiene reservas, se le rearman las
    /// filas vacías ahora.
    /// </summary>
    public async Task DespuesDeBorrarAsync(DateOnly fecha, Turno turno, int salonId)
    {
        var filas = await _db.Reservas
            .Include(r => r.ReservaMesas)
            .Where(r => r.Fecha == fecha && r.Turno == turno && r.SalonId == salonId)
            .ToListAsync();
        if (filas.Count == 0) return;
        var franjas = await HorariosTurnoService.ObtenerAsync(_db, salonId, turno);
        if (HorariosTurnoService.RearmarDia(_db, fecha, salonId, turno, filas, franjas)) await _db.SaveChangesAsync();
    }

    // ---------------------------------------------------------------- ventas

    /// <summary>Valida y copia el pedido a la venta (no guarda).</summary>
    public async Task AplicarVentaAsync(VentaEvento v, Evento e, GuardarVentaRequest req, bool nueva)
    {
        if (req.Nombre is not null || nueva)
        {
            var nombre = req.Nombre?.Trim() ?? "";
            if (nombre.Length < 2) throw new ErrorEventos("Poné el nombre de quien compra.");
            v.Nombre = nombre.Length > 80 ? nombre[..80] : nombre;
        }
        if (req.Telefono is not null) v.Telefono = Recortar(req.Telefono, 30);
        if (req.Comentarios is not null) v.Comentarios = Recortar(req.Comentarios, 300);
        if (req.Adultos is not null) v.Adultos = req.Adultos.Value;
        if (req.Menores is not null) v.Menores = req.Menores.Value;
        if (req.SinCargo is not null) v.SinCargo = req.SinCargo.Value;
        if (v.Adultos < 0 || v.Menores < 0 || v.SinCargo < 0 || v.Adultos > 500 || v.Menores > 500 || v.SinCargo > 500)
        {
            throw new ErrorEventos("Revisá la cantidad de comensales.");
        }
        if (v.Adultos + v.Menores == 0) throw new ErrorEventos("La venta tiene que tener al menos un adulto o un menú infantil.");

        if (e.Cupo is int cupo && (req.Adultos is not null || req.Menores is not null || req.SinCargo is not null || nueva))
        {
            var otros = await _db.VentasEvento
                .Where(x => x.EventoId == e.Id && x.Id != v.Id)
                .SumAsync(x => x.Adultos + x.Menores + x.SinCargo);
            if (otros + v.Pax > cupo)
            {
                var quedan = Math.Max(0, cupo - otros);
                throw new ErrorEventos(quedan == 0
                    ? $"El evento está completo ({cupo} comensales)."
                    : $"Supera el cupo del evento: quedan {quedan} {(quedan == 1 ? "lugar" : "lugares")}.", choque: true);
            }
        }

        if (req.MetodoPago is not null)
        {
            var metodo = req.MetodoPago.Trim();
            v.MetodoPago = metodo.Length == 0 ? null : metodo.Length > 40 ? metodo[..40] : metodo;
        }
        if (req.Pagado is not null) v.Pagado = Math.Round(req.Pagado.Value, 2);
        var total = e.TotalDe(v.Adultos, v.Menores);
        if (v.Pagado < 0) throw new ErrorEventos("El pago no puede ser negativo.");
        if (v.Pagado > total && (req.Pagado is not null || req.Adultos is not null || req.Menores is not null))
        {
            // Si bajaron los comensales y ya había pagado más, se avisa.
            throw new ErrorEventos("Lo pagado supera el total de la venta: revisá el monto.");
        }
        if (v.Pagado > 0 && v.MetodoPago is null) throw new ErrorEventos("Elegí el método de pago.");

        if (req.FacturaEnviada is not null) v.FacturaEnviada = req.FacturaEnviada.Value;
        if (req.TarjetaEntregada is not null) v.TarjetaEntregada = req.TarjetaEntregada.Value;
        if (req.VendedorId is not null)
        {
            if (req.VendedorId.Value == 0)
            {
                v.VendedorId = null;
            }
            else
            {
                if (!await _db.Vendedores.AnyAsync(x => x.Id == req.VendedorId.Value)) throw new ErrorEventos("Ese responsable no existe.");
                v.VendedorId = req.VendedorId.Value;
            }
        }
        v.UpdatedAt = DateTime.UtcNow;
    }

    private static string? Recortar(string texto, int max)
    {
        var t = texto.Trim();
        if (t.Length == 0) return null;
        return t.Length > max ? t[..max] : t;
    }

    /// <summary>
    /// Pone la planilla al día con esta venta: si está pagada, su fila (la
    /// crea la primera vez, a la hora de inicio); si no, la saca. Guarda.
    /// </summary>
    public async Task SincronizarAsync(VentaEvento v, Evento e)
    {
        var total = e.TotalDe(v.Adultos, v.Menores);
        Reserva? fila = v.ReservaId is int id ? await _db.Reservas.FirstOrDefaultAsync(r => r.Id == id) : null;

        if (!EstaPagada(v, total))
        {
            if (fila is not null)
            {
                var mesas = await _db.ReservaMesas.Where(rm => rm.ReservaId == fila.Id).ToListAsync();
                _db.ReservaMesas.RemoveRange(mesas);
                _db.Reservas.Remove(fila);
            }
            v.ReservaId = null;
            await _db.SaveChangesAsync();
            return;
        }

        if (fila is null)
        {
            var maxOrden = await _db.Reservas
                .Where(r => r.Fecha == e.Fecha && r.Turno == e.Turno && r.SalonId == e.SalonId)
                .Select(r => (int?)r.Orden)
                .MaxAsync() ?? -1;
            fila = new Reserva
            {
                Fecha = e.Fecha,
                Turno = e.Turno,
                SalonId = e.SalonId,
                Orden = maxOrden + 1,
                Origen = OrigenReserva.Evento,
                Estado = EstadoReserva.Confirmada,
                RecibidaEn = v.CreadaEn,
            };
            _db.Reservas.Add(fila);
        }

        fila.Hora = e.HoraInicio;
        fila.Pax = v.Pax;
        fila.Nombre = v.Nombre;
        fila.HabTel = v.Telefono;
        fila.Comentarios = ComentarioDeFila(v, e);
        fila.RecibidaPor = v.VendedorId is int vid
            ? await _db.Vendedores.Where(x => x.Id == vid).Select(x => x.Nombre).FirstOrDefaultAsync()
            : v.CreadaPor;
        fila.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();
        v.ReservaId = fila.Id;
        await _db.SaveChangesAsync();
    }

    // Lo que necesita saber el salón y la cocina, en la columna Comentarios.
    public static string? ComentarioDeFila(VentaEvento v, Evento e)
    {
        var partes = new List<string>();
        if (v.Menores > 0) partes.Add(v.Menores == 1 ? "1 menú infantil" : $"{v.Menores} menús infantiles");
        if (v.SinCargo > 0) partes.Add($"{v.SinCargo} {(v.SinCargo == 1 ? "menor" : "menores")} de {e.EdadSinCargo}");
        if (!string.IsNullOrWhiteSpace(v.Comentarios)) partes.Add(v.Comentarios.Trim());
        return partes.Count == 0 ? null : string.Join(" · ", partes);
    }

    /// <summary>Quita la fila de la planilla de una venta que se borra (no guarda).</summary>
    public async Task SacarDeLaPlanillaAsync(VentaEvento v)
    {
        if (v.ReservaId is not int id) return;
        var fila = await _db.Reservas.FirstOrDefaultAsync(r => r.Id == id);
        if (fila is null) return;
        var mesas = await _db.ReservaMesas.Where(rm => rm.ReservaId == fila.Id).ToListAsync();
        _db.ReservaMesas.RemoveRange(mesas);
        _db.Reservas.Remove(fila);
        v.ReservaId = null;
    }

    public async Task<VentasEventoDto> VentasAsync(Evento e)
    {
        var ventas = await _db.VentasEvento
            .Include(v => v.Vendedor)
            .Where(v => v.EventoId == e.Id)
            .OrderBy(v => v.CreadaEn).ThenBy(v => v.Id)
            .ToListAsync();
        var vendedores = await _db.Vendedores.OrderBy(x => x.Orden).ThenBy(x => x.Nombre).ToListAsync();
        return new VentasEventoDto(
            ADto(e, ventas),
            ventas.Select(v => ADto(v, e)).ToList(),
            vendedores.Select(VendedorADto).ToList());
    }

    public static VendedorDto VendedorADto(Vendedor x) => new(x.Id, x.Nombre, x.Color, x.Activo, x.Orden);

    /// <summary>
    /// Avisa a quien esté mirando ese turno: la planilla (TurnoActualizado) y
    /// las ventas (VentasEventoActualizadas). También el link, que lo cachea.
    /// </summary>
    public async Task AvisarAsync(Evento e)
    {
        ReservaOnlineService.InvalidarCache();
        var grupo = ReservasHub.GrupoDe(e.Fecha.ToString("yyyy-MM-dd"), e.Turno.ToString().ToLowerInvariant(), e.SalonId);
        var data = await _dia.GetTurnoAsync(e.Fecha, e.Turno, e.SalonId, sembrar: false);
        await _hub.Clients.Group(grupo).SendAsync("TurnoActualizado", data);
        await _hub.Clients.Group(grupo).SendAsync("VentasEventoActualizadas", await VentasAsync(e));
    }

    /// <summary>Avisa a un turno que dejó de (o empezó a) ser un evento.</summary>
    public async Task AvisarTurnoAsync(DateOnly fecha, Turno turno, int salonId)
    {
        ReservaOnlineService.InvalidarCache();
        var grupo = ReservasHub.GrupoDe(fecha.ToString("yyyy-MM-dd"), turno.ToString().ToLowerInvariant(), salonId);
        var data = await _dia.GetTurnoAsync(fecha, turno, salonId, sembrar: false);
        await _hub.Clients.Group(grupo).SendAsync("TurnoActualizado", data);
    }
}
