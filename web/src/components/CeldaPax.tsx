"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EDADES_BEBE, EDADES_INFANTIL, adultosDe, pasoDesglose, type Desglose } from "@/lib/desglose";

// Pax con desglose (mockup capax-pax-desglose-v3: B1 con − y +): el total
// se sigue escribiendo en la celda y, al lado, en texto corto, cuántos son
// infantiles (azul) y bebés con silla alta (violeta). Tocando la celda se
// abre un cuadrito con los tres contadores. Ver lib/desglose.ts.

export function TextoDesglose({ infantiles, bebes }: { infantiles: number; bebes: number }) {
  if (!infantiles && !bebes) return null;
  return (
    <span className="pax-desg">
      {infantiles > 0 && <b className="pax-inf">{infantiles} inf</b>}
      {bebes > 0 && <b className="pax-beb">{bebes} beb</b>}
    </span>
  );
}

// Los tres contadores (adultos, infantiles, bebés). Los usa el cuadrito de
// la planilla y el detalle del celular.
export function ContadoresPax({
  valor,
  onCambiar,
  disabled = false,
  autoFocus = false,
}: {
  valor: Desglose;
  onCambiar: (d: Desglose) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const filas: { que: "adultos" | "infantiles" | "bebes"; titulo: string; ayuda?: string; n: number; clase: string }[] = [
    { que: "adultos", titulo: "Adultos", n: adultosDe(valor), clase: "" },
    { que: "infantiles", titulo: "Infantiles", ayuda: EDADES_INFANTIL, n: valor.infantiles, clase: "inf" },
    { que: "bebes", titulo: "Bebés", ayuda: EDADES_BEBE, n: valor.bebes, clase: "beb" },
  ];
  return (
    <div className="pax-cont">
      {filas.map((f, i) => (
        <div key={f.que} className={`pax-st ${f.clase}`}>
          <span>
            <b>{f.titulo}</b>
            {f.ayuda && <small>{f.ayuda}</small>}
          </span>
          <span className="pax-ctl">
            <button
              type="button"
              disabled={disabled || f.n <= 0}
              onClick={() => onCambiar(pasoDesglose(valor, f.que, -1))}
              aria-label={`Uno menos: ${f.titulo}`}
            >
              −
            </button>
            <output aria-live="polite">{f.n}</output>
            <button
              type="button"
              disabled={disabled || (valor.pax ?? 0) >= 99}
              onClick={() => onCambiar(pasoDesglose(valor, f.que, 1))}
              aria-label={`Uno más: ${f.titulo}`}
              autoFocus={autoFocus && i === 0}
            >
              +
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

function CuadritoPax({
  ancla,
  valor,
  onCambiar,
  onCerrar,
  celda,
}: {
  ancla: DOMRect;
  valor: Desglose;
  onCambiar: (d: Desglose) => void;
  onCerrar: () => void;
  celda: React.RefObject<HTMLDivElement | null>;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(12, Math.min(ancla.left, window.innerWidth - w - 12));
    const abajo = ancla.bottom + 6;
    const top = abajo + h > window.innerHeight - 8 ? Math.max(8, ancla.top - h - 6) : abajo;
    setPos({ left, top });
  }, [ancla]);

  useEffect(() => {
    const afuera = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!caja.current?.contains(t) && !celda.current?.contains(t)) onCerrar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    // Si la página se mueve, el cuadrito quedaría fuera de lugar: se cierra.
    const mover = () => onCerrar();
    document.addEventListener("pointerdown", afuera);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", mover, true);
    window.addEventListener("resize", mover);
    return () => {
      document.removeEventListener("pointerdown", afuera);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", mover, true);
      window.removeEventListener("resize", mover);
    };
  }, [onCerrar, celda]);

  return createPortal(
    <div
      ref={caja}
      role="dialog"
      aria-label="Pax de la reserva"
      className="pax-pop"
      style={pos ? { left: pos.left, top: pos.top } : { left: ancla.left, top: ancla.bottom + 6, visibility: "hidden" }}
    >
      <ContadoresPax valor={valor} onCambiar={onCambiar} />
      <div className="pax-pop-tot">
        <span>Total</span>
        <b>{valor.pax ?? 0} pax</b>
      </div>
    </div>,
    document.body,
  );
}

export default function CeldaPax({
  valor,
  editable,
  inputProps,
  onEscribir,
  onSalir,
  onDesglose,
}: {
  valor: Desglose;
  // false: solo se ve (venta de un evento, reserva de otro usuario para un Staff).
  editable: boolean;
  // className, placeholder, readOnly, title… de la celda (permisos de la planilla).
  inputProps: React.InputHTMLAttributes<HTMLInputElement>;
  onEscribir: (pax: number | null) => void;
  onSalir: () => void;
  onDesglose: (d: Desglose) => void;
}) {
  const celda = useRef<HTMLDivElement>(null);
  const [ancla, setAncla] = useState<DOMRect | null>(null);
  const abrir = () => editable && setAncla(celda.current?.getBoundingClientRect() ?? null);

  return (
    <div ref={celda} className="pax-celda">
      <input
        type="number"
        min={0}
        {...inputProps}
        value={valor.pax ?? ""}
        onClick={abrir}
        onChange={(e) => onEscribir(e.target.value === "" ? null : Number(e.target.value))}
        onKeyDown={(e) => {
          // Alt+↓ (o F4) abre el cuadrito sin el mouse.
          if ((e.altKey && e.key === "ArrowDown") || e.key === "F4") {
            e.preventDefault();
            abrir();
            return;
          }
          inputProps.onKeyDown?.(e);
        }}
        onFocus={inputProps.onFocus}
        onBlur={onSalir}
        aria-label={inputProps["aria-label"] ?? "Pax"}
      />
      {(valor.infantiles > 0 || valor.bebes > 0) &&
        (editable ? (
          <button type="button" className="pax-desg-btn" onClick={abrir} tabIndex={-1} aria-label="Cambiar infantiles y bebés">
            <TextoDesglose infantiles={valor.infantiles} bebes={valor.bebes} />
          </button>
        ) : (
          <TextoDesglose infantiles={valor.infantiles} bebes={valor.bebes} />
        ))}
      {ancla && <CuadritoPax ancla={ancla} valor={valor} onCambiar={onDesglose} onCerrar={() => setAncla(null)} celda={celda} />}
    </div>
  );
}
