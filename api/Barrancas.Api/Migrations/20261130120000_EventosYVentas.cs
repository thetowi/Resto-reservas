using System;
using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261130120000_EventosYVentas")]
    public partial class EventosYVentas : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Eventos con menú especial (ver Models/Evento.cs), sus ventas
            // (Models/VentaEvento.cs) y los responsables de venta
            // (Models/Vendedor.cs). Arranca vacío: nada cambia hasta que el
            // Admin cree un evento.
            migrationBuilder.CreateTable(
                name: "Vendedores",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Nombre = table.Column<string>(type: "text", nullable: false),
                    Color = table.Column<string>(type: "text", nullable: false),
                    Activo = table.Column<bool>(type: "boolean", nullable: false),
                    Orden = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Vendedores", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Vendedores_Nombre",
                table: "Vendedores",
                column: "Nombre",
                unique: true);

            migrationBuilder.CreateTable(
                name: "Eventos",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Nombre = table.Column<string>(type: "text", nullable: false),
                    Fecha = table.Column<DateOnly>(type: "date", nullable: false),
                    Turno = table.Column<int>(type: "integer", nullable: false),
                    SalonId = table.Column<int>(type: "integer", nullable: false),
                    HoraInicio = table.Column<string>(type: "text", nullable: false),
                    Cupo = table.Column<int>(type: "integer", nullable: true),
                    PrecioAdulto = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    PrecioMenor = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    EdadMenuInfantil = table.Column<int>(type: "integer", nullable: false),
                    EdadSinCargo = table.Column<int>(type: "integer", nullable: false),
                    MetodosPago = table.Column<string>(type: "text", nullable: false),
                    MensajeCliente = table.Column<string>(type: "text", nullable: true),
                    CreadoEn = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreadoPor = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Eventos", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Eventos_Salones_SalonId",
                        column: x => x.SalonId,
                        principalTable: "Salones",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Eventos_Fecha_Turno_SalonId",
                table: "Eventos",
                columns: new[] { "Fecha", "Turno", "SalonId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Eventos_SalonId",
                table: "Eventos",
                column: "SalonId");

            migrationBuilder.CreateTable(
                name: "VentasEvento",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    EventoId = table.Column<int>(type: "integer", nullable: false),
                    Nombre = table.Column<string>(type: "text", nullable: false),
                    Telefono = table.Column<string>(type: "text", nullable: true),
                    Adultos = table.Column<int>(type: "integer", nullable: false),
                    Menores = table.Column<int>(type: "integer", nullable: false),
                    SinCargo = table.Column<int>(type: "integer", nullable: false),
                    MetodoPago = table.Column<string>(type: "text", nullable: true),
                    Pagado = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    FacturaEnviada = table.Column<bool>(type: "boolean", nullable: false),
                    TarjetaEntregada = table.Column<bool>(type: "boolean", nullable: false),
                    VendedorId = table.Column<int>(type: "integer", nullable: true),
                    Comentarios = table.Column<string>(type: "text", nullable: true),
                    ReservaId = table.Column<int>(type: "integer", nullable: true),
                    CreadaEn = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreadaPor = table.Column<string>(type: "text", nullable: true),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VentasEvento", x => x.Id);
                    table.ForeignKey(
                        name: "FK_VentasEvento_Eventos_EventoId",
                        column: x => x.EventoId,
                        principalTable: "Eventos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_VentasEvento_Vendedores_VendedorId",
                        column: x => x.VendedorId,
                        principalTable: "Vendedores",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateIndex(
                name: "IX_VentasEvento_EventoId",
                table: "VentasEvento",
                column: "EventoId");

            migrationBuilder.CreateIndex(
                name: "IX_VentasEvento_ReservaId",
                table: "VentasEvento",
                column: "ReservaId");

            migrationBuilder.CreateIndex(
                name: "IX_VentasEvento_VendedorId",
                table: "VentasEvento",
                column: "VendedorId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(name: "VentasEvento");
            migrationBuilder.DropTable(name: "Eventos");
            migrationBuilder.DropTable(name: "Vendedores");
        }
    }
}
