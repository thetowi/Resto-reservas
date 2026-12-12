using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261212120000_DietaVentaEvento")]
    public partial class DietaVentaEvento : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Restricciones dietarias de una venta de evento (se copian a su
            // fila de la planilla, ver EventosService.SincronizarAsync).
            migrationBuilder.AddColumn<string>(
                name: "Dieta",
                table: "VentasEvento",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DietaOtra",
                table: "VentasEvento",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            // Las ventas que ya están en la planilla traen lo que se haya
            // cargado en su fila.
            migrationBuilder.Sql(@"UPDATE ""VentasEvento"" v SET ""Dieta"" = r.""Dieta"", ""DietaOtra"" = r.""DietaOtra""
FROM ""Reservas"" r WHERE v.""ReservaId"" = r.""Id"" AND r.""Dieta"" IS NOT NULL;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "Dieta", table: "VentasEvento");
            migrationBuilder.DropColumn(name: "DietaOtra", table: "VentasEvento");
        }
    }
}
