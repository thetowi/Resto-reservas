using Barrancas.Api.Data;
using Barrancas.Api.Dtos;
using Barrancas.Api.Models;
using Barrancas.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Barrancas.Api.Controllers;

/// <summary>
/// Responsables de venta de los eventos (ver Models/Vendedor.cs): una lista
/// global para todos los eventos. La ve cualquiera (para elegir en cada
/// venta); la arma el Admin en Configuración → Eventos.
/// </summary>
[ApiController]
[Authorize]
[Route("api/vendedores")]
public class VendedoresController : ControllerBase
{
    private readonly BarrancasDbContext _db;

    public VendedoresController(BarrancasDbContext db)
    {
        _db = db;
    }

    // Colores para los nuevos, en orden (el Admin los puede cambiar).
    private static readonly string[] Colores = ["#2f6f9f", "#a33b5c", "#2f7d6d", "#8a5a2b", "#7a4fb3", "#6b7a1f", "#c26a1b", "#13242e"];

    private async Task<List<VendedorDto>> ListaAsync() =>
        (await _db.Vendedores.OrderBy(x => x.Orden).ThenBy(x => x.Nombre).ToListAsync())
        .Select(EventosService.VendedorADto)
        .ToList();

    [HttpGet]
    public async Task<ActionResult<List<VendedorDto>>> Listar() => Ok(await ListaAsync());

    [Authorize(Roles = "Admin")]
    [HttpPost]
    public async Task<ActionResult<List<VendedorDto>>> Crear(CrearVendedorRequest req)
    {
        var nombre = req.Nombre?.Trim() ?? "";
        var error = await ValidarNombreAsync(nombre, null);
        if (error is not null) return BadRequest(new { error });
        if (req.Color is not null && !SectoresService.ColorValido(req.Color)) return BadRequest(new { error = "Color inválido." });
        if (req.Grupo is not null && !Vendedor.Grupos.Contains(req.Grupo)) return BadRequest(new { error = "Grupo inválido." });
        var cantidad = await _db.Vendedores.CountAsync();
        _db.Vendedores.Add(new Vendedor
        {
            Nombre = nombre,
            Color = req.Color ?? Colores[cantidad % Colores.Length],
            Orden = cantidad,
            Grupo = req.Grupo ?? Vendedor.GrupoSalon,
        });
        await _db.SaveChangesAsync();
        return Ok(await ListaAsync());
    }

    [Authorize(Roles = "Admin")]
    [HttpPatch("{id:int}")]
    public async Task<ActionResult<List<VendedorDto>>> Actualizar(int id, ActualizarVendedorRequest req)
    {
        var v = await _db.Vendedores.FirstOrDefaultAsync(x => x.Id == id);
        if (v is null) return NotFound(new { error = "No existe ese responsable." });
        if (req.Nombre is not null)
        {
            var nombre = req.Nombre.Trim();
            var error = await ValidarNombreAsync(nombre, id);
            if (error is not null) return BadRequest(new { error });
            v.Nombre = nombre;
        }
        if (req.Color is not null)
        {
            if (!SectoresService.ColorValido(req.Color)) return BadRequest(new { error = "Color inválido." });
            v.Color = req.Color;
        }
        if (req.Grupo is not null)
        {
            if (!Vendedor.Grupos.Contains(req.Grupo)) return BadRequest(new { error = "Grupo inválido." });
            v.Grupo = req.Grupo;
        }
        if (req.Activo is not null) v.Activo = req.Activo.Value;
        if (req.Orden is not null) v.Orden = req.Orden.Value;
        await _db.SaveChangesAsync();
        return Ok(await ListaAsync());
    }

    // Con ventas cargadas no se borra (se perderían sus estadísticas): se
    // desactiva.
    [Authorize(Roles = "Admin")]
    [HttpDelete("{id:int}")]
    public async Task<ActionResult<List<VendedorDto>>> Borrar(int id)
    {
        var v = await _db.Vendedores.FirstOrDefaultAsync(x => x.Id == id);
        if (v is null) return NotFound(new { error = "No existe ese responsable." });
        if (await _db.VentasEvento.AnyAsync(x => x.VendedorId == id))
        {
            return Conflict(new { error = $"{v.Nombre} tiene ventas cargadas: desactivalo en vez de borrarlo." });
        }
        _db.Vendedores.Remove(v);
        await _db.SaveChangesAsync();
        return Ok(await ListaAsync());
    }

    private async Task<string?> ValidarNombreAsync(string nombre, int? id)
    {
        if (nombre.Length < 2) return "Poné el nombre.";
        if (nombre.Length > 40) return "El nombre es muy largo (máximo 40 letras).";
        var repetido = (await _db.Vendedores.Where(x => x.Id != id).Select(x => x.Nombre).ToListAsync())
            .Any(n => string.Equals(n, nombre, StringComparison.OrdinalIgnoreCase));
        return repetido ? "Ya hay un responsable con ese nombre." : null;
    }
}
