using Barrancas.Api.Data;
using Barrancas.Api.Dtos;
using Barrancas.Api.Hubs;
using Barrancas.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace Barrancas.Api.Controllers;

/// <summary>
/// Elementos de referencia del plano visual de un salon (Ventana, Cocina,
/// Bodega, Isla, Mueble, etc — ver Models/ElementoPlano.cs). Igual que las
/// mesas, los de TODOS los salones se transmiten juntos por SignalR a todos
/// los clientes conectados (el frontend filtra por SalonId localmente).
///
/// GetLista queda abierta a cualquier autenticado (Staff tambien ve estos
/// carteles en el plano de solo lectura, /plano); crear/editar/borrar es
/// exclusivo de Admin.
/// </summary>
[ApiController]
[Authorize]
[Route("api/elementos-plano")]
public class ElementosPlanoController : ControllerBase
{
    private readonly BarrancasDbContext _db;
    private readonly IHubContext<ReservasHub> _hub;

    public ElementosPlanoController(BarrancasDbContext db, IHubContext<ReservasHub> hub)
    {
        _db = db;
        _hub = hub;
    }

    [HttpGet]
    public async Task<ActionResult<List<ElementoPlanoDto>>> GetLista()
    {
        return Ok(await ListaAsync());
    }

    [HttpPost]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<List<ElementoPlanoDto>>> Crear(CrearElementoPlanoRequest req)
    {
        if (!await _db.Salones.AnyAsync(s => s.Id == req.SalonId))
        {
            return BadRequest(new { error = "el salón indicado no existe" });
        }

        var error = ValidarTipo(req.Tipo, req.Variante);
        if (error is not null) return BadRequest(new { error });

        _db.ElementosPlano.Add(new ElementoPlano
        {
            // Una pared o un piso pueden ir sin nombre; un cartel no.
            Etiqueta = string.IsNullOrWhiteSpace(req.Etiqueta)
                ? (req.Tipo is null or "cartel" ? "Nuevo" : "")
                : req.Etiqueta.Trim(),
            PosX = req.PosX,
            PosY = req.PosY,
            Ancho = req.Ancho is null ? 90 : Math.Max(MinimoLado, req.Ancho.Value),
            Alto = req.Alto is null ? 60 : Math.Max(MinimoLado, req.Alto.Value),
            SalonId = req.SalonId,
            Tipo = req.Tipo,
            Variante = string.IsNullOrWhiteSpace(req.Variante) ? null : req.Variante.Trim(),
        });
        await _db.SaveChangesAsync();

        return Ok(await BroadcastAsync());
    }

    // Arma el plano de un salón con varias piezas a la vez (el botón «Armar
    // como el modelo» del editor). Todo o nada: si una pieza es inválida no
    // se guarda ninguna.
    [HttpPost("lote")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<List<ElementoPlanoDto>>> CrearLote(CrearLoteElementosRequest req)
    {
        if (!await _db.Salones.AnyAsync(s => s.Id == req.SalonId))
        {
            return BadRequest(new { error = "el salón indicado no existe" });
        }
        if (req.Piezas.Count > 400)
        {
            return BadRequest(new { error = "demasiadas piezas de una vez" });
        }
        foreach (var p in req.Piezas)
        {
            var error = ValidarTipo(p.Tipo, p.Variante);
            if (error is not null) return BadRequest(new { error });
            if (p.Rotacion is not (0 or 90 or 180 or 270))
            {
                return BadRequest(new { error = "la rotación tiene que ser 0, 90, 180 o 270" });
            }
        }

        if (req.Reemplazar)
        {
            var actuales = await _db.ElementosPlano.Where(e => e.SalonId == req.SalonId).ToListAsync();
            _db.ElementosPlano.RemoveRange(actuales);
        }
        foreach (var p in req.Piezas)
        {
            _db.ElementosPlano.Add(new ElementoPlano
            {
                SalonId = req.SalonId,
                Etiqueta = p.Etiqueta?.Trim() ?? "",
                PosX = p.PosX,
                PosY = p.PosY,
                Ancho = Math.Max(MinimoLado, p.Ancho),
                Alto = Math.Max(MinimoLado, p.Alto),
                Tipo = p.Tipo,
                Variante = string.IsNullOrWhiteSpace(p.Variante) ? null : p.Variante.Trim(),
                Rotacion = p.Rotacion,
            });
        }
        await _db.SaveChangesAsync();

        return Ok(await BroadcastAsync());
    }

    [HttpPatch("{id:int}")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<List<ElementoPlanoDto>>> Actualizar(int id, ActualizarElementoPlanoRequest req)
    {
        var elemento = await _db.ElementosPlano.FirstOrDefaultAsync(e => e.Id == id);
        if (elemento is null) return NotFound(new { error = "no encontrado" });

        var error = ValidarTipo(req.Tipo, req.Variante);
        if (error is not null) return BadRequest(new { error });
        if (req.Rotacion is not null && req.Rotacion.Value is not (0 or 90 or 180 or 270))
        {
            return BadRequest(new { error = "la rotación tiene que ser 0, 90, 180 o 270" });
        }

        if (req.Tipo is not null) elemento.Tipo = req.Tipo;
        if (req.Variante is not null) elemento.Variante = string.IsNullOrWhiteSpace(req.Variante) ? null : req.Variante.Trim();
        if (req.Rotacion is not null) elemento.Rotacion = req.Rotacion.Value;
        if (req.Etiqueta is not null)
        {
            var etiqueta = req.Etiqueta.Trim();
            var sinNombre = (elemento.Tipo ?? "cartel") != "cartel";
            elemento.Etiqueta = string.IsNullOrWhiteSpace(etiqueta) && !sinNombre ? "Nuevo" : etiqueta;
        }
        if (req.PosX is not null) elemento.PosX = req.PosX.Value;
        if (req.PosY is not null) elemento.PosY = req.PosY.Value;
        if (req.Ancho is not null) elemento.Ancho = Math.Max(MinimoLado, req.Ancho.Value);
        if (req.Alto is not null) elemento.Alto = Math.Max(MinimoLado, req.Alto.Value);

        await _db.SaveChangesAsync();

        return Ok(await BroadcastAsync());
    }

    [HttpDelete("{id:int}")]
    [Authorize(Roles = "Admin")]
    public async Task<ActionResult<List<ElementoPlanoDto>>> Borrar(int id)
    {
        var elemento = await _db.ElementosPlano.FirstOrDefaultAsync(e => e.Id == id);
        if (elemento is null) return NotFound(new { error = "no encontrado" });

        _db.ElementosPlano.Remove(elemento);
        await _db.SaveChangesAsync();

        return Ok(await BroadcastAsync());
    }

    // Lado mínimo de una pieza (con Alt se achica fino hasta 2): una pared o una ventana son finitas (~8 px
    // del lienzo); antes el mínimo era 30 × 24 porque solo había carteles.
    private const double MinimoLado = 2;

    private static string? ValidarTipo(string? tipo, string? variante)
    {
        if (tipo is not null && !ElementoPlano.Tipos.Contains(tipo))
        {
            return $"tipo de pieza desconocido: {tipo}";
        }
        if (variante is not null && variante.Trim().Length > 20)
        {
            return "la variante es demasiado larga";
        }
        return null;
    }

    private async Task<List<ElementoPlanoDto>> ListaAsync()
    {
        return await _db.ElementosPlano
            .OrderBy(e => e.Id)
            .Select(e => new ElementoPlanoDto(e.Id, e.Etiqueta, e.PosX, e.PosY, e.Ancho, e.Alto, e.SalonId, e.Tipo, e.Variante, e.Rotacion))
            .ToListAsync();
    }

    private async Task<List<ElementoPlanoDto>> BroadcastAsync()
    {
        var lista = await ListaAsync();
        await _hub.Clients.All.SendAsync("ElementosPlanoActualizado", lista);
        return lista;
    }
}
