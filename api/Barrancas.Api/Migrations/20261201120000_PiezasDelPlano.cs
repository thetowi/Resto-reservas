using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Sin archivo .Designer.cs: los dos atributos de abajo alcanzan para que
    // EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261201120000_PiezasDelPlano")]
    public partial class PiezasDelPlano : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Piezas del plano (ver Models/ElementoPlano.cs): tipo, variante
            // y para qué lado abre. Los carteles que ya existen quedan con
            // Tipo null y el plano deduce el tipo por la etiqueta.
            migrationBuilder.AddColumn<string>(
                name: "Tipo",
                table: "ElementosPlano",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Variante",
                table: "ElementosPlano",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Rotacion",
                table: "ElementosPlano",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "Tipo", table: "ElementosPlano");
            migrationBuilder.DropColumn(name: "Variante", table: "ElementosPlano");
            migrationBuilder.DropColumn(name: "Rotacion", table: "ElementosPlano");
        }
    }
}
