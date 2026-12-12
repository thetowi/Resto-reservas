"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DIETAS, MAX_POR_DIETA, cantidadTotal, nombreDieta, textoDieta, totalesDieta, type Dieta, type TipoDieta } from "@/lib/dieta";
import { useConfirm } from "./ConfirmProvider";
import { CirculoDieta, IconoDieta } from "./IconoDieta";

// Restricciones dietarias de una reserva (columna «Dieta» de la planilla,
// mockup "Claude outputs/capax-restricciones-dietarias-v2.html"):
// - sin restricciones, «+ Agregar» abre la ventana con toda la lista, donde
//   se marcan y se dice para cuántas personas («?» si todavía no se sabe:
//   cantidad 0); se guardan con «Guardar»;
// - con restricciones, los íconos abren una tarjeta chica con lo que tiene
//   (y cuántos) y «Editar», que vuelve a abrir la ventana.
// Colores por restricción en globals.css («Restricciones dietarias»).

// Íconos y círculos: components/IconoDieta.tsx (los usa también /reservar).
export { IconoDieta, CirculoDieta };

// ---------------------------------------------------------------- celda

/**
 * La celda «Dieta» de una reserva. onGuardar recibe la lista completa (vacía
 * = sin restricciones) y el texto de «otra».
 */
export function CeldaDieta({
  dieta,
  otra,
  nombre,
  pax,
  detalle,
  onGuardar,
  compacta = false,
  editable = true,
}: {
  dieta: Dieta[] | null | undefined;
  otra: string | null | undefined;
  nombre: string | null;
  pax: number | null;
  // Hora, mesa… para el subtítulo de la ventana.
  detalle?: string;
  onGuardar: (dieta: Dieta[], otra: string | null) => void;
  compacta?: boolean;
  // Un Staff en una reserva ajena con dieta cargada: solo la ve (sin «Editar»).
  editable?: boolean;
}) {
  const lista = dieta ?? [];
  const [ver, setVer] = useState<DOMRect | null>(null);
  const [editando, setEditando] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const texto = textoDieta(lista, otra);

  function tocar() {
    if (lista.length === 0) {
      if (editable) setEditando(true);
    }
    else setVer(boton.current?.getBoundingClientRect() ?? null);
  }

  // Hasta 3 íconos; si hay más, 2 y «+N».
  const visibles = lista.length > 3 ? lista.slice(0, 2) : lista;
  return (
    <>
      <button
        ref={boton}
        type="button"
        onClick={tocar}
        disabled={!editable && lista.length === 0}
        className={`dieta-celda ${lista.length === 0 ? "vacia" : ""} ${compacta ? "compacta" : ""} ${!editable && lista.length === 0 ? "bloqueada" : ""}`}
        title={texto || "Agregar restricciones dietarias"}
        aria-label={lista.length === 0 ? `Agregar restricciones dietarias${nombre ? ` de ${nombre}` : ""}` : `Restricciones dietarias: ${texto}`}
      >
        {lista.length === 0 ? (
          <span className="dieta-agregar">
            <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Agregar
          </span>
        ) : (
          <>
            {visibles.map((d) => (
              <CirculoDieta key={d.tipo} tipo={d.tipo} cantidad={d.cantidad} />
            ))}
            {lista.length > visibles.length && <span className="dieta-mas">+{lista.length - visibles.length}</span>}
          </>
        )}
      </button>
      {ver && (
        <VerDieta
          ancla={ver}
          dieta={lista}
          otra={otra}
          onCerrar={() => setVer(null)}
          onEditar={
            editable
              ? () => {
                  setVer(null);
                  setEditando(true);
                }
              : undefined
          }
        />
      )}
      {editando && (
        <ModalDieta
          dieta={lista}
          otra={otra ?? ""}
          nombre={nombre}
          pax={pax}
          detalle={detalle}
          onCerrar={() => setEditando(false)}
          onGuardar={(d, o) => {
            onGuardar(d, o);
            setEditando(false);
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- ver

/** Solo lo cargado, con su cantidad, y «Editar». */
function VerDieta({
  ancla,
  dieta,
  otra,
  onCerrar,
  onEditar,
}: {
  ancla: DOMRect;
  dieta: Dieta[];
  otra: string | null | undefined;
  onCerrar: () => void;
  // Sin onEditar (reserva ajena para un Staff): solo se ve.
  onEditar?: () => void;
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
      if (!caja.current?.contains(e.target as Node)) onCerrar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    // Si la página se mueve, la tarjeta quedaría fuera de lugar: se cierra.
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
  }, [onCerrar]);

  return createPortal(
    <div
      ref={caja}
      role="dialog"
      aria-label="Restricciones dietarias"
      className="dieta-ver"
      style={pos ? { left: pos.left, top: pos.top } : { left: ancla.left, top: ancla.bottom + 6, visibility: "hidden" }}
    >
      <ul>
        {dieta.map((d) => (
          <li key={d.tipo}>
            <CirculoDieta tipo={d.tipo} size={26} />
            <b>{nombreDieta(d.tipo, otra)}</b>
            <span className="dieta-cant" title={d.cantidad === 0 ? "No se sabe cuántos" : undefined}>
              {d.cantidad === 0 ? "?" : d.cantidad}
            </span>
          </li>
        ))}
      </ul>
      {onEditar ? (
        <button type="button" className="dieta-editar" onClick={onEditar} autoFocus>
          Editar
        </button>
      ) : (
        <p className="dieta-resumen">Esta reserva la cargó otro usuario: solo un administrador la puede cambiar.</p>
      )}
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- ventana

/**
 * Las 8 restricciones para marcar, con su contador al marcarlas (arranca en
 * «?»). marcadas: tipo → cantidad (0 = «?»); onCambiar con null = desmarcar.
 * La usan la ventana de la planilla y la hoja de venta de un evento.
 */
export function GrillaDieta({
  marcadas,
  tope,
  onCambiar,
}: {
  marcadas: Partial<Record<TipoDieta, number>>;
  tope: number;
  onCambiar: (tipo: TipoDieta, valor: number | null) => void;
}) {
  return (
    <div className="dieta-grilla">
      {DIETAS.map((d) => {
        const on = marcadas[d.tipo] !== undefined;
        const n = marcadas[d.tipo] ?? 0;
        return (
          <div key={d.tipo} className={`dieta-op dt-${d.tipo} ${on ? "on" : ""}`}>
            <button
              type="button"
              className="dieta-op-toggle"
              aria-pressed={on}
              title={d.detalle || undefined}
              // Al marcarla arranca en «?»: con + se dice cuántos, si se sabe.
              onClick={() => onCambiar(d.tipo, on ? null : 0)}
            >
              <CirculoDieta tipo={d.tipo} size={30} />
              <span>{d.nombre}</span>
            </button>
            {on && (
              <span className="dieta-cont">
                <button type="button" aria-label={`Una persona menos con ${d.nombre}`} disabled={n === 0} onClick={() => onCambiar(d.tipo, n - 1)}>
                  −
                </button>
                <output aria-label={`Personas con ${d.nombre}`} title={n === 0 ? "No se sabe cuántos" : undefined}>
                  {n === 0 ? "?" : n}
                </output>
                <button type="button" aria-label={`Una persona más con ${d.nombre}`} disabled={n >= tope} onClick={() => onCambiar(d.tipo, n + 1)}>
                  +
                </button>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ModalDieta({
  dieta,
  otra,
  nombre,
  pax,
  detalle,
  onCerrar,
  onGuardar,
}: {
  dieta: Dieta[];
  otra: string;
  nombre: string | null;
  pax: number | null;
  detalle?: string;
  onCerrar: () => void;
  onGuardar: (dieta: Dieta[], otra: string | null) => void;
}) {
  const { confirmar } = useConfirm();
  const [borrador, setBorrador] = useState<Partial<Record<TipoDieta, number>>>(() => Object.fromEntries(dieta.map((d) => [d.tipo, d.cantidad])));
  const [textoOtra, setTextoOtra] = useState(otra);
  const otraInput = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState(false);
  const preguntando = useRef(false);
  const toqueEnFondo = useRef(false);
  const tope = Math.min(MAX_POR_DIETA, pax && pax > 0 ? pax : MAX_POR_DIETA);

  // En el borrador: marcada = tiene valor; 0 = «?» (no se sabe cuántos).
  const marcada = (t: TipoDieta) => borrador[t] !== undefined;
  const lista: Dieta[] = DIETAS.filter((d) => marcada(d.tipo)).map((d) => ({ tipo: d.tipo, cantidad: borrador[d.tipo]! }));
  const otraFinal = marcada("otra") ? textoOtra.trim() || null : null;
  const estado = JSON.stringify([lista, otraFinal]);
  const [inicial] = useState(estado);
  const sucio = estado !== inicial;
  const personas = lista.reduce((t, d) => t + d.cantidad, 0);
  const sinCantidad = lista.filter((d) => d.cantidad === 0).length;

  const intentarCerrar = useCallback(async () => {
    if (!sucio) {
      onCerrar();
      return;
    }
    if (preguntando.current) return;
    preguntando.current = true;
    const salir = await confirmar("Tenés restricciones marcadas sin guardar. ¿Salir sin guardar?", {
      textoConfirmar: "Salir sin guardar",
      textoCancelar: "Seguir cargando",
    });
    preguntando.current = false;
    if (salir) onCerrar();
  }, [sucio, onCerrar, confirmar]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") void intentarCerrar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [intentarCerrar]);

  // valor null = desmarcar; 0 = «?»; 1 en adelante = personas.
  function cambiar(tipo: TipoDieta, valor: number | null) {
    setAviso(false);
    setBorrador((b) => {
      const n = { ...b };
      if (valor === null) delete n[tipo];
      else n[tipo] = Math.max(0, Math.min(tope, valor));
      return n;
    });
    if (tipo === "otra" && valor !== null && !marcada("otra")) setTimeout(() => otraInput.current?.focus(), 0);
  }

  return createPortal(
    <div
      className="dieta-velo"
      onPointerDown={(e) => {
        toqueEnFondo.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && toqueEnFondo.current) {
          // Con algo marcado no se cierra tocando afuera: avisa.
          if (sucio) setAviso(true);
          else onCerrar();
        }
        toqueEnFondo.current = false;
      }}
    >
      <div className="dieta-modal" role="dialog" aria-modal="true" aria-labelledby="dieta-titulo">
        <div className="dieta-modal-cab">
          <div>
            <h3 id="dieta-titulo">Restricciones dietarias</h3>
            <small>{[nombre?.trim() || "Reserva sin nombre", detalle, pax ? `${pax} pax` : null].filter(Boolean).join(" · ")}</small>
          </div>
          <button type="button" className="dieta-x" onClick={() => void intentarCerrar()} aria-label="Cerrar">
            ✕
          </button>
        </div>

        <GrillaDieta marcadas={borrador} tope={tope} onCambiar={cambiar} />

        {marcada("otra") ? (
          <input
            ref={otraInput}
            id="dieta-otra"
            className="dieta-otra"
            placeholder="¿Cuál? (ej. sin ajo)"
            maxLength={40}
            value={textoOtra}
            onChange={(e) => setTextoOtra(e.target.value)}
          />
        ) : null}

        <p className="dieta-resumen">
          {lista.length === 0 ? (
            "Marcá las que correspondan; con + y − se indica para cuántas personas («?» si todavía no se sabe)."
          ) : (
            <>
              <b>
                {lista.length} {lista.length === 1 ? "restricción" : "restricciones"}
              </b>{" "}
              {personas > 0 && (
                <>
                  {" "}
                  · {personas} {personas === 1 ? "persona" : "personas"}
                  {pax ? ` de ${pax}` : ""}
                </>
              )}
              {sinCantidad > 0 && ` · ${sinCantidad === 1 ? "1 sin saber cuántos" : `${sinCantidad} sin saber cuántos`}`}. Una persona puede tener más de una.
            </>
          )}
        </p>
        {aviso && <p className="dieta-aviso">Tenés cambios sin guardar. Tocá «Guardar», o «Cancelar» para descartarlos.</p>}

        <div className="dieta-modal-pie">
          {lista.length > 0 ? (
            <button type="button" className="dieta-quitar" onClick={() => setBorrador({})}>
              Quitar todas
            </button>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <button type="button" className="dieta-btn" onClick={() => void intentarCerrar()}>
              Cancelar
            </button>
            <button type="button" className="dieta-btn pri" disabled={!sucio} onClick={() => onGuardar(lista, otraFinal)}>
              Guardar
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- cocina

/** Abajo de la planilla: el total del turno por restricción y en qué mesas. */
export function ResumenDieta({
  reservas,
}: {
  reservas: { dieta?: Dieta[] | null; dietaOtra?: string | null; mesaCodigos: string[]; nombre: string | null }[];
}) {
  const totales = totalesDieta(reservas);
  if (totales.length === 0) return null;
  return (
    <div className="dieta-cocina" aria-label="Restricciones dietarias del turno">
      <b>Para cocina</b>
      {totales.map((t) => (
        <span key={t.tipo} className={`dieta-chip dt-${t.tipo}`} title={t.mesas.join(", ")}>
          <CirculoDieta tipo={t.tipo} size={20} />
          {t.tipo === "otra" ? "Otras" : nombreDieta(t.tipo)} {cantidadTotal(t)}
          <em>· {t.mesas.join(", ")}</em>
        </span>
      ))}
    </div>
  );
}
