"use client";

import { useEffect, useRef, useState } from "react";
import { ResumenDieta } from "./Dieta";
import TurnoCerrado, { Persiana } from "./TurnoCerrado";
import { ApiError, crearReserva, reducirSalonPorTurno, toggleCierre } from "@/lib/api";
import { getRol } from "@/lib/auth";
import type { Espera, FechaCerradaWeb, Mesa, Salon, Turno, TurnoData } from "@/lib/types";
import { excedioTolerancia, toleranciaDe } from "@/lib/tolerancia";
import EsperaPanel from "./EsperaPanel";
import MesasPanel from "./MesasPanel";
import ReservaRow from "./ReservaRow";
import { useArrastreReservas } from "./ArrastreReservas";
import { useConfirm } from "./ConfirmProvider";
import { BotonCierreWeb, FranjaCierreWeb } from "./CierreWeb";
import { numerosDeLlegada } from "@/lib/llegada";
import SectoresTurnoModal from "./SectoresTurno";
import { CabeceraEvento, PanelVentas, SinPagarEnReservas, useVentasEvento, type FiltroVentas, type PestanaEvento } from "./VentasEvento";
import { todayISO } from "@/lib/date";
import { claveTurnoVentas, tomarPedidoVentas } from "@/lib/irAVentas";
import { totalesDesglose } from "@/lib/desglose";
import { punterasDelTurno, sumaPunteras } from "@/lib/punteras";
import UbicacionesEvento from "./UbicacionesEvento";

interface Props {
  titulo: string;
  fecha: string;
  turno: Turno;
  salonId: number;
  salones: Salon[];
  data: TurnoData;
  mesas: Mesa[];
  espera: Espera[];
  admin: boolean;
  onEsperaActualizada: (lista: Espera[]) => void;
  // Fecha sin reservas web de este dia (si hay), y avisar cuando cambia.
  cierreWeb?: FechaCerradaWeb | null;
  onCierreWebCambio?: () => void;
}

export default function ShiftSection({
  titulo,
  fecha,
  turno,
  salonId,
  salones,
  data,
  mesas,
  espera,
  admin,
  onEsperaActualizada,
  cierreWeb = null,
  onCierreWebCambio = () => {},
}: Props) {
  const { confirmar, preguntar } = useConfirm();
  const { reservas, totalPax, totalAsistio, mesasOcupadas } = data;
  // Infantiles y sillas altas del turno (ver lib/desglose.ts).
  const desgloseTurno = totalesDesglose(reservas);

  // Al reabrir el turno, la persiana sube sobre la planilla (TurnoCerrado).
  const [subiendo, setSubiendo] = useState(false);
  const estabaCerrado = useRef(data.estaCerrado);
  const claveTurno = `${fecha}-${turno}-${salonId}`;
  const claveAnterior = useRef(claveTurno);
  useEffect(() => {
    const mismoTurno = claveAnterior.current === claveTurno;
    claveAnterior.current = claveTurno;
    if (mismoTurno && estabaCerrado.current && !data.estaCerrado) {
      setSubiendo(true);
      const id = setTimeout(() => setSubiendo(false), 800);
      estabaCerrado.current = data.estaCerrado;
      return () => clearTimeout(id);
    }
    estabaCerrado.current = data.estaCerrado;
  }, [data.estaCerrado, claveTurno]);

  // Evento con menú especial (ver components/VentasEvento.tsx): pestañas
  // Reservas / Ventas. Arranca en Ventas antes del día y en Reservas el día
  // del evento; se acuerda de la elegida mientras se mira ese evento.
  const evento = data.evento ?? null;
  const ventasEvento = useVentasEvento(evento, fecha, turno, salonId);
  const [pestanaElegida, setPestanaElegida] = useState<{ eventoId: number; pestana: PestanaEvento } | null>(null);
  const pestana: PestanaEvento =
    evento && pestanaElegida?.eventoId === evento.id ? pestanaElegida.pestana : fecha > todayISO() ? "ventas" : "reservas";
  // Filtro de Ventas y «Ver totales»: los comparten la tarjeta del evento y
  // la pestaña Ventas. Los totales se vuelven a tapar al cambiar de pestaña.
  // Los totales van atados al evento: al pasar a otro día arrancan tapados.
  const [filtroVentas, setFiltroVentas] = useState<FiltroVentas>("todas");
  const [totalesVistos, setTotalesVistos] = useState<number | null>(null);
  const verTotales = evento !== null && totalesVistos === evento.id;
  const setVerTotales = (v: boolean) => setTotalesVistos(v && evento ? evento.id : null);
  const elegirPestana = (p: PestanaEvento) => {
    if (!evento) return;
    if (p !== pestana) setVerTotales(false);
    setPestanaElegida({ eventoId: evento.id, pestana: p });
  };
  // Reservas del evento que todavía no tienen mesa (pestaña Ubicaciones).
  const sinMesa = reservas.filter((r) => ((r.pax ?? 0) > 0 || !!r.nombre?.trim()) && r.mesaIds.length === 0).length;
  // Llegó desde Eventos con «Ver ventas» o «+ Cargar venta» (lib/irAVentas.ts).
  const [abrirNueva, setAbrirNueva] = useState(false);
  const eventoId = evento?.id ?? null;
  useEffect(() => {
    if (eventoId === null) return;
    const p = tomarPedidoVentas(claveTurnoVentas(fecha, turno, salonId));
    if (!p) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPestanaElegida({ eventoId, pestana: "ventas" });
    if (p.nueva) setAbrirNueva(true);
  }, [eventoId, fecha, turno, salonId]);
  const [enviandoCierre, setEnviandoCierre] = useState(false);
  // Día con evento: todo de borde a borde de la pantalla (pedido del
  // 22/12/2026): la tarjeta del evento arriba y debajo la pestaña elegida.
  const cabecera = evento ? (
    <CabeceraEvento
      evento={evento}
      fecha={fecha}
      titulo={titulo}
      pestana={pestana}
      onPestana={elegirPestana}
      reservas={reservas.length}
      ventas={ventasEvento.datos?.ventas ?? null}
      sinUbicar={sinMesa > 0 ? sinMesa : null}
      verTotales={verTotales}
      onFiltroVentas={(f) => {
        setFiltroVentas(f);
        elegirPestana("ventas");
      }}
    />
  ) : null;

  // "Reducir salón" (ver ReduccionesController del lado del backend): sacar
  // de circulación algunas mesas LIBRES de este turno puntual cuando hay
  // poco personal, sin tocar la estructura real del salón — vuelven a verse
  // normal solo, en cualquier otro turno o día. Las mesas ya reducidas
  // llegan marcadas (mesa.reducida) dentro del mismo prop "mesas" de
  // siempre (ver DiaService/MesaDto), MesasPanel.tsx las saca de "Mesas
  // disponibles" por su cuenta.
  const [reduciendoSalon, setReduciendoSalon] = useState(false);
  const [mesasAReducir, setMesasAReducir] = useState<Set<number>>(new Set());
  const [enviandoReduccion, setEnviandoReduccion] = useState(false);
  const [errorReduccion, setErrorReduccion] = useState<string | null>(null);
  const mesasReducidasActuales = mesas.filter((m) => m.reducida);

  // Sectores del salón (Bodega, Terraza...): si tiene, «Reducir salón» pasa a
  // ser «Sectores» (ver components/SectoresTurno.tsx); las mesas sueltas se
  // siguen pudiendo reducir desde ahí («Ajustar mesas una por una»).
  const sectores = data.sectores ?? [];
  const [viendoSectores, setViendoSectores] = useState(false);
  const sectoresNoAbiertos = sectores.filter((s) => s.estado !== "abierto");
  const mesasDeSectoresCerrados = new Set(sectores.filter((s) => s.estado === "cerrado").flatMap((s) => s.mesaIds));
  const reducidasSueltas = mesasReducidasActuales.filter((m) => !mesasDeSectoresCerrados.has(m.id));
  // Candidatas para el modal: cualquier mesa de este turno que no esté
  // ocupada por una reserva real ni por un walk-in — da igual si ya está
  // reducida (hay que poder destildarla para devolverla a circulación), lo
  // único que no tiene sentido es ofrecer una mesa que ya tiene gente.
  const candidatasReduccion = mesas.filter(
    (m) => !mesasOcupadas.includes(m.id) && !data.mesasWalkIn.includes(m.id),
  );

  // Reloj compartido para el aviso de tolerancia (ver ReservaRow.tsx / lib/
  // tolerancia.ts): un solo timer acá en vez de uno por fila, y también
  // alimenta el contador del encabezado de abajo. 30s alcanza de sobra para
  // un aviso que se dispara recien a los 15 minutos.
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setAhora(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  // Minutos de tolerancia de este salón (Admin → Salones).
  const tolerancia = toleranciaDe(salones.find((s) => s.id === salonId));
  const reservasFueraDeTolerancia = reservas.filter((r) => excedioTolerancia(r, ahora, tolerancia)).length;

  // Arrastrar una reserva a otra fila vacia (cambio de horario).
  const { arrastre, capas: capasArrastre } = useArrastreReservas(reservas);

  // Número de llegada de cada reserva (columna «Recibida», ver lib/llegada.ts).
  const numeros = numerosDeLlegada(reservas);

  // Aviso de sobreventa: cuando el pax reservado de este turno llega al 80%
  // de la capacidad total del salon (todas las mesas, bases y divisiones),
  // conviene que el staff lo note antes de que se termine de llenar. Resta
  // las mesas reducidas (ver más arriba): si se achicó el salón a propósito
  // por poco personal, el techo real para este turno es ese, no el de
  // siempre.
  // Las punteras que se sumaron solas (ver lib/punteras.ts) también son
  // lugares: si no, una reserva de 5 en una mesa de 4 la haría pasar del 100%.
  const mesasEnCirculacion = mesas.filter((m) => !m.reducida);
  const capacidadSalon =
    mesasEnCirculacion.reduce((acc, m) => acc + m.capacidad, 0) + sumaPunteras(punterasDelTurno(reservas, mesasEnCirculacion));
  const porcentajeOcupacion = capacidadSalon > 0 ? Math.round((totalPax / capacidadSalon) * 100) : 0;
  const cercaDeLlenarse = capacidadSalon > 0 && totalPax / capacidadSalon >= 0.8;

  async function onCerrar() {
    const motivo = await preguntar(
      `¿Por qué se cierra "${titulo}"? (opcional, dejá vacío si no hace falta)`,
    );
    if (motivo === null) return; // canceló

    const otrosSalones = salones.filter((s) => s.id !== salonId);
    const cerrarTodos =
      otrosSalones.length > 0 &&
      (await confirmar(
        `¿Cerrar "${titulo}" también en los demás salones (${otrosSalones.map((s) => s.nombre).join(", ")})?`,
        { textoConfirmar: "Sí", textoCancelar: "No" },
      ));

    setEnviandoCierre(true);
    try {
      const idsObjetivo = cerrarTodos ? salones.map((s) => s.id) : [salonId];
      await Promise.all(idsObjetivo.map((id) => toggleCierre(fecha, turno, id, motivo || undefined, true)));
    } catch {
      // el usuario ya ve el estado sin cambios si algo falla
    } finally {
      setEnviandoCierre(false);
    }
  }

  async function onReabrir() {
    const texto = data.cerradoPorSalon
      ? `¿Abrir "${titulo}" igual este día? Este salón normalmente no abre este turno.`
      : `¿Reabrir "${titulo}"? Vuelve a aceptar reservas.`;
    if (!(await confirmar(texto))) return;
    setEnviandoCierre(true);
    try {
      await toggleCierre(fecha, turno, salonId, undefined, false);
    } catch {
      // idem onCerrar
    } finally {
      setEnviandoCierre(false);
    }
  }

  function onAbrirReducir() {
    // Arranca con las que ya estaban reducidas tildadas, para poder tanto
    // sumar como sacar reducciones en esta misma confirmación.
    setMesasAReducir(new Set(mesasReducidasActuales.map((m) => m.id)));
    setErrorReduccion(null);
    setReduciendoSalon(true);
  }

  function onToggleMesaAReducir(mesaId: number) {
    setMesasAReducir((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(mesaId)) siguiente.delete(mesaId);
      else siguiente.add(mesaId);
      return siguiente;
    });
  }

  async function onConfirmarReducir() {
    setEnviandoReduccion(true);
    setErrorReduccion(null);
    try {
      await reducirSalonPorTurno(fecha, turno, salonId, [...mesasAReducir]);
      setReduciendoSalon(false);
    } catch (e) {
      setErrorReduccion(e instanceof ApiError ? e.message : "No se pudo reducir el salón");
    } finally {
      setEnviandoReduccion(false);
    }
  }

  if (data.estaCerrado) {
    return (
      <TurnoCerrado
        key={`${fecha}-${turno}-${salonId}`}
        titulo={titulo}
        turno={turno}
        motivo={data.motivoCierre}
        porSalon={!!data.cerradoPorSalon}
        salon={salones.find((s) => s.id === salonId)}
        admin={admin}
        enviando={enviandoCierre}
        onReabrir={onReabrir}
      />
    );
  }

  if (evento && (pestana === "ventas" || pestana === "ubicaciones")) {
    const contenido =
      pestana === "ventas" ? (
        <PanelVentas
          datos={ventasEvento.datos}
          onDatos={ventasEvento.setDatos}
          error={ventasEvento.error}
          abrirNueva={abrirNueva}
          onNuevaAbierta={() => setAbrirNueva(false)}
          sinNumeros
          aBorde
          filtro={filtroVentas}
          onFiltro={setFiltroVentas}
          verTotales={verTotales}
          onVerTotales={setVerTotales}
        />
      ) : (
        <div className="ev-ubicaciones">
          <UbicacionesEvento evento={evento} fecha={fecha} turno={turno} salones={salones} data={data} admin={admin} />
        </div>
      );
    return (
      <section className="ev-pagina">
        {cabecera}
        {contenido}
      </section>
    );
  }

  return (
    <section className={evento ? "ev-pagina" : undefined}>
      {cabecera}
      <div className={evento ? "ev-reservas" : "grid grid-cols-1 gap-5 lg:grid-cols-[1fr_260px]"}>
        <div className={evento ? "ev-planilla relative" : "relative overflow-hidden rounded-2xl border border-borde bg-superficie p-4.5 shadow-sm"}>
          {subiendo && <Persiana subiendo />}
          <div className={`mb-3 flex items-center justify-between gap-2 ${evento ? "" : "border-l-4 border-arena pl-2.5"}`}>
            {!evento && <h2 className="text-base tracking-wide uppercase">{titulo}</h2>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {admin && (
                <>
                  {!evento && <BotonCierreWeb fecha={fecha} turno={turno} tituloTurno={titulo} cierre={cierreWeb} onCambio={onCierreWebCambio} />}
                  {sectores.length > 0 ? (
                    <button
                      onClick={() => setViendoSectores(true)}
                      className="rounded-lg border border-borde px-2.5 py-1 text-xs text-tinta-suave hover:border-arena hover:text-tinta"
                    >
                      {sectoresNoAbiertos.length > 0 ? `Sectores (${sectoresNoAbiertos.length})` : "Sectores"}
                    </button>
                  ) : (
                    <button
                      onClick={onAbrirReducir}
                      className="rounded-lg border border-borde px-2.5 py-1 text-xs text-tinta-suave hover:border-arena hover:text-tinta"
                    >
                      {mesasReducidasActuales.length > 0
                        ? `Reducir salón (${mesasReducidasActuales.length})`
                        : "Reducir salón"}
                    </button>
                  )}
                  <button
                    onClick={onCerrar}
                    disabled={enviandoCierre}
                    className="rounded-lg border border-borde px-2.5 py-1 text-xs text-tinta-suave hover:border-ocupada hover:text-ocupada disabled:opacity-50"
                  >
                    Cerrar turno
                  </button>
                </>
              )}
            </div>
          </div>

          {!admin && (
            <div className="aviso-staff mb-3" role="note">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="5" y="11" width="14" height="9" rx="2" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
              <span>
                <b>Usuario {getRol() === "recepcion" ? "Recepción" : "Staff"}.</b> Podés cargar reservas en las filas vacías y cambiar o vaciar las que cargaste vos (las marcadas «Tuya»).
                Las reservas de otros usuarios quedan en gris y bloqueadas: para cambiarlas, o para mesas y tildes, pedíselo a un administrador.
              </span>
            </div>
          )}

          {evento ? (
            <>
              {ventasEvento.datos && <SinPagarEnReservas ventas={ventasEvento.datos.ventas} onIr={() => elegirPestana("ventas")} />}
              {reservas.length === 0 && (
                <div className="mb-3 rounded-lg bg-evento-suave px-3 py-6 text-center text-sm text-evento-tinta">
                  Todavía no hay ventas pagadas. La planilla se arma sola: cada venta con seña o pago total aparece acá, a las{" "}
                  {evento.horaInicio}.
                </div>
              )}
            </>
          ) : (
            <FranjaCierreWeb turno={turno} cierre={cierreWeb} admin={admin} onCambio={onCierreWebCambio} />
          )}

          {sectoresNoAbiertos.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-arena-suave px-3 py-2 text-xs text-tinta-suave">
              {sectoresNoAbiertos.map((s) => {
                const g = s.estado === "grupo" ? reservas.find((r) => r.id === s.reservaId) : undefined;
                return (
                  <span key={s.sectorId} className="inline-flex items-center gap-1.5">
                    <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                    {s.estado === "cerrado" ? (
                      <>
                        Cerrado: <strong className="text-tinta">{s.nombre}</strong>
                        {s.motivo && ` · ${s.motivo.toLowerCase()}`}
                      </>
                    ) : (
                      <>
                        <strong className="text-tinta">{s.nombre}</strong> para {g?.nombre ?? "un grupo"}
                        {g && ` · ${g.pax ?? "?"} pax · ${g.hora ?? ""}`}
                      </>
                    )}
                  </span>
                );
              })}
              <span>La planilla quedó más corta.</span>
            </div>
          )}

          {reducidasSueltas.length > 0 && (
            <div className="mb-3 rounded-lg bg-arena-suave px-3 py-2 text-xs text-tinta-suave">
              Salón reducido para este turno: {reducidasSueltas.length === 1 ? "mesa" : "mesas"}{" "}
              {reducidasSueltas.map((m) => m.codigo).join(", ")} fuera de &quot;Mesas disponibles&quot;.
            </div>
          )}

          {cercaDeLlenarse && (
            <div className="mb-3 rounded-lg bg-aviso-suave px-3 py-2 text-xs text-aviso">
              ⚠ Salón al {porcentajeOcupacion}% de su capacidad para este turno ({totalPax}/{capacidadSalon} pax)
            </div>
          )}

          {reservasFueraDeTolerancia > 0 && (
            <div className="mb-3 rounded-lg bg-aviso-suave px-3 py-2 text-xs text-aviso">
              ⏰ {reservasFueraDeTolerancia}{" "}
              {reservasFueraDeTolerancia === 1
                ? `reserva superó los ${tolerancia} minutos de tolerancia y todavía no llegó`
                : `reservas superaron los ${tolerancia} minutos de tolerancia y todavía no llegaron`}
              : movele el horario o liberale la mesa desde su fila.
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-borde text-[11px] tracking-wide text-tinta-suave uppercase">
                  <th className="w-5" aria-label="Mover" />
                  <th className="px-1.5 py-1.5 text-left">Hora</th>
                  <th className="px-1.5 py-1.5 text-left">Mesa</th>
                  <th className="px-1.5 py-1.5 text-left" title="Mesa pedida puntualmente (bloquea el selector de Mesa)">
                    Pidió
                  </th>
                  <th className="px-1.5 py-1.5 text-left">Pax</th>
                  <th className="px-1.5 py-1.5 text-left">Apellido / Nombre</th>
                  <th className="px-1.5 py-1.5 text-left" title="Restricciones dietarias: celíaco, diabético, vegano…">
                    Dieta
                  </th>
                  <th className="px-1.5 py-1.5 text-left">Hab / Tel</th>
                  <th className="px-1.5 py-1.5 text-left">Comentarios</th>
                  <th className="px-1.5 py-1.5 text-left">Asistió</th>
                  <th
                    className="px-1.5 py-1.5 text-left"
                    title="Ya vino, comió y se fue: libera su mesa (para un walk-in u otra reserva) sin borrar en qué mesa estuvo sentada"
                  >
                    Se fue
                  </th>
                  <th className="px-1.5 py-1.5 text-left" title="Orden de llegada: cuándo entró cada reserva y quién la cargó">
                    Recibida
                  </th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {reservas.map((r, i) => (
                  <ReservaRow
                    key={r.id}
                    reserva={r}
                    mesas={mesas}
                    reservas={reservas}
                    mesasWalkIn={data.mesasWalkIn}
                    impar={i % 2 === 1}
                    ahora={ahora}
                    tolerancia={tolerancia}
                    arrastre={arrastre}
                    numeroLlegada={numeros.get(r.id)}
                    sectorDelGrupo={r.sectorId ? sectores.find((s) => s.sectorId === r.sectorId) : undefined}
                  />
                ))}
              </tbody>
            </table>
            {capasArrastre}
          </div>
          {reservas.some((r) => r.dieta?.length) && (
            <div className="mt-2.5 border-t border-borde pt-2.5">
              <ResumenDieta reservas={reservas} />
            </div>
          )}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-borde pt-2.5">
            {evento ? (
              <ResumenCocina reservas={reservas} evento={evento} />
            ) : (
              admin ? (
                <button
                  onClick={() => crearReserva(fecha, turno, salonId).catch(() => {})}
                  className="rounded-lg border border-dashed border-arena px-3.5 py-1.5 text-sm hover:bg-arena-suave"
                >
                  + Agregar reserva
                </button>
              ) : (
                <span />
              )
            )}
            <div className="flex flex-wrap gap-x-4.5 gap-y-1 text-sm text-tinta-suave">
              <span>
                Total pax: <strong className="text-tinta">{totalPax}</strong>
              </span>
              {desgloseTurno.infantiles > 0 && (
                <span>
                  <strong className="pax-inf">{desgloseTurno.infantiles}</strong> {desgloseTurno.infantiles === 1 ? "infantil" : "infantiles"}
                </span>
              )}
              {desgloseTurno.bebes > 0 && (
                <span title="Bebés con silla alta">
                  <strong className="pax-beb">{desgloseTurno.bebes}</strong> {desgloseTurno.bebes === 1 ? "silla alta" : "sillas altas"}
                </span>
              )}
              <span>
                Asistió: <strong className="text-tinta">{totalAsistio}</strong>
              </span>
            </div>
          </div>
        </div>
        <div className={evento ? "ev-lado" : "sticky top-24 flex h-fit flex-col gap-5 self-start"}>
          <MesasPanel
            sectores={sectores}
            mesas={mesas}
            mesasOcupadas={mesasOcupadas}
            mesasPedidas={data.mesasPedidas}
            mesasWalkIn={data.mesasWalkIn}
            reservas={reservas}
            fecha={fecha}
            turno={turno}
            soloLectura={!admin}
          />
          <EsperaPanel
            fecha={fecha}
            turno={turno}
            salonId={salonId}
            lista={espera}
            onListaActualizada={onEsperaActualizada}
            soloLectura={!admin}
          />
        </div>
      </div>

      {viendoSectores && (
        <SectoresTurnoModal
          titulo={titulo}
          fecha={fecha}
          turno={turno}
          salonId={salonId}
          sectores={sectores}
          mesas={mesas}
          reservas={reservas}
          mesasWalkIn={data.mesasWalkIn}
          onCerrar={() => setViendoSectores(false)}
          onAjustarMesas={() => {
            setViendoSectores(false);
            onAbrirReducir();
          }}
        />
      )}

      {reduciendoSalon && (
        <>
          <button
            type="button"
            aria-label="Cerrar"
            className="fixed inset-0 z-40 cursor-default bg-tinta/30"
            onClick={() => setReduciendoSalon(false)}
          />
          <div className="fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-borde bg-superficie p-5 shadow-lg">
            <h3 className="mb-1.5 text-base font-bold">Reducir salón — {titulo}</h3>
            <p className="mb-3 text-xs text-tinta-suave">
              Tildá las mesas libres que querés sacar de circulación para este turno puntual
              (por poco personal, por ejemplo). Dejan de listarse en &quot;Mesas disponibles&quot; solo
              hasta que termine este turno — destildalas acá para devolverlas antes.
            </p>

            {errorReduccion && (
              <div className="mb-3 rounded-lg bg-ocupada-suave px-2.5 py-2 text-xs text-ocupada">
                {errorReduccion}
              </div>
            )}

            {candidatasReduccion.length === 0 ? (
              <p className="mb-3 text-xs text-tinta-suave">
                No hay mesas libres en este turno para reducir — todas están ocupadas o con un
                walk-in.
              </p>
            ) : (
              <div className="mb-3 grid max-h-64 grid-cols-4 gap-1.5 overflow-y-auto">
                {candidatasReduccion.map((m) => {
                  const tildada = mesasAReducir.has(m.id);
                  return (
                    <button
                      type="button"
                      key={m.id}
                      onClick={() => onToggleMesaAReducir(m.id)}
                      className={`rounded-lg border px-1 py-2 text-center text-xs font-semibold ${
                        tildada
                          ? "border-ocupada bg-ocupada-suave text-ocupada"
                          : "border-borde bg-libre text-tinta-suave hover:bg-arena-suave"
                      }`}
                    >
                      {m.codigo}
                      <span className="block text-[9px] font-normal opacity-75">{m.capacidad}p</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReduciendoSalon(false)}
                className="rounded-lg px-3 py-1.5 text-sm text-tinta-suave hover:bg-arena-suave"
              >
                Cancelar
              </button>
              <button
                onClick={onConfirmarReducir}
                disabled={enviandoReduccion}
                className="rounded-lg bg-marca px-3.5 py-1.5 text-sm text-marca-tinta disabled:opacity-50"
              >
                {enviandoReduccion ? "Guardando…" : "Confirmar"}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

// En la planilla de un evento: los menús para la cocina.
function ResumenCocina({ reservas, evento }: { reservas: TurnoData["reservas"]; evento: NonNullable<TurnoData["evento"]> }) {
  const conVenta = reservas.filter((r) => r.venta);
  const adultos = conVenta.reduce((t, r) => t + (r.venta?.adultos ?? 0), 0);
  const menores = conVenta.reduce((t, r) => t + (r.venta?.menores ?? 0), 0);
  const sinCargo = conVenta.reduce((t, r) => t + (r.venta?.sinCargo ?? 0), 0);
  const sinMesa = reservas.filter((r) => r.mesaIds.length === 0).length;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-tinta-suave">
      <span>
        Menús adulto: <strong className="text-tinta">{adultos}</strong>
      </span>
      <span>
        Infantiles: <strong className="text-tinta">{menores}</strong>
      </span>
      <span>
        Menores de {evento.edadSinCargo}: <strong className="text-tinta">{sinCargo}</strong>
      </span>
      {sinMesa > 0 && (
        <span className="rounded-full bg-aviso-suave px-2 py-0.5 text-xs font-bold text-aviso">
          {sinMesa === 1 ? "1 sin mesa" : `${sinMesa} sin mesa`}
        </span>
      )}
    </div>
  );
}
