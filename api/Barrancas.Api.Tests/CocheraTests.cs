using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Barrancas.Api.Controllers;
using Barrancas.Api.Dtos;
using Barrancas.Api.Models;
using Xunit;

namespace Barrancas.Api.Tests;

/// <summary>
/// Cochera de huéspedes (CocheraController): solo la usa el rol Recepcion;
/// un lugar tiene un vehículo a la vez y una patente está una sola vez adentro.
/// </summary>
public class CocheraTests : IClassFixture<BarrancasWebApplicationFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly BarrancasWebApplicationFactory _factory;

    public CocheraTests(BarrancasWebApplicationFactory factory)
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

    // Una cuenta de Recepción nueva (la crea el admin, como en /admin/usuarios).
    private async Task<HttpClient> RecepcionAsync(string username)
    {
        var admin = await ClienteAsync("admin", "admin");
        var alta = await admin.PostAsJsonAsync("/api/usuarios",
            new CrearUsuarioRequest("Laura M.", username, "clave1234", Rol.Recepcion), Json);
        alta.EnsureSuccessStatusCode();
        return await ClienteAsync(username, "clave1234");
    }

    private static IngresoCocheraRequest Ingreso(int lugar, string patente, string hab = "214") =>
        new(lugar, patente, TipoVehiculo.Suv, "azul", "Renault Duster", hab, "Suárez, Hernán", null, true);

    private static async Task<CocheraDto> LeerAsync(HttpResponseMessage r)
    {
        r.EnsureSuccessStatusCode();
        return (await r.Content.ReadFromJsonAsync<CocheraDto>(Json))!;
    }

    [Fact]
    public async Task Solo_Recepcion_entra_a_la_cochera()
    {
        var admin = await ClienteAsync("admin", "admin");
        var staff = await ClienteAsync("staff", "staff");
        var recepcion = await RecepcionAsync("recepcion1");

        Assert.Equal(HttpStatusCode.Forbidden, (await admin.GetAsync("/api/cochera")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await staff.GetAsync("/api/cochera")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await staff.PostAsJsonAsync("/api/cochera/ingresos", Ingreso(3, "AB 123 CD"), Json)).StatusCode);

        var cochera = await LeerAsync(await recepcion.GetAsync("/api/cochera"));
        Assert.Equal(CocheraController.Lugares, cochera.Lugares);

        // Recepción tiene además lo mismo que Staff: ve los eventos, pero no los arma.
        Assert.Equal(HttpStatusCode.OK, (await recepcion.GetAsync("/api/eventos")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await recepcion.GetAsync("/api/usuarios")).StatusCode);
    }

    [Fact]
    public async Task Ingreso_salida_mudanza_y_llave()
    {
        var c = await RecepcionAsync("recepcion2");

        var cochera = await LeerAsync(await c.PostAsJsonAsync("/api/cochera/ingresos", Ingreso(7, "ag021sn", "302"), Json));
        var auto = Assert.Single(cochera.Vehiculos, v => v.Lugar == 7);
        Assert.Equal("AG 021 SN", auto.Patente);
        Assert.True(auto.LlaveEnTablero);

        // El lugar ocupado y la patente que ya está adentro: no.
        Assert.Equal(HttpStatusCode.Conflict,
            (await c.PostAsJsonAsync("/api/cochera/ingresos", Ingreso(7, "AE 482 KM"), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await c.PostAsJsonAsync("/api/cochera/ingresos", Ingreso(8, "AG 021 SN"), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await c.PostAsJsonAsync("/api/cochera/ingresos", Ingreso(CocheraController.Lugares + 1, "AE 482 KM"), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await c.PostAsJsonAsync("/api/cochera/ingresos", Ingreso(9, "AE 482 KM", hab: " "), Json)).StatusCode);

        // Se lleva la llave, se corre al 12 y sale.
        cochera = await LeerAsync(await c.PutAsJsonAsync($"/api/cochera/vehiculos/{auto.Id}/llave", new LlaveVehiculoRequest(false), Json));
        Assert.False(Assert.Single(cochera.Vehiculos, v => v.Id == auto.Id).LlaveEnTablero);
        cochera = await LeerAsync(await c.PutAsJsonAsync($"/api/cochera/vehiculos/{auto.Id}/lugar", new MoverVehiculoRequest(12), Json));
        Assert.Equal(12, Assert.Single(cochera.Vehiculos, v => v.Id == auto.Id).Lugar);
        cochera = await LeerAsync(await c.PostAsync($"/api/cochera/vehiculos/{auto.Id}/salida", null));
        Assert.DoesNotContain(cochera.Vehiculos, v => v.Id == auto.Id);
        Assert.Equal(HttpStatusCode.Conflict, (await c.PostAsync($"/api/cochera/vehiculos/{auto.Id}/salida", null)).StatusCode);

        // Movimientos de hoy, del más nuevo al más viejo, con quién lo hizo.
        var movs = cochera.Movimientos.Where(m => m.EstadiaId == auto.Id).Select(m => m.Tipo).ToList();
        Assert.Equal(
            new[] { TipoMovimientoCochera.Salida, TipoMovimientoCochera.Mudanza, TipoMovimientoCochera.LlaveEntregada, TipoMovimientoCochera.Ingreso },
            movs);
        Assert.All(cochera.Movimientos.Where(m => m.EstadiaId == auto.Id), m => Assert.Equal("Laura M.", m.Usuario));

        // El 7 quedó libre: entra otro.
        cochera = await LeerAsync(await c.PostAsJsonAsync("/api/cochera/ingresos", Ingreso(7, "AE 482 KM"), Json));
        Assert.Contains(cochera.Vehiculos, v => v.Lugar == 7 && v.Patente == "AE 482 KM");
    }

    [Theory]
    [InlineData("ae482km", "AE 482 KM")]
    [InlineData(" ab 123  cd ", "AB 123 CD")]
    [InlineData("opk512", "OPK 512")]
    [InlineData("a482klm", "A 482 KLM")]
    [InlineData("123abc", "123 ABC")]
    [InlineData("xyz", "XYZ")]
    public void Normaliza_la_patente(string escrita, string esperada)
    {
        Assert.Equal(esperada, CocheraController.NormalizarPatente(escrita));
    }
}
