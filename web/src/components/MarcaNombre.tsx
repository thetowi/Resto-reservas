"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Marcas cortas al final de la celda Apellido / Nombre (mockup
// capax-etiquetas-nombre, opción C con cambios del usuario): un circulito
// con una letra — E de evento (rojo si a la venta le falta algo), H de
// huésped — que al pasar el mouse (o tocarlo) despliega el detalle.

export type TonoMarca = "evento" | "falta" | "huesped";

export function MarcaNombre({
  letra,
  tono,
  titulo,
  lineas,
}: {
  letra: string;
  tono: TonoMarca;
  // Primera línea del cartelito, en negrita (ej. «Falta: tarjeta y factura»).
  titulo: string;
  lineas?: string[];
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [ancla, setAncla] = useState<DOMRect | null>(null);
  const abrir = () => setAncla(ref.current?.getBoundingClientRect() ?? null);
  const cerrar = () => setAncla(null);
  return (
    <>
      <span
        ref={ref}
        className={`marca-nom ${tono}`}
        tabIndex={0}
        role="img"
        aria-label={[titulo, ...(lineas ?? [])].join(". ")}
        onMouseEnter={abrir}
        onMouseLeave={cerrar}
        onFocus={abrir}
        onBlur={cerrar}
        onClick={() => (ancla ? cerrar() : abrir())}
      >
        {letra}
      </span>
      {ancla && <CartelMarca ancla={ancla} tono={tono} titulo={titulo} lineas={lineas ?? []} />}
    </>
  );
}

// Lugar vacío del mismo ancho, para que las marcas queden en columna
// aunque una fila tenga una sola.
export const HuecoMarca = () => <span className="marca-nom hueco" aria-hidden="true" />;

function CartelMarca({ ancla, tono, titulo, lineas }: { ancla: DOMRect; tono: TonoMarca; titulo: string; lineas: string[] }) {
  const caja = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(ancla.right - w, window.innerWidth - w - 8));
    const abajo = ancla.bottom + 6;
    const top = abajo + h > window.innerHeight - 8 ? Math.max(8, ancla.top - h - 6) : abajo;
    setPos({ left, top });
  }, [ancla]);

  return createPortal(
    <div
      ref={caja}
      role="tooltip"
      className={`marca-cartel ${tono}`}
      style={pos ? { left: pos.left, top: pos.top } : { left: ancla.left, top: ancla.bottom + 6, visibility: "hidden" }}
    >
      <b>{titulo}</b>
      {lineas.map((l) => (
        <span key={l}>{l}</span>
      ))}
    </div>,
    document.body,
  );
}
