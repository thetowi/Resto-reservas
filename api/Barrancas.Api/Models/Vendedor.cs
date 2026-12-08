namespace Barrancas.Api.Models;

/// <summary>
/// Una persona que vende los eventos (maîtres, recepción…): la lista es
/// global y sirve para todos los eventos (Configuración → Eventos). No es un
/// usuario de capax: solo un nombre para saber quién hizo cada venta y
/// contarlas por persona. Uno que ya no vende se desactiva (sus ventas
/// viejas lo siguen mostrando).
///
/// Cada uno es de un grupo, Recepción o Salón: el reporte de ventas y las
/// estadísticas muestran cuánto vendió cada grupo (y cada nombre adentro).
/// </summary>
public class Vendedor
{
    public int Id { get; set; }
    public string Nombre { get; set; } = string.Empty;
    // Color para el avatar y las barras de las estadísticas (hex).
    public string Color { get; set; } = string.Empty;
    public bool Activo { get; set; } = true;
    public int Orden { get; set; }

    // "recepcion" o "salon" (ver Grupos).
    public string Grupo { get; set; } = GrupoSalon;

    public const string GrupoRecepcion = "recepcion";
    public const string GrupoSalon = "salon";
    public static readonly string[] Grupos = [GrupoRecepcion, GrupoSalon];
}
