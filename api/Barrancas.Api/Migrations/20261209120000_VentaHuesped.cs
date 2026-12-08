using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261209120000_VentaHuesped")]
    public partial class VentaHuesped : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Ventas de evento de huéspedes del hotel (ver Models/VentaEvento.cs):
            // la factura y la tarjeta se entregan al ingresar, y la habitación
            // se carga cuando se sabe.
            migrationBuilder.AddColumn<bool>(
                name: "Huesped",
                table: "VentasEvento",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "Habitacion",
                table: "VentasEvento",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "Huesped", table: "VentasEvento");
            migrationBuilder.DropColumn(name: "Habitacion", table: "VentasEvento");
        }
    }
}
