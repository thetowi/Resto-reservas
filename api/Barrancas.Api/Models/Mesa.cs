namespace Barrancas.Api.Models;

/// <summary>
/// Una mesa del salon, o una division de otra mesa. Codigo es el numero que
/// usaba la planilla original (11, 12, ..., 60); Capacidad es la cantidad de
/// pax que entran en esa mesa.
///
/// Division: algunas mesas se pueden separar en dos mesas mas chicas e
/// independientes para reservas (por ejemplo la mesa "50" se divide en "50" y
/// "50b"). Eso se modela con MesaPadreId: una fila con MesaPadreId != null es
/// una division de otra mesa, y aparece igual que cualquier otra mesa en los
/// desplegables de reserva (tiene su propio Id, Codigo y Capacidad). Una
/// mesa que ya tiene divisiones no se puede volver a dividir (un solo nivel).
/// </summary>
public class Mesa
{
    public int Id { get; set; }
    public string Codigo { get; set; } = string.Empty;
    public int Capacidad { get; set; } = 2;
    public int Orden { get; set; }
    public bool EsTemporal { get; set; } = false;

    // Forma visual en el plano (ver Models/FormaMesa.cs): elegida a mano por
    // mesa, no se deriva de la capacidad.
    public FormaMesa Forma { get; set; } = FormaMesa.Cuadrada;

    // Si esta "fijada" en el plano visual (PlanoSalon.tsx), el frontend
    // bloquea el arrastre: pensado para que un click torpe en medio del
    // servicio no mueva una mesa que ya quedo bien acomodada. El backend
    // tambien lo respeta al recibir un PATCH con PosX/PosY (ver
    // MesasController.Actualizar) como segunda linea de defensa.
    public bool Fijada { get; set; } = false;

    // A que salon pertenece esta mesa (Restaurant, Bar, Aqua Bar, etc — ver
    // Models/Salon.cs). El codigo solo tiene que ser unico DENTRO de un
    // salon, no en todo el restaurante: cada salon es su propio plano
    // independiente, asi que "11" puede existir tanto en Restaurant como en
    // Bar sin pisarse (ver el indice unico (SalonId, Codigo) en
    // BarrancasDbContext).
    public int SalonId { get; set; }
    public Salon? Salon { get; set; }

    // Sector del salón (Bodega, Terraza...), ver Models/Sector.cs. Null = sin
    // sector. Las divisiones tienen el mismo sector que su mesa.
    public int? SectorId { get; set; }
    public Sector? Sector { get; set; }

    public int? MesaPadreId { get; set; }
    public Mesa? MesaPadre { get; set; }
    public List<Mesa> Divisiones { get; set; } = new();

    // Posicion en el plano visual del salon (panel /admin/mesas, vista
    // "Plano"). Null = todavia no se acomodo a mano: el frontend la ubica
    // en una grilla automatica hasta que alguien la arrastra por primera vez.
    public double? PosX { get; set; }
    public double? PosY { get; set; }

    // Rotacion del dibujo de la mesa (mesa + sillitas) en el plano visual,
    // en grados: 0/90/180/270 (ver PlanoSalon.tsx, boton "Rotar" en el mismo
    // selector donde se elige forma/fijada). Util para acomodar una mesa
    // contra una pared o en un rincon sin que las sillas queden mirando para
    // cualquier lado. No afecta Ancho/Alto/hitbox de la mesa, solo el dibujo.
    public int Rotacion { get; set; } = 0;

    // Punteras puestas a mano (sillas de más en las puntas, 0 a 2): cuentan
    // como lugares desde el principio. Hoy solo se ponen en las mesas
    // agregadas para un evento (pestaña Ubicaciones); las demás punteras se
    // suman solas según quién se sienta (ver web/src/lib/punteras.ts).
    public int Punteras { get; set; } = 0;

    public List<ReservaMesa> ReservaMesas { get; set; } = new();
}
