"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Celda de texto que se agranda al escribir (mockup capax-texto-largo,
// opción A): en reposo es el input de siempre; si mientras se edita el texto
// ya no entra en la celda, se abre encima una caja más ancha y de varias
// líneas con todo el texto. Si el texto entra, no cambia nada. Enter, Tab,
// Esc o un clic afuera la cierran y guardan (el onBlur de siempre). En una
// celda de solo lectura con texto largo, la caja se abre al tocarla para
// poder leerlo entero, sin editar.

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  value: string;
  // Enter o Tab desde la caja grande: a qué campo seguir (1) o volver (-1).
  alSalir?: (input: HTMLInputElement, hacia: 1 | -1) => void;
};

const ANCHO_MINIMO = 320;

export default function InputAmpliable({ alSalir, onBlur, onFocus, onChange, readOnly, value, ...resto }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [caja, setCaja] = useState<{ rect: DOMRect; el: HTMLInputElement; cursor: number | null } | null>(null);
  // Mientras el foco pasa del input a la caja, el input no «sale» (no guarda).
  const pasando = useRef(false);
  // Después de Esc, la celda vuelve a su tamaño hasta que se escriba de nuevo.
  const quieta = useRef(false);

  function revisar() {
    const el = input.current;
    if (!el || quieta.current || document.activeElement !== el) return;
    if (el.scrollWidth <= el.clientWidth + 1) return;
    pasando.current = true;
    setCaja({ rect: el.getBoundingClientRect(), el, cursor: el.selectionStart });
  }

  return (
    <>
      <input
        ref={input}
        {...resto}
        readOnly={readOnly}
        value={value}
        onFocus={(e) => {
          onFocus?.(e);
          requestAnimationFrame(revisar);
        }}
        onChange={(e) => {
          quieta.current = false;
          onChange?.(e);
          requestAnimationFrame(revisar);
        }}
        onBlur={(e) => {
          if (pasando.current) return;
          quieta.current = false;
          onBlur?.(e);
        }}
      />
      {caja && (
        <CajaGrande
          input={caja.el}
          ancla={caja.rect}
          valor={value}
          cursor={caja.cursor}
          soloLeer={!!readOnly}
          etiqueta={resto["aria-label"] ?? (typeof resto.placeholder === "string" ? resto.placeholder : "Texto")}
          onMontada={() => (pasando.current = false)}
          onCambiar={(v) => onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as React.ChangeEvent<HTMLInputElement>)}
          onCerrar={(como) => {
            setCaja(null);
            const el = input.current;
            if (!el) return;
            if (como === "esc") {
              // Vuelve a la celda (sin agrandarse) y guarda al salir de ella.
              quieta.current = true;
              el.focus();
              return;
            }
            onBlur?.({ target: el, currentTarget: el } as unknown as React.FocusEvent<HTMLInputElement>);
            if (como === "siguiente") alSalir?.(el, 1);
            if (como === "anterior") alSalir?.(el, -1);
          }}
        />
      )}
    </>
  );
}

function CajaGrande({
  input,
  ancla,
  valor,
  cursor,
  soloLeer,
  etiqueta,
  onMontada,
  onCambiar,
  onCerrar,
}: {
  input: HTMLInputElement;
  ancla: DOMRect;
  valor: string;
  cursor: number | null;
  // Celda de solo lectura (venta de evento, reserva de otro usuario): se
  // abre igual para leer el texto entero, pero no se edita.
  soloLeer: boolean;
  etiqueta: string;
  onMontada: () => void;
  onCambiar: (v: string) => void;
  onCerrar: (como: "afuera" | "esc" | "siguiente" | "anterior") => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [pos, setPos] = useState(() => lugar(ancla));
  const cerrando = useRef(false);

  // Altura según el texto.
  useLayoutEffect(() => {
    const t = area.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  }, [valor]);

  // Pasa el foco a la caja (antes de pintar, para no perder teclas) con el
  // cursor donde estaba en la celda en ese momento.
  useLayoutEffect(() => {
    const t = area.current;
    if (!t) return;
    const c = input.selectionStart ?? cursor ?? t.value.length;
    t.focus();
    t.setSelectionRange(c, c);
    onMontada();
    // Si la planilla se mueve, la caja sigue a su celda.
    const seguir = () => setPos(lugar(input.getBoundingClientRect()));
    window.addEventListener("scroll", seguir, true);
    window.addEventListener("resize", seguir);
    return () => {
      window.removeEventListener("scroll", seguir, true);
      window.removeEventListener("resize", seguir);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function cerrar(como: "afuera" | "esc" | "siguiente" | "anterior") {
    if (cerrando.current) return;
    cerrando.current = true;
    onCerrar(como);
  }

  return createPortal(
    <div className="txt-amplia" style={{ left: pos.left, top: pos.top, width: pos.width }}>
      <textarea
        ref={area}
        value={valor}
        aria-label={etiqueta}
        readOnly={soloLeer}
        rows={1}
        // Es una celda de una línea: los saltos de línea pegados pasan a espacios.
        onChange={(e) => onCambiar(e.target.value.replace(/\s*\n\s*/g, " "))}
        onBlur={() => cerrar("afuera")}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            cerrar("siguiente");
          } else if (e.key === "Tab") {
            e.preventDefault();
            cerrar(e.shiftKey ? "anterior" : "siguiente");
          } else if (e.key === "Escape") {
            e.preventDefault();
            cerrar("esc");
          }
        }}
      />
      <small>{soloLeer ? "Solo lectura · clic afuera para cerrar" : "Enter o clic afuera para terminar"}</small>
    </div>,
    document.body,
  );
}

function lugar(r: DOMRect) {
  const width = Math.min(Math.max(r.width + 4, ANCHO_MINIMO), window.innerWidth - 16);
  const left = Math.max(8, Math.min(r.left - 2, window.innerWidth - width - 8));
  return { left, top: r.top - 4, width };
}
