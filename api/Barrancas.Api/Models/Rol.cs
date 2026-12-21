namespace Barrancas.Api.Models;

// Rol de una cuenta de login (Usuario). Admin hace todo: mesas, plano,
// cuentas, reportes, configuración y cualquier cambio en la planilla.
// Staff (recepción, desde el 12/12/2026; mockup capax-permisos-staff) solo
// completa campos vacíos de la planilla (pax, nombre, hab / tel, dieta,
// comentarios) y cambia o vacía las reservas que cargó él; no toca mesas,
// hora, tildes, filas, lista de espera ni la configuración. En ventas de
// eventos carga nuevas y edita solo las suyas; Reservas web y el plano los
// ve en modo lectura. Ver ReservasController y EventosController.
// Recepcion (21/12/2026): lo mismo que Staff (todo lo que no es Admin queda
// limitado igual) y además la Cochera de huéspedes, que es solo suya: ni
// Admin ni Staff la ven (CocheraController).
public enum Rol
{
    Staff = 0,
    Admin = 1,
    Recepcion = 2,
}
