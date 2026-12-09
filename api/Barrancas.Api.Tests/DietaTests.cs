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
/// Restricciones dietarias de una reserva (columna «Dieta» de la planilla,
/// ver Models/DietaReserva.cs).
/// </summary>
public class DietaTests : IClassFixture<BarrancasWebApplicationFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly BarrancasWebApplicationFactory _factory;

    public DietaTests(BarrancasWebApplicationFactory factory)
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

    [Fact]
    public async Task La_dieta_se_guarda_se_lee_y_se_borra_al_vaciar()
    {
        var client = await ClienteAsync();
        var meta = await client.GetFromJsonAsync<MetaDto>("/api/meta", Json);
        var salonId = meta!.Salones[0].Id;
        var fecha = ReservaOnlineService.HoyLocal().AddDays(40);
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        var fila = dia!.Cena.Reservas[0];

        var res = await client.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new
        {
            nombre = "Sosa",
            pax = 6,
            dieta = new[] { new DietaDto("lactosa", 1), new DietaDto("celiaco", 2), new DietaDto("otra", 1) },
            dietaOtra = "  Sin ajo ",
        }, Json);
        res.EnsureSuccessStatusCode();
        var leida = (await res.Content.ReadFromJsonAsync<TurnoDataDto>(Json))!.Reservas.Single(r => r.Id == fila.Id);
        Assert.Equal(new[] { "celiaco", "lactosa", "otra" }, leida.Dieta!.Select(d => d.Tipo).ToArray());
        Assert.Equal(2, leida.Dieta![0].Cantidad);
        Assert.Equal("Sin ajo", leida.DietaOtra);

        // Tipo desconocido o cantidad negativa: 400.
        var mal = await client.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { dieta = new[] { new DietaDto("mariscos", 1) } }, Json);
        Assert.Equal(HttpStatusCode.BadRequest, mal.StatusCode);
        mal = await client.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { dieta = new[] { new DietaDto("vegano", -1) } }, Json);
        Assert.Equal(HttpStatusCode.BadRequest, mal.StatusCode);

        // Cantidad 0 = «?»: celíacos, pero no se sabe cuántos.
        res = await client.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { dieta = new[] { new DietaDto("celiaco", 0) } }, Json);
        res.EnsureSuccessStatusCode();
        leida = (await res.Content.ReadFromJsonAsync<TurnoDataDto>(Json))!.Reservas.Single(r => r.Id == fila.Id);
        Assert.Equal(0, Assert.Single(leida.Dieta!).Cantidad);

        // Sin «otra», el texto no queda.
        res = await client.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { dieta = new[] { new DietaDto("vegano", 2) }, dietaOtra = "Sin ajo" }, Json);
        res.EnsureSuccessStatusCode();
        leida = (await res.Content.ReadFromJsonAsync<TurnoDataDto>(Json))!.Reservas.Single(r => r.Id == fila.Id);
        Assert.Equal("vegano", Assert.Single(leida.Dieta!).Tipo);
        Assert.Null(leida.DietaOtra);

        // Al vaciar la fila, se va.
        (await client.PostAsync($"/api/reservas/{fila.Id}/vaciar", null)).EnsureSuccessStatusCode();
        dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        Assert.Empty(dia!.Cena.Reservas.Single(r => r.Id == fila.Id).Dieta ?? []);
    }

    [Fact]
    public async Task La_dieta_del_link_de_reservas_llega_a_la_fila()
    {
        var client = await ClienteAsync();
        var config = await client.GetFromJsonAsync<PublicoConfigDto>("/api/publico/config");
        var salonId = config!.Salones.Single(s => s.Nombre == "Restaurant").Id;
        var fecha = ReservaOnlineService.HoyLocal().AddDays(22);
        PublicoReservaRequest Pedido(int pax, List<DietaDto> dieta, string? otra) => new(
            fecha, salonId, "cena", "21:00", pax, "Gómez Dieta", "11 4888-" + Random.Shared.Next(1000, 9999), null, null, null, true, null, dieta, otra);

        // Más personas con la restricción que en la reserva: 400.
        var mal = await client.PostAsJsonAsync("/api/publico/reservas", Pedido(8, [new DietaDto("celiaco", 9)], null));
        Assert.Equal(HttpStatusCode.BadRequest, mal.StatusCode);

        // Grupo de 8: queda como solicitud, con la dieta en el registro
        // («?» = 0; «otra» sin texto no se guarda).
        var res = await client.PostAsJsonAsync("/api/publico/reservas",
            Pedido(8, [new DietaDto("vegano", 0), new DietaDto("celiaco", 2), new DietaDto("otra", 1)], "  "));
        res.EnsureSuccessStatusCode();
        var creada = await res.Content.ReadFromJsonAsync<PublicoReservaResultado>();
        var lista = await client.GetFromJsonAsync<List<ReservaWebDto>>("/api/reservas-web", Json);
        var web = Assert.Single(lista!, w => w.Codigo == creada!.Codigo);
        Assert.Equal(new[] { "celiaco", "vegano" }, web.Dieta!.Select(d => d.Tipo).ToArray());
        Assert.Equal(0, web.Dieta![1].Cantidad);

        // Al aprobarla, la fila de la grilla la trae.
        (await client.PostAsync($"/api/reservas-web/{web.Id}/confirmar", null)).EnsureSuccessStatusCode();
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        var fila = dia!.Cena.Reservas.Single(r => r.Nombre == "Gómez Dieta");
        Assert.Equal(new[] { "celiaco", "vegano" }, fila.Dieta!.Select(d => d.Tipo).ToArray());
        Assert.Equal(2, fila.Dieta![0].Cantidad);
        Assert.Null(fila.DietaOtra);
    }
}
