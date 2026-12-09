using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261210120000_RestriccionesDietarias")]
    public partial class RestriccionesDietarias : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Restricciones dietarias de cada reserva (ver Models/DietaReserva.cs).
            migrationBuilder.AddColumn<string>(
                name: "Dieta",
                table: "Reservas",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DietaOtra",
                table: "Reservas",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "Dieta", table: "Reservas");
            migrationBuilder.DropColumn(name: "DietaOtra", table: "Reservas");
        }
    }
}
