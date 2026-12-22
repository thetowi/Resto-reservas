using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Punteras puestas a mano en una mesa (ver Models/Mesa.cs): una columna
    // nueva en Mesas, en 0 para todas las que ya existen. Sin archivo
    // .Designer.cs: los dos atributos de abajo alcanzan para que EF la
    // encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261222130000_PunterasFijas")]
    public partial class PunterasFijas : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "Punteras",
                table: "Mesas",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "Punteras", table: "Mesas");
        }
    }
}
