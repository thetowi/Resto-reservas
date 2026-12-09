using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261211120000_DietaReservaWeb")]
    public partial class DietaReservaWeb : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Restricciones alimentarias que marca el cliente en /reservar
            // (se copian a la fila de la grilla, ver ReservaOnlineService).
            migrationBuilder.AddColumn<string>(
                name: "Dieta",
                table: "ReservasWeb",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DietaOtra",
                table: "ReservasWeb",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "Dieta", table: "ReservasWeb");
            migrationBuilder.DropColumn(name: "DietaOtra", table: "ReservasWeb");
        }
    }
}
