using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261214120000_DesglosePax")]
    public partial class DesglosePax : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // De los Pax, cuántos son infantiles y bebés con silla alta (ver
            // Reserva.Infantiles). Las que ya existen quedan en 0: todos adultos.
            foreach (var tabla in new[] { "Reservas", "ReservasWeb" })
            {
                migrationBuilder.AddColumn<int>(
                    name: "Infantiles",
                    table: tabla,
                    type: "integer",
                    nullable: false,
                    defaultValue: 0);

                migrationBuilder.AddColumn<int>(
                    name: "Bebes",
                    table: tabla,
                    type: "integer",
                    nullable: false,
                    defaultValue: 0);
            }

            // Las filas de las ventas de eventos ya pagadas toman el desglose
            // de su venta: menú infantil → infantiles, menores sin cargo → bebés.
            migrationBuilder.Sql(@"
                UPDATE ""Reservas"" AS r
                SET ""Infantiles"" = v.""Menores"", ""Bebes"" = v.""SinCargo""
                FROM ""VentasEvento"" AS v
                WHERE v.""ReservaId"" = r.""Id"";");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            foreach (var tabla in new[] { "Reservas", "ReservasWeb" })
            {
                migrationBuilder.DropColumn(name: "Infantiles", table: tabla);
                migrationBuilder.DropColumn(name: "Bebes", table: tabla);
            }
        }
    }
}
