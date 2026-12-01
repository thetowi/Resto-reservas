namespace Barrancas.Api.Models;

/// <summary>
/// Elemento puramente decorativo/de referencia dentro del plano visual del
/// salon (pestaña "Plano" de /admin/mesas): un cartel de texto libre para
/// marcar cosas que no son mesas pero ayudan a ubicarse — "Cocina",
/// "Ventana", "Bodega", "Isla", "Mueble", etc. Se arrastra y se redimensiona
/// igual que una mesa, pero no participa de reservas ni ocupacion.
/// </summary>
public class ElementoPlano
{
    public int Id { get; set; }

    // A que salon pertenece este cartel (ver Models/Salon.cs) — igual que
    // las mesas, cada salon tiene su propio plano con sus propios carteles.
    public int SalonId { get; set; }
    public Salon? Salon { get; set; }

    public string Etiqueta { get; set; } = "Nuevo";
    public double PosX { get; set; }
    public double PosY { get; set; }
    public double Ancho { get; set; } = 90;
    public double Alto { get; set; } = 60;

    // Qué pieza del plano es (pared, ventana, ingreso, piso, barra, pileta…,
    // ver Tipos más abajo). Null en los carteles viejos: el plano deduce el
    // tipo por la etiqueta ("Ventana" → ventana, "Columna" → columna, etc.).
    public string? Tipo { get; set; }

    // Detalle de la pieza: el material de un piso (madera, porcelanato,
    // cerámico, piedra, deck, césped, alfombra) o si una puerta es simple
    // o doble. Null = el de siempre.
    public string? Variante { get; set; }

    // Para qué lado abre una puerta o apunta un ingreso: 0 abajo, 90
    // izquierda, 180 arriba, 270 derecha. El resto de las piezas lo ignora.
    public int Rotacion { get; set; }

    /// <summary>Tipos de pieza que acepta el plano.</summary>
    public static readonly HashSet<string> Tipos = new(StringComparer.Ordinal)
    {
        "pared", "ventana", "puerta", "ingreso", "columna", "escalon",
        "piso", "pasillo",
        "barra", "isla", "aparador", "cava", "mueble", "planta", "banqueta",
        "cocina", "banos", "hall", "ruta",
        "jardin", "pileta", "arbol", "reposera", "sombrilla", "cerco",
        "cartel",
    };
}
