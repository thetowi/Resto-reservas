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
    [Migration("20261208120000_PagosYGruposDeVenta")]
    public partial class PagosYGruposDeVenta : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Pagos de cada venta de evento, uno por uno con su medio (ver
            // Models/PagoVenta.cs), y el grupo de cada responsable de venta
            // (Recepción o Salón, ver Models/Vendedor.cs).
            migrationBuilder.CreateTable(
                name: "PagosVenta",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    VentaEventoId = table.Column<int>(type: "integer", nullable: false),
                    Monto = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    MetodoPago = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    Fecha = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreadoPor = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PagosVenta", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PagosVenta_VentasEvento_VentaEventoId",
                        column: x => x.VentaEventoId,
                        principalTable: "VentasEvento",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PagosVenta_VentaEventoId",
                table: "PagosVenta",
                column: "VentaEventoId");

            // Lo que ya estaba pagado pasa a ser un pago, con el medio que
            // tenía la venta (todas las ventas de hoy tienen uno solo).
            migrationBuilder.Sql("""
                INSERT INTO "PagosVenta" ("VentaEventoId", "Monto", "MetodoPago", "Fecha", "CreadoPor")
                SELECT "Id", "Pagado", LEFT(COALESCE(NULLIF(TRIM("MetodoPago"), ''), 'Sin especificar'), 40), "UpdatedAt", "CreadaPor"
                FROM "VentasEvento"
                WHERE "Pagado" > 0;
                """);

            migrationBuilder.AddColumn<string>(
                name: "Grupo",
                table: "Vendedores",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "salon");

            // El responsable que hoy se llama «Recepción» pasa al grupo
            // Recepción (después se le cambia el nombre por el de la persona).
            migrationBuilder.Sql("""
                UPDATE "Vendedores" SET "Grupo" = 'recepcion' WHERE lower("Nombre") LIKE 'recepci%';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(name: "PagosVenta");
            migrationBuilder.DropColumn(name: "Grupo", table: "Vendedores");
        }
    }
}
