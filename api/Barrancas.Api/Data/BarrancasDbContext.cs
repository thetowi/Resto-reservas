using Barrancas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Barrancas.Api.Data;

public class BarrancasDbContext : DbContext
{
    public BarrancasDbContext(DbContextOptions<BarrancasDbContext> options) : base(options) { }

    public DbSet<Salon> Salones => Set<Salon>();
    public DbSet<Mesa> Mesas => Set<Mesa>();
    public DbSet<Usuario> Usuarios => Set<Usuario>();
    public DbSet<Reserva> Reservas => Set<Reserva>();
    public DbSet<ReservaMesa> ReservaMesas => Set<ReservaMesa>();
    public DbSet<Espera> Esperas => Set<Espera>();
    public DbSet<ElementoPlano> ElementosPlano => Set<ElementoPlano>();
    public DbSet<WalkIn> WalkIns => Set<WalkIn>();
    public DbSet<CierreTurno> CierresTurno => Set<CierreTurno>();
    public DbSet<DivisionMesaTurno> DivisionesMesaTurno => Set<DivisionMesaTurno>();
    public DbSet<RenombreMesaTurno> RenombresMesaTurno => Set<RenombreMesaTurno>();
    public DbSet<MesaReducida> MesasReducidas => Set<MesaReducida>();
    public DbSet<DivisionMesaDefault> DivisionesMesaDefault => Set<DivisionMesaDefault>();
    public DbSet<FechaBloqueadaBot> FechasBloqueadasBot => Set<FechaBloqueadaBot>();
    public DbSet<ConversacionBot> ConversacionesBot => Set<ConversacionBot>();
    public DbSet<ReservaWeb> ReservasWeb => Set<ReservaWeb>();
    public DbSet<DatosRestaurante> DatosRestaurante => Set<DatosRestaurante>();
    public DbSet<SesionRecordada> SesionesRecordadas => Set<SesionRecordada>();
    public DbSet<SuscripcionPush> SuscripcionesPush => Set<SuscripcionPush>();
    public DbSet<ConfigPush> ConfigPush => Set<ConfigPush>();
    public DbSet<HorarioTurno> HorariosTurno => Set<HorarioTurno>();
    public DbSet<Sector> Sectores => Set<Sector>();
    public DbSet<SectorTurno> SectoresTurno => Set<SectorTurno>();
    public DbSet<Vendedor> Vendedores => Set<Vendedor>();
    public DbSet<Evento> Eventos => Set<Evento>();
    public DbSet<VentaEvento> VentasEvento => Set<VentaEvento>();
    public DbSet<PagoVenta> PagosVenta => Set<PagoVenta>();
    public DbSet<SalonEvento> SalonesEvento => Set<SalonEvento>();
    public DbSet<MesaAgregadaTurno> MesasAgregadasTurno => Set<MesaAgregadaTurno>();
    public DbSet<PosicionMesaTurno> PosicionesMesaTurno => Set<PosicionMesaTurno>();
    public DbSet<UnionMesaTurno> UnionesMesaTurno => Set<UnionMesaTurno>();
    public DbSet<PiezaUnionMesa> PiezasUnionMesa => Set<PiezaUnionMesa>();
    public DbSet<EstadiaCochera> EstadiasCochera => Set<EstadiaCochera>();
    public DbSet<MovimientoCochera> MovimientosCochera => Set<MovimientoCochera>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Salon>(e =>
        {
            e.HasIndex(s => s.Nombre).IsUnique();
        });

        modelBuilder.Entity<Mesa>(e =>
        {
            // Unico DENTRO de un salon, no en todo el restaurante (ver
            // Models/Mesa.cs): dos salones distintos pueden tener cada uno
            // su propia mesa "11". El filtro "solo mesas permanentes"
            // (EsTemporal = false) es a proposito: una division "por turno"
            // (ver DividirPorTurno en MesasController) es independiente de
            // fecha/turno para el usuario — la mesa 52 se puede dividir en
            // "52a"/"52b" para el almuerzo Y, por separado, tambien para la
            // cena del mismo dia, sin que una choque con la otra. Si el
            // indice fuera unico sobre TODAS las mesas, la segunda division
            // no podria crear su "52a" mientras la primera siga existiendo.
            // Las divisiones permanentes de /admin/mesas (EsTemporal=false)
            // si siguen siendo unicas en todo el salon, sin importar turno.
            e.HasIndex(m => new { m.SalonId, m.Codigo })
                .IsUnique()
                .HasFilter("\"EsTemporal\" = false");
            // Restrict: no se puede borrar un salon que todavia tiene mesas
            // (hay que borrarlas/pasarlas primero) — reforzado tambien en
            // SalonesController.Borrar.
            e.HasOne(m => m.Salon)
                .WithMany()
                .HasForeignKey(m => m.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
            // Restrict: no se puede borrar una mesa que todavia tiene
            // divisiones (hay que borrar/reasignar las divisiones primero).
            // Esto se refuerza tambien a nivel de MesasController.
            e.HasOne(m => m.MesaPadre)
                .WithMany(m => m.Divisiones)
                .HasForeignKey(m => m.MesaPadreId)
                .OnDelete(DeleteBehavior.Restrict);
            // Al borrar un sector sus mesas quedan sin sector.
            e.HasOne(m => m.Sector)
                .WithMany()
                .HasForeignKey(m => m.SectorId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<Sector>(e =>
        {
            e.HasIndex(x => new { x.SalonId, x.Nombre }).IsUnique();
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<SectorTurno>(e =>
        {
            e.HasIndex(x => new { x.Fecha, x.Turno, x.SectorId }).IsUnique();
            e.HasOne(x => x.Sector)
                .WithMany()
                .HasForeignKey(x => x.SectorId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // Eventos con menú especial (ver Models/Evento.cs): uno por turno de
        // un salón. Sus ventas se borran con él (solo se puede borrar sin
        // ventas, ver EventosController).
        modelBuilder.Entity<Evento>(e =>
        {
            e.HasIndex(x => new { x.Fecha, x.Turno, x.SalonId }).IsUnique();
            e.Property(x => x.PrecioAdulto).HasPrecision(14, 2);
            e.Property(x => x.PrecioMenor).HasPrecision(14, 2);
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<VentaEvento>(e =>
        {
            e.HasIndex(x => x.EventoId);
            e.HasIndex(x => x.ReservaId);
            e.Property(x => x.Pagado).HasPrecision(14, 2);
            e.Property(x => x.Habitacion).HasMaxLength(20);
            e.Property(x => x.Dieta).HasMaxLength(200);
            e.Property(x => x.DietaOtra).HasMaxLength(40);
            e.HasOne(x => x.Evento)
                .WithMany(x => x.Ventas)
                .HasForeignKey(x => x.EventoId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Vendedor)
                .WithMany()
                .HasForeignKey(x => x.VendedorId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<PagoVenta>(e =>
        {
            e.HasIndex(x => x.VentaEventoId);
            e.Property(x => x.Monto).HasPrecision(14, 2);
            e.Property(x => x.MetodoPago).HasMaxLength(40);
            e.HasOne(x => x.VentaEvento)
                .WithMany(x => x.Pagos)
                .HasForeignKey(x => x.VentaEventoId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Vendedor>(e =>
        {
            e.HasIndex(x => x.Nombre).IsUnique();
            e.Property(x => x.Grupo).HasMaxLength(20);
        });

        modelBuilder.Entity<Usuario>(e =>
        {
            e.HasIndex(u => u.Username).IsUnique();
        });

                modelBuilder.Entity<Reserva>(e =>
        {
            e.HasIndex(r => new { r.Fecha, r.Turno, r.SalonId });
            e.Property(r => r.Dieta).HasMaxLength(200);
            e.Property(r => r.DietaOtra).HasMaxLength(40);
            e.HasOne(r => r.Salon)
                .WithMany()
                .HasForeignKey(r => r.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<ReservaMesa>(e =>
        {
            // Clave compuesta: una reserva no puede tener la misma mesa
            // repetida dos veces en su lista.
            e.HasKey(x => new { x.ReservaId, x.MesaId });
            e.HasOne(x => x.Reserva)
                .WithMany(r => r.ReservaMesas)
                .HasForeignKey(x => x.ReservaId)
                .OnDelete(DeleteBehavior.Cascade);
            // Cascade (no Restrict/SetNull): al borrar una mesa, solo
            // desaparece SU fila de ReservaMesas — la reserva sigue
            // existiendo (con el resto de sus mesas, si tenia mas de una).
            e.HasOne(x => x.Mesa)
                .WithMany(m => m.ReservaMesas)
                .HasForeignKey(x => x.MesaId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Espera>(e =>
        {
            e.HasIndex(x => new { x.Fecha, x.Turno, x.SalonId });
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<WalkIn>(e =>
        {
            // Una sola marca de walk-in por mesa y turno: togglear de nuevo
            // la libera en vez de crear una segunda marca. No hace falta
            // sumar SalonId aca: MesaId ya identifica un solo salon posible.
            e.HasIndex(x => new { x.Fecha, x.Turno, x.MesaId }).IsUnique();
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
                        e.HasOne(x => x.Mesa)
                .WithMany()
                .HasForeignKey(x => x.MesaId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<CierreTurno>(e =>
        {
            // Un solo cierre por fecha+turno+salon: togglear de nuevo lo
            // reabre en vez de crear un segundo registro.
            e.HasIndex(x => new { x.Fecha, x.Turno, x.SalonId }).IsUnique();
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<ElementoPlano>(e =>
        {
            e.Property(x => x.Tipo).HasMaxLength(20);
            e.Property(x => x.Variante).HasMaxLength(20);
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        base.OnModelCreating(modelBuilder);
        modelBuilder.Entity<DivisionMesaTurno>(e =>
        {
            // Una sola division activa por mesa base y turno puntual.
            e.HasIndex(x => new { x.Fecha, x.Turno, x.MesaBaseId }).IsUnique();
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.MesaBase)
                .WithMany()
                .HasForeignKey(x => x.MesaBaseId)
                .OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.MesaHijaA)
                .WithMany()
                .HasForeignKey(x => x.MesaHijaAId)
                .OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.MesaHijaB)
                .WithMany()
                .HasForeignKey(x => x.MesaHijaBId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        // Pestaña «Ubicaciones» de un evento (ver Models/SalonEvento.cs,
        // MesaAgregadaTurno.cs y PosicionMesaTurno.cs).
        modelBuilder.Entity<SalonEvento>(e =>
        {
            e.HasIndex(x => new { x.EventoId, x.SalonId }).IsUnique();
            e.HasOne(x => x.Evento)
                .WithMany()
                .HasForeignKey(x => x.EventoId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MesaAgregadaTurno>(e =>
        {
            e.HasIndex(x => x.MesaId).IsUnique();
            e.HasIndex(x => new { x.Fecha, x.Turno, x.SalonId });
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Mesa)
                .WithMany()
                .HasForeignKey(x => x.MesaId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<PosicionMesaTurno>(e =>
        {
            e.HasIndex(x => new { x.Fecha, x.Turno, x.MesaId }).IsUnique();
            e.HasOne(x => x.Mesa)
                .WithMany()
                .HasForeignKey(x => x.MesaId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // Mesas pegadas para un evento (ver Models/UnionMesaTurno.cs): al
        // borrar la mesa larga se van la unión y sus piezas; una mesa que es
        // pieza de una unión no se puede borrar mientras esté unida.
        modelBuilder.Entity<UnionMesaTurno>(e =>
        {
            e.HasIndex(x => x.MesaUnidaId).IsUnique();
            e.HasIndex(x => new { x.Fecha, x.Turno, x.SalonId });
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.MesaUnida)
                .WithMany()
                .HasForeignKey(x => x.MesaUnidaId)
                .OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.MesaPrincipal)
                .WithMany()
                .HasForeignKey(x => x.MesaPrincipalId)
                .OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.Piezas)
                .WithOne(x => x.Union)
                .HasForeignKey(x => x.UnionMesaTurnoId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<PiezaUnionMesa>(e =>
        {
            e.HasIndex(x => new { x.UnionMesaTurnoId, x.MesaId }).IsUnique();
            e.HasIndex(x => x.MesaId);
            e.HasOne(x => x.Mesa)
                .WithMany()
                .HasForeignKey(x => x.MesaId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        // Cochera de huéspedes (ver Models/EstadiaCochera.cs): un solo
        // vehículo adentro por lugar (los que ya salieron no cuentan).
        modelBuilder.Entity<EstadiaCochera>(e =>
        {
            e.HasIndex(x => x.Lugar).IsUnique().HasFilter("\"Egreso\" IS NULL");
            e.HasIndex(x => x.Egreso);
            e.Property(x => x.Patente).HasMaxLength(12);
            e.Property(x => x.Color).HasMaxLength(20);
            e.Property(x => x.Modelo).HasMaxLength(60);
            e.Property(x => x.Habitacion).HasMaxLength(20);
            e.Property(x => x.Huesped).HasMaxLength(80);
        });

        modelBuilder.Entity<MovimientoCochera>(e =>
        {
            e.HasIndex(x => x.Fecha);
            e.Property(x => x.Patente).HasMaxLength(12);
            e.Property(x => x.Habitacion).HasMaxLength(20);
            e.Property(x => x.UsuarioNombre).HasMaxLength(80);
            e.HasOne(x => x.EstadiaCochera)
                .WithMany()
                .HasForeignKey(x => x.EstadiaCocheraId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<RenombreMesaTurno>(e =>
        {
            // Un solo renombre activo por mesa y turno puntual (editar de
            // nuevo actualiza esta misma fila, no crea una segunda).
            e.HasIndex(x => new { x.Fecha, x.Turno, x.MesaId }).IsUnique();
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
            // Cascade (no Restrict): a diferencia de una division (que sí
            // bloquea el borrado de sus mesas hijas/base), un renombre es
            // una anotacion liviana sobre la mesa — si la mesa se borra, el
            // renombre no tiene sentido y desaparece con ella, sin
            // bloquear el borrado (mismo criterio que WalkIn).
            e.HasOne(x => x.Mesa)
                .WithMany()
                .HasForeignKey(x => x.MesaId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MesaReducida>(e =>
        {
            // Una sola reducción activa por mesa y turno puntual (volver a
            // confirmar el modal con la misma mesa tildada no crea una
            // segunda fila — ver ReduccionesController.Set, que reemplaza
            // el set completo).
            e.HasIndex(x => new { x.Fecha, x.Turno, x.MesaId }).IsUnique();
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
            // Cascade (no Restrict): igual criterio que RenombreMesaTurno —
            // es una anotación liviana sobre la mesa, si la mesa se borra
            // la reducción no tiene sentido y desaparece con ella, sin
            // bloquear el borrado.
            e.HasOne(x => x.Mesa)
                .WithMany()
                .HasForeignKey(x => x.MesaId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<DivisionMesaDefault>(e =>
        {
            // Una sola fila de default por mesa base: volver a guardar pisa
            // esta misma fila (ver GuardarDefaultDivision en
            // MesasController), nunca crea una segunda.
            e.HasIndex(x => x.MesaBaseId).IsUnique();
            // Cascade (no Restrict): es una anotacion liviana sobre la mesa
            // base (mismo criterio que RenombreMesaTurno) — si la mesa se
            // borra, este default no tiene sentido y desaparece con ella,
            // sin bloquear el borrado.
            e.HasOne(x => x.MesaBase)
                .WithMany()
                .HasForeignKey(x => x.MesaBaseId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ReservaWeb>(e =>
        {
            e.Property(x => x.Dieta).HasMaxLength(200);
            e.Property(x => x.DietaOtra).HasMaxLength(40);
            e.HasIndex(x => x.Fecha);
            e.HasIndex(x => x.ReservaId);
            // SetNull (no Cascade): si se quita la fila de la grilla, el
            // registro de la reserva web queda (como cancelada) — es el
            // historial de lo que entro por el link.
            e.HasOne(x => x.Reserva)
                .WithMany()
                .HasForeignKey(x => x.ReservaId)
                .OnDelete(DeleteBehavior.SetNull);
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<FechaBloqueadaBot>(e =>
        {
            // Una sola fila por fecha: no tiene sentido bloquearla dos
            // veces (ver FechasBloqueadasBotController, que valida esto
            // ademas con un mensaje mas claro antes de llegar a este
            // indice).
            e.HasIndex(x => x.Fecha).IsUnique();
        });

        modelBuilder.Entity<ConversacionBot>(e =>
        {
            // Una sola conversacion por numero de telefono: identifica de
            // forma unica con quien se esta hablando (ver
            // Models/ConversacionBot.cs).
            e.HasIndex(x => x.Telefono).IsUnique();
        });

        // «Recordarme» (ver Models/SesionRecordada.cs): se busca por el hash
        // de la llave; si se borra el usuario, se van sus sesiones.
        modelBuilder.Entity<SesionRecordada>(e =>
        {
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // Horarios de cada turno por salón (ver Models/HorarioTurno.cs): una
        // sola fila por salón + turno + hora. Si se borra el salón, se van.
        modelBuilder.Entity<HorarioTurno>(e =>
        {
            e.HasIndex(x => new { x.SalonId, x.Turno, x.Hora }).IsUnique();
            e.HasOne(x => x.Salon)
                .WithMany()
                .HasForeignKey(x => x.SalonId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // Avisos push (ver Models/SuscripcionPush.cs): un navegador tiene un
        // solo endpoint; si otro usuario entra en el mismo dispositivo, la
        // suscripcion pasa a ser suya.
        modelBuilder.Entity<SuscripcionPush>(e =>
        {
            e.HasIndex(x => x.Endpoint).IsUnique();
            e.HasIndex(x => x.SesionRecordadaId);
            e.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
