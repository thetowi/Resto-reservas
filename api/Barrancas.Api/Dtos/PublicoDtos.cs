namespace Barrancas.Api.Dtos;

// DTOs del link publico de reservas (/api/publico, sin login — ver
// ReservaOnlineService / ReservasPublicasController). A proposito NO exponen
// nada interno: ni mesas, ni nombres de otros clientes, ni cantidades exactas
// de reservas; solo si hay lugar o no.

// ConfirmaSola: si alguna reserva (según ConfirmaHasta) en
// este salon se confirma al instante (true) o queda como solicitud que el
// equipo confirma por WhatsApp (false).
// ConfirmaHasta: se confirma al instante con MENOS de esa cantidad de
// personas (0 = nunca). PaxMaximo / DiasAdelante / Ofrece*: la configuración
// del salón para el link (Admin → Salones).
public record PublicoSalonDto(
    int Id,
    string Nombre,
    bool PermiteMerienda,
    bool ConfirmaSola,
    int ConfirmaHasta = 0,
    int PaxMaximo = 20,
    int DiasAdelante = 60,
    bool OfreceAlmuerzo = true,
    bool OfreceCena = true);

// Horarios: "almuerzo"/"merienda"/"cena" -> horarios ofrecidos (los de la
// planilla, ver HorariosDefault). Hoy: fecha local del restaurante.
// Ubicacion: lo que cargo el Admin en /admin/restaurante (null si todavia no
// cargo nada; el link usa entonces las variables de entorno).
public record PublicoConfigDto(
    List<PublicoSalonDto> Salones,
    Dictionary<string, List<string>> Horarios,
    int LimitePaxConfirmaSola,
    int PaxMaximo,
    int DiasAdelante,
    DateOnly Hoy,
    PublicoUbicacionDto? Ubicacion = null);

// "Cómo llegar": direccion y links opcionales de cada app de mapas.
// Telefono / Whatsapp: contacto del restaurante (Whatsapp solo números).
public record PublicoUbicacionDto(
    string? Direccion,
    string? GoogleMapsUrl,
    string? AppleMapsUrl,
    string? WazeUrl,
    string? Telefono = null,
    string? Whatsapp = null);

// Estado: "ok" | "pocos" | "lleno" | "bloqueado" (sin reservas online ese
// dia: el link muestra Motivo/Mensaje y el boton de WhatsApp) | "servicio"
// (hoy, sin horarios para reservar porque el turno ya esta en servicio: por
// orden de llegada).
public record PublicoDiaDto(DateOnly Fecha, string Estado, string? Motivo = null, string? Mensaje = null);

// Estado: "disponible" | "pocas" (ultimas mesas) | "sin_lugar".
public record PublicoHorarioDto(string Hora, string Estado);

// PorWhatsApp: el turno esta cerrado para la web por una fecha especial
// (ver FechaBloqueadaBot): el link muestra el mensaje y el boton de WhatsApp.
// EnServicio: hoy, el turno ya empezo; hasta FinServicio ("15:00") es por
// orden de llegada (ver ReservaOnlineService.EstaEnServicio).
public record PublicoTurnoDto(string Turno, bool Cerrado, List<PublicoHorarioDto> Horarios, bool PorWhatsApp = false, bool EnServicio = false, string? FinServicio = null);

public record PublicoSalonDisponibilidadDto(int SalonId, bool HayLugar, List<PublicoTurnoDto> Turnos);

public record PublicoDisponibilidadDto(DateOnly Fecha, bool Bloqueada, List<PublicoSalonDisponibilidadDto> Salones, string? Motivo = null, string? Mensaje = null);

// Sitio: campo trampa (honeypot) que el formulario real deja siempre vacio;
// si viene con algo, es un bot llenando todos los campos.
// Dieta / DietaOtra: restricciones alimentarias que marco el cliente
// (opcional; cantidad 0 = «no sé cuántos», tope: Pax). Ver DietaReserva.
public record PublicoReservaRequest(
    DateOnly Fecha,
    int SalonId,
    string Turno,
    string Hora,
    int Pax,
    string Nombre,
    string Telefono,
    string? Habitacion,
    string? Ocasion,
    string? Comentarios,
    bool AceptaPrivacidad,
    string? Sitio,
    List<DietaDto>? Dieta = null,
    string? DietaOtra = null,
    // De los Pax, cuántos son infantiles (3 a 12 años) y bebés con silla
    // alta (0 a 2). El resto, adultos.
    int Infantiles = 0,
    int Bebes = 0);

// Estado: "confirmada" | "pendiente" (solicitud que confirma el equipo).
public record PublicoReservaResultado(
    string Estado,
    string Codigo,
    DateOnly Fecha,
    string Hora,
    string Turno,
    string Salon,
    int Pax);
