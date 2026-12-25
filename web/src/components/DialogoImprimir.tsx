"use client";

import { useEffect, useRef, useState } from "react";
import type { Turno } from "@/lib/types";

// «Imprimir el día» (barra lateral): elegir entre el resumen del día (la
// impresión de siempre, todos los turnos) y el croquis de ubicación de un
// turno (components/ReporteCroquis.tsx). En un turno con evento, el croquis
// es el de Ubicaciones (ImpresionCroquisEvento): ahí se arma todo. Recuerda
// la última elección en este navegador.

export type TipoImpresion = "dia" | "croquis";

const CLAVE = "capax-impresion";
const NOMBRE_TURNO: Record<Turno, string> = { almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };

function leerUltima(): TipoImpresion {
  try {
    return localStorage.getItem(CLAVE) === "croquis" ? "croquis" : "dia";
  } catch {
    return "dia";
  }
}

export default function DialogoImprimir({
  turnoActual,
  conMerienda,
  eventos = {},
  onImprimir,
  onCerrar,
}: {
  turnoActual: Turno;
  conMerienda: boolean;
  // Nombre del evento de cada turno que tiene uno.
  eventos?: Partial<Record<Turno, string>>;
  onImprimir: (tipo: TipoImpresion, turno: Turno) => void;
  onCerrar: () => void;
}) {
  const [tipo, setTipo] = useState<TipoImpresion>(leerUltima);
  const [turno, setTurno] = useState<Turno>(turnoActual === "merienda" && !conMerienda ? "cena" : turnoActual);
  const boton = useRef<HTMLButtonElement>(null);
  const turnos: Turno[] = conMerienda ? ["almuerzo", "merienda", "cena"] : ["almuerzo", "cena"];

  useEffect(() => {
    boton.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onCerrar]);

  function imprimir() {
    try {
      localStorage.setItem(CLAVE, tipo);
    } catch {
      /* sin almacenamiento: no pasa nada */
    }
    onImprimir(tipo, turno);
  }

  const opcion = (t: TipoImpresion, titulo: string, detalle: string, icono: React.ReactNode) => (
    <button
      type="button"
      aria-pressed={tipo === t}
      onClick={() => setTipo(t)}
      className={`grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
        tipo === t ? "border-arena bg-arena-suave ring-1 ring-arena" : "border-borde hover:bg-arena-suave"
      }`}
    >
      <span className={`grid h-10 w-10 place-items-center rounded-xl ${tipo === t ? "bg-marca text-marca-tinta" : "bg-fondo text-tinta-suave"}`}>{icono}</span>
      <span>
        <b className="block text-[15px]">{titulo}</b>
        <span className="block text-[13px] leading-snug text-tinta-suave">{detalle}</span>
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/55 p-4 print:hidden" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div role="dialog" aria-modal="true" aria-labelledby="imp-t" className="grid w-full max-w-[460px] gap-4 rounded-[20px] border border-borde bg-superficie p-5 text-tinta shadow-2xl">
        <div>
          <h2 id="imp-t" className="m-0 text-lg font-bold">
            ¿Qué querés imprimir?
          </h2>
          <p className="m-0 mt-0.5 text-[13px] text-tinta-suave">Del salón y el día que estás viendo.</p>
        </div>

        <div className="grid gap-2" role="group" aria-label="Tipo de impresión">
          {opcion(
            "dia",
            "Resumen del día",
            "Todos los turnos: horarios, mesas, asistencia, dieta y lista de espera. Hoja vertical.",
            <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 3h7l4 4v14H7z" />
              <path d="M14 3v4h4M10 12h5M10 16h5" />
            </svg>,
          )}
          {opcion(
            "croquis",
            "Croquis de ubicación",
            "Un turno: plano chico de las mesas y la lista por mesa con pax, nombre, dieta y comentarios. Hoja horizontal, para la carpeta del servicio.",
            <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="7" height="6" rx="1.5" />
              <rect x="3" y="14" width="7" height="6" rx="1.5" />
              <path d="M14 6h7M14 10h5M14 15h7M14 19h5" />
            </svg>,
          )}
        </div>

        {tipo === "croquis" && (
          <div className="grid gap-1.5">
            <span className="text-[11px] font-bold tracking-[0.1em] text-tinta-suave uppercase">Turno</span>
            <div className="grid gap-1 rounded-xl bg-fondo p-1" style={{ gridTemplateColumns: `repeat(${turnos.length}, minmax(0, 1fr))` }} role="group" aria-label="Turno">
              {turnos.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={turno === t}
                  onClick={() => setTurno(t)}
                  className={`h-9 rounded-lg text-[13.5px] font-semibold ${turno === t ? "bg-superficie text-tinta shadow-sm" : "text-tinta-suave hover:text-tinta"}`}
                >
                  {NOMBRE_TURNO[t]}
                </button>
              ))}
            </div>
            {eventos[turno] && (
              <p className="m-0 text-[12.5px] leading-snug text-tinta-suave">
                Turno con evento ({eventos[turno]}): sale el croquis de Ubicaciones, una hoja por salón.
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCerrar} className="h-10 rounded-[11px] border border-borde px-3.5 text-[13.5px] font-bold hover:bg-arena-suave">
            Cancelar
          </button>
          <button ref={boton} type="button" onClick={imprimir} className="h-10 rounded-[11px] bg-marca px-4 text-[13.5px] font-bold text-marca-tinta hover:brightness-110">
            Imprimir
          </button>
        </div>
      </div>
    </div>
  );
}
