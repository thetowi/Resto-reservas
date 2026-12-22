"use client";

import { useEffect, useMemo, useState } from "react";
import UbicacionEvento, { type AccionesUbicacion, type MesaU, type ReservaU } from "./UbicacionEvento";
import {
  ApiError,
  agregarMesaUbicacion,
  asignarUbicacion,
  cambiarMesaUbicacion,
  dividirMesaPorTurno,
  getElementosPlano,
  getUbicacion,
  posicionesUbicacion,
  quitarMesaUbicacion,
  renombrarMesaPorTurno,
  restaurarUbicacion,
  revertirNombreMesaPorTurno,
  salonesUbicacion,
  separarMesasUbicacion,
  unirMesaPorTurno,
  unirMesasUbicacion,
} from "@/lib/api";
import { partesFecha } from "@/lib/date";
import type { ElementoPlano, EventoTurno, MesaUbicacion, Salon, Turno, TurnoData, UbicacionEvento as Ubicacion } from "@/lib/types";

// Pestaña «Ubicaciones» de un evento (junto a Reservas y Ventas, ver
// ShiftSection.tsx): trae la ubicación del evento de la API
// (UbicacionesEventoController) y se la pasa al plano (UbicacionEvento.tsx)
// junto con las acciones que la cambian. Cada cambio devuelve la ubicación
// ya actualizada; además se vuelve a pedir cada vez que llega el turno
// actualizado (otro usuario cambió algo, o se eligió mesa en la planilla).

const NOMBRE_TURNO: Record<Turno, string> = { almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };

const idMesa = (id: number) => `m${id}`;
const idReal = (id: string) => Number(id.slice(1));

// Las mesas que todavía no se acomodaron en el Mapa del salón van en una
// grilla, por orden (como en el Mapa).
function aMesasU(mesas: MesaUbicacion[]): MesaU[] {
  const porSalon = new Map<number, MesaUbicacion[]>();
  for (const m of mesas) porSalon.set(m.salonId, [...(porSalon.get(m.salonId) ?? []), m]);
  const salida: MesaU[] = [];
  for (const lista of porSalon.values()) {
    [...lista]
      .sort((a, b) => a.orden - b.orden)
      .forEach((m, i) => {
        const gx = 30 + (i % 8) * 100;
        const gy = 30 + Math.floor(i / 8) * 100;
        salida.push({
          id: idMesa(m.id),
          realId: m.id,
          codigo: m.codigo,
          capacidad: m.capacidad,
          forma: m.forma,
          rotacion: m.rotacion ?? 0,
          x: m.posX ?? gx,
          y: m.posY ?? gy,
          salonId: m.salonId,
          extra: m.agregada,
          base: m.esTemporal && m.mesaPadreId ? idMesa(m.mesaPadreId) : undefined,
          orig: m.esTemporal ? undefined : { x: m.posXOriginal ?? gx, y: m.posYOriginal ?? gy, codigo: m.codigoOriginal ?? m.codigo },
          ocupada: m.ocupada,
          unida: m.unidaCon ?? undefined,
          punteras: m.punteras ?? 0,
        });
      });
  }
  return salida;
}

function aReservasU(u: Ubicacion): ReservaU[] {
  return u.reservas.map((r) => ({
    id: r.id,
    nombre: r.nombre?.trim() || "Sin nombre",
    pax: r.pax,
    infantiles: r.infantiles,
    dieta: r.dieta.map((d) => d.tipo),
    hab: r.habTel ?? undefined,
    mesas: r.mesaIds.map(idMesa),
  }));
}

export default function UbicacionesEvento({
  evento,
  fecha,
  turno,
  salones,
  data,
  admin,
}: {
  evento: EventoTurno;
  fecha: string;
  turno: Turno;
  salones: Salon[];
  // El turno del salón del evento: cada vez que cambia se vuelve a pedir.
  data: TurnoData;
  admin: boolean;
}) {
  const [ubicacion, setUbicacion] = useState<Ubicacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elementos, setElementos] = useState<ElementoPlano[]>([]);

  useEffect(() => {
    let vigente = true;
    getUbicacion(evento.id)
      .then((u) => {
        if (!vigente) return;
        setUbicacion(u);
        setError(null);
      })
      .catch((e) => vigente && setError(e instanceof ApiError ? e.message : "No se pudo cargar la ubicación del evento"));
    return () => {
      vigente = false;
    };
  }, [evento.id, data]);

  useEffect(() => {
    getElementosPlano()
      .then(setElementos)
      .catch(() => {});
  }, []);

  const mesas = useMemo(() => (ubicacion ? aMesasU(ubicacion.mesas) : []), [ubicacion]);
  const reservas = useMemo(() => (ubicacion ? aReservasU(ubicacion) : []), [ubicacion]);

  const id = evento.id;
  const recargar = async () => setUbicacion(await getUbicacion(id));
  const acciones: AccionesUbicacion = {
    asignar: async (cambios) =>
      setUbicacion(await asignarUbicacion(id, cambios.map((c) => ({ reservaId: c.id, mesaIds: c.mesas.map(idReal) })))),
    mover: async (m, x, y) => setUbicacion(await posicionesUbicacion(id, [{ mesaId: m.realId, posX: x, posY: y }])),
    dividir: async (m) => {
      const a = Math.ceil(m.capacidad / 2);
      await dividirMesaPorTurno(fecha, turno, m.realId, a, m.capacidad - a);
      await recargar();
    },
    unir: async (base) => {
      await unirMesaPorTurno(fecha, turno, idReal(base));
      await recargar();
    },
    agregar: async (salonId, forma, capacidad, codigo, x, y, rotacion, punteras) =>
      setUbicacion(await agregarMesaUbicacion(id, { salonId, codigo, capacidad, forma, posX: x, posY: y, rotacion, punteras })),
    renombrar: async (m, codigo) => {
      if (m.extra) {
        setUbicacion(await cambiarMesaUbicacion(id, m.realId, { codigo }));
        return;
      }
      const real = ubicacion?.mesas.find((x) => x.id === m.realId)?.codigoOriginal;
      if (real && codigo === real) await revertirNombreMesaPorTurno(fecha, turno, m.realId);
      else await renombrarMesaPorTurno(fecha, turno, m.realId, codigo);
      await recargar();
    },
    cambiarMesa: async (m, cambios) => setUbicacion(await cambiarMesaUbicacion(id, m.realId, cambios)),
    quitar: async (m) => setUbicacion(await quitarMesaUbicacion(id, m.realId)),
    unirMesas: async (quieta, arrastrada, x, y, rotacion) =>
      setUbicacion(await unirMesasUbicacion(id, { mesaQuietaId: quieta.realId, mesaIds: [arrastrada.realId], posX: x, posY: y, rotacion })),
    separar: async (m) => setUbicacion(await separarMesasUbicacion(id, m.realId)),
    salones: async (ids) => setUbicacion(await salonesUbicacion(id, ids)),
    restaurar: async (salonId) => setUbicacion(await restaurarUbicacion(id, salonId)),
  };

  if (!ubicacion) {
    return (
      <div className={`rounded-lg px-3 py-8 text-center text-sm ${error ? "bg-ocupada-suave text-ocupada" : "text-tinta-suave"}`}>
        {error ?? "Cargando el plano del evento…"}
      </div>
    );
  }

  const p = partesFecha(fecha);
  const nombre = `${evento.nombre} · ${p.diaSemana.toLowerCase()} ${String(p.dia).padStart(2, "0")}/${fecha.slice(5, 7)} · ${NOMBRE_TURNO[turno]}`;
  return (
    <UbicacionEvento
      salones={salones}
      mesas={mesas}
      reservas={reservas}
      enEvento={ubicacion.salones}
      elementos={elementos}
      salonPrincipal={ubicacion.salonPrincipal}
      nombreEvento={nombre}
      acciones={acciones}
      soloLeer={!admin}
    />
  );
}
