"use client";

import { IconoDieta } from "@/components/IconoDieta";
import { DIETAS, nombreDieta, type Dieta, type TipoDieta } from "@/lib/dieta";

// Restricciones alimentarias en el último paso de /reservar (opción C del
// mockup "Claude outputs/capax-reservar-dieta.html"): primero «¿Alguien de la
// mesa tiene alguna?» No / Sí; con «Sí» se abre la lista (los mismos íconos
// que la planilla) y, por cada una marcada, cuántos: de «No sé» (0) a las
// personas de la reserva. Llegan a la columna «Dieta» de la fila.

/** Lo que se manda: sin «otra» si no escribió cuál, y sin pasar de pax. */
export function dietaParaEnviar(hay: boolean | null, dieta: Dieta[], otra: string, pax: number) {
  if (!hay) return { dieta: null, dietaOtra: null };
  const texto = otra.trim();
  const lista = dieta.filter((d) => d.tipo !== "otra" || texto).map((d) => ({ ...d, cantidad: Math.min(d.cantidad, pax) }));
  if (lista.length === 0) return { dieta: null, dietaOtra: null };
  return { dieta: lista, dietaOtra: lista.some((d) => d.tipo === "otra") ? texto : null };
}

export function PreguntaDieta({
  hay,
  onHay,
  dieta,
  onDieta,
  otra,
  onOtra,
  pax,
}: {
  hay: boolean | null;
  onHay: (hay: boolean) => void;
  dieta: Dieta[];
  onDieta: (dieta: Dieta[]) => void;
  otra: string;
  onOtra: (otra: string) => void;
  pax: number;
}) {
  const marcada = (t: TipoDieta) => dieta.some((d) => d.tipo === t);
  const orden = (lista: Dieta[]) => DIETAS.map((d) => lista.find((x) => x.tipo === d.tipo)).filter((d): d is Dieta => !!d);

  function alternar(t: TipoDieta) {
    onDieta(marcada(t) ? dieta.filter((d) => d.tipo !== t) : orden([...dieta, { tipo: t, cantidad: 1 }]));
  }

  function cambiar(t: TipoDieta, delta: number) {
    onDieta(dieta.map((d) => (d.tipo === t ? { ...d, cantidad: Math.max(0, Math.min(pax, Math.min(d.cantidad, pax) + delta)) } : d)));
  }

  return (
    <div className="rv-dieta" role="group" aria-labelledby="rv-dieta-tit">
      <div className="rv-dieta-cab">
        <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 3v8a2 2 0 0 0 4 0V3M9 13v8M17 21V3c-2 0-3.5 2.5-3.5 6s1.5 5 3.5 5" />
        </svg>
        <div>
          <b id="rv-dieta-tit">Restricciones alimentarias</b>
          <small>¿Alguien de la mesa tiene alguna?</small>
        </div>
      </div>
      <div className="rv-sino">
        <button type="button" aria-pressed={hay === false} onClick={() => onHay(false)}>
          No
        </button>
        <button type="button" aria-pressed={hay === true} onClick={() => onHay(true)}>
          Sí
        </button>
      </div>

      {hay && (
        <>
          <div className="rv-dgrid">
            {DIETAS.map((d) => (
              <button key={d.tipo} type="button" className={`rv-dop dt-${d.tipo}`} aria-pressed={marcada(d.tipo)} onClick={() => alternar(d.tipo)}>
                <span className="rv-dic">
                  <IconoDieta tipo={d.tipo} size={16} />
                </span>
                <span>{d.nombre}</span>
              </button>
            ))}
          </div>

          {marcada("otra") && (
            <div className="rv-campo">
              <label htmlFor="rv-dieta-otra">¿Cuál?</label>
              <input id="rv-dieta-otra" value={otra} onChange={(e) => onOtra(e.target.value)} placeholder="Ej. sin cebolla" maxLength={40} />
            </div>
          )}

          {dieta.length > 0 && (
            <div className="rv-dfilas">
              {dieta.map((d) => {
                const n = Math.min(d.cantidad, pax);
                const nombre = nombreDieta(d.tipo, otra);
                return (
                  <div key={d.tipo} className={`rv-dfila dt-${d.tipo}`}>
                    <span className="rv-dic on">
                      <IconoDieta tipo={d.tipo} size={15} />
                    </span>
                    <span className="rv-dnom">
                      {nombre}
                      <small>¿Cuántos?</small>
                    </span>
                    <div className="rv-dcont">
                      <button type="button" aria-label={`Uno menos: ${nombre}`} disabled={n === 0} onClick={() => cambiar(d.tipo, -1)}>
                        −
                      </button>
                      <output aria-live="polite">{n === 0 ? "No sé" : n}</output>
                      <button type="button" aria-label={`Uno más: ${nombre}`} disabled={n >= pax} onClick={() => cambiar(d.tipo, 1)}>
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Para la confirmación: «Celíaco ×2», «Vegano» (sin número si no sabía cuántos o es 1). */
export function PildorasDieta({ dieta, otra }: { dieta: Dieta[]; otra: string | null }) {
  return (
    <span className="rv-dpills">
      {dieta.map((d) => (
        <span key={d.tipo} className={`rv-dpill dt-${d.tipo}`}>
          <span className="rv-dic on">
            <IconoDieta tipo={d.tipo} size={12} />
          </span>
          {nombreDieta(d.tipo, otra)}
          {d.cantidad > 1 ? ` ×${d.cantidad}` : ""}
        </span>
      ))}
    </span>
  );
}
