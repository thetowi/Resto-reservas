using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261213120000_PermisosStaff")]
    public partial class PermisosStaff : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Quién cargó cada reserva y cada venta (Usuario.Id): un Staff solo
            // cambia las suyas (ver ReservasController / EventosController).
            // Las que ya existen quedan en null: cuentan como de un administrador.
            migrationBuilder.AddColumn<int>(
                name: "CargadaPorId",
                table: "Reservas",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "CreadaPorId",
                table: "VentasEvento",
                type: "integer",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "CargadaPorId", table: "Reservas");
            migrationBuilder.DropColumn(name: "CreadaPorId", table: "VentasEvento");
        }
    }
}
