using System;
using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Mesas pegadas para un evento (pestaña «Ubicaciones», ver
    // Models/UnionMesaTurno.cs): la unión y las mesas que la forman. Solo
    // crea tablas nuevas: no toca datos existentes. Sin archivo
    // .Designer.cs: los dos atributos de abajo alcanzan para que EF la
    // encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261222120000_UnionMesasEvento")]
    public partial class UnionMesasEvento : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "UnionesMesaTurno",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Fecha = table.Column<DateOnly>(type: "date", nullable: false),
                    Turno = table.Column<int>(type: "integer", nullable: false),
                    SalonId = table.Column<int>(type: "integer", nullable: false),
                    MesaUnidaId = table.Column<int>(type: "integer", nullable: false),
                    MesaPrincipalId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UnionesMesaTurno", x => x.Id);
                    table.ForeignKey(
                        name: "FK_UnionesMesaTurno_Mesas_MesaPrincipalId",
                        column: x => x.MesaPrincipalId,
                        principalTable: "Mesas",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_UnionesMesaTurno_Mesas_MesaUnidaId",
                        column: x => x.MesaUnidaId,
                        principalTable: "Mesas",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_UnionesMesaTurno_Salones_SalonId",
                        column: x => x.SalonId,
                        principalTable: "Salones",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "PiezasUnionMesa",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    UnionMesaTurnoId = table.Column<int>(type: "integer", nullable: false),
                    MesaId = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PiezasUnionMesa", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PiezasUnionMesa_Mesas_MesaId",
                        column: x => x.MesaId,
                        principalTable: "Mesas",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_PiezasUnionMesa_UnionesMesaTurno_UnionMesaTurnoId",
                        column: x => x.UnionMesaTurnoId,
                        principalTable: "UnionesMesaTurno",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_UnionesMesaTurno_Fecha_Turno_SalonId",
                table: "UnionesMesaTurno",
                columns: new[] { "Fecha", "Turno", "SalonId" });

            migrationBuilder.CreateIndex(
                name: "IX_UnionesMesaTurno_MesaPrincipalId",
                table: "UnionesMesaTurno",
                column: "MesaPrincipalId");

            migrationBuilder.CreateIndex(
                name: "IX_UnionesMesaTurno_MesaUnidaId",
                table: "UnionesMesaTurno",
                column: "MesaUnidaId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_UnionesMesaTurno_SalonId",
                table: "UnionesMesaTurno",
                column: "SalonId");

            migrationBuilder.CreateIndex(
                name: "IX_PiezasUnionMesa_MesaId",
                table: "PiezasUnionMesa",
                column: "MesaId");

            migrationBuilder.CreateIndex(
                name: "IX_PiezasUnionMesa_UnionMesaTurnoId_MesaId",
                table: "PiezasUnionMesa",
                columns: new[] { "UnionMesaTurnoId", "MesaId" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(name: "PiezasUnionMesa");
            migrationBuilder.DropTable(name: "UnionesMesaTurno");
        }
    }
}
