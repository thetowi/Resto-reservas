"use client";

import { useState } from "react";

import type { Salon } from "@/lib/types";

interface Props {
  salones: Salon[];
  salonId: number;
  onCambiar: (salonId: number) => void;
  // Ids de salones (siempre DISTINTOS al elegido — ver salonesConReservas en
  // app/page.tsx) que tienen alguna reserva cargada en el turno que se está
  // mirando ahora. Al salón elegido nunca se le marca el aviso (no hace
  // falta avisarse a uno mismo), aunque tenga reservas.
  salonesConAviso?: Set<number>;
  // Reservas de cada salón en el turno que se mira (el número de la píldora).
  conteos?: Record<number, number>;
  // Salones que ese día no abren: no se muestran, pero se pueden abrir igual
  // desde el «+» (para reabrir un día puntual, por ejemplo).
  ocultos?: Salon[];
  // Versión chica para el mapa del salón (ver PlanoSalon).
  compacto?: boolean;
}

// Selector de salón (Restaurant, Lobby bar, etc): control segmentado, igual
// que TurnoToggle (opción A del mockup capax-encabezado-prototipo). A
// propósito SIN flex-wrap: si la lista crece mucho desde /admin/salones, el
// encabezado pasa Salón y Turno a una segunda línea entera.
//
// Un salón con reservas cargadas en otro lado (ver salonesConAviso) lleva
// el anillo rojo que recorre el borde (.boton-salon-aviso en globals.css).
export default function SalonSelector({ salones, salonId, onCambiar, salonesConAviso, conteos, ocultos = [], compacto = false }: Props) {
  const [verOcultos, setVerOcultos] = useState(false);
  if (salones.length === 0) return null;

  return (
    <div className={`relative inline-flex flex-nowrap border border-borde bg-fondo p-1 ${compacto ? "gap-2 rounded-xl" : "gap-1 rounded-[14px]"}`}>
      {salones.map((s) => {
        const activo = s.id === salonId;
        const conAviso = !activo && (salonesConAviso?.has(s.id) ?? false);
        const n = conteos?.[s.id];
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onCambiar(s.id)}
            aria-pressed={activo}
            title={conAviso ? `Hay reservas cargadas en ${s.nombre}` : undefined}
            className={`relative isolate flex items-center gap-2 rounded-[10px] font-semibold whitespace-nowrap ${compacto ? "px-3 py-1 text-[13px]" : "px-3 py-2 text-sm"} transition-colors duration-300 ${conAviso ? "boton-salon-aviso" : ""} ${
              activo ? "bg-marca text-marca-tinta shadow-[0_2px_8px_-3px_rgba(0,0,0,0.4)]" : "text-tinta-suave hover:text-tinta"
            }`}
          >
            {s.color && (
              // El color del salón (Admin → Salones), para reconocerlo de un vistazo.
              <span
                aria-hidden
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: s.color, boxShadow: activo ? "0 0 0 2px var(--color-marca-tinta)" : undefined }}
              />
            )}
            {s.nombre}
            {n !== undefined && (
              <span
                className={`rounded-full px-1.5 text-[11px] font-extrabold tabular-nums ${activo ? "bg-marca-tinta/20 text-marca-tinta" : "bg-arena-suave text-tinta-suave"}`}
                title={`${n} ${n === 1 ? "reserva" : "reservas"} en este turno`}
              >
                {n}
              </span>
            )}
          </button>
        );
      })}
      {ocultos.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setVerOcultos((v) => !v)}
            aria-expanded={verOcultos}
            title={`${ocultos.length === 1 ? "1 salón no abre" : `${ocultos.length} salones no abren`} este día`}
            className="rounded-[10px] px-2.5 text-sm font-bold text-tinta-suave hover:bg-arena-suave hover:text-tinta"
          >
            +{ocultos.length}
          </button>
          {verOcultos && (
            <div className="absolute top-full right-0 z-30 mt-1.5 grid min-w-56 gap-0.5 rounded-xl border border-borde bg-superficie p-1.5 shadow-lg">
              <small className="px-2.5 pt-1 pb-1.5 text-[11px] text-tinta-suave">No abren este día</small>
              {ocultos.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setVerOcultos(false);
                    onCambiar(s.id);
                  }}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-arena-suave"
                >
                  {s.color && <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: s.color }} />}
                  {s.nombre}
                  <span className="ml-auto text-[11px] text-tinta-suave">cerrado</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
