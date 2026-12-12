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
/// Eventos con menú especial (/api/eventos): la planilla se arma sola con
/// las ventas pagadas, a la hora de inicio; el link no toma ese turno.
/// </summary>
public class EventosTests : IClassFixture<BarrancasWebApplicationFactory>
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private readonly BarrancasWebApplicationFactory _factory;

    public EventosTests(BarrancasWebApplicationFactory factory)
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

    private static DateOnly EnDias(int dias) => ReservaOnlineService.HoyLocal().AddDays(dias);

    private static async Task<int> RestaurantAsync(HttpClient admin)
    {
        var meta = await admin.GetFromJsonAsync<MetaDto>("/api/meta", Json);
        return meta!.Salones.Single(s => s.Nombre == "Restaurant").Id;
    }

    private static GuardarEventoRequest Evento(DateOnly fecha, int salonId, int? cupo = null, string hora = "21:30") =>
        new("Cena de Nochebuena", fecha, Turno.Cena, salonId, hora, cupo, 85000, 42000, 10, 3,
            ["Efectivo", "Transferencia"], null);

    private static async Task<EventoDto> CrearEventoAsync(HttpClient admin, GuardarEventoRequest req)
    {
        var res = await admin.PostAsJsonAsync("/api/eventos", req, Json);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<EventoDto>(Json))!;
    }

    private static async Task<TurnoDataDto> CenaAsync(HttpClient client, DateOnly fecha, int salonId)
    {
        var dia = await client.GetFromJsonAsync<DiaDto>($"/api/dias/{fecha:yyyy-MM-dd}?salonId={salonId}", Json);
        return dia!.Cena;
    }

    private static async Task<VentasEventoDto> VenderAsync(HttpClient client, int eventoId, GuardarVentaRequest req)
    {
        var res = await client.PostAsJsonAsync($"/api/eventos/{eventoId}/ventas", req, Json);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<VentasEventoDto>(Json))!;
    }

    private static GuardarVentaRequest Venta(string nombre, int adultos, int menores = 0, int sinCargo = 0, decimal? pagado = null, string? metodo = null) =>
        new(nombre, "11 5555-1234", adultos, menores, sinCargo, metodo, pagado, null, null, null, null);

    [Fact]
    public async Task La_planilla_del_evento_se_arma_con_las_ventas_pagadas()
    {
        var admin = await ClienteAsync();
        var salonId = await RestaurantAsync(admin);
        var fecha = EnDias(20);
        var ev = await CrearEventoAsync(admin, Evento(fecha, salonId));

        // Sin ventas: ni una fila vacía, y el turno sabe que es un evento.
        var cena = await CenaAsync(admin, fecha, salonId);
        Assert.Empty(cena.Reservas);
        Assert.Equal("21:30", cena.Evento!.HoraInicio);

        // Una venta sin pagar todavía no entra a la planilla.
        var staff = await ClienteAsync("staff");
        var ventas = await VenderAsync(staff, ev.Id, Venta("García, Mariana", 2, 1, 1));
        var venta = Assert.Single(ventas.Ventas);
        Assert.Equal(85000 * 2 + 42000, venta.Total);
        Assert.Null(venta.ReservaId);
        Assert.Empty((await CenaAsync(admin, fecha, salonId)).Reservas);

        // Con una seña entra, a la hora del evento, con lo que le falta.
        var res = await staff.PatchAsJsonAsync($"/api/eventos/ventas/{venta.Id}",
            new GuardarVentaRequest(null, null, null, null, null, "Transferencia", 50000, null, null, null, null), Json);
        res.EnsureSuccessStatusCode();
        cena = await CenaAsync(admin, fecha, salonId);
        var fila = Assert.Single(cena.Reservas);
        Assert.Equal("21:30", fila.Hora);
        Assert.Equal(4, fila.Pax);
        Assert.Equal("García, Mariana", fila.Nombre);
        Assert.Equal(OrigenReserva.Evento, fila.Origen);
        Assert.Equal(1, fila.Venta!.Menores);
        Assert.Equal(1, fila.Venta.SinCargo);
        Assert.Equal(212000 - 50000, fila.Venta.Saldo);
        Assert.Contains("1 menú infantil", fila.Comentarios);

        // Desde la planilla no se borra: se borra desde Ventas.
        var vaciar = await admin.PostAsync($"/api/reservas/{fila.Id}/vaciar", null);
        Assert.Equal(HttpStatusCode.Conflict, vaciar.StatusCode);

        // Cambiar la hora del evento mueve las filas.
        var cambio = await admin.PutAsJsonAsync($"/api/eventos/{ev.Id}", Evento(fecha, salonId, hora: "22:00"), Json);
        cambio.EnsureSuccessStatusCode();
        Assert.Equal("22:00", Assert.Single((await CenaAsync(admin, fecha, salonId)).Reservas).Hora);

        // Sin pago, vuelve a salir.
        res = await staff.PatchAsJsonAsync($"/api/eventos/ventas/{venta.Id}",
            new GuardarVentaRequest(null, null, null, null, null, null, 0, null, null, null, null), Json);
        res.EnsureSuccessStatusCode();
        Assert.Empty((await CenaAsync(admin, fecha, salonId)).Reservas);
    }

    [Fact]
    public async Task No_se_puede_vender_mas_que_el_cupo_ni_pagar_de_mas()
    {
        var admin = await ClienteAsync();
        var salonId = await RestaurantAsync(admin);
        var ev = await CrearEventoAsync(admin, Evento(EnDias(21), salonId, cupo: 6));

        await VenderAsync(admin, ev.Id, Venta("Pérez", 4));
        var excede = await admin.PostAsJsonAsync($"/api/eventos/{ev.Id}/ventas", Venta("Sosa", 2, sinCargo: 1), Json);
        Assert.Equal(HttpStatusCode.Conflict, excede.StatusCode);

        var deMas = await admin.PostAsJsonAsync($"/api/eventos/{ev.Id}/ventas", Venta("Díaz", 1, pagado: 999999, metodo: "Efectivo"), Json);
        Assert.Equal(HttpStatusCode.BadRequest, deMas.StatusCode);

        var sinMetodo = await admin.PostAsJsonAsync($"/api/eventos/{ev.Id}/ventas", Venta("Díaz", 1, pagado: 1000), Json);
        Assert.Equal(HttpStatusCode.BadRequest, sinMetodo.StatusCode);
    }

    [Fact]
    public async Task El_link_no_toma_el_turno_del_evento()
    {
        var admin = await ClienteAsync();
        var salonId = await RestaurantAsync(admin);
        var fecha = EnDias(22);
        await CrearEventoAsync(admin, Evento(fecha, salonId));
        var publico = _factory.CreateClient();

        var disp = await publico.GetFromJsonAsync<PublicoDisponibilidadDto>($"/api/publico/disponibilidad?fecha={fecha:yyyy-MM-dd}&pax=2");
        var cena = disp!.Salones.Single(s => s.SalonId == salonId).Turnos.Single(t => t.Turno == "cena");
        Assert.True(cena.PorWhatsApp);
        Assert.Equal("Cena de Nochebuena", disp.Motivo);

        var res = await publico.PostAsJsonAsync("/api/publico/reservas",
            new PublicoReservaRequest(fecha, salonId, "cena", "21:00", 2, "Laura Gómez", "11 5555-7777", null, null, null, true, null));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Un_evento_con_ventas_no_se_borra_ni_se_muda()
    {
        var admin = await ClienteAsync();
        var salonId = await RestaurantAsync(admin);
        var fecha = EnDias(23);
        var ev = await CrearEventoAsync(admin, Evento(fecha, salonId));
        var ventas = await VenderAsync(admin, ev.Id, Venta("Romero", 2, pagado: 170000, metodo: "Efectivo"));

        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/eventos/{ev.Id}")).StatusCode);
        var mudar = await admin.PutAsJsonAsync($"/api/eventos/{ev.Id}", Evento(fecha.AddDays(1), salonId), Json);
        Assert.Equal(HttpStatusCode.Conflict, mudar.StatusCode);

        (await admin.DeleteAsync($"/api/eventos/ventas/{ventas.Ventas.Single().Id}")).EnsureSuccessStatusCode();
        Assert.Empty((await CenaAsync(admin, fecha, salonId)).Reservas);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/eventos/{ev.Id}")).StatusCode);

        // Sin el evento, la planilla vuelve a ser la de siempre.
        var cena = await CenaAsync(admin, fecha, salonId);
        Assert.Null(cena.Evento);
        Assert.NotEmpty(cena.Reservas);
    }

    [Fact]
    public async Task Los_responsables_son_una_lista_global()
    {
        var admin = await ClienteAsync();
        var res = await admin.PostAsJsonAsync("/api/vendedores", new CrearVendedorRequest("Lucía", null));
        res.EnsureSuccessStatusCode();
        var lucia = (await res.Content.ReadFromJsonAsync<List<VendedorDto>>(Json))!.Single(v => v.Nombre == "Lucía");

        var repetido = await admin.PostAsJsonAsync("/api/vendedores", new CrearVendedorRequest("lucía", null));
        Assert.Equal(HttpStatusCode.BadRequest, repetido.StatusCode);

        // El staff no la arma, pero la ve para elegir en cada venta.
        var staff = await ClienteAsync("staff");
        Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsJsonAsync("/api/vendedores", new CrearVendedorRequest("Martín", null))).StatusCode);
        Assert.Contains(await staff.GetFromJsonAsync<List<VendedorDto>>("/api/vendedores", Json) ?? [], v => v.Id == lucia.Id);

        // Con ventas no se borra: se desactiva.
        var salonId = await RestaurantAsync(admin);
        var ev = await CrearEventoAsync(admin, Evento(EnDias(24), salonId));
        await VenderAsync(staff, ev.Id, new GuardarVentaRequest("Acosta", null, 2, 0, 0, null, null, null, null, lucia.Id, null));
        Assert.Equal(HttpStatusCode.Conflict, (await admin.DeleteAsync($"/api/vendedores/{lucia.Id}")).StatusCode);
        var baja = await admin.PatchAsJsonAsync($"/api/vendedores/{lucia.Id}", new ActualizarVendedorRequest(null, null, false, null));
        baja.EnsureSuccessStatusCode();
    }

    private static GuardarVentaRequest Cambios(PagoRequest? nuevoPago = null, List<int>? quitar = null, decimal? pagado = null, string? metodo = null) =>
        new(null, null, null, null, null, metodo, pagado, null, null, null, null, nuevoPago, quitar);

    private static async Task<VentaEventoDto> CambiarAsync(HttpClient client, int ventaId, GuardarVentaRequest req)
    {
        var res = await client.PatchAsJsonAsync($"/api/eventos/ventas/{ventaId}", req, Json);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<VentasEventoDto>(Json))!.Ventas.Single(v => v.Id == ventaId);
    }

    [Fact]
    public async Task Cada_pago_queda_guardado_con_su_medio()
    {
        var admin = await ClienteAsync();
        var salonId = await RestaurantAsync(admin);
        var ev = await CrearEventoAsync(admin, Evento(EnDias(27), salonId));

        // Seña por transferencia al vender.
        var venta = Assert.Single((await VenderAsync(admin, ev.Id, Venta("Ibarra, Tomás", 2, pagado: 50000, metodo: "Transferencia"))).Ventas);
        var sena = Assert.Single(venta.Pagos);
        Assert.Equal(50000, sena.Monto);
        Assert.Equal("Transferencia", sena.MetodoPago);

        // El saldo en efectivo es otro pago: los dos quedan, cada uno con su medio.
        venta = await CambiarAsync(admin, venta.Id, Cambios(new PagoRequest(120000, "Efectivo")));
        Assert.Equal(170000, venta.Pagado);
        Assert.Equal(0, venta.Saldo);
        Assert.Equal(new[] { "Transferencia", "Efectivo" }, venta.Pagos.Select(p => p.MetodoPago).ToList());
        Assert.Equal("Efectivo", venta.MetodoPago);

        // No se puede pagar de más ni cargar un pago en cero.
        var deMas = await admin.PatchAsJsonAsync($"/api/eventos/ventas/{venta.Id}", Cambios(new PagoRequest(1000, "Efectivo")), Json);
        Assert.Equal(HttpStatusCode.BadRequest, deMas.StatusCode);
        var cero = await admin.PatchAsJsonAsync($"/api/eventos/ventas/{venta.Id}", Cambios(new PagoRequest(0, "Efectivo")), Json);
        Assert.Equal(HttpStatusCode.BadRequest, cero.StatusCode);

        // Quitar el pago en efectivo vuelve a dejar el saldo.
        venta = await CambiarAsync(admin, venta.Id, Cambios(quitar: [venta.Pagos[1].Id]));
        Assert.Equal(50000, venta.Pagado);
        Assert.Equal("Transferencia", Assert.Single(venta.Pagos).MetodoPago);

        // Desde la tabla: subir lo pagado suma la diferencia con el medio
        // elegido; bajarlo descuenta del último pago.
        venta = await CambiarAsync(admin, venta.Id, Cambios(pagado: 80000, metodo: "Efectivo"));
        Assert.Equal(new[] { 50000m, 30000m }, venta.Pagos.Select(p => p.Monto).ToList());
        venta = await CambiarAsync(admin, venta.Id, Cambios(pagado: 40000));
        Assert.Equal(40000, Assert.Single(venta.Pagos).Monto);

        // Sin pago: no queda ningún pago y sale de la planilla.
        venta = await CambiarAsync(admin, venta.Id, Cambios(pagado: 0, metodo: ""));
        Assert.Empty(venta.Pagos);
        Assert.Null(venta.ReservaId);
    }

    [Fact]
    public async Task Los_responsables_van_en_un_grupo()
    {
        var admin = await ClienteAsync();
        var res = await admin.PostAsJsonAsync("/api/vendedores", new CrearVendedorRequest("Andrés", null, Vendedor.GrupoRecepcion));
        res.EnsureSuccessStatusCode();
        res = await admin.PostAsJsonAsync("/api/vendedores", new CrearVendedorRequest("Diego", null));
        res.EnsureSuccessStatusCode();
        var lista = (await res.Content.ReadFromJsonAsync<List<VendedorDto>>(Json))!;
        Assert.Equal(Vendedor.GrupoRecepcion, lista.Single(v => v.Nombre == "Andrés").Grupo);
        var diego = lista.Single(v => v.Nombre == "Diego");
        Assert.Equal(Vendedor.GrupoSalon, diego.Grupo);

        var invalido = await admin.PostAsJsonAsync("/api/vendedores", new CrearVendedorRequest("Pedro", null, "cocina"));
        Assert.Equal(HttpStatusCode.BadRequest, invalido.StatusCode);

        res = await admin.PatchAsJsonAsync($"/api/vendedores/{diego.Id}", new ActualizarVendedorRequest(null, null, null, null, Vendedor.GrupoRecepcion));
        res.EnsureSuccessStatusCode();
        Assert.Equal(Vendedor.GrupoRecepcion, (await res.Content.ReadFromJsonAsync<List<VendedorDto>>(Json))!.Single(v => v.Id == diego.Id).Grupo);
    }

    [Fact]
    public async Task Un_huesped_recibe_factura_y_tarjeta_al_ingresar()
    {
        var admin = await ClienteAsync();
        var salonId = await RestaurantAsync(admin);
        var fecha = EnDias(28);
        var ev = await CrearEventoAsync(admin, Evento(fecha, salonId));

        var venta = Assert.Single((await VenderAsync(admin, ev.Id, Venta("Benítez, Carolina", 2, pagado: 170000, metodo: "Efectivo") with { Huesped = true })).Ventas);
        Assert.True(venta.Huesped);
        Assert.Null(venta.Habitacion);
        var fila = Assert.Single((await CenaAsync(admin, fecha, salonId)).Reservas);
        Assert.True(fila.Venta!.Huesped);
        Assert.Equal("11 5555-1234", fila.HabTel);

        // La habitación se sabe al ingresar: se carga desde la planilla y
        // queda en la venta (el teléfono no se pierde).
        var res = await admin.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { habTel = "hab 214" }, Json);
        res.EnsureSuccessStatusCode();
        Assert.Equal("Hab. 214", Assert.Single((await CenaAsync(admin, fecha, salonId)).Reservas).HabTel);
        var ventas = await admin.GetFromJsonAsync<VentasEventoDto>($"/api/eventos/{ev.Id}/ventas", Json);
        Assert.Equal("214", ventas!.Ventas.Single().Habitacion);
        Assert.Equal("11 5555-1234", ventas.Ventas.Single().Telefono);
    }
    [Fact]
    public async Task La_dieta_de_la_venta_pasa_a_su_fila_y_vuelve()
    {
        var admin = await ClienteAsync();
        var salonId = await RestaurantAsync(admin);
        var fecha = EnDias(27);
        var ev = await CrearEventoAsync(admin, Evento(fecha, salonId));

        // Más personas con una restricción que comensales: 400.
        var mal = await admin.PostAsJsonAsync($"/api/eventos/{ev.Id}/ventas",
            Venta("Sosa, Dieta", 2, 1) with { Dieta = [new DietaDto("celiaco", 4)] }, Json);
        Assert.Equal(HttpStatusCode.BadRequest, mal.StatusCode);

        // Se guarda aunque no haya pagado («?» = 0; «otra» con su texto).
        var ventas = await VenderAsync(admin, ev.Id,
            Venta("Sosa, Dieta", 2, 1) with { Dieta = [new DietaDto("vegano", 0), new DietaDto("celiaco", 2), new DietaDto("otra", 1)], DietaOtra = " Sin ajo " });
        var venta = Assert.Single(ventas.Ventas, v => v.Nombre == "Sosa, Dieta");
        Assert.Equal(new[] { "celiaco", "vegano", "otra" }, venta.Dieta!.Select(d => d.Tipo).ToArray());
        Assert.Equal("Sin ajo", venta.DietaOtra);

        // Al pagar, la fila la trae.
        (await admin.PatchAsJsonAsync($"/api/eventos/ventas/{venta.Id}",
            new GuardarVentaRequest(null, null, null, null, null, "Efectivo", 10000, null, null, null, null), Json)).EnsureSuccessStatusCode();
        var fila = Assert.Single((await CenaAsync(admin, fecha, salonId)).Reservas, r => r.Nombre == "Sosa, Dieta");
        Assert.Equal(2, fila.Dieta!.Single(d => d.Tipo == "celiaco").Cantidad);
        Assert.Equal("Sin ajo", fila.DietaOtra);

        // Cambiada en la planilla, vuelve a la venta.
        (await admin.PatchAsJsonAsync($"/api/reservas/{fila.Id}", new { dieta = new[] { new DietaDto("lactosa", 1) } }, Json)).EnsureSuccessStatusCode();
        var lista = await admin.GetFromJsonAsync<VentasEventoDto>($"/api/eventos/{ev.Id}/ventas", Json);
        var actual = Assert.Single(lista!.Ventas, v => v.Id == venta.Id);
        Assert.Equal("lactosa", Assert.Single(actual.Dieta!).Tipo);
        Assert.Null(actual.DietaOtra);

        // Editar la venta sin mandar dieta no la toca.
        (await admin.PatchAsJsonAsync($"/api/eventos/ventas/{venta.Id}",
            new GuardarVentaRequest(null, null, null, null, null, null, null, true, null, null, null), Json)).EnsureSuccessStatusCode();
        fila = Assert.Single((await CenaAsync(admin, fecha, salonId)).Reservas, r => r.Nombre == "Sosa, Dieta");
        Assert.Equal("lactosa", Assert.Single(fila.Dieta!).Tipo);
    }
}
