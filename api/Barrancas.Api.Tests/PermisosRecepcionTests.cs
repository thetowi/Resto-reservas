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
/// Rol Recepción (pedido del 22/12/2026): en las ventas de los eventos puede
/// lo mismo que un admin (cambiar, cobrar y borrar cualquier venta); en la
/// planilla de reservas sigue como Staff, y no arma eventos.
/// </summary>
public class PermisosRecepcionTests : IClassFixture<BarrancasWebApplicationFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly BarrancasWebApplicationFactory _factory;

    public PermisosRecepcionTests(BarrancasWebApplicationFactory factory)
    {
        _factory = factory;
    }

    private async Task<HttpClient> ClienteAsync(string usuario, string password)
    {
        var client = _factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(usuario, password));
        login.EnsureSuccessStatusCode();
        var body = await login.Content.ReadFromJsonAsync<LoginResponse>(Json);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body!.Token);
        return client;
    }

    private static GuardarVentaRequest Venta(string nombre) =>
        new(nombre, "11 5555-1234", 2, 0, 0, null, null, null, null, null, null);

    private static GuardarVentaRequest Pago(decimal monto) =>
        new(null, null, null, null, null, "Efectivo", monto, null, null, null, null);

    private static async Task<VentasEventoDto> LeerAsync(HttpResponseMessage r)
    {
        r.EnsureSuccessStatusCode();
        return (await r.Content.ReadFromJsonAsync<VentasEventoDto>(Json))!;
    }

    [Fact]
    public async Task Recepcion_maneja_todas_las_ventas_pero_no_la_planilla()
    {
        var admin = await ClienteAsync("admin", "admin");
        var staff = await ClienteAsync("staff", "staff");
        (await admin.PostAsJsonAsync("/api/usuarios",
            new CrearUsuarioRequest("Recepción", "recepcion-ventas", "clave1234", Rol.Recepcion), Json)).EnsureSuccessStatusCode();
        var recepcion = await ClienteAsync("recepcion-ventas", "clave1234");

        var meta = await admin.GetFromJsonAsync<MetaDto>("/api/meta", Json);
        var salonId = meta!.Salones.Single(s => s.Nombre == "Restaurant").Id;
        var fecha = ReservaOnlineService.HoyLocal().AddDays(70);
        var evento = new GuardarEventoRequest("Cena de Año Nuevo", fecha, Turno.Cena, salonId, "21:00", null, 90000, 45000, 10, 3,
            ["Efectivo", "Transferencia"], null);

        // No arma eventos (eso sigue siendo de un admin).
        Assert.Equal(HttpStatusCode.Forbidden, (await recepcion.PostAsJsonAsync("/api/eventos", evento, Json)).StatusCode);
        var res = await admin.PostAsJsonAsync("/api/eventos", evento, Json);
        res.EnsureSuccessStatusCode();
        var ev = (await res.Content.ReadFromJsonAsync<EventoDto>(Json))!;

        // Una venta que cargó Staff: Recepción la cobra y la borra.
        var ventas = await LeerAsync(await staff.PostAsJsonAsync($"/api/eventos/{ev.Id}/ventas", Venta("Gómez, Laura"), Json));
        var deStaff = Assert.Single(ventas.Ventas);
        ventas = await LeerAsync(await recepcion.PatchAsJsonAsync($"/api/eventos/ventas/{deStaff.Id}", Pago(180000), Json));
        Assert.Equal(180000, Assert.Single(ventas.Ventas).Pagado);
        ventas = await LeerAsync(await recepcion.DeleteAsync($"/api/eventos/ventas/{deStaff.Id}"));
        Assert.Empty(ventas.Ventas);

        // Una que cargó Recepción: Staff no la toca, el admin sí.
        ventas = await LeerAsync(await recepcion.PostAsJsonAsync($"/api/eventos/{ev.Id}/ventas", Venta("Ríos, Nicolás"), Json));
        var deRecepcion = Assert.Single(ventas.Ventas);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await staff.PatchAsJsonAsync($"/api/eventos/ventas/{deRecepcion.Id}", Pago(1000), Json)).StatusCode);
        (await admin.PatchAsJsonAsync($"/api/eventos/ventas/{deRecepcion.Id}", Pago(1000), Json)).EnsureSuccessStatusCode();

        // En la planilla de reservas sigue como Staff: una reserva ajena queda bloqueada.
        var otroDia = fecha.AddDays(1);
        var dia = await admin.GetFromJsonAsync<DiaDto>($"/api/dias/{otroDia:yyyy-MM-dd}?salonId={salonId}", Json);
        var fila = dia!.Cena.Reservas[0];
        (await admin.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { nombre = "Pérez, Ana", pax = 2 }, Json)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden,
            (await recepcion.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { nombre = "Otro" }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await recepcion.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { asistio = true }, Json)).StatusCode);
    }
}
