using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Barrancas.Api.Dtos;
using Barrancas.Api.Services;
using Xunit;

namespace Barrancas.Api.Tests;

/// <summary>
/// De los Pax, cuántos son infantiles y bebés con silla alta (ver
/// Reserva.Infantiles): van dentro del total y el resto son adultos.
/// </summary>
public class DesglosePaxTests : IClassFixture<BarrancasWebApplicationFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly BarrancasWebApplicationFactory _factory;

    public DesglosePaxTests(BarrancasWebApplicationFactory factory)
    {
        _factory = factory;
    }

    private async Task<HttpClient> ClienteAsync()
    {
        var client = _factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "admin"));
        login.EnsureSuccessStatusCode();
        var body = await login.Content.ReadFromJsonAsync<LoginResponse>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body!.Token);
        return client;
    }

    private static async Task<ReservaDto> FilaAsync(HttpClient client, DateOnly fecha, int salonId, int id)
    {
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        return dia!.Cena.Reservas.Single(r => r.Id == id);
    }

    [Fact]
    public async Task Infantiles_y_bebes_van_dentro_de_los_pax()
    {
        var client = await ClienteAsync();
        var meta = await client.GetFromJsonAsync<MetaDto>("/api/meta", Json);
        var salonId = meta!.Salones[0].Id;
        var fecha = ReservaOnlineService.HoyLocal().AddDays(53);
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        var id = dia!.Cena.Reservas[0].Id;
        Task<HttpResponseMessage> Patch(object cambios) => client.PatchAsJsonAsync($"/api/reservas/{id}", cambios, Json);

        (await Patch(new { nombre = "Familia Ruiz", pax = 5, infantiles = 2, bebes = 1 })).EnsureSuccessStatusCode();
        var fila = await FilaAsync(client, fecha, salonId, id);
        Assert.Equal((5, 2, 1), (fila.Pax!.Value, fila.Infantiles, fila.Bebes));

        // Más chicos que pax: 400, y no cambia nada.
        Assert.Equal(HttpStatusCode.BadRequest, (await Patch(new { infantiles = 5 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Patch(new { bebes = -1 })).StatusCode);
        fila = await FilaAsync(client, fecha, salonId, id);
        Assert.Equal((2, 1), (fila.Infantiles, fila.Bebes));

        // Si bajan los pax, primero se queda el bebé y después los infantiles.
        (await Patch(new { pax = 2 })).EnsureSuccessStatusCode();
        fila = await FilaAsync(client, fecha, salonId, id);
        Assert.Equal((2, 1, 1), (fila.Pax!.Value, fila.Infantiles, fila.Bebes));

        // Sin pax, sin desglose.
        (await Patch(new { pax = (int?)null })).EnsureSuccessStatusCode();
        fila = await FilaAsync(client, fecha, salonId, id);
        Assert.Equal((0, 0), (fila.Infantiles, fila.Bebes));

        // El tachito lo limpia.
        (await Patch(new { pax = 4, infantiles = 1, bebes = 1 })).EnsureSuccessStatusCode();
        (await client.PostAsync($"/api/reservas/{id}/vaciar", null)).EnsureSuccessStatusCode();
        fila = await FilaAsync(client, fecha, salonId, id);
        Assert.Null(fila.Pax);
        Assert.Equal((0, 0), (fila.Infantiles, fila.Bebes));
    }

    [Fact]
    public async Task El_link_manda_infantiles_y_bebes_a_la_fila()
    {
        var client = await ClienteAsync();
        var config = await client.GetFromJsonAsync<PublicoConfigDto>("/api/publico/config");
        var salonId = config!.Salones.Single(s => s.Nombre == "Restaurant").Id;
        var fecha = ReservaOnlineService.HoyLocal().AddDays(23);
        PublicoReservaRequest Pedido(int pax, int infantiles, int bebes) => new(
            fecha, salonId, "cena", "21:00", pax, "Familia Link", "11 4777-" + Random.Shared.Next(1000, 9999),
            null, null, null, true, null, Infantiles: infantiles, Bebes: bebes);

        // Más chicos que personas, o sin ningún adulto: 400.
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/publico/reservas", Pedido(8, 6, 3))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/publico/reservas", Pedido(8, 6, 2))).StatusCode);

        // Grupo de 8: queda como solicitud, con el desglose en el registro.
        var res = await client.PostAsJsonAsync("/api/publico/reservas", Pedido(8, 3, 1));
        res.EnsureSuccessStatusCode();
        var creada = await res.Content.ReadFromJsonAsync<PublicoReservaResultado>();
        var lista = await client.GetFromJsonAsync<List<ReservaWebDto>>("/api/reservas-web", Json);
        var web = Assert.Single(lista!, w => w.Codigo == creada!.Codigo);
        Assert.Equal((3, 1), (web.Infantiles, web.Bebes));

        // Al aprobarla, la fila de la grilla lo trae.
        (await client.PostAsync($"/api/reservas-web/{web.Id}/confirmar", null)).EnsureSuccessStatusCode();
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        var fila = dia!.Cena.Reservas.Single(r => r.Nombre == "Familia Link");
        Assert.Equal((8, 3, 1), (fila.Pax!.Value, fila.Infantiles, fila.Bebes));
    }
}
