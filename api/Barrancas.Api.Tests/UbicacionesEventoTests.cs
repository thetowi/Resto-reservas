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
/// Pestaña «Ubicaciones» de un evento (/api/eventos/{id}/ubicacion): sentar
/// reservas, sumar salones, mover y agregar mesas solo para el turno.
/// </summary>
public class UbicacionesEventoTests : IClassFixture<BarrancasWebApplicationFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly BarrancasWebApplicationFactory _factory;

    public UbicacionesEventoTests(BarrancasWebApplicationFactory factory)
    {
        _factory = factory;
    }

    private async Task<HttpClient> ClienteAsync(string usuario = "admin")
    {
        var client = _factory.CreateClient();
        var login = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(usuario, usuario));
        login.EnsureSuccessStatusCode();
        var body = await login.Content.ReadFromJsonAsync<LoginResponse>();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body!.Token);
        return client;
    }

    private static async Task<int> RestaurantAsync(HttpClient admin)
    {
        var meta = await admin.GetFromJsonAsync<MetaDto>("/api/meta", Json);
        return meta!.Salones.Single(s => s.Nombre == "Restaurant").Id;
    }

    private static async Task<UbicacionEventoDto> LeerAsync(HttpResponseMessage res)
    {
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<UbicacionEventoDto>(Json))!;
    }

    private static async Task<TurnoDataDto> CenaAsync(HttpClient client, DateOnly fecha, int salonId)
    {
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        return dia!.Cena;
    }

    // Un evento con dos ventas pagadas (dos filas en la planilla).
    private static async Task<(int EventoId, DateOnly Fecha, int SalonId)> EventoAsync(HttpClient admin, int dias)
    {
        var salonId = await RestaurantAsync(admin);
        var fecha = ReservaOnlineService.HoyLocal().AddDays(dias);
        var req = new GuardarEventoRequest("Año Nuevo", fecha, Turno.Cena, salonId, "21:00", null, 1000, 500, 10, 3, ["Efectivo"], null);
        var res = await admin.PostAsJsonAsync("/api/eventos", req, Json);
        res.EnsureSuccessStatusCode();
        var ev = (await res.Content.ReadFromJsonAsync<EventoDto>(Json))!;
        foreach (var (nombre, adultos) in new[] { ("Ruiz, Ana", 6), ("Sosa, Elena", 3) })
        {
            var venta = new GuardarVentaRequest(nombre, "11 5555-1234", adultos, 0, 0, "Efectivo", adultos * 1000m, null, null, null, null);
            (await admin.PostAsJsonAsync($"/api/eventos/{ev.Id}/ventas", venta, Json)).EnsureSuccessStatusCode();
        }
        return (ev.Id, fecha, salonId);
    }

    [Fact]
    public async Task Sentar_una_reserva_es_elegirle_mesa_en_la_planilla()
    {
        var admin = await ClienteAsync();
        var (id, fecha, salonId) = await EventoAsync(admin, 61);
        var u = await LeerAsync(await admin.GetAsync($"/api/eventos/{id}/ubicacion"));
        Assert.Equal(2, u.Reservas.Count);
        Assert.Equal([salonId], u.Salones);
        var ruiz = u.Reservas.Single(r => r.Nombre == "Ruiz, Ana");
        var sosa = u.Reservas.Single(r => r.Nombre == "Sosa, Elena");
        var mesa = u.Mesas.First(m => m.Capacidad >= 4);

        u = await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(ruiz.Id, [mesa.Id])]), Json));
        Assert.Equal([mesa.Id], u.Reservas.Single(r => r.Id == ruiz.Id).MesaIds);
        Assert.Equal([mesa.Id], (await CenaAsync(admin, fecha, salonId)).Reservas.Single(r => r.Id == ruiz.Id).MesaIds);

        // La misma mesa no puede quedar en dos reservas.
        var choque = await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(sosa.Id, [mesa.Id])]), Json);
        Assert.Equal(HttpStatusCode.Conflict, choque.StatusCode);

        // Intercambio en un solo pedido.
        var otra = u.Mesas.First(m => m.Id != mesa.Id);
        u = await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(ruiz.Id, [otra.Id]), new(sosa.Id, [mesa.Id])]), Json));
        Assert.Equal([otra.Id], u.Reservas.Single(r => r.Id == ruiz.Id).MesaIds);
        Assert.Equal([mesa.Id], u.Reservas.Single(r => r.Id == sosa.Id).MesaIds);

        // Staff mira, pero no cambia.
        var staff = await ClienteAsync("staff");
        (await staff.GetAsync($"/api/eventos/{id}/ubicacion")).EnsureSuccessStatusCode();
        var prohibido = await staff.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(ruiz.Id, [])]), Json);
        Assert.Equal(HttpStatusCode.Forbidden, prohibido.StatusCode);
    }

    [Fact]
    public async Task Un_salon_sumado_presta_sus_mesas_y_las_ve_ocupadas()
    {
        var admin = await ClienteAsync();
        var (id, fecha, _) = await EventoAsync(admin, 62);
        var salones = await (await admin.PostAsJsonAsync("/api/salones", new CrearSalonRequest("Terraza Ubicaciones"))).Content.ReadFromJsonAsync<List<SalonDto>>(Json);
        var terraza = salones!.Single(s => s.Nombre == "Terraza Ubicaciones").Id;
        (await admin.PostAsJsonAsync("/api/mesas", new CrearMesaRequest("T1", 8, terraza), Json)).EnsureSuccessStatusCode();

        var u = await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/salones", new SalonesEventoRequest([terraza]), Json));
        Assert.Contains(terraza, u.Salones);
        var t1 = u.Mesas.Single(m => m.SalonId == terraza && m.Codigo == "T1");
        var ruiz = u.Reservas.Single(r => r.Nombre == "Ruiz, Ana");

        await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(ruiz.Id, [t1.Id])]), Json));
        Assert.Contains(t1.Id, (await CenaAsync(admin, fecha, terraza)).MesasOcupadas);

        // Al sacar el salón, la reserva se queda sin esa mesa.
        u = await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/salones", new SalonesEventoRequest([]), Json));
        Assert.Empty(u.Reservas.Single(r => r.Id == ruiz.Id).MesaIds);
        Assert.DoesNotContain(u.Mesas, m => m.SalonId == terraza);
    }

    [Fact]
    public async Task Mover_y_agregar_mesas_vale_solo_para_el_turno()
    {
        var admin = await ClienteAsync();
        var (id, fecha, salonId) = await EventoAsync(admin, 63);
        var u = await LeerAsync(await admin.GetAsync($"/api/eventos/{id}/ubicacion"));
        var mesa = u.Mesas.First(m => !m.EsTemporal);

        u = await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/posiciones",
            new PosicionesMesaRequest([new(mesa.Id, 512, 384)]), Json));
        var movida = u.Mesas.Single(m => m.Id == mesa.Id);
        Assert.True(movida.Movida);
        Assert.Equal((512d, 384d), (movida.PosX!.Value, movida.PosY!.Value));
        var meta = await admin.GetFromJsonAsync<MetaDto>("/api/meta", Json);
        Assert.Equal(mesa.PosXOriginal, meta!.Mesas.Single(m => m.Id == mesa.Id).PosX);

        u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/restaurar", new RestaurarPlanoRequest(salonId), Json));
        Assert.False(u.Mesas.Single(m => m.Id == mesa.Id).Movida);

        // Mesa agregada: se ve en la planilla de ese turno y en ningún otro.
        u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/mesas",
            new AgregarMesaEventoRequest(salonId, "VIP", 10, FormaMesa.Redonda, 40, 600), Json));
        var vip = u.Mesas.Single(m => m.Codigo == "VIP");
        Assert.True(vip.Agregada);
        Assert.Contains((await CenaAsync(admin, fecha, salonId)).Mesas, m => m.Id == vip.Id);
        Assert.DoesNotContain((await CenaAsync(admin, fecha.AddDays(1), salonId)).Mesas, m => m.Id == vip.Id);

        var repetida = await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/mesas",
            new AgregarMesaEventoRequest(salonId, "VIP", 4, FormaMesa.Cuadrada, null, null), Json);
        Assert.Equal(HttpStatusCode.Conflict, repetida.StatusCode);

        u = await LeerAsync(await admin.PatchAsJsonAsync($"/api/eventos/{id}/ubicacion/mesas/{vip.Id}",
            new CambiarMesaEventoRequest(null, 12, FormaMesa.Cuadrada), Json));
        Assert.Equal((12, FormaMesa.Cuadrada), (u.Mesas.Single(m => m.Id == vip.Id).Capacidad, u.Mesas.Single(m => m.Id == vip.Id).Forma));

        var ruiz = u.Reservas.Single(r => r.Nombre == "Ruiz, Ana");
        await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(ruiz.Id, [vip.Id])]), Json));
        u = await LeerAsync(await admin.DeleteAsync($"/api/eventos/{id}/ubicacion/mesas/{vip.Id}"));
        Assert.DoesNotContain(u.Mesas, m => m.Id == vip.Id);
        Assert.Empty(u.Reservas.Single(r => r.Id == ruiz.Id).MesaIds);
    }
}
