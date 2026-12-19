using System;
using Barrancas.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Barrancas.Api.Migrations
{
    // Pestaña «Ubicaciones» de los eventos: salones sumados al evento, mesas
    // agregadas para un turno y posiciones de mesas solo para un turno. Solo
    // crea tablas nuevas: no toca datos existentes. Sin archivo
    // .Designer.cs: los dos atributos de abajo alcanzan para que EF la
    // encuentre y la aplique al arrancar.
    [DbContext(typeof(BarrancasDbContext))]
    [Migration("20261219120000_UbicacionesEvento")]
    public partial class UbicacionesEvento : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "SalonesEvento",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    EventoId = table.Column<int>(type: "integer", nullable: false),
                    SalonId = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SalonesEvento", x => x.Id);
                    table.ForeignKey(
                        name: "FK_SalonesEvento_Eventos_EventoId",
                        column: x => x.EventoId,
                        principalTable: "Eventos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_SalonesEvento_Salones_SalonId",
                        column: x => x.SalonId,
                        principalTable: "Salones",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "MesasAgregadasTurno",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Fecha = table.Column<DateOnly>(type: "date", nullable: false),
                    Turno = table.Column<int>(type: "integer", nullable: false),
                    SalonId = table.Column<int>(type: "integer", nullable: false),
                    MesaId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_MesasAgregadasTurno", x => x.Id);
                    table.ForeignKey(
                        name: "FK_MesasAgregadasTurno_Mesas_MesaId",
                        column: x => x.MesaId,
                        principalTable: "Mesas",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_MesasAgregadasTurno_Salones_SalonId",
                        column: x => x.SalonId,
                        principalTable: "Salones",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "PosicionesMesaTurno",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Fecha = table.Column<DateOnly>(type: "date", nullable: false),
                    Turno = table.Column<int>(type: "integer", nullable: false),
                    MesaId = table.Column<int>(type: "integer", nullable: false),
                    PosX = table.Column<double>(type: "double precision", nullable: false),
                    PosY = table.Column<double>(type: "double precision", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PosicionesMesaTurno", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PosicionesMesaTurno_Mesas_MesaId",
                        column: x => x.MesaId,
                        principalTable: "Mesas",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_SalonesEvento_EventoId_SalonId",
                table: "SalonesEvento",
                columns: new[] { "EventoId", "SalonId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_SalonesEvento_SalonId",
                table: "SalonesEvento",
                column: "SalonId");

            migrationBuilder.CreateIndex(
                name: "IX_MesasAgregadasTurno_MesaId",
                table: "MesasAgregadasTurno",
                column: "MesaId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_MesasAgregadasTurno_Fecha_Turno_SalonId",
                table: "MesasAgregadasTurno",
                columns: new[] { "Fecha", "Turno", "SalonId" });

            migrationBuilder.CreateIndex(
                name: "IX_MesasAgregadasTurno_SalonId",
                table: "MesasAgregadasTurno",
                column: "SalonId");

            migrationBuilder.CreateIndex(
                name: "IX_PosicionesMesaTurno_Fecha_Turno_MesaId",
                table: "PosicionesMesaTurno",
                columns: new[] { "Fecha", "Turno", "MesaId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_PosicionesMesaTurno_MesaId",
                table: "PosicionesMesaTurno",
                column: "MesaId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(name: "SalonesEvento");
            migrationBuilder.DropTable(name: "MesasAgregadasTurno");
            migrationBuilder.DropTable(name: "PosicionesMesaTurno");
        }
    }
}
