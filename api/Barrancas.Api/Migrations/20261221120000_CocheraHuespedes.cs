using System;
using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Cochera de huéspedes (rol Recepcion): los vehículos que entran y salen
    // y sus movimientos. Solo crea tablas nuevas: no toca datos existentes.
    // El rol nuevo no necesita migración (Usuarios.Rol es un entero; 2 =
    // Recepcion). Sin archivo .Designer.cs: los dos atributos de abajo
    // alcanzan para que EF la encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261221120000_CocheraHuespedes")]
    public partial class CocheraHuespedes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "EstadiasCochera",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Lugar = table.Column<int>(type: "integer", nullable: false),
                    Patente = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    Tipo = table.Column<int>(type: "integer", nullable: false),
                    Color = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Modelo = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: true),
                    Habitacion = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Huesped = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    CheckOut = table.Column<DateOnly>(type: "date", nullable: true),
                    LlaveEnTablero = table.Column<bool>(type: "boolean", nullable: false),
                    Ingreso = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Egreso = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    IngresoPorId = table.Column<int>(type: "integer", nullable: true),
                    EgresoPorId = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_EstadiasCochera", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "MovimientosCochera",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Fecha = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Tipo = table.Column<int>(type: "integer", nullable: false),
                    EstadiaCocheraId = table.Column<int>(type: "integer", nullable: false),
                    Patente = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    Habitacion = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Lugar = table.Column<int>(type: "integer", nullable: false),
                    LugarAnterior = table.Column<int>(type: "integer", nullable: true),
                    LlaveEnTablero = table.Column<bool>(type: "boolean", nullable: false),
                    UsuarioId = table.Column<int>(type: "integer", nullable: true),
                    UsuarioNombre = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_MovimientosCochera", x => x.Id);
                    table.ForeignKey(
                        name: "FK_MovimientosCochera_EstadiasCochera_EstadiaCocheraId",
                        column: x => x.EstadiaCocheraId,
                        principalTable: "EstadiasCochera",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_EstadiasCochera_Egreso",
                table: "EstadiasCochera",
                column: "Egreso");

            migrationBuilder.CreateIndex(
                name: "IX_EstadiasCochera_Lugar",
                table: "EstadiasCochera",
                column: "Lugar",
                unique: true,
                filter: "\"Egreso\" IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_MovimientosCochera_EstadiaCocheraId",
                table: "MovimientosCochera",
                column: "EstadiaCocheraId");

            migrationBuilder.CreateIndex(
                name: "IX_MovimientosCochera_Fecha",
                table: "MovimientosCochera",
                column: "Fecha");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "MovimientosCochera");

            migrationBuilder.DropTable(
                name: "EstadiasCochera");
        }
    }
}
