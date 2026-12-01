"use client";

import type { Turno } from "@/lib/types";

interface Props {
  turno: Turno;
  onCambiar: (turno: Turno) => void;
  // Solo se ofrece el botón "Merienda" cuando el salón elegido lo permite
  // (ver Salon.permiteMerienda) — pensado para el lobby bar, no para el
  // salón principal. Default false: si no se pasa, se comporta igual que
  // antes (solo Almuerzo/Cena).
  permiteMerienda?: boolean;
  // Turnos (de ESTE salón) que tienen alguna reserva cargada pero no son el
  // que se está mirando ahora — ver turnosConAviso en app/page.tsx. Hoy en
  // la práctica solo trae "merienda": es la segunda mitad del aviso que
  // arranca en SalonSelector (ver salonesConAviso ahí) para los salones que
  // SÍ ofrecen Merienda — te "trae" hasta el salón correcto con el anillo
  // del selector, y una vez ahí te termina de llevar hasta el turno con
  // el mismo anillo en el botón.
  turnosConAviso?: Set<Turno>;
  // Los turnos que ofrece el salón (ver turnosDelSalon en lib/turno.ts). Si
  // viene, manda sobre permiteMerienda.
  turnos?: Turno[];
  // Versión chica para el mapa del salón (ver PlanoSalon).
  compacto?: boolean;
}

const NOMBRES: Record<Turno, string> = { almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };

// Sol (almuerzo), sol bajando en el horizonte (merienda) y luna (cena).
function IconoTurno({ turno }: { turno: Turno }) {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" className="shrink-0">
      {turno === "almuerzo" ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
      ) : turno === "merienda" ? (
        <>
          <path d="M7 17a5 5 0 0 1 10 0" />
          <path d="M3 17h18M12 6v3M5.6 9.6l1.5 1.5M18.4 9.6l-1.5 1.5M8 21h8" />
        </>
      ) : (
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      )}
    </svg>
  );
}

// Interruptor sol / luna (mockup capax-rediseno-panel, «Píldoras y sol/luna»):
// una pastilla que se desliza al turno elegido. Con merienda tiene tres
// lugares. Mismo anillo rojo de aviso que SalonSelector.
export default function TurnoToggle({ turno, onCambiar, permiteMerienda = false, turnosConAviso, turnos: delSalon, compacto = false }: Props) {
  const turnos: Turno[] = delSalon ?? (permiteMerienda ? ["almuerzo", "merienda", "cena"] : ["almuerzo", "cena"]);
  const indice = Math.max(0, turnos.indexOf(turno));
  return (
    <div className={`turno-toggle relative inline-grid border border-borde bg-fondo p-1 ${compacto ? "rounded-xl" : "rounded-[14px]"}`} style={{ gridTemplateColumns: `repeat(${turnos.length}, minmax(0, 1fr))` }}>
      <i
        aria-hidden="true"
        className="turno-pulgar absolute top-1 bottom-1 left-1 rounded-[10px] bg-marca shadow-[0_2px_8px_-3px_rgba(0,0,0,0.45)]"
        style={{ width: `calc((100% - 8px) / ${turnos.length})`, transform: `translateX(${indice * 100}%)` }}
      />
      {turnos.map((t) => {
        const activo = t === turno;
        const conAviso = !activo && (turnosConAviso?.has(t) ?? false);
        return (
          <button
            key={t}
            type="button"
            onClick={() => onCambiar(t)}
            aria-pressed={activo}
            title={conAviso ? `Hay reservas cargadas en ${NOMBRES[t]}` : undefined}
            className={`relative isolate z-[1] flex items-center justify-center gap-1.5 rounded-[10px] font-bold whitespace-nowrap ${compacto ? "px-4 py-1 text-[13px]" : "px-3.5 py-2 text-sm"} transition-colors duration-300 ${conAviso ? "boton-salon-aviso" : ""} ${
              activo ? "text-marca-tinta" : "text-tinta-suave hover:text-tinta"
            }`}
          >
            <IconoTurno turno={t} />
            {NOMBRES[t]}
          </button>
        );
      })}
    </div>
  );
}
