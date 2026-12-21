using System.Text.RegularExpressions;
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
/// Cochera de huéspedes (mockup «Claude outputs/capax-cochera.html», opción
/// B): qué vehículo hay en cada lugar, las llaves del tablero y los
/// movimientos del día. Es solo del rol Recepcion: ni Admin ni Staff entran
/// (pedido del 21/12/2026). Cada cambio avisa por SignalR al grupo de la
/// cochera («CocheraActualizada») para que las otras pantallas se refresquen.
/// </summary>
[ApiController]
[Authorize(Roles = nameof(Rol.Recepcion))]
[Route("api/cochera")]
public partial class CocheraController : ControllerBase
{
    // Disposición dibujada en la web (web/src/lib/cochera/disposicion.ts):
    // arriba del 1 al 16 (8 y 9 accesibles), abajo del 17 al 23. Si cambia
    // la cantidad, hay que cambiar las dos.
    public const int Lugares = 23;

    private static readonly HashSet<string> Colores =
        ["blanco", "plata", "gris", "negro", "rojo", "bordo", "azul", "verde", "beige"];

    private readonly BarrancasDbContext _db;
    private readonly IHubContext<ReservasHub> _hub;

    public CocheraController(BarrancasDbContext db, IHubContext<ReservasHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    [HttpGet]
    public async Task<ActionResult<CocheraDto>> Ver()
    {
        return Ok(await ArmarAsync());
    }

    [HttpPost("ingresos")]
    public async Task<ActionResult<CocheraDto>> Ingresar(IngresoCocheraRequest req)
    {
        if (req.Lugar < 1 || req.Lugar > Lugares)
        {
            return BadRequest(new { error = $"El lugar tiene que ser del 1 al {Lugares}." });
        }
        var (datos, error) = Validar(req.Patente, req.Tipo, req.Color, req.Modelo, req.Habitacion, req.Huesped);
        if (error is not null) return BadRequest(new { error });

        var ocupante = await _db.EstadiasCochera.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Egreso == null && x.Lugar == req.Lugar);
        if (ocupante is not null)
        {
            return Conflict(new { error = $"El lugar {req.Lugar} ya está ocupado por {ocupante.Patente}." });
        }
        var adentro = await _db.EstadiasCochera.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Egreso == null && x.Patente == datos.Patente);
        if (adentro is not null)
        {
            return Conflict(new { error = $"{datos.Patente} ya está en la cochera, en el lugar {adentro.Lugar}." });
        }

        var ahora = DateTime.UtcNow;
        var estadia = new EstadiaCochera
        {
            Lugar = req.Lugar,
            Patente = datos.Patente,
            Tipo = req.Tipo,
            Color = datos.Color,
            Modelo = datos.Modelo,
            Habitacion = datos.Habitacion,
            Huesped = datos.Huesped,
            CheckOut = req.CheckOut,
            LlaveEnTablero = req.LlaveEnTablero,
            Ingreso = ahora,
            IngresoPorId = ReservaWebService.UsuarioId(User),
        };
        _db.EstadiasCochera.Add(estadia);
        _db.MovimientosCochera.Add(Movimiento(estadia, TipoMovimientoCochera.Ingreso, ahora));
        if (!await GuardarAsync())
        {
            return Conflict(new { error = $"Alguien acaba de ocupar el lugar {req.Lugar}." });
        }
        return Ok(await GuardadoAsync());
    }

    [HttpPost("vehiculos/{id:int}/salida")]
    public async Task<ActionResult<CocheraDto>> Salida(int id)
    {
        var estadia = await _db.EstadiasCochera.FirstOrDefaultAsync(x => x.Id == id);
        if (estadia is null) return NotFound(new { error = "No existe ese vehículo." });
        if (estadia.Egreso is not null)
        {
            return Conflict(new { error = $"{estadia.Patente} ya salió de la cochera." });
        }

        var ahora = DateTime.UtcNow;
        estadia.Egreso = ahora;
        estadia.EgresoPorId = ReservaWebService.UsuarioId(User);
        _db.MovimientosCochera.Add(Movimiento(estadia, TipoMovimientoCochera.Salida, ahora));
        await _db.SaveChangesAsync();
        return Ok(await GuardadoAsync());
    }

    [HttpPut("vehiculos/{id:int}/datos")]
    public async Task<ActionResult<CocheraDto>> Corregir(int id, DatosVehiculoRequest req)
    {
        var estadia = await _db.EstadiasCochera.FirstOrDefaultAsync(x => x.Id == id && x.Egreso == null);
        if (estadia is null) return NotFound(new { error = "Ese vehículo ya no está en la cochera." });
        var (datos, error) = Validar(req.Patente, req.Tipo, req.Color, req.Modelo, req.Habitacion, req.Huesped);
        if (error is not null) return BadRequest(new { error });

        if (datos.Patente != estadia.Patente)
        {
            var adentro = await _db.EstadiasCochera.AsNoTracking()
                .FirstOrDefaultAsync(x => x.Egreso == null && x.Id != id && x.Patente == datos.Patente);
            if (adentro is not null)
            {
                return Conflict(new { error = $"{datos.Patente} ya está en la cochera, en el lugar {adentro.Lugar}." });
            }
        }

        estadia.Patente = datos.Patente;
        estadia.Tipo = req.Tipo;
        estadia.Color = datos.Color;
        estadia.Modelo = datos.Modelo;
        estadia.Habitacion = datos.Habitacion;
        estadia.Huesped = datos.Huesped;
        estadia.CheckOut = req.CheckOut;
        await _db.SaveChangesAsync();
        return Ok(await GuardadoAsync());
    }

    [HttpPut("vehiculos/{id:int}/lugar")]
    public async Task<ActionResult<CocheraDto>> Mover(int id, MoverVehiculoRequest req)
    {
        var estadia = await _db.EstadiasCochera.FirstOrDefaultAsync(x => x.Id == id && x.Egreso == null);
        if (estadia is null) return NotFound(new { error = "Ese vehículo ya no está en la cochera." });
        if (req.Lugar < 1 || req.Lugar > Lugares)
        {
            return BadRequest(new { error = $"El lugar tiene que ser del 1 al {Lugares}." });
        }
        if (req.Lugar == estadia.Lugar) return Ok(await ArmarAsync());

        var ocupante = await _db.EstadiasCochera.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Egreso == null && x.Lugar == req.Lugar);
        if (ocupante is not null)
        {
            return Conflict(new { error = $"El lugar {req.Lugar} ya está ocupado por {ocupante.Patente}." });
        }

        var anterior = estadia.Lugar;
        estadia.Lugar = req.Lugar;
        var mov = Movimiento(estadia, TipoMovimientoCochera.Mudanza, DateTime.UtcNow);
        mov.LugarAnterior = anterior;
        _db.MovimientosCochera.Add(mov);
        if (!await GuardarAsync())
        {
            return Conflict(new { error = $"Alguien acaba de ocupar el lugar {req.Lugar}." });
        }
        return Ok(await GuardadoAsync());
    }

    [HttpPut("vehiculos/{id:int}/llave")]
    public async Task<ActionResult<CocheraDto>> Llave(int id, LlaveVehiculoRequest req)
    {
        var estadia = await _db.EstadiasCochera.FirstOrDefaultAsync(x => x.Id == id && x.Egreso == null);
        if (estadia is null) return NotFound(new { error = "Ese vehículo ya no está en la cochera." });
        if (estadia.LlaveEnTablero == req.EnTablero) return Ok(await ArmarAsync());

        estadia.LlaveEnTablero = req.EnTablero;
        var tipo = req.EnTablero ? TipoMovimientoCochera.LlaveRecibida : TipoMovimientoCochera.LlaveEntregada;
        _db.MovimientosCochera.Add(Movimiento(estadia, tipo, DateTime.UtcNow));
        await _db.SaveChangesAsync();
        return Ok(await GuardadoAsync());
    }

    // ---------------------------------------------------------------- ayuda

    private record Datos(string Patente, string Color, string? Modelo, string Habitacion, string? Huesped);

    private static (Datos Datos, string? Error) Validar(
        string? patente, TipoVehiculo tipo, string? color, string? modelo, string? habitacion, string? huesped)
    {
        var p = NormalizarPatente(patente);
        var c = (color ?? "").Trim().ToLowerInvariant();
        var hab = (habitacion ?? "").Trim();
        var mod = string.IsNullOrWhiteSpace(modelo) ? null : modelo.Trim();
        var hue = string.IsNullOrWhiteSpace(huesped) ? null : huesped.Trim();
        var datos = new Datos(p, c, mod, hab, hue);

        if (p.Length == 0) return (datos, "Falta la patente.");
        if (p.Length > 12) return (datos, "La patente es demasiado larga.");
        if (!Enum.IsDefined(tipo)) return (datos, "Ese tipo de vehículo no existe.");
        if (!Colores.Contains(c)) return (datos, "Ese color no está en la lista.");
        if (hab.Length == 0) return (datos, "Falta la habitación.");
        if (hab.Length > 20) return (datos, "La habitación es demasiado larga.");
        if (mod?.Length > 60) return (datos, "La marca y el modelo son demasiado largos.");
        if (hue?.Length > 80) return (datos, "El nombre del huésped es demasiado largo.");
        return (datos, null);
    }

    // «ae482km» → «AE 482 KM»; «ab 123  cd» → «AB 123 CD»; «opk512» → «OPK 512»;
    // motos: «a482klm» → «A 482 KLM», «123abc» → «123 ABC».
    // Una patente que no se reconoce queda como vino, en mayúsculas.
    public static string NormalizarPatente(string? patente)
    {
        var p = Espacios().Replace((patente ?? "").Trim().ToUpperInvariant(), " ");
        var junta = p.Replace(" ", "").Replace("-", "");
        var m = Mercosur().Match(junta);
        if (m.Success) return $"{m.Groups[1].Value} {m.Groups[2].Value} {m.Groups[3].Value}";
        m = MotoMercosur().Match(junta);
        if (m.Success) return $"{m.Groups[1].Value} {m.Groups[2].Value} {m.Groups[3].Value}";
        m = Vieja().Match(junta);
        if (m.Success) return $"{m.Groups[1].Value} {m.Groups[2].Value}";
        m = MotoVieja().Match(junta);
        if (m.Success) return $"{m.Groups[1].Value} {m.Groups[2].Value}";
        return p;
    }

    [GeneratedRegex(@"\s+")]
    private static partial Regex Espacios();
    [GeneratedRegex(@"^([A-Z]{2})(\d{3})([A-Z]{2})$")]
    private static partial Regex Mercosur();
    [GeneratedRegex(@"^([A-Z])(\d{3})([A-Z]{3})$")]
    private static partial Regex MotoMercosur();
    [GeneratedRegex(@"^([A-Z]{3})(\d{3})$")]
    private static partial Regex Vieja();
    [GeneratedRegex(@"^(\d{3})([A-Z]{3})$")]
    private static partial Regex MotoVieja();

    private MovimientoCochera Movimiento(EstadiaCochera e, TipoMovimientoCochera tipo, DateTime fecha) => new()
    {
        Fecha = fecha,
        Tipo = tipo,
        EstadiaCochera = e,
        Patente = e.Patente,
        Habitacion = e.Habitacion,
        Lugar = e.Lugar,
        LlaveEnTablero = e.LlaveEnTablero,
        UsuarioId = ReservaWebService.UsuarioId(User),
        UsuarioNombre = ReservaWebService.Usuario(User),
    };

    // Dos recepcionistas ocupando el mismo lugar a la vez: el índice único
    // (un vehículo adentro por lugar) frena al segundo.
    private async Task<bool> GuardarAsync()
    {
        try
        {
            await _db.SaveChangesAsync();
            return true;
        }
        catch (DbUpdateException)
        {
            return false;
        }
    }

    private async Task<CocheraDto> GuardadoAsync()
    {
        await _hub.Clients.Group(ReservasHub.GrupoCochera).SendAsync("CocheraActualizada");
        return await ArmarAsync();
    }

    private async Task<CocheraDto> ArmarAsync()
    {
        // Desde las 0 h de hoy (hora de Argentina) en UTC.
        var ahoraLocal = ReservaOnlineService.AhoraLocal();
        var desde = DateTime.UtcNow - (ahoraLocal - ahoraLocal.Date);

        var vehiculos = await _db.EstadiasCochera.AsNoTracking()
            .Where(x => x.Egreso == null)
            .OrderBy(x => x.Lugar)
            .Select(x => new VehiculoCocheraDto(
                x.Id, x.Lugar, x.Patente, x.Tipo, x.Color, x.Modelo, x.Habitacion, x.Huesped,
                x.CheckOut, x.LlaveEnTablero, x.Ingreso))
            .ToListAsync();
        var movimientos = await _db.MovimientosCochera.AsNoTracking()
            .Where(x => x.Fecha >= desde)
            .OrderByDescending(x => x.Fecha).ThenByDescending(x => x.Id)
            .Take(200)
            .Select(x => new MovimientoCocheraDto(
                x.Id, x.Fecha, x.Tipo, x.EstadiaCocheraId, x.Patente, x.Habitacion, x.Lugar,
                x.LugarAnterior, x.LlaveEnTablero, x.UsuarioNombre))
            .ToListAsync();
        return new CocheraDto(Lugares, DateOnly.FromDateTime(ahoraLocal), vehiculos, movimientos);
    }
}
