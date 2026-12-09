using Barrancas.Api.Dtos;

namespace Barrancas.Api.Models;

/// <summary>
/// Restricciones dietarias de una reserva (columna «Dieta» de la planilla):
/// cuáles y para cuántas personas de la mesa (0 = «?», no se sabe cuántos). Se guardan en Reserva.Dieta
/// como texto «celiaco:2;lactosa:1»; «otra» lleva además un texto corto en
/// Reserva.DietaOtra (ej. «Sin ajo»).
/// </summary>
public static class DietaReserva
{
    public const string Otra = "otra";

    public static readonly string[] Tipos =
        ["celiaco", "diabetico", "lactosa", "vegano", "vegetariano", "frutos_secos", "sin_sal", Otra];

    public const int MaxCantidad = 99;

    /// <summary>La lista guardada, en el orden de Tipos (vacía si no hay).</summary>
    public static List<DietaDto> Leer(string? guardado)
    {
        var lista = new List<DietaDto>();
        if (string.IsNullOrWhiteSpace(guardado)) return lista;
        foreach (var parte in guardado.Split(';', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = parte.Split(':');
            if (kv.Length != 2 || !Tipos.Contains(kv[0]) || !int.TryParse(kv[1], out var n) || n < 0) continue;
            lista.Add(new DietaDto(kv[0], n));
        }
        return lista.OrderBy(d => Array.IndexOf(Tipos, d.Tipo)).ToList();
    }

    /// <summary>
    /// Valida y arma el texto a guardar (null si no queda ninguna). Error:
    /// tipo desconocido, repetido o cantidad fuera de 0..99 (0 = no se sabe cuántos).
    /// </summary>
    public static (string? Guardado, string? Error) Armar(IEnumerable<DietaDto> dieta)
    {
        var vistos = new HashSet<string>();
        var partes = new List<string>();
        foreach (var d in dieta.OrderBy(d => Array.IndexOf(Tipos, d.Tipo)))
        {
            if (!Tipos.Contains(d.Tipo)) return (null, $"Restricción desconocida: {d.Tipo}.");
            if (!vistos.Add(d.Tipo)) return (null, "Hay una restricción repetida.");
            if (d.Cantidad < 0 || d.Cantidad > MaxCantidad) return (null, "Revisá la cantidad de personas de cada restricción.");
            partes.Add($"{d.Tipo}:{d.Cantidad}");
        }
        return (partes.Count == 0 ? null : string.Join(';', partes), null);
    }
}
