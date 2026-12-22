"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HubConnectionState } from "@microsoft/signalr";
import { ApiError, borrarVenta, crearVenta, getVentasEvento, patchVenta, type CambiosVenta } from "@/lib/api";
import { crearConexion } from "@/lib/signalr";
import { leerPlata, plata } from "@/lib/plata";
import { GRUPOS_VENDEDOR, type EventoTurno, type PagoVenta, type Turno, type Vendedor, type VentaEvento, type VentasEvento } from "@/lib/types";
import { estaPagada as estaPagadaVenta, paxDe, porGrupo, porMedio, porcentaje, type Grupo } from "@/lib/ventasResumen";
import { useConfirm } from "./ConfirmProvider";
import ReporteVentasEvento from "./ReporteVentasEvento";
import { CirculoDieta, GrillaDieta } from "./Dieta";
import { DIETAS, MAX_POR_DIETA, textoDieta, type Dieta, type TipoDieta } from "@/lib/dieta";
import { usePermisos } from "@/lib/permisos";
import { coincideVenta, resaltarHab, resaltarTelefono, resaltarTexto, type Trozo } from "@/lib/buscarVentas";

// Eventos con menú especial (ver Models/Evento.cs en la API): la franja del
// evento con las pestañas «Reservas / Ventas» y todo lo de la pestaña Ventas
// (las ventas, el pago con seña y saldo, factura, tarjeta, responsable y las
// estadísticas). Apenas una venta tiene algo pagado, la API le arma su fila
// en la planilla (pestaña Reservas) a la hora de inicio del evento.

export type PestanaEvento = "reservas" | "ventas" | "ubicaciones";

// ---------------------------------------------------------------- datos

/** Las ventas del evento, al día por SignalR (VentasEventoActualizadas). */
export function useVentasEvento(evento: EventoTurno | null, fecha: string, turno: Turno, salonId: number) {
  const [datos, setDatos] = useState<VentasEvento | null>(null);
  const [error, setError] = useState<string | null>(null);
  const eventoId = evento?.id ?? null;

  useEffect(() => {
    if (eventoId === null) return;
    let vigente = true;
    getVentasEvento(eventoId)
      .then((d) => vigente && setDatos(d))
      .catch((e) => vigente && setError(e instanceof ApiError ? e.message : "No se pudieron cargar las ventas"));

    const conexion = crearConexion();
    conexion.on("VentasEventoActualizadas", (d: VentasEvento) => {
      if (vigente && d.evento.id === eventoId) setDatos(d);
    });
    conexion
      .start()
      .then(() => (conexion.state === HubConnectionState.Connected ? conexion.invoke("Suscribirse", fecha, turno, salonId) : undefined))
      .catch(() => {});
    return () => {
      vigente = false;
      conexion.stop();
    };
  }, [eventoId, fecha, turno, salonId]);

  return { datos: eventoId === null || datos?.evento.id !== eventoId ? null : datos, setDatos, error, setError };
}

const estaPagada = estaPagadaVenta;
const pax = paxDe;

const COLOR_GRUPO: Record<Grupo["grupo"], string> = { recepcion: "bg-arena", salon: "bg-tinta", sin: "bg-tinta-suave" };

function faltantes(v: VentaEvento, conMonto = true): string[] {
  const f: string[] = [];
  if (!estaPagada(v)) f.push("pago");
  else if (v.saldo > 0) f.push(conMonto ? `saldo ${plata(v.saldo)}` : "saldo");
  // A un huésped la factura y la tarjeta se le entregan al ingresar.
  if (!v.huesped && !v.facturaEnviada) f.push("factura");
  if (!v.huesped && !v.tarjetaEntregada) f.push("tarjeta");
  return f;
}

const enLista = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);

// ---------------------------------------------------------------- montos ocultos

// Montos tapados (mockup capax-montos-ocultos, opción C): todo arranca
// oculto; cada venta tiene su ojito, que la destapa sola por 15 segundos, y
// los totales del evento tienen su propio ojo.
const OCULTO = "$ •••••";
const SEGUNDOS_VISIBLE = 15;

function IconoOjo({ tachado = false, size = 15 }: { tachado?: boolean; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {tachado ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6" />
          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        </>
      ) : (
        <>
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

// Un ojo que se vuelve a cerrar solo a los 15 segundos.
function useOjoTemporal(): [boolean, () => void] {
  const [ver, setVer] = useState(false);
  useEffect(() => {
    if (!ver) return;
    const t = setTimeout(() => setVer(false), SEGUNDOS_VISIBLE * 1000);
    return () => clearTimeout(t);
  }, [ver]);
  return [ver, () => setVer((x) => !x)];
}

// ---------------------------------------------------------------- franja + pestañas

const MESES_CORTOS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const DIAS_CORTOS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const DIAS_LARGOS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const ICONOS_PESTANA: Record<PestanaEvento, React.ReactNode> = {
  reservas: (
    <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M8 13h8M8 16h5" />
    </svg>
  ),
  ventas: (
    <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 12V8H6a2 2 0 0 1 0-4h12v4" />
      <path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
      <path d="M18 12a2 2 0 0 0 0 4h4v-4z" />
    </svg>
  ),
  ubicaciones: (
    <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  ),
};

// Tarjeta del evento (mockup capax-tarjeta-evento, opción C1, de borde a
// borde de la pantalla): el día como un almanaque, el nombre, el turno y la
// hora, los precios a la derecha y abajo las pestañas con el resumen
// (lugares, ventas, pendientes y cobrado, tapado hasta «Ver totales»).
export function CabeceraEvento({
  evento,
  fecha,
  titulo,
  pestana,
  onPestana,
  reservas,
  ventas,
  sinUbicar = null,
  verTotales = false,
  onFiltroVentas,
}: {
  evento: EventoTurno;
  fecha: string;
  titulo: string;
  pestana: PestanaEvento;
  onPestana: (p: PestanaEvento) => void;
  reservas: number;
  ventas: VentaEvento[] | null;
  // Reservas todavía sin mesa (el número de la pestaña Ubicaciones).
  sinUbicar?: number | null;
  verTotales?: boolean;
  // Tocar «ventas» o «pendientes» del resumen lleva a Ventas con ese filtro.
  onFiltroVentas?: (f: FiltroVentas) => void;
}) {
  const [y, m, d] = fecha.split("-").map(Number);
  const dia = new Date(y, m - 1, d);
  const pendientes = ventas ? ventas.filter((v) => faltantes(v).length > 0).length : null;
  const lugares = ventas ? ventas.filter(estaPagada).reduce((t, v) => t + pax(v), 0) : null;
  const cobrado = ventas ? ventas.reduce((t, v) => t + v.pagado, 0) : 0;
  const subtitulo = (p: PestanaEvento) =>
    p === "reservas" ? (
      `${reservas} en la planilla`
    ) : p === "ventas" ? (
      ventas === null ? null : (
        <>
          {ventas.length}
          {pendientes ? (
            <>
              {" · "}
              <em>{pendientes === 1 ? "1 pendiente" : `${pendientes} pendientes`}</em>
            </>
          ) : null}
        </>
      )
    ) : sinUbicar ? (
      <em>{sinUbicar} sin mesa</em>
    ) : (
      "todos con mesa"
    );
  return (
    <div className="ev-cab">
      <div className="ev-cab-cuerpo">
        <div className="ev-cal" aria-label={`${DIAS_LARGOS[dia.getDay()]} ${d} de ${MESES_CORTOS[m - 1].toLowerCase()}`}>
          <i>{MESES_CORTOS[m - 1]}</i>
          <b>{d}</b>
          <small>{DIAS_CORTOS[dia.getDay()]}</small>
        </div>
        <div className="ev-cab-nom">
          <h2>{evento.nombre}</h2>
          <p>
            <span className="ev-turno">{titulo}</span>
            empieza a las <b>{evento.horaInicio}</b> · para toda la planilla
          </p>
        </div>
        <dl className="ev-precios">
          <dt>Adulto</dt>
          <dd>{plata(evento.precioAdulto)}</dd>
          <dt>
            Infantil ({evento.edadSinCargo} a {evento.edadMenuInfantil - 1})
          </dt>
          <dd>{plata(evento.precioMenor)}</dd>
          <dt>Menores de {evento.edadSinCargo}</dt>
          <dd>sin cargo</dd>
        </dl>
      </div>
      <div className="ev-cab-pie">
        <div role="tablist" aria-label="Evento" className="ev-pestanas">
          {(["reservas", "ventas", "ubicaciones"] as PestanaEvento[]).map((p) => (
            <button key={p} type="button" role="tab" aria-selected={pestana === p} onClick={() => onPestana(p)}>
              {ICONOS_PESTANA[p]}
              {p === "reservas" ? "Reservas" : p === "ventas" ? "Ventas" : "Ubicaciones"}
              <small>{subtitulo(p)}</small>
            </button>
          ))}
        </div>
        {ventas && (
          <div className="ev-resumen">
            <span>
              <b>{lugares}</b>
              {evento.cupo ? `de ${evento.cupo} lugares` : "lugares pagados"}
            </span>
            <button type="button" onClick={() => onFiltroVentas?.("todas")} title="Ver todas las ventas">
              <b>{ventas.length}</b>
              {ventas.length === 1 ? "venta" : "ventas"}
            </button>
            {pendientes ? (
              <button type="button" className="aviso" onClick={() => onFiltroVentas?.("falta")} title="Ver las que tienen algo pendiente">
                <b>{pendientes}</b>
                {pendientes === 1 ? "pendiente" : "pendientes"}
              </button>
            ) : null}
            <span>
              Cobrado <b className={verTotales ? "" : "monto-oculto"}>{verTotales ? plata(cobrado) : OCULTO}</b>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/** En la pestaña Reservas: las ventas que todavía no tienen pago (no ocupan fila). */
export function SinPagarEnReservas({ ventas, onIr }: { ventas: VentaEvento[]; onIr: () => void }) {
  const sinPagar = ventas.filter((v) => !estaPagada(v));
  if (sinPagar.length === 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-aviso-suave px-3 py-2 text-xs text-aviso">
      <b>
        {sinPagar.length === 1 ? "1 venta sin pagar" : `${sinPagar.length} ventas sin pagar`} ({sinPagar.reduce((t, v) => t + pax(v), 0)} pax)
      </b>
      <span className="text-tinta-suave">no ocupan fila hasta que se pague algo:</span>
      <span className="min-w-0 truncate text-tinta">{sinPagar.map((v) => v.nombre).join(" · ")}</span>
      <button type="button" onClick={onIr} className="ml-auto rounded-md border border-aviso/40 px-2 py-0.5 font-bold hover:bg-superficie">
        Ir a Ventas
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- pestaña Ventas

export type FiltroVentas = "todas" | "sinPagar" | "falta" | "completas";
type Filtro = FiltroVentas;

export function PanelVentas({
  datos,
  onDatos,
  error,
  abrirNueva = false,
  onNuevaAbierta,
  sinNumeros = false,
  aBorde = false,
  filtro: filtroDeAfuera,
  onFiltro,
  verTotales: verTotalesDeAfuera,
  onVerTotales,
}: {
  datos: VentasEvento | null;
  onDatos: (d: VentasEvento) => void;
  error: string | null;
  // «+ Cargar venta» desde la página Eventos: abre la hoja de una venta nueva.
  abrirNueva?: boolean;
  onNuevaAbierta?: () => void;
  // Los números van en la tarjeta del evento (CabeceraEvento).
  sinNumeros?: boolean;
  // De borde a borde de la pantalla (sin recuadros redondeados).
  aBorde?: boolean;
  // Filtro y «Ver totales» manejados desde afuera (los comparte la tarjeta
  // del evento); sin ellos, el panel los maneja solo.
  filtro?: Filtro;
  onFiltro?: (f: Filtro) => void;
  verTotales?: boolean;
  onVerTotales?: (v: boolean) => void;
}) {
  const { confirmar } = useConfirm();
  // Staff: carga ventas nuevas y cambia solo las suyas. Admin y Recepción
  // cambian todas (ver lib/permisos.ts → todasLasVentas).
  const permisos = usePermisos();
  const [filtroPropio, setFiltroPropio] = useState<Filtro>("todas");
  const filtro = filtroDeAfuera ?? filtroPropio;
  const setFiltro = (f: Filtro) => (onFiltro ? onFiltro(f) : setFiltroPropio(f));
  const [hoja, setHoja] = useState<VentaEvento | "nueva" | null>(null);
  // Lupita (mockup capax-buscar-ventas, opción A): abierta y lo escrito.
  const [buscando, setBuscando] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const campoBusqueda = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState<{ texto: string; mal?: boolean } | null>(null);
  const [imprimiendo, setImprimiendo] = useState<null | { montos: boolean }>(null);
  const terminarImpresion = useCallback(() => setImprimiendo(null), []);
  // Totales del evento: tapados cada vez que se entra a Ventas.
  const [verTotalesPropio, setVerTotalesPropio] = useState(false);
  const verTotales = verTotalesDeAfuera ?? verTotalesPropio;
  const setVerTotales = (v: boolean) => (onVerTotales ? onVerTotales(v) : setVerTotalesPropio(v));
  const total = (n: number) => (verTotales ? plata(n) : OCULTO);
  useEffect(() => {
    if (!abrirNueva || !datos) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHoja("nueva");
    onNuevaAbierta?.();
  }, [abrirNueva, datos, onNuevaAbierta]);

  // «/» abre la lupita (si no se está escribiendo en otro lado ni hay una
  // hoja de venta abierta).
  useEffect(() => {
    if (hoja) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      e.preventDefault();
      setBuscando(true);
      requestAnimationFrame(() => campoBusqueda.current?.focus());
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [hoja]);

  function cerrarBusqueda() {
    setBusqueda("");
    setBuscando(false);
  }

  const avisar = useCallback((texto: string, mal = false) => {
    setAviso({ texto, mal });
    setTimeout(() => setAviso((a) => (a?.texto === texto ? null : a)), mal ? 4500 : 2600);
  }, []);

  async function cambiar(v: VentaEvento, cambios: CambiosVenta) {
    const antes = estaPagada(v);
    try {
      const d = await patchVenta(v.id, cambios);
      onDatos(d);
      const nueva = d.ventas.find((x) => x.id === v.id);
      if (nueva && !antes && estaPagada(nueva)) avisar(`${nueva.nombre}: pasó a Reservas`);
      if (nueva && antes && !estaPagada(nueva)) avisar(`${nueva.nombre} salió de Reservas (sin pago)`);
    } catch (e) {
      avisar(e instanceof ApiError ? e.message : "No se pudo guardar", true);
    }
  }

  async function sinPago(v: VentaEvento) {
    if (v.reservaId !== null && !(await confirmar(`¿Dejar a ${v.nombre} sin pago? Sale de la planilla de Reservas (y pierde la mesa si tenía).`, { textoConfirmar: "Sí, sin pago" }))) {
      return false;
    }
    await cambiar(v, { metodoPago: "", pagado: 0 });
    return true;
  }

  async function borrar(v: VentaEvento) {
    if (!(await confirmar(`¿Borrar la venta de ${v.nombre}? ${v.reservaId !== null ? "También sale de la planilla de Reservas. " : ""}No se puede deshacer.`, { textoConfirmar: "Borrar" }))) {
      return;
    }
    try {
      onDatos(await borrarVenta(v.id));
      setHoja(null);
      avisar("Venta borrada");
    } catch (e) {
      avisar(e instanceof ApiError ? e.message : "No se pudo borrar", true);
    }
  }

  if (!datos) {
    return <div className="rounded-2xl border border-borde bg-superficie p-10 text-center text-sm text-tinta-suave">{error ?? "Cargando ventas…"}</div>;
  }

  const { evento, ventas, vendedores } = datos;
  // Mientras se busca, se busca en todas las ventas (los filtros quedan apagados).
  const q = buscando ? busqueda.trim() : "";
  const lista = q
    ? ventas.filter((v) => coincideVenta(v, q))
    : ventas.filter((v) =>
        filtro === "todas" ? true : filtro === "sinPagar" ? !estaPagada(v) : filtro === "falta" ? estaPagada(v) && faltantes(v).length > 0 : faltantes(v).length === 0,
      );
  const puedeEditar = (v: VentaEvento) => permisos.todasLasVentas || (v.creadaPorId != null && v.creadaPorId === permisos.usuarioId);
  const pagadas = ventas.filter(estaPagada);
  const lugares = pagadas.reduce((t, v) => t + pax(v), 0);
  const reservados = ventas.reduce((t, v) => t + pax(v), 0);
  const cobrado = ventas.reduce((t, v) => t + v.pagado, 0);
  const porCobrar = pagadas.reduce((t, v) => t + v.saldo, 0);
  const pendientes = ventas.filter((v) => faltantes(v).length > 0).length;

  return (
    <div className={`grid min-w-0 ${aBorde ? "ve-a-borde" : "gap-3.5"}`}>
      {!sinNumeros && (
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <Numero titulo="Lugares pagados" valor={String(lugares)} extra={evento.cupo ? `de ${evento.cupo}` : undefined}>
          {evento.cupo ? (
            <>
              <div className="mt-1 h-[7px] overflow-hidden rounded-full bg-arena-suave">
                <i className="block h-full rounded-full bg-evento" style={{ width: `${Math.min(100, (lugares / evento.cupo) * 100)}%` }} />
              </div>
              <small className="text-xs text-tinta-suave">
                Quedan {Math.max(0, evento.cupo - reservados)} por vender{reservados > lugares ? ` · ${reservados - lugares} reservados sin pagar` : ""}
              </small>
            </>
          ) : (
            <small className="text-xs text-tinta-suave">{reservados > lugares ? `${reservados - lugares} más sin pagar` : "Sin cupo fijado"}</small>
          )}
        </Numero>
        <Numero titulo="Cobrado" valor={total(cobrado)} oculto={!verTotales}>
          <small className="text-xs text-tinta-suave">{porCobrar > 0 ? `Falta cobrar ${total(porCobrar)} de señas` : "Sin saldos pendientes"}</small>
        </Numero>
        <Numero titulo="Ventas" valor={String(ventas.length)} tono="ok">
          <small className="text-xs text-tinta-suave">
            {pagadas.length} en Reservas · {ventas.length - pagadas.length} sin pagar
          </small>
        </Numero>
        <Numero titulo="Con algo pendiente" valor={String(pendientes)} tono={pendientes > 0 ? "aviso" : "ok"}>
          <small className="text-xs text-tinta-suave">Pago, saldo, factura o tarjeta</small>
        </Numero>
      </div>
      )}

      <div className={aBorde ? "ve-caja" : "overflow-hidden rounded-2xl border border-borde bg-superficie"}>
        <div className="ve-barra flex flex-wrap items-center justify-between gap-2 border-b border-borde/70 px-3.5 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtrar ventas"
            title={q ? "Mientras buscás, se busca en todas las ventas" : undefined}
            className={`inline-flex flex-wrap gap-0.5 rounded-xl bg-arena-suave p-[3px] ${q ? "opacity-50" : ""}`}
          >
            {(
              [
                ["todas", "Todas"],
                ["sinPagar", "Sin pagar"],
                ["falta", "Falta algo"],
                ["completas", "Completas"],
              ] as [Filtro, string][]
            ).map(([f, t]) => (
              <button
                key={f}
                type="button"
                aria-pressed={!q && filtro === f}
                onClick={() => {
                  // Tocar un filtro mientras se busca borra la búsqueda.
                  setBusqueda("");
                  setFiltro(f);
                }}
                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-semibold ${!q && filtro === f ? "bg-superficie text-tinta shadow-sm" : "text-tinta-suave hover:text-tinta"}`}
              >
                {t}
              </button>
            ))}
          </div>
          {buscando ? (
            <label className="ve-busca">
              <IconoLupa />
              <span className="sr-only">Buscar un cliente</span>
              <input
                ref={campoBusqueda}
                id="ve-buscar"
                type="search"
                autoFocus
                autoComplete="off"
                placeholder="Buscar cliente, teléfono o habitación"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    if (busqueda) setBusqueda("");
                    else cerrarBusqueda();
                  }
                  // Una sola coincidencia: Enter abre su hoja.
                  if (e.key === "Enter" && lista.length === 1 && puedeEditar(lista[0])) setHoja(lista[0]);
                }}
              />
              {q && (
                <span className="ve-busca-cuenta" aria-live="polite">
                  {lista.length} de {ventas.length}
                </span>
              )}
              <button
                type="button"
                className="ve-busca-x"
                onClick={() => {
                  if (busqueda) {
                    setBusqueda("");
                    campoBusqueda.current?.focus();
                  } else cerrarBusqueda();
                }}
                aria-label={busqueda ? "Borrar la búsqueda" : "Cerrar la búsqueda"}
                title={busqueda ? "Borrar la búsqueda" : "Cerrar la búsqueda (Esc)"}
              >
                <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </label>
          ) : (
            <button type="button" className="ve-lupa" onClick={() => setBuscando(true)} aria-label="Buscar un cliente" title="Buscar un cliente (/)">
              <IconoLupa />
            </button>
          )}
          </div>
          <span className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setVerTotales(!verTotales)}
              aria-pressed={verTotales}
              title={verTotales ? "Volver a tapar los totales" : "Ver los totales de plata del evento"}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[13.5px] font-bold ${verTotales ? "border-tinta bg-tinta text-fondo" : "border-borde hover:bg-arena-suave"}`}
            >
              <IconoOjo tachado={verTotales} size={16} />
              {verTotales ? "Ocultar totales" : "Ver totales"}
            </button>
            <button
              type="button"
              onClick={async () => {
                const montos = await confirmar("¿El reporte sale con los montos (totales, pagos y saldos) o sin montos?", {
                  textoConfirmar: "Con montos",
                  textoCancelar: "Sin montos",
                });
                setImprimiendo({ montos });
              }}
              disabled={imprimiendo !== null}
              title="Reporte de todas las ventas para imprimir o guardar en PDF"
              className="inline-flex items-center gap-1.5 rounded-lg border border-borde px-3 py-2 text-[13.5px] font-bold hover:bg-arena-suave disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <path d="M7 14h10v7H7z" />
              </svg>
              Imprimir ventas
            </button>
            <button type="button" onClick={() => setHoja("nueva")} className="rounded-lg bg-evento px-3.5 py-2 text-[13.5px] font-bold text-white">
              + Nueva venta
            </button>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-[13px]">
            <thead>
              <tr className="border-b-2 border-borde/70 text-left text-[10.5px] tracking-[0.06em] text-tinta-suave uppercase">
                <th className="px-2.5 py-2">Apellido y nombre</th>
                <th className="px-2 py-2">Comensales</th>
                <th className="px-2 py-2">Total</th>
                <th className="px-2 py-2">Pago</th>
                <th className="px-2 py-2">Factura</th>
                <th className="px-2 py-2">Tarjeta</th>
                <th className="px-2 py-2">Responsable</th>
                <th className="px-2 py-2">Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.map((v) => (
                <FilaVenta
                  key={v.id}
                  venta={v}
                  editable={puedeEditar(v)}
                  busqueda={q}
                  tuya={!permisos.todasLasVentas && v.creadaPorId != null && v.creadaPorId === permisos.usuarioId}
                  metodos={evento.metodosPago}
                  vendedores={vendedores}
                  onCambiar={(c) => cambiar(v, c)}
                  onSinPago={() => sinPago(v)}
                  onEditar={() => setHoja(v)}
                  onBorrar={() => borrar(v)}
                />
              ))}
              {lista.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-tinta-suave">
                    {ventas.length === 0 ? (
                      "Todavía no hay ventas. Cargá la primera con «+ Nueva venta»."
                    ) : q ? (
                      <>
                        Ninguna venta coincide con «{q}».{" "}
                        <button type="button" onClick={() => setBusqueda("")} className="font-bold text-tinta underline">
                          Borrar la búsqueda
                        </button>
                      </>
                    ) : (
                      "Ninguna venta en este filtro."
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Estadisticas datos={datos} ver={verTotales} aBorde={aBorde} />

      {hoja && (
        <HojaVenta
          datos={datos}
          venta={hoja === "nueva" ? null : hoja}
          onCerrar={() => setHoja(null)}
          onGuardada={(d, texto) => {
            onDatos(d);
            setHoja(null);
            avisar(texto);
          }}
          onBorrar={hoja === "nueva" ? undefined : () => borrar(hoja)}
        />
      )}

      {imprimiendo && <ReporteVentasEvento datos={datos} montos={imprimiendo.montos} onListo={terminarImpresion} />}

      {aviso && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-xl px-4 py-2.5 text-sm shadow-lg ${aviso.mal ? "bg-ocupada text-white" : "bg-tinta text-fondo"}`}
        >
          {aviso.texto}
        </div>
      )}
    </div>
  );
}

function Numero({
  titulo,
  valor,
  extra,
  tono,
  oculto = false,
  children,
}: {
  titulo: string;
  valor: string;
  extra?: string;
  tono?: "ok" | "aviso";
  oculto?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="grid content-start gap-0.5 rounded-2xl border border-borde bg-superficie px-3.5 py-3">
      <small className="text-xs text-tinta-suave">{titulo}</small>
      <b className={`text-[22px] tabular-nums ${oculto ? "monto-oculto" : tono === "ok" ? "text-asistio-oscuro" : tono === "aviso" ? "text-aviso" : ""}`}>
        {valor} {extra && <em className="text-sm font-semibold text-tinta-suave not-italic">{extra}</em>}
      </b>
      {children}
    </div>
  );
}

function Chips({ v }: { v: Pick<VentaEvento, "adultos" | "menores" | "sinCargo"> }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      <b className="mr-1 text-[15px] tabular-nums">{v.adultos + v.menores + v.sinCargo}</b>
      {v.adultos > 0 && <span className="rounded-md bg-arena-suave px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap">{v.adultos === 1 ? "1 adulto" : `${v.adultos} adultos`}</span>}
      {v.menores > 0 && (
        <span className="rounded-md bg-infantil-suave px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-infantil">
          {v.menores === 1 ? "1 infantil" : `${v.menores} infantiles`}
        </span>
      )}
      {v.sinCargo > 0 && (
        <span className="rounded-md bg-sincargo-suave px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-sincargo">
          {v.sinCargo === 1 ? "1 sin cargo" : `${v.sinCargo} sin cargo`}
        </span>
      )}
    </span>
  );
}

function Interruptor({
  on,
  si,
  no,
  onClick,
  etiqueta,
  tono = "ok",
  disabled = false,
}: {
  on: boolean;
  si: string;
  no: string;
  onClick: () => void;
  etiqueta: string;
  tono?: "ok" | "huesped";
  disabled?: boolean;
}) {
  const prendido = tono === "huesped" ? "border-huesped/45 bg-huesped-suave text-huesped" : "border-asistio/50 bg-asistio-suave text-asistio-oscuro";
  const circulo = tono === "huesped" ? "border-huesped bg-huesped" : "border-asistio bg-asistio";
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={etiqueta}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-xs font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 ${
        on ? prendido : "border-borde bg-superficie text-tinta-suave"
      }`}
    >
      <i className={`grid h-[18px] w-[18px] place-items-center rounded-full border-2 text-[11px] text-white not-italic ${on ? circulo : "border-borde"}`}>
        {on ? "✓" : ""}
      </i>
      {on ? si : no}
    </button>
  );
}

// Huésped del hotel: factura y tarjeta se le entregan al ingresar.
function AlIngresar({ texto = "Al ingresar" }: { texto?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-huesped/40 bg-huesped-suave py-1 pr-2.5 pl-2 text-xs font-semibold whitespace-nowrap text-huesped"
      title="Se aloja en el hotel: se entrega cuando hace el ingreso"
    >
      <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 11.5 12 4l9 7.5M5.5 9.8V20h13V9.8" />
      </svg>
      {texto}
    </span>
  );
}

function EtiquetaHuesped() {
  return (
    <span className="ml-1.5 inline-block rounded-full bg-huesped-suave px-1.5 py-px align-[1px] text-[9.5px] font-extrabold tracking-[0.03em] text-huesped uppercase">
      Huésped
    </span>
  );
}

function IconoLupa() {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

// Un texto con lo buscado marcado en amarillo.
function Resaltado({ trozos }: { trozos: Trozo[] }) {
  return (
    <>
      {trozos.map((t, i) =>
        t.marca ? (
          <mark key={i} className="ve-marca">
            {t.texto}
          </mark>
        ) : (
          <Fragment key={i}>{t.texto}</Fragment>
        ),
      )}
    </>
  );
}

function FilaVenta({
  venta: v,
  metodos,
  vendedores,
  onCambiar,
  onSinPago,
  onEditar,
  onBorrar,
  editable = true,
  tuya = false,
  busqueda = "",
}: {
  venta: VentaEvento;
  metodos: string[];
  vendedores: Vendedor[];
  onCambiar: (c: CambiosVenta) => void;
  onSinPago: () => Promise<boolean>;
  onEditar: () => void;
  onBorrar: () => void;
  // Staff: las ventas que cargó otro usuario se ven, pero no se cambian.
  editable?: boolean;
  tuya?: boolean;
  // Lo que se está buscando con la lupita: se resalta.
  busqueda?: string;
}) {
  const formato = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
  const [monto, setMonto] = useState(formato(v.pagado));
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMonto(formato(v.pagado)), [v.pagado]);
  const pagada = estaPagada(v);
  // Monto de esta venta: tapado hasta tocar su ojito (15 s).
  const [ver, alternarVer] = useOjoTemporal();
  const falta = faltantes(v, ver);
  const opciones = [...metodos, ...(v.metodoPago && !metodos.includes(v.metodoPago) ? [v.metodoPago] : [])];
  const responsables = vendedores.filter((x) => x.activo || x.id === v.vendedorId);

  function guardarMonto() {
    const n = leerPlata(monto);
    if (n === null || n === v.pagado) {
      setMonto(formato(v.pagado));
      return;
    }
    if (n === 0) {
      onSinPago().then((ok) => !ok && setMonto(formato(v.pagado)));
      return;
    }
    onCambiar({ pagado: n });
  }

  return (
    <tr className={`border-b border-borde/50 align-middle ${falta.length === 0 ? "bg-asistio-suave/40" : ""} hover:bg-fila-zebra-hover`}>
      <td className="max-w-[220px] px-2.5 py-2">
        <button
          type="button"
          onClick={onEditar}
          disabled={!editable}
          title={editable ? undefined : "La cargó otro usuario: solo un administrador o recepción la pueden cambiar."}
          className="block max-w-full text-left disabled:cursor-default"
        >
          <b className="block truncate text-[13.5px] hover:underline">
            <Resaltado trozos={resaltarTexto(v.nombre, busqueda)} />
            {v.huesped && <EtiquetaHuesped />}
          </b>
          <span className="flex min-w-0 items-center gap-1.5">
            {v.dieta && v.dieta.length > 0 && <IconosDieta dieta={v.dieta} otra={v.dietaOtra} />}
            <small className="block min-w-0 truncate text-xs text-tinta-suave">
              {(() => {
                const partes = [
                  v.habitacion ? resaltarHab(v.habitacion, busqueda) : null,
                  v.telefono ? resaltarTelefono(v.telefono, busqueda) : null,
                  v.comentarios ? resaltarTexto(v.comentarios, busqueda) : null,
                ].filter((x): x is Trozo[] => x !== null);
                if (partes.length === 0) return "—";
                return partes.map((t, i) => (
                  <Fragment key={i}>
                    {i > 0 && " · "}
                    <Resaltado trozos={t} />
                  </Fragment>
                ));
              })()}
            </small>
          </span>
        </button>
      </td>
      <td className="px-2 py-2">
        <Chips v={v} />
      </td>
      <td className="px-2 py-2 font-bold whitespace-nowrap tabular-nums">
        <span className={ver ? "" : "monto-oculto"}>{ver ? plata(v.total) : OCULTO}</span>
        <button
          type="button"
          onClick={alternarVer}
          aria-pressed={ver}
          aria-label={ver ? `Tapar el monto de ${v.nombre}` : `Ver el monto de ${v.nombre}`}
          title={ver ? "Tapar" : `Ver el monto (se tapa solo a los ${SEGUNDOS_VISIBLE} segundos)`}
          className={`ojo-venta ${ver ? "on" : ""}`}
        >
          <IconoOjo tachado={ver} size={14} />
        </button>
      </td>
      <td className="px-2 py-2">
        <div className="flex items-center gap-1.5">
          <select
            aria-label={`Método de pago de ${v.nombre}`}
            disabled={!editable}
            value={v.metodoPago ?? ""}
            onChange={(e) => {
              const m = e.target.value;
              if (m === "") onSinPago();
              // Al elegir el método, se toma como pagado el total (se cambia a seña escribiendo el monto).
              else onCambiar(v.pagado > 0 ? { metodoPago: m } : { metodoPago: m, pagado: v.total });
            }}
            className={`max-w-[150px] rounded-lg border px-1.5 py-1 text-[12.5px] disabled:cursor-not-allowed disabled:opacity-60 ${pagada || v.metodoPago ? "border-borde bg-superficie" : "border-aviso/40 bg-aviso-suave text-aviso"}`}
          >
            <option value="">Sin pagar</option>
            {opciones.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          {v.metodoPago && !ver && (
            <button type="button" onClick={alternarVer} className="monto-oculto w-[92px] rounded-lg border border-borde px-1.5 py-1 text-right text-[12.5px]" title="Ver el monto pagado">
              {OCULTO}
            </button>
          )}
          {v.metodoPago && ver && (
            <input
              aria-label={`Monto pagado por ${v.nombre}`}
              disabled={!editable}
              inputMode="decimal"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              onBlur={guardarMonto}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className="w-[92px] rounded-lg border border-borde bg-superficie px-1.5 py-1 text-right text-[12.5px] tabular-nums disabled:cursor-not-allowed disabled:opacity-60"
            />
          )}
        </div>
        {pagada && v.saldo > 0 && <small className="mt-0.5 block text-[11.5px] font-semibold text-aviso">Seña · falta {ver ? plata(v.saldo) : "$ •••"}</small>}
        {v.pagos.length > 1 && (
          <small className="mt-0.5 block text-[11.5px] text-tinta-suave" title={ver ? v.pagos.map((p) => `${p.metodoPago} ${plata(p.monto)}`).join(" + ") : undefined}>
            {v.pagos.length} pagos: {v.pagos.map((p) => p.metodoPago).join(" + ")}
          </small>
        )}
      </td>
      <td className="px-2 py-2">
        {v.huesped ? (
          <AlIngresar />
        ) : (
          <Interruptor on={v.facturaEnviada} si="Enviada" no="No enviada" etiqueta={`Factura de ${v.nombre}`} disabled={!editable} onClick={() => onCambiar({ facturaEnviada: !v.facturaEnviada })} />
        )}
      </td>
      <td className="px-2 py-2">
        {v.huesped ? (
          <AlIngresar />
        ) : (
          <Interruptor on={v.tarjetaEntregada} si="Entregada" no="Pendiente" etiqueta={`Tarjeta de ${v.nombre}`} disabled={!editable} onClick={() => onCambiar({ tarjetaEntregada: !v.tarjetaEntregada })} />
        )}
      </td>
      <td className="px-2 py-2">
        <select
          aria-label={`Responsable de ${v.nombre}`}
          disabled={!editable}
          value={v.vendedorId ?? 0}
          onChange={(e) => onCambiar({ vendedorId: Number(e.target.value) })}
          className="max-w-[130px] rounded-lg border border-borde bg-superficie px-1.5 py-1 text-[12.5px] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value={0}>Sin asignar</option>
          <OpcionesResponsables responsables={responsables} />
        </select>
      </td>
      <td className="px-2 py-2">
        {falta.length === 0 ? (
          <span className="rounded-full bg-asistio-suave px-2.5 py-1 text-[11.5px] font-extrabold whitespace-nowrap text-asistio-oscuro">✓ Completa</span>
        ) : !pagada ? (
          <span className="rounded-full bg-ocupada-suave px-2.5 py-1 text-[11.5px] font-extrabold whitespace-nowrap text-ocupada">Sin pagar</span>
        ) : (
          <span className="block max-w-[170px] rounded-xl bg-aviso-suave px-2.5 py-1 text-[11.5px] leading-snug font-extrabold text-aviso">
            En reservas · falta {enLista(falta)}
          </span>
        )}
      </td>
      <td className="px-2 py-2 text-right whitespace-nowrap">
        {tuya && <span className="chip-tuya mr-1 align-middle">Tuya</span>}
        {editable && (
        <>
        <button
          type="button"
          onClick={onEditar}
          aria-label={`Editar la venta de ${v.nombre}`}
          title="Editar"
          className="rounded-lg px-2 py-1 text-tinta-suave hover:bg-arena-suave hover:text-tinta"
        >
          ✎
        </button>
        <button
          type="button"
          onClick={onBorrar}
          aria-label={`Borrar la venta de ${v.nombre}`}
          title="Borrar la venta"
          className="rounded-lg px-1.5 py-1 text-tinta-suave hover:bg-ocupada-suave hover:text-ocupada"
        >
          <svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />
          </svg>
        </button>
        </>
        )}
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------- hoja de venta

// Las restricciones de una venta al lado del nombre (hasta 3; si hay más, 2 y «+N»).
function IconosDieta({ dieta, otra }: { dieta: Dieta[]; otra?: string | null }) {
  const visibles = dieta.length > 3 ? dieta.slice(0, 2) : dieta;
  const texto = textoDieta(dieta, otra);
  return (
    <span className="inline-flex flex-none items-center gap-2.5 py-0.5 pr-1" title={texto} role="img" aria-label={`Restricciones: ${texto}`}>
      {visibles.map((d) => (
        <CirculoDieta key={d.tipo} tipo={d.tipo} cantidad={d.cantidad} size={18} />
      ))}
      {dieta.length > visibles.length && <span className="text-[11px] font-bold text-tinta-suave">+{dieta.length - visibles.length}</span>}
    </span>
  );
}

function HojaVenta({
  datos,
  venta,
  onCerrar,
  onGuardada,
  onBorrar,
}: {
  datos: VentasEvento;
  venta: VentaEvento | null;
  onCerrar: () => void;
  onGuardada: (d: VentasEvento, texto: string) => void;
  onBorrar?: () => void;
}) {
  const { evento, vendedores } = datos;
  const [nombre, setNombre] = useState(venta?.nombre ?? "");
  const [telefono, setTelefono] = useState(venta?.telefono ?? "");
  const [cant, setCant] = useState({ adultos: venta?.adultos ?? 2, menores: venta?.menores ?? 0, sinCargo: venta?.sinCargo ?? 0 });
  const [metodo, setMetodo] = useState(venta?.metodoPago ?? "");
  const [tipoPago, setTipoPago] = useState<"total" | "sena">(venta && venta.pagado > 0 && venta.saldo > 0 ? "sena" : "total");
  const [sena, setSena] = useState(venta && venta.saldo > 0 && venta.pagado > 0 ? String(venta.pagado) : "");
  const [factura, setFactura] = useState(venta?.facturaEnviada ?? false);
  const [huesped, setHuesped] = useState(venta?.huesped ?? false);
  // Si escriben «Hab. …» en el teléfono se propone «Huésped», salvo que ya lo
  // hayan tocado a mano.
  const huespedTocado = useRef(venta !== null);
  const [tarjeta, setTarjeta] = useState(venta?.tarjetaEntregada ?? false);
  const [vendedorId, setVendedorId] = useState<number>(venta?.vendedorId ?? 0);
  const [comentarios, setComentarios] = useState(venta?.comentarios ?? "");
  // Restricciones dietarias (tipo → personas; 0 = «?»), como en la planilla.
  const [dieta, setDieta] = useState<Partial<Record<TipoDieta, number>>>(() => Object.fromEntries((venta?.dieta ?? []).map((d) => [d.tipo, d.cantidad])));
  const [dietaOtra, setDietaOtra] = useState(venta?.dietaOtra ?? "");
  // Al editar, los pagos van uno por uno (cada uno con su medio): se pueden
  // quitar y registrar uno nuevo (el saldo, otra parte de la seña…).
  const pagosAntes = venta?.pagos ?? [];
  const [quitar, setQuitar] = useState<number[]>([]);
  const [nuevoMetodo, setNuevoMetodo] = useState("");
  const [nuevoMonto, setNuevoMonto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirmar } = useConfirm();

  // Datos sin guardar: se compara con lo que había al abrir la hoja. Con
  // algo cargado, tocar fuera de la hoja ya no la cierra (sacude el panel y
  // avisa), y Esc o «Cancelar» preguntan antes de descartar.
  const actual = JSON.stringify([nombre, telefono, cant, metodo, tipoPago, sena, factura, tarjeta, huesped, vendedorId, comentarios, quitar, nuevoMetodo, nuevoMonto, dieta, dietaOtra]);
  const [inicial] = useState(actual);
  const sucio = actual !== inicial;
  const [avisoSinGuardar, setAvisoSinGuardar] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const preguntando = useRef(false);
  // El toque en el fondo cuenta solo si empezó en el fondo: si se arrastra
  // desde un campo (por ej. seleccionando texto) y se suelta afuera, no.
  const toqueEnFondo = useRef(false);

  const total = cant.adultos * evento.precioAdulto + cant.menores * evento.precioMenor;
  const senaNum = leerPlata(sena);
  const pagosQuedan = pagosAntes.filter((p) => !quitar.includes(p.id));
  const pagadoAntes = pagosQuedan.reduce((t, p) => t + p.monto, 0);
  const nuevoMontoNum = leerPlata(nuevoMonto);
  // Venta nueva: lo que se eligió arriba. Al editar: los pagos que quedan
  // más el que se está registrando.
  const pagado = venta
    ? pagadoAntes + (nuevoMetodo ? nuevoMontoNum ?? 0 : 0)
    : !metodo
      ? 0
      : tipoPago === "total"
        ? total
        : senaNum ?? 0;
  const responsables = vendedores.filter((x) => x.activo || x.id === venta?.vendedorId);
  const comensales = cant.adultos + cant.menores + cant.sinCargo;
  const topeDieta = Math.min(MAX_POR_DIETA, Math.max(1, comensales));
  // En el orden de la lista y sin pasar de los comensales.
  const listaDieta: Dieta[] = DIETAS.filter((d) => dieta[d.tipo] !== undefined).map((d) => ({ tipo: d.tipo, cantidad: Math.min(dieta[d.tipo]!, topeDieta) }));
  const otraDieta = dieta.otra !== undefined ? dietaOtra.trim() || null : null;

  function cambiarDieta(tipo: TipoDieta, valor: number | null) {
    setDieta((d) => {
      const n = { ...d };
      if (valor === null) delete n[tipo];
      else n[tipo] = Math.max(0, Math.min(topeDieta, valor));
      return n;
    });
  }

  const intentarCerrar = useCallback(async () => {
    if (!sucio) {
      onCerrar();
      return;
    }
    if (preguntando.current) return;
    preguntando.current = true;
    const salir = await confirmar("Tenés datos cargados en esta venta que no se guardaron. ¿Salir sin guardar?", {
      textoConfirmar: "Salir sin guardar",
      textoCancelar: "Seguir cargando",
    });
    preguntando.current = false;
    if (salir) onCerrar();
  }, [sucio, onCerrar, confirmar]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") void intentarCerrar();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [intentarCerrar]);

  function tocarFondo() {
    if (!sucio) {
      onCerrar();
      return;
    }
    setAvisoSinGuardar(true);
    // Se sacude sin volver a montar el panel (no pierde el foco ni el scroll).
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!quieto)
      panel.current?.animate(
        [{ transform: "none" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(-4px)" }, { transform: "translateX(3px)" }, { transform: "none" }],
        { duration: 420, easing: "ease-in-out" },
      );
  }

  async function guardar() {
    if (nombre.trim().length < 2) {
      setError("Poné el nombre de quien compra.");
      return;
    }
    if (!venta && metodo && tipoPago === "sena" && (senaNum === null || senaNum <= 0)) {
      setError("Poné el monto de la seña.");
      return;
    }
    if (venta && nuevoMetodo && (nuevoMontoNum === null || nuevoMontoNum <= 0)) {
      setError("Poné el monto del pago.");
      return;
    }
    if (venta && !nuevoMetodo && nuevoMontoNum !== null && nuevoMontoNum > 0) {
      setError("Elegí el medio del pago.");
      return;
    }
    if (venta && pagado > total) {
      setError(`Lo pagado (${plata(pagado)}) supera el total de la venta.`);
      return;
    }
    const cambios: CambiosVenta = {
      nombre: nombre.trim(),
      telefono: telefono.trim(),
      ...cant,
      ...(venta
        ? {
            ...(quitar.length > 0 ? { quitarPagos: quitar } : {}),
            ...(nuevoMetodo && nuevoMontoNum ? { nuevoPago: { monto: nuevoMontoNum, metodoPago: nuevoMetodo } } : {}),
          }
        : { metodoPago: metodo, pagado }),
      facturaEnviada: factura,
      tarjetaEntregada: tarjeta,
      huesped,
      vendedorId,
      comentarios: comentarios.trim(),
      dieta: listaDieta,
      dietaOtra: otraDieta,
    };
    setGuardando(true);
    try {
      const d = venta ? await patchVenta(venta.id, cambios) : await crearVenta(evento.id, cambios);
      const enReservas = pagado > 0;
      onGuardada(d, venta ? "Venta guardada" : enReservas ? "Venta guardada: ya está en Reservas" : "Venta guardada (sin pago todavía)");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo guardar la venta");
    } finally {
      setGuardando(false);
    }
  }

  const contadores: { k: keyof typeof cant; t: string; s: string; min: number }[] = [
    { k: "adultos", t: "Adultos", s: `Desde ${evento.edadMenuInfantil} años · ${plata(evento.precioAdulto)}`, min: 0 },
    { k: "menores", t: "Menú infantil", s: `De ${evento.edadSinCargo} a ${evento.edadMenuInfantil - 1} años · ${plata(evento.precioMenor)}`, min: 0 },
    { k: "sinCargo", t: `Menores de ${evento.edadSinCargo}`, s: "Sin cargo", min: 0 },
  ];

  return (
    <div
      className="venta-fondo fixed inset-0 z-40 flex justify-end bg-tinta/30 backdrop-blur-[6px]"
      onPointerDown={(e) => {
        toqueEnFondo.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && toqueEnFondo.current) tocarFondo();
        toqueEnFondo.current = false;
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={venta ? "Editar venta" : "Nueva venta"}
        className="venta-hoja grid h-full w-full max-w-[440px] grid-rows-[auto_1fr_auto] gap-3.5 bg-superficie p-5 shadow-2xl"
      >
        <div>
          <h3 className="text-lg font-bold">{venta ? "Editar venta" : "Nueva venta"}</h3>
          <small className="text-tinta-suave">{evento.nombre}</small>
          {avisoSinGuardar && (
            <p role="status" className="mt-2 rounded-lg bg-aviso-suave px-3 py-2 text-[12.5px] font-semibold text-aviso">
              Tenés datos sin guardar. Tocá «Guardar venta», o «Cancelar» para descartarlos.
            </p>
          )}
        </div>
        <div className="grid content-start gap-3.5 overflow-y-auto pr-0.5">
          {error && <div className="rounded-lg bg-ocupada-suave px-3 py-2 text-[13px] text-ocupada">{error}</div>}
          <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
            Apellido y nombre
            <input id="venta-nombre" autoFocus className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta" placeholder="Ej: Gómez, Laura" value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
            Teléfono o habitación
            <input id="venta-tel" className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta" placeholder="11 5555-5555 o Hab. 210" value={telefono} maxLength={30} onChange={(e) => {
                setTelefono(e.target.value);
                if (!huespedTocado.current) setHuesped(/^\s*hab/i.test(e.target.value));
              }}
            />
          </label>
          <div className="grid gap-1.5">
            <span className="text-xs font-semibold text-tinta-suave">Comensales</span>
            {contadores.map(({ k, t, s, min }) => (
              <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl border border-borde/70 px-3 py-2">
                <span>
                  <b className="block text-[13.5px]">{t}</b>
                  <small className="text-[11.5px] text-tinta-suave">{s}</small>
                </span>
                <span className="inline-flex items-center gap-2">
                  <button type="button" aria-label={`Menos ${t}`} disabled={cant[k] <= min} onClick={() => setCant({ ...cant, [k]: cant[k] - 1 })} className="h-[30px] w-[30px] rounded-lg border border-borde font-extrabold disabled:opacity-40">
                    −
                  </button>
                  <output className="min-w-6 text-center text-base font-extrabold tabular-nums">{cant[k]}</output>
                  <button type="button" aria-label={`Más ${t}`} onClick={() => setCant({ ...cant, [k]: cant[k] + 1 })} className="h-[30px] w-[30px] rounded-lg border border-borde font-extrabold">
                    +
                  </button>
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-baseline justify-between rounded-xl bg-evento-suave px-3.5 py-2.5 text-evento-tinta">
            <span className="text-[13px]">Total · {cant.adultos + cant.menores + cant.sinCargo} comensales</span>
            <b className="text-[22px] tabular-nums">{plata(total)}</b>
          </div>
          {venta ? (
            <PagosDeLaVenta
              pagos={pagosAntes}
              quitar={quitar}
              onQuitar={(id) => setQuitar((q) => (q.includes(id) ? q.filter((x) => x !== id) : [...q, id]))}
              metodos={evento.metodosPago}
              nuevoMetodo={nuevoMetodo}
              nuevoMonto={nuevoMonto}
              onNuevoMetodo={(m) => {
                setNuevoMetodo(m);
                // Al elegir el medio, se propone el saldo (se puede cambiar).
                if (m && !nuevoMonto.trim() && total - pagadoAntes > 0) setNuevoMonto(formatoPlata(total - pagadoAntes));
                if (!m) setNuevoMonto("");
              }}
              onNuevoMonto={setNuevoMonto}
              pagadoAntes={pagadoAntes}
              pagado={pagado}
              total={total}
            />
          ) : (
            <>
            <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
              Método de pago
              <select id="venta-metodo" className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta" value={metodo} onChange={(e) => setMetodo(e.target.value)}>
                <option value="">Todavía no pagó</option>
                {[...evento.metodosPago, ...(metodo && !evento.metodosPago.includes(metodo) ? [metodo] : [])].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            {metodo && (
              <div className="grid gap-2 rounded-xl border border-borde/70 p-3">
                <div role="radiogroup" aria-label="Cuánto pagó" className="inline-flex w-fit gap-0.5 rounded-xl bg-arena-suave p-[3px]">
                  {(
                    [
                      ["total", "Pagó el total"],
                      ["sena", "Dejó una seña"],
                    ] as ["total" | "sena", string][]
                  ).map(([k, t]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={tipoPago === k}
                      onClick={() => setTipoPago(k)}
                      className={`rounded-lg px-3 py-1.5 text-[12.5px] font-semibold ${tipoPago === k ? "bg-superficie text-tinta shadow-sm" : "text-tinta-suave"}`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                {tipoPago === "sena" && (
                  <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
                    Monto de la seña
                    <input id="venta-sena" inputMode="decimal" className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta tabular-nums" placeholder="$ 0" value={sena} onChange={(e) => setSena(e.target.value)} />
                  </label>
                )}
                <p className="text-[12.5px] text-tinta-suave">
                  {tipoPago === "total" ? (
                    <>Pagado {plata(total)}: sin saldo.</>
                  ) : (
                    <>
                      Pagado {plata(senaNum ?? 0)} · <b className="text-aviso">falta {plata(Math.max(0, total - (senaNum ?? 0)))}</b>
                    </>
                  )}{" "}
                  Pasa a Reservas al guardar.
                </p>
              </div>
            )}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {huesped ? (
              <>
                <AlIngresar texto="Factura · al ingresar" />
                <AlIngresar texto="Tarjeta · al ingresar" />
              </>
            ) : (
              <>
                <Interruptor on={factura} si="Factura enviada" no="Factura no enviada" etiqueta="Factura enviada" onClick={() => setFactura(!factura)} />
                <Interruptor on={tarjeta} si="Tarjeta entregada" no="Tarjeta pendiente" etiqueta="Tarjeta entregada" onClick={() => setTarjeta(!tarjeta)} />
              </>
            )}
            <Interruptor
              on={huesped}
              si="Huésped"
              no="Huésped"
              tono="huesped"
              etiqueta="Huésped: se aloja en el hotel"
              onClick={() => {
                huespedTocado.current = true;
                setHuesped(!huesped);
              }}
            />
          </div>
          {huesped && (
            <p className="rounded-lg bg-huesped-suave px-3 py-2 text-[12.5px] text-huesped">
              <b className="block">Se aloja en el hotel{venta?.habitacion ? ` · habitación ${venta.habitacion}` : ""}</b>
              La factura y la tarjeta se le entregan cuando hace el ingreso: no quedan como pendientes. La habitación se carga en la planilla
              (columna Hab / Tel) cuando se sepa.
            </p>
          )}
          <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
            Responsable de la venta
            <select id="venta-responsable" className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta" value={vendedorId} onChange={(e) => setVendedorId(Number(e.target.value))}>
              <option value={0}>Sin asignar</option>
              <OpcionesResponsables responsables={responsables} />
            </select>
            {responsables.length === 0 && <small className="font-normal">Armá la lista en Configuración → Eventos → Responsables de venta.</small>}
          </label>
          <div className="grid gap-2 rounded-xl border border-borde/70 p-2.5" role="group" aria-labelledby="venta-dieta-t">
            <div className="flex items-baseline justify-between gap-2 text-xs font-semibold text-tinta-suave">
              <span id="venta-dieta-t">Restricciones dietarias</span>
              <span className="font-normal">{listaDieta.length === 0 ? "Ninguna" : listaDieta.length === 1 ? "1 marcada" : `${listaDieta.length} marcadas`}</span>
            </div>
            <GrillaDieta marcadas={dieta} tope={topeDieta} onCambiar={cambiarDieta} />
            {dieta.otra !== undefined && (
              <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
                ¿Cuál?
                <input id="venta-dieta-otra" className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta" placeholder="Ej. sin ajo" value={dietaOtra} maxLength={40} onChange={(e) => setDietaOtra(e.target.value)} />
              </label>
            )}
          </div>
          <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
            Comentarios
            <input id="venta-comentarios" className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta" placeholder="Ubicación, festejo, pedidos…" value={comentarios} maxLength={300} onChange={(e) => setComentarios(e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {onBorrar ? (
            <button type="button" onClick={onBorrar} className="rounded-lg border border-ocupada/40 px-3 py-2 text-[13px] font-bold text-ocupada hover:bg-ocupada-suave">
              Borrar venta
            </button>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <button type="button" onClick={() => void intentarCerrar()} className="rounded-lg border border-borde px-3.5 py-2 text-[13.5px] font-bold hover:bg-arena-suave">
              Cancelar
            </button>
            <button type="button" onClick={guardar} disabled={guardando} className="rounded-lg bg-evento px-3.5 py-2 text-[13.5px] font-bold text-white disabled:opacity-50">
              {guardando ? "Guardando…" : "Guardar venta"}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

// Opciones del responsable de una venta, agrupadas por Recepción y Salón.
function OpcionesResponsables({ responsables }: { responsables: Vendedor[] }) {
  return (
    <>
      {GRUPOS_VENDEDOR.map(({ grupo, nombre }) => {
        const del = responsables.filter((x) => x.grupo === grupo);
        return del.length === 0 ? null : (
          <optgroup key={grupo} label={nombre}>
            {del.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nombre}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

const formatoPlata = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short" });

// Al editar una venta: sus pagos, uno por uno con su medio (se pueden
// quitar), y para registrar uno nuevo. Lo que se quita o se agrega se guarda
// con «Guardar venta».
function PagosDeLaVenta({
  pagos,
  quitar,
  onQuitar,
  metodos,
  nuevoMetodo,
  nuevoMonto,
  onNuevoMetodo,
  onNuevoMonto,
  pagadoAntes,
  pagado,
  total,
}: {
  pagos: PagoVenta[];
  quitar: number[];
  onQuitar: (id: number) => void;
  metodos: string[];
  nuevoMetodo: string;
  nuevoMonto: string;
  onNuevoMetodo: (m: string) => void;
  onNuevoMonto: (m: string) => void;
  pagadoAntes: number;
  pagado: number;
  total: number;
}) {
  const saldo = Math.max(0, total - pagado);
  const falta = Math.max(0, total - pagadoAntes);
  return (
    <div className="grid gap-2">
      <span className="text-xs font-semibold text-tinta-suave">Pagos</span>
      <div className="grid gap-1.5 rounded-xl border border-borde/70 p-3">
        {pagos.length === 0 ? (
          <p className="text-[12.5px] text-tinta-suave">Todavía no pagó nada.</p>
        ) : (
          <ul className="grid gap-1">
            {pagos.map((p) => {
              const sale = quitar.includes(p.id);
              return (
                <li key={p.id} className={`flex items-center gap-2 text-[13px] ${sale ? "text-tinta-suave line-through" : ""}`}>
                  <span className="min-w-0 flex-1 truncate">
                    <b className="font-semibold">{p.metodoPago}</b>
                    <small className="ml-1.5 text-[11.5px] text-tinta-suave no-underline">{fechaCorta(p.fecha)}</small>
                  </span>
                  <b className="tabular-nums">{plata(p.monto)}</b>
                  <button
                    type="button"
                    onClick={() => onQuitar(p.id)}
                    aria-label={sale ? `No quitar el pago de ${plata(p.monto)}` : `Quitar el pago de ${plata(p.monto)} por ${p.metodoPago}`}
                    title={sale ? "Deshacer" : "Quitar este pago"}
                    className="rounded-md px-1.5 py-0.5 text-xs font-bold text-tinta-suave no-underline hover:bg-arena-suave hover:text-tinta"
                  >
                    {sale ? "Deshacer" : "✕"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,130px)] gap-2 border-t border-borde/60 pt-2.5">
          <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
            {pagos.length === 0 ? "Registrar el pago" : "Registrar otro pago"}
            <select
              id="venta-nuevo-metodo"
              className="w-full min-w-0 rounded-lg border border-borde bg-superficie px-3 py-2 text-sm text-tinta"
              value={nuevoMetodo}
              onChange={(e) => onNuevoMetodo(e.target.value)}
            >
              <option value="">{falta > 0 ? "Elegí el medio…" : "Sin pagos nuevos"}</option>
              {metodos.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
            Monto
            <input
              id="venta-nuevo-monto"
              inputMode="decimal"
              disabled={!nuevoMetodo}
              className="w-full min-w-0 rounded-lg border border-borde bg-superficie px-3 py-2 text-right text-sm text-tinta tabular-nums disabled:opacity-50"
              placeholder="$ 0"
              value={nuevoMonto}
              onChange={(e) => onNuevoMonto(e.target.value)}
            />
          </label>
        </div>
        <p className="text-[12.5px] text-tinta-suave">
          Pagado {plata(pagado)} de {plata(total)}
          {saldo > 0 ? (
            <>
              {" "}
              · <b className="text-aviso">falta {plata(saldo)}</b>
            </>
          ) : (
            ": sin saldo."
          )}
          {pagado > 0 && pagadoAntes === 0 ? " Pasa a Reservas al guardar." : ""}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- estadísticas

function Estadisticas({ datos, ver, aBorde = false }: { datos: VentasEvento; ver: boolean; aBorde?: boolean }) {
  const { ventas, vendedores } = datos;
  // Montos tapados hasta tocar «Ver totales» (ver PanelVentas).
  const dinero = (n: number) => (ver ? plata(n) : OCULTO);

  const general = useMemo(() => {
    const pagadas = ventas.filter(estaPagada);
    return {
      ventas: ventas.length,
      adultos: ventas.reduce((t, v) => t + v.adultos, 0),
      menores: ventas.reduce((t, v) => t + v.menores, 0),
      sinCargo: ventas.reduce((t, v) => t + v.sinCargo, 0),
      vendido: ventas.reduce((t, v) => t + v.total, 0),
      cobrado: ventas.reduce((t, v) => t + v.pagado, 0),
      porCobrar: ventas.reduce((t, v) => t + Math.max(0, v.total - v.pagado), 0),
      pagadas: pagadas.length,
      promedio: ventas.length ? ventas.reduce((t, v) => t + v.total, 0) / ventas.length : 0,
    };
  }, [ventas]);

  const grupos = useMemo(() => porGrupo(ventas, vendedores), [ventas, vendedores]);
  const medios = useMemo(() => porMedio(ventas), [ventas]);
  const cantidadPagos = medios.reduce((t, m) => t + m.pagos, 0);

  if (ventas.length === 0) return null;
  const comensales = general.adultos + general.menores + general.sinCargo;

  return (
    <section aria-label="Estadísticas del evento" className={`grid gap-4 ${aBorde ? "ve-estadisticas" : "rounded-2xl border border-borde bg-superficie p-4.5"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15.5px] font-bold">Estadísticas del evento</h3>
        <small className="text-xs text-tinta-suave">Cuentan todas las ventas cargadas, pagadas o no.</small>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        <Dato t="Ventas" v={String(general.ventas)} s={`${general.pagadas} pagadas`} />
        <Dato t="Comensales" v={String(comensales)} s={`${general.adultos} adultos · ${general.menores} inf. · ${general.sinCargo} s/c`} />
        <Dato t="Total vendido" v={dinero(general.vendido)} />
        <Dato t="Cobrado" v={dinero(general.cobrado)} s={general.vendido ? `${Math.round((general.cobrado / general.vendido) * 100)}% del total` : undefined} />
        <Dato t="Por cobrar" v={dinero(general.porCobrar)} s="Saldos de señas y ventas sin pagar" tono={general.porCobrar > 0 ? "aviso" : undefined} />
        <Dato t="Promedio por venta" v={dinero(general.promedio)} />
      </dl>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <h4 className="mb-2 text-[13px] font-bold">Por grupo y responsable</h4>
          <div className="mb-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-arena-suave" aria-hidden>
            {grupos.map((g) => (
              <i key={g.grupo} className={`block h-full ${COLOR_GRUPO[g.grupo]}`} style={{ width: `${(g.vendido / Math.max(1, general.vendido)) * 100}%` }} />
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-[13px]">
              <thead>
                <tr className="border-b-2 border-borde/70 text-left text-[10.5px] tracking-[0.06em] text-tinta-suave uppercase">
                  <th className="py-1.5 pr-2">Grupo / nombre</th>
                  <th className="px-2 py-1.5 text-right">Ventas</th>
                  <th className="px-2 py-1.5 text-right">Comensales</th>
                  <th className="px-2 py-1.5 text-right">Vendido</th>
                  <th className="px-2 py-1.5 text-right">% vendido</th>
                  <th className="px-2 py-1.5 text-right">Cobrado</th>
                </tr>
              </thead>
              {grupos.map((g) => (
                <tbody key={g.grupo}>
                  <tr className="border-b border-borde/60 bg-arena-suave/50">
                    <td className="py-2 pr-2">
                      <span className="flex items-center gap-2 font-bold">
                        <i aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${COLOR_GRUPO[g.grupo]}`} />
                        {g.nombre}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right font-bold tabular-nums">{g.ventas}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{g.comensales}</td>
                    <td className="px-2 py-2 text-right font-bold tabular-nums">{dinero(g.vendido)}</td>
                    <td className="px-2 py-2 text-right font-extrabold tabular-nums">{porcentaje(g.vendido, general.vendido)}%</td>
                    <td className="px-2 py-2 text-right font-bold tabular-nums">{dinero(g.cobrado)}</td>
                  </tr>
                  {g.grupo !== "sin" &&
                    g.personas.map((p) => (
                      <tr key={p.id} className="border-b border-borde/40">
                        <td className="py-1.5 pr-2 pl-5">
                          <span className="flex items-center gap-2">
                            <i aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} />
                            {p.nombre}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{p.ventas}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{p.comensales}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{dinero(p.vendido)}</td>
                        <td className="px-2 py-1.5 text-right text-tinta-suave tabular-nums" title="Del total del grupo">
                          {porcentaje(p.vendido, g.vendido)}% del grupo
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{dinero(p.cobrado)}</td>
                      </tr>
                    ))}
                  {g.grupo !== "sin" && g.personas.length === 0 && (
                    <tr className="border-b border-borde/40">
                      <td colSpan={6} className="py-1.5 pl-5 text-[12.5px] text-tinta-suave">
                        Sin ventas
                      </td>
                    </tr>
                  )}
                </tbody>
              ))}
              <tfoot>
                <tr className="text-tinta-suave">
                  <td className="py-2 pr-2 font-bold">Total</td>
                  <td className="px-2 py-2 text-right font-bold tabular-nums">{general.ventas}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{comensales}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{dinero(general.vendido)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">100%</td>
                  <td className="px-2 py-2 text-right font-bold tabular-nums">{dinero(general.cobrado)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
        <div className="min-w-0">
          <h4 className="mb-2 text-[13px] font-bold">Recaudado por medio de pago</h4>
          {medios.length === 0 ? (
            <p className="text-[13px] text-tinta-suave">Todavía no hay pagos.</p>
          ) : (
            <ul className="grid gap-2">
              {medios.map((m) => (
                <li key={m.metodo} className="grid gap-1 border-b border-borde/40 pb-2 text-[13px]">
                  <span className="flex items-center justify-between gap-2">
                    <span>
                      {m.metodo}{" "}
                      <small className="text-tinta-suave">
                        · {m.pagos === 1 ? "1 pago" : `${m.pagos} pagos`} · {porcentaje(m.cobrado, general.cobrado)}%
                      </small>
                    </span>
                    <b className="tabular-nums">{dinero(m.cobrado)}</b>
                  </span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-arena-suave" aria-hidden>
                    <i
                      className="block h-full rounded-full"
                      style={{ width: `${(m.cobrado / Math.max(1, general.cobrado)) * 100}%`, background: "linear-gradient(90deg, var(--color-arena), var(--color-oro))" }}
                    />
                  </span>
                </li>
              ))}
              <li className="flex items-center justify-between gap-2 pt-0.5 text-[13px] font-extrabold">
                <span>
                  Total recaudado <small className="font-normal text-tinta-suave">· {cantidadPagos === 1 ? "1 pago" : `${cantidadPagos} pagos`}</small>
                </span>
                <span className="tabular-nums">{dinero(general.cobrado)}</span>
              </li>
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function Dato({ t, v, s, tono }: { t: string; v: string; s?: string; tono?: "aviso" }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-tinta-suave">{t}</dt>
      <dd className={`text-lg font-extrabold tabular-nums ${tono === "aviso" ? "text-aviso" : ""}`}>{v}</dd>
      {s && <dd className="truncate text-[11.5px] text-tinta-suave">{s}</dd>}
    </div>
  );
}
