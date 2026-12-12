using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Barrancas.Api.Dtos;
using Barrancas.Api.Models;
using Barrancas.Api.Services;
using Xunit;

namespace Barrancas.Api.Tests;

/// <summary>
/// Permisos del rol Staff en la planilla (ver ReservasController): carga en
/// filas vacías y cambia o vacía solo lo que cargó él (una reserva de otro
/// queda bloqueada entera, aunque tenga campos vacíos); mesas, hora, tildes,
/// filas, walk-ins y lista de espera son de un Admin.
/// </summary>
public class PermisosStaffTests : IClassFixture<BarrancasWebApplicationFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly BarrancasWebApplicationFactory _factory;

    public PermisosStaffTests(BarrancasWebApplicationFactory factory)
    {
        _factory = factory;
    }

    private async Task<HttpClient> ClienteAsync(string usuario)
    {
        var client = _factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(usuario, usuario));
        login.EnsureSuccessStatusCode();
        var body = await login.Content.ReadFromJsonAsync<LoginResponse>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body!.Token);
        return client;
    }

    private static async Task<(int SalonId, TurnoDataDto Cena)> CenaAsync(HttpClient client, DateOnly fecha)
    {
        var meta = await client.GetFromJsonAsync<MetaDto>("/api/meta", Json);
        var salonId = meta!.Salones[0].Id;
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        return (salonId, dia!.Cena);
    }

    private static Task<HttpResponseMessage> PatchAsync(HttpClient client, int id, object cambios) =>
        client.PatchAsJsonAsync($"/api/reservas/{id}", cambios, Json);

    [Fact]
    public async Task Una_reserva_ajena_queda_bloqueada_entera()
    {
        var admin = await ClienteAsync("admin");
        var staff = await ClienteAsync("staff");
        var fecha = ReservaOnlineService.HoyLocal().AddDays(50);
        var (_, cena) = await CenaAsync(admin, fecha);
        var fila = cena.Reservas[0];
        (await PatchAsync(admin, fila.Id, new { nombre = "Gómez, Ana", pax = 4 })).EnsureSuccessStatusCode();

        // Ni completar lo vacío (comentarios, dieta) ni cambiar lo cargado.
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(staff, fila.Id, new { comentarios = "Cumpleaños" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(staff, fila.Id, new { dieta = new[] { new DietaDto("celiaco", 1) } })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(staff, fila.Id, new { nombre = "Otro" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(staff, fila.Id, new { pax = 2 })).StatusCode);

        // Mesas, hora y tildes: nunca.
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(staff, fila.Id, new { asistio = true })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(staff, fila.Id, new { mesaIds = new[] { cena.Mesas[0].Id } })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await PatchAsync(staff, fila.Id, new { hora = "22:00" })).StatusCode);

        // Ni vaciarla, ni quitar o mover la fila.
        Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsync($"/api/reservas/{fila.Id}/vaciar", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await staff.DeleteAsync($"/api/reservas/{fila.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await staff.PostAsJsonAsync($"/api/reservas/{fila.Id}/mover", new MoverReservaRequest(cena.Reservas[1].Id))).StatusCode);

        // Sigue siendo del admin.
        (_, cena) = await CenaAsync(admin, fecha);
        var leida = cena.Reservas.Single(r => r.Id == fila.Id);
        Assert.Equal("Gómez, Ana", leida.Nombre);
        Assert.Null(leida.Comentarios);
        Assert.NotNull(leida.CargadaPorId);
    }

    [Fact]
    public async Task Lo_que_carga_el_staff_lo_puede_cambiar_y_vaciar()
    {
        var admin = await ClienteAsync("admin");
        var staff = await ClienteAsync("staff");
        var fecha = ReservaOnlineService.HoyLocal().AddDays(51);
        var (_, cena) = await CenaAsync(staff, fecha);
        var fila = cena.Reservas[0];

        (await PatchAsync(staff, fila.Id, new { nombre = "Sosa, Laura", pax = 3, habTel = "Hab 214" })).EnsureSuccessStatusCode();
        (await PatchAsync(staff, fila.Id, new { nombre = "Sosa, Laura M.", pax = 4, habTel = "" })).EnsureSuccessStatusCode();
        (_, cena) = await CenaAsync(staff, fecha);
        var suya = cena.Reservas.Single(r => r.Id == fila.Id);
        Assert.Equal("Sosa, Laura M.", suya.Nombre);
        Assert.NotNull(suya.CargadaPorId);

        // El admin le asigna mesa; el staff igual la puede vaciar (es suya).
        (await PatchAsync(admin, fila.Id, new { mesaIds = new[] { cena.Mesas[0].Id } })).EnsureSuccessStatusCode();
        (await staff.PostAsync($"/api/reservas/{fila.Id}/vaciar", null)).EnsureSuccessStatusCode();

        // Deshacer: vuelve con sus datos, sin la mesa (eso es del admin).
        var restaurar = new RestaurarReservaRequest(null, 4, "Sosa, Laura M.", null, null, false, false, false,
            [cena.Mesas[0].Id], OrigenReserva.Staff, EstadoReserva.Confirmada, null, CargadaPorId: suya.CargadaPorId);
        (await staff.PostAsJsonAsync($"/api/reservas/{fila.Id}/restaurar", restaurar, Json)).EnsureSuccessStatusCode();
        (_, cena) = await CenaAsync(staff, fecha);
        var vuelta = cena.Reservas.Single(r => r.Id == fila.Id);
        Assert.Equal("Sosa, Laura M.", vuelta.Nombre);
        Assert.Empty(vuelta.MesaIds);
        Assert.Equal(suya.CargadaPorId, vuelta.CargadaPorId);
    }

    [Fact]
    public async Task Filas_mesas_walkins_espera_y_solicitudes_son_del_admin()
    {
        var staff = await ClienteAsync("staff");
        var fecha = ReservaOnlineService.HoyLocal().AddDays(52);
        var (salonId, cena) = await CenaAsync(staff, fecha);
        var mesa = cena.Mesas[0];

        Assert.Equal(HttpStatusCode.Forbidden,
            (await staff.PostAsJsonAsync("/api/reservas", new { fecha, turno = "cena", salonId, hora = "21:00" }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsync($"/api/mesas/{mesa.Id}/dividir-en-dos", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await staff.PostAsJsonAsync("/api/walkin/toggle", new { fecha, turno = "cena", mesaId = mesa.Id }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await staff.PostAsJsonAsync("/api/espera", new { fecha, turno = "cena", salonId, nombre = "Paz", pax = 2 }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsync("/api/reservas-web/1/confirmar", null)).StatusCode);

        // Leer sí.
        (await staff.GetAsync("/api/reservas-web")).EnsureSuccessStatusCode();
    }
}
