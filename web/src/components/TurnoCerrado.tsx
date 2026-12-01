"use client";

import { resumenDias } from "@/lib/diasSemana";
import type { Salon, Turno } from "@/lib/types";

// Turno cerrado (ver ShiftSection.tsx), con su animación:
// - cerrado a mano («Cerrar turno»): baja una persiana de tablillas, una por
//   una, y aparece el cartel con el motivo;
// - cerrado porque el salón no abre ese turno ese día (Admin → Salones):
//   un cartel de «Cerrado» colgado que se balancea, con los días que abre.
// Con «reducir movimiento» del sistema, aparecen quietos.

const TABLILLAS = 9;

function IconoCandado() {
  return (
    <svg viewBox="0 0 24 24" width={24} height={24} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path className="tc-arco" d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** Persiana que baja (o sube, con `subiendo`) sobre la planilla. */
export function Persiana({ subiendo = false }: { subiendo?: boolean }) {
  return (
    <div className={`tc-persiana ${subiendo ? "tc-sube" : ""}`} aria-hidden="true">
      {Array.from({ length: TABLILLAS }, (_, n) => (
        <i key={n} style={{ "--n": n } as React.CSSProperties} />
      ))}
    </div>
  );
}

function diasDelTurno(salon: Salon | undefined, turno: Turno): number {
  if (!salon) return 127;
  return (turno === "almuerzo" ? salon.diasAlmuerzo : turno === "merienda" ? salon.diasMerienda : salon.diasCena) ?? 127;
}

export default function TurnoCerrado({
  titulo,
  turno,
  motivo,
  porSalon,
  salon,
  admin,
  enviando,
  onReabrir,
}: {
  titulo: string;
  turno: Turno;
  motivo: string | null;
  porSalon: boolean;
  salon?: Salon;
  admin: boolean;
  enviando: boolean;
  onReabrir: () => void;
}) {
  if (porSalon) {
    const dias = diasDelTurno(salon, turno);
    const abre = dias === 0 ? null : resumenDias(dias);
    return (
      <section className="tc-salon relative grid min-h-[420px] place-items-center overflow-hidden rounded-2xl border border-borde bg-superficie p-8 text-center shadow-sm">
        <div className="tc-colgado">
          <span className="tc-clavo" aria-hidden="true" />
          <span className="tc-hilos" aria-hidden="true" />
          <div className="tc-cartel-colgado">
            <span className="text-[11px] font-bold tracking-[0.2em] text-arena uppercase">{salon?.nombre ?? "Salón"}</span>
            <b className="block text-2xl tracking-wide">Cerrado</b>
            <span className="text-xs text-tinta-suave">{titulo}</span>
          </div>
        </div>
        <div className="tc-texto mt-6 grid max-w-md justify-items-center gap-2">
          <p className="text-sm text-tinta-suave">{motivo ?? "Este salón no abre este turno hoy."}</p>
          {abre && (
            <p className="text-sm">
              {titulo}: <b>{abre}</b>
            </p>
          )}
          {admin && (
            <button
              type="button"
              onClick={onReabrir}
              disabled={enviando}
              className="mt-1 rounded-lg border border-borde px-4 py-2 text-sm font-semibold hover:bg-arena-suave disabled:opacity-50"
            >
              Abrir igual este día
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="tc-manual relative min-h-[420px] overflow-hidden rounded-2xl border border-borde bg-superficie shadow-sm">
      <Persiana />
      <div className="tc-cartel" role="status">
        <span className="tc-candado">
          <IconoCandado />
        </span>
        <b className="text-base">{titulo} — turno cerrado</b>
        <small className="max-w-xs text-sm text-tinta-suave">{motivo ? `Motivo: ${motivo}` : "No se están tomando reservas para este turno."}</small>
        {admin && (
          <button
            type="button"
            onClick={onReabrir}
            disabled={enviando}
            className="mt-1 rounded-lg border border-borde bg-superficie px-4 py-2 text-sm font-semibold hover:bg-arena-suave disabled:opacity-50"
          >
            Reabrir turno
          </button>
        )}
      </div>
    </section>
  );
}
