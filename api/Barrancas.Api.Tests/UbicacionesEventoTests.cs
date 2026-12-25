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

    [Fact]
    public async Task Pegar_mesas_arma_una_mesa_larga_con_el_numero_de_la_quieta()
    {
        var admin = await ClienteAsync();
        var (id, fecha, salonId) = await EventoAsync(admin, 64);
        var u = await LeerAsync(await admin.GetAsync($"/api/eventos/{id}/ubicacion"));
        var cuadradas = u.Mesas
            .Where(m => m.SalonId == salonId && m.Forma == FormaMesa.Cuadrada && m.MesaPadreId == null && !m.EsTemporal && !m.Ocupada)
            .Take(3)
            .ToList();
        var (a, b, c) = (cuadradas[0], cuadradas[1], cuadradas[2]);
        var ruiz = u.Reservas.Single(r => r.Nombre == "Ruiz, Ana");

        // Ruiz está sentada en la que se arrastra: pasa a la mesa larga.
        await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(ruiz.Id, [b.Id])]), Json));
        u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/uniones",
            new UnirMesasRequest(a.Id, [b.Id], 120, 60, 0), Json));
        var larga = u.Mesas.Single(m => m.UnidaCon != null);
        Assert.Equal(a.Codigo, larga.Codigo);
        Assert.Equal(a.Capacidad + b.Capacidad, larga.Capacidad);
        Assert.Equal($"{a.Codigo} + {b.Codigo}", larga.UnidaCon);
        Assert.Equal(120d, larga.PosX);
        Assert.Equal(60d, larga.PosY);
        Assert.DoesNotContain(u.Mesas, m => m.Id == a.Id || m.Id == b.Id);
        Assert.Equal([larga.Id], u.Reservas.Single(r => r.Id == ruiz.Id).MesaIds);

        // La planilla de ese turno ve la mesa larga en vez de las piezas; otro día, nada cambia.
        var cena = await CenaAsync(admin, fecha, salonId);
        Assert.Contains(cena.Mesas, m => m.Id == larga.Id && m.UnidaCon == larga.UnidaCon);
        Assert.DoesNotContain(cena.Mesas, m => m.Id == b.Id);
        Assert.Contains((await CenaAsync(admin, fecha.AddDays(1), salonId)).Mesas, m => m.Id == b.Id);

        // Pegar otra a la mesa larga: suma sus lugares y sigue con el mismo número.
        u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/uniones",
            new UnirMesasRequest(larga.Id, [c.Id], 120, 60, 0), Json));
        var larga2 = u.Mesas.Single(m => m.UnidaCon != null);
        Assert.Equal(larga.Id, larga2.Id);
        Assert.Equal(a.Capacidad + b.Capacidad + c.Capacidad, larga2.Capacidad);
        Assert.Equal($"{a.Codigo} + {b.Codigo} + {c.Codigo}", larga2.UnidaCon);

        // No se divide desde la planilla, y no se pega torcida.
        var dividir = await admin.PostAsJsonAsync($"/api/mesas/{larga.Id}/dividir-turno",
            new DividirPorTurnoRequest(fecha, Turno.Cena, 2, larga2.Capacidad - 2), Json);
        Assert.Equal(HttpStatusCode.BadRequest, dividir.StatusCode);
        var torcida = await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/uniones",
            new UnirMesasRequest(larga.Id, [cuadradas[0].Id], 0, 0, 45), Json);
        Assert.Equal(HttpStatusCode.BadRequest, torcida.StatusCode);

        // Staff mira, pero no pega ni separa.
        var staff = await ClienteAsync("staff");
        var prohibido = await staff.DeleteAsync($"/api/eventos/{id}/ubicacion/uniones/{larga.Id}");
        Assert.Equal(HttpStatusCode.Forbidden, prohibido.StatusCode);

        // Separar: vuelven las tres mesas y Ruiz queda en todas, así no pierde lugar.
        u = await LeerAsync(await admin.DeleteAsync($"/api/eventos/{id}/ubicacion/uniones/{larga.Id}"));
        Assert.DoesNotContain(u.Mesas, m => m.UnidaCon != null);
        Assert.Contains(u.Mesas, m => m.Id == a.Id);
        Assert.Equal(new[] { a.Id, b.Id, c.Id }.OrderBy(x => x), u.Reservas.Single(r => r.Id == ruiz.Id).MesaIds.OrderBy(x => x));
        Assert.DoesNotContain((await CenaAsync(admin, fecha, salonId)).Mesas, m => m.Id == larga.Id);
    }

    [Fact]
    public async Task Una_mitad_de_una_mesa_dividida_se_puede_pegar_a_otra()
    {
        var admin = await ClienteAsync();
        var (id, fecha, salonId) = await EventoAsync(admin, 65);
        var u = await LeerAsync(await admin.GetAsync($"/api/eventos/{id}/ubicacion"));
        var cuadradas = u.Mesas
            .Where(m => m.SalonId == salonId && m.Forma == FormaMesa.Cuadrada && m.MesaPadreId == null && !m.EsTemporal && !m.Ocupada && m.Capacidad >= 4)
            .Take(2)
            .ToList();
        var (dividida, otra) = (cuadradas[0], cuadradas[1]);
        (await admin.PostAsJsonAsync($"/api/mesas/{dividida.Id}/dividir-turno",
            new DividirPorTurnoRequest(fecha, Turno.Cena, 2, dividida.Capacidad - 2), Json)).EnsureSuccessStatusCode();
        u = await LeerAsync(await admin.GetAsync($"/api/eventos/{id}/ubicacion"));
        var mitad = u.Mesas.Single(m => m.MesaPadreId == dividida.Id && m.Codigo == $"{dividida.Codigo}a");

        u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/uniones",
            new UnirMesasRequest(otra.Id, [mitad.Id], 0, 0, 0), Json));
        var larga = u.Mesas.Single(m => m.UnidaCon != null);
        Assert.Equal(otra.Capacidad + 2, larga.Capacidad);
        Assert.Equal($"{otra.Codigo} + {mitad.Codigo}", larga.UnidaCon);
        Assert.DoesNotContain(u.Mesas, m => m.Id == mitad.Id);

        // Mientras la mitad esté pegada, la mesa dividida no se vuelve a armar.
        var armar = await admin.PostAsJsonAsync($"/api/mesas/{dividida.Id}/unir-turno", new UnirPorTurnoRequest(fecha, Turno.Cena), Json);
        Assert.Equal(HttpStatusCode.BadRequest, armar.StatusCode);

        u = await LeerAsync(await admin.DeleteAsync($"/api/eventos/{id}/ubicacion/uniones/{larga.Id}"));
        Assert.Contains(u.Mesas, m => m.Id == mitad.Id);
        (await admin.PostAsJsonAsync($"/api/mesas/{dividida.Id}/unir-turno", new UnirPorTurnoRequest(fecha, Turno.Cena), Json)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Una_mesa_del_evento_se_puede_parar_y_llevar_punteras()
    {
        var admin = await ClienteAsync();
        var (id, fecha, salonId) = await EventoAsync(admin, 66);
        var u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/mesas",
            new AgregarMesaEventoRequest(salonId, "P1", 10, FormaMesa.Cuadrada, 40, 600, 90, 2), Json));
        var p1 = u.Mesas.Single(m => m.Codigo == "P1");
        Assert.Equal((90, 2), (p1.Rotacion, p1.Punteras));
        Assert.Equal(2, (await CenaAsync(admin, fecha, salonId)).Mesas.Single(m => m.Id == p1.Id).Punteras);

        u = await LeerAsync(await admin.PatchAsJsonAsync($"/api/eventos/{id}/ubicacion/mesas/{p1.Id}",
            new CambiarMesaEventoRequest(null, null, null, 0, 1), Json));
        p1 = u.Mesas.Single(m => m.Id == p1.Id);
        Assert.Equal((0, 1), (p1.Rotacion, p1.Punteras));

        var demas = await admin.PatchAsJsonAsync($"/api/eventos/{id}/ubicacion/mesas/{p1.Id}",
            new CambiarMesaEventoRequest(null, null, null, null, 3), Json);
        Assert.Equal(HttpStatusCode.BadRequest, demas.StatusCode);
    }

    [Fact]
    public async Task La_planilla_y_el_mapa_del_dia_ven_lo_armado_en_ubicaciones()
    {
        var admin = await ClienteAsync();
        var (id, fecha, salonId) = await EventoAsync(admin, 67);
        var u = await LeerAsync(await admin.GetAsync($"/api/eventos/{id}/ubicacion"));
        var cuadradas = u.Mesas
            .Where(m => m.SalonId == salonId && m.Forma == FormaMesa.Cuadrada && m.MesaPadreId == null && !m.EsTemporal && !m.Ocupada)
            .Take(4)
            .ToList();
        var (a, b, c, d) = (cuadradas[0], cuadradas[1], cuadradas[2], cuadradas[3]);
        var ruiz = u.Reservas.Single(r => r.Nombre == "Ruiz, Ana");
        var sosa = u.Reservas.Single(r => r.Nombre == "Sosa, Elena");

        // Ruiz estaba en b y b se pegó a a: la planilla la ve en la mesa larga, con el número de a.
        await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/asignaciones",
            new AsignacionesRequest([new(ruiz.Id, [b.Id])]), Json));
        u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/uniones",
            new UnirMesasRequest(a.Id, [b.Id], 120, 60, 0), Json));
        var larga = u.Mesas.Single(m => m.UnidaCon != null);
        Assert.Equal([a.Codigo], (await CenaAsync(admin, fecha, salonId)).Reservas.Single(r => r.Id == ruiz.Id).MesaCodigos);

        // Con otro número para el evento, la planilla (y «Para cocina») usan el nuevo.
        (await admin.PostAsJsonAsync($"/api/mesas/{larga.Id}/renombrar-turno",
            new RenombrarPorTurnoRequest(fecha, Turno.Cena, "L1"), Json)).EnsureSuccessStatusCode();
        Assert.Equal(["L1"], (await CenaAsync(admin, fecha, salonId)).Reservas.Single(r => r.Id == ruiz.Id).MesaCodigos);

        // Una mesa del salón corrida para el evento: el día la trae en su lugar del
        // evento (PosXTurno) y sigue sabiendo el de siempre (PosX); otro día, nada.
        var otra = u.Mesas.First(m => m.SalonId == salonId && !m.EsTemporal && !new[] { a.Id, b.Id, c.Id, d.Id }.Contains(m.Id));
        await LeerAsync(await admin.PutAsJsonAsync($"/api/eventos/{id}/ubicacion/posiciones",
            new PosicionesMesaRequest([new(otra.Id, 777, 555)]), Json));
        var movida = (await CenaAsync(admin, fecha, salonId)).Mesas.Single(m => m.Id == otra.Id);
        Assert.Equal((777d, 555d), (movida.PosXTurno!.Value, movida.PosYTurno!.Value));
        Assert.Equal(otra.PosXOriginal, movida.PosX);
        Assert.Null((await CenaAsync(admin, fecha.AddDays(1), salonId)).Mesas.Single(m => m.Id == otra.Id).PosXTurno);

        // Una pantalla desactualizada sienta a Sosa en d, que ya está dentro de
        // otra mesa larga: queda guardada en la mesa larga y la planilla la ve ahí.
        u = await LeerAsync(await admin.PostAsJsonAsync($"/api/eventos/{id}/ubicacion/uniones",
            new UnirMesasRequest(c.Id, [d.Id], 300, 60, 0), Json));
        var larga2 = u.Mesas.Single(m => m.UnidaCon == $"{c.Codigo} + {d.Codigo}");
        (await admin.PatchAsJsonAsync($"/api/reservas/{sosa.Id}", new { mesaIds = new[] { d.Id } }, Json)).EnsureSuccessStatusCode();
        var conSosa = (await CenaAsync(admin, fecha, salonId)).Reservas.Single(r => r.Id == sosa.Id);
        Assert.Equal([larga2.Id], conSosa.MesaIds);
        Assert.Equal([c.Codigo], conSosa.MesaCodigos);
        Assert.Equal([larga2.Id], (await LeerAsync(await admin.GetAsync($"/api/eventos/{id}/ubicacion"))).Reservas.Single(r => r.Id == sosa.Id).MesaIds);
    }
}
