"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ApiError,
  dividirMesaPorTurno,
  renombrarMesaPorTurno,
  revertirNombreMesaPorTurno,
  toggleWalkIn,
  unirMesaPorTurno,
} from "@/lib/api";
import type { Mesa, Reserva, SectorTurno, Turno } from "@/lib/types";
import { etiquetaLugares, punterasDelTurno, sumaPunteras, textoPunteras } from "@/lib/punteras";
import { useConfirm } from "./ConfirmProvider";

interface Props {
  mesas: Mesa[];
  mesasOcupadas: number[];
  mesasPedidas: number[];
  mesasWalkIn: number[];
  reservas: Reserva[];
  fecha: string;
  turno: Turno;
  // Sectores del salón y su estado en este turno (ver SectoresTurno.tsx).
  sectores?: SectorTurno[];
  // Staff: ve las mesas pero no las ocupa, divide ni renombra (lib/permisos.ts).
  soloLectura?: boolean;
}

export default function MesasPanel({
  mesas,
  mesasOcupadas,
  mesasPedidas,
  mesasWalkIn,
  reservas,
  fecha,
  turno,
  sectores = [],
  soloLectura = false,
}: Props) {
  const { confirmar } = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<number | null>(null);
  // Mesa libre sobre la que se abrió el menú (Ocupar / Dividir / Unir).
  const [menuAbiertoPara, setMenuAbiertoPara] = useState<number | null>(null);
  // Mesa sobre la que se está mostrando el mini-formulario de "cuántos pax
  // van a la mesa nueva" (reemplaza al menú cuando se toca "Dividir mesa").
  // El resto (lo que le queda a la mesa base) se calcula solo, no se pide.
  const [dividiendoPara, setDividiendoPara] = useState<number | null>(null);
  const [paxDivision, setPaxDivision] = useState("");
  // Mesa sobre la que se está mostrando el mini-formulario de "editar
  // número" (reemplaza al menú cuando se toca "Editar número"): renombra la
  // mesa solo para este turno, sin tocar su código real de /admin/mesas.
  const [editandoPara, setEditandoPara] = useState<number | null>(null);
  const [codigoEditado, setCodigoEditado] = useState("");

  // Si quedó un error mostrado de una accion anterior (por ejemplo "Unir
  // mesas" fallando porque esa mesa no estaba dividida en OTRO turno/fecha),
  // no tiene sentido que siga ahi al cambiar de turno o de dia: no tiene
  // nada que ver con lo que se esta viendo ahora y confunde (parece un error
  // del turno/fecha actual cuando en realidad es viejo). Lo mismo para
  // cualquier menu/mini-formulario que hubiera quedado abierto.
  useEffect(() => {
    cerrarMenus();
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fecha, turno]);

  const ocupadas = new Set(mesasOcupadas);
  const pedidas = new Set(mesasPedidas);
  const walkIns = new Set(mesasWalkIn);

  // Mesas deshabilitadas para este turno puntual por "Reducir salón" (ver
  // ShiftSection.tsx): no cuentan como disponibles ni suman al total, hasta
  // que termine el turno o se las vuelva a habilitar desde el mismo modal.
  const mesasReducidas = mesas.filter((m) => m.reducida);
  const mesasDisponibles = mesas.filter((m) => !m.reducida);

  // El total de pax del salon suma todas las mesas que ve este turno (bases
  // y mitades, temporales o permanentes) salvo las reducidas: la lista que
  // llega por props ya viene filtrada por turno desde el backend, asi que
  // sumar el resto es correcto sin duplicar nada.
  // Las punteras que se sumaron solas este turno (ver lib/punteras.ts) son
  // lugares de verdad: también cuentan.
  const punteras = punterasDelTurno(reservas, mesasDisponibles);
  const totalPax = mesasDisponibles.reduce((acc, m) => acc + m.capacidad, 0) + sumaPunteras(punteras);

  // El panel se muestra ordenado de menor a mayor por número de mesa (no por
  // el orden estructural de /admin/mesas, que puede no coincidir — por
  // ejemplo si se agregó una mesa nueva al final con un código más chico, o
  // si esta mesa tiene un renombre por turno activo). "numeric: true" hace
  // que compare el valor numérico de cada código en vez de compararlo como
  // texto, así "45a"/"45b" quedan pegadas a "45" y antes de "46".
  const mesasOrdenadas = [...mesasDisponibles].sort((a, b) =>
    a.codigo.localeCompare(b.codigo, undefined, { numeric: true, sensitivity: "base" }),
  );

  function cerrarMenus() {
    setMenuAbiertoPara(null);
    setDividiendoPara(null);
    setPaxDivision("");
    setEditandoPara(null);
    setCodigoEditado("");
  }

  function onTocarMesa(mesa: Mesa) {
    setError(null);
    if (soloLectura) {
      setError("Ocupar, liberar, dividir o renombrar mesas lo hace un administrador.");
      return;
    }

    if (ocupadas.has(mesa.id)) {
      // Ocupada por una reserva real: no se libera con un click, para
      // evitar borrar por error los datos de un huesped ya cargado.
      const reserva = reservas.find((r) => r.mesaIds.includes(mesa.id));
      setError(
        `Mesa ${mesa.codigo} ocupada por la reserva de ${reserva?.nombre || "—"}: editala desde su fila para cambiarla.`,
      );
      return;
    }

    if (walkIns.has(mesa.id)) {
      // Ya ocupada por un walk-in: tocarla de nuevo la libera directo (no
      // tiene sentido ofrecer "dividir/unir" una mesa que ya está en uso).
      liberarConfirmando(mesa);
      return;
    }

    setMenuAbiertoPara(mesa.id);
  }

  async function liberarConfirmando(mesa: Mesa) {
    if (!(await confirmar(`¿Liberar la mesa ${mesa.codigo}?`))) return;
    setEnviando(mesa.id);
    try {
      await toggleWalkIn(fecha, turno, mesa.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo actualizar la mesa");
    } finally {
      setEnviando(null);
    }
  }

  async function onOcupar(mesa: Mesa) {
    cerrarMenus();
    setEnviando(mesa.id);
    try {
      await toggleWalkIn(fecha, turno, mesa.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo ocupar la mesa");
    } finally {
      setEnviando(null);
    }
  }

  function onAbrirDividir(mesa: Mesa) {
    setMenuAbiertoPara(null);
    setDividiendoPara(mesa.id);
    // Sugerencia inicial: la mitad (redondeada hacia abajo) para la mesa
    // nueva; el usuario la puede cambiar antes de confirmar. El resto
    // (mesa base) se calcula solo, no se pide.
    setPaxDivision(String(Math.floor(mesa.capacidad / 2)));
  }

  async function onConfirmarDividir(mesa: Mesa) {
    const b = Number(paxDivision);
    if (!b || b < 1 || b >= mesa.capacidad) {
      setError(`Ingresá entre 1 y ${mesa.capacidad - 1} pax para la mesa nueva.`);
      return;
    }
    const a = mesa.capacidad - b;
    cerrarMenus();
    setError(null);
    setEnviando(mesa.id);
    try {
      await dividirMesaPorTurno(fecha, turno, mesa.id, a, b);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo dividir la mesa");
    } finally {
      setEnviando(null);
    }
  }

  async function onUnir(mesa: Mesa) {
    setMenuAbiertoPara(null);
    if (!(await confirmar(`¿Unir la mesa ${mesa.codigo}? Vuelve a verse como una sola para este turno.`))) return;
    setEnviando(mesa.id);
    try {
      // Unir se pide con el Id de la mesa BASE (el padre), no de la mitad
      // que se tocó — mesaPadreId siempre está seteado en una mitad.
      await unirMesaPorTurno(fecha, turno, mesa.mesaPadreId as number);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo unir la mesa");
    } finally {
      setEnviando(null);
    }
  }

  function onAbrirEditar(mesa: Mesa) {
    setMenuAbiertoPara(null);
    setEditandoPara(mesa.id);
    setCodigoEditado(mesa.codigo);
  }

  async function onConfirmarEditar(mesa: Mesa) {
    const codigoNuevo = codigoEditado.trim();
    if (!codigoNuevo) {
      setError("Ingresá el número nuevo para la mesa.");
      return;
    }
    cerrarMenus();
    setError(null);
    setEnviando(mesa.id);
    try {
      await renombrarMesaPorTurno(fecha, turno, mesa.id, codigoNuevo);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo editar el número de la mesa");
    } finally {
      setEnviando(null);
    }
  }

  async function onRevertirNombre(mesa: Mesa) {
    setMenuAbiertoPara(null);
    if (!(await confirmar(`¿Volver a llamar a esta mesa "${mesa.codigoOriginal}" para este turno?`))) return;
    setEnviando(mesa.id);
    try {
      await revertirNombreMesaPorTurno(fecha, turno, mesa.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo revertir el número de la mesa");
    } finally {
      setEnviando(null);
    }
  }

  // Con sectores (Bodega, Terraza...), las mesas se muestran por sector. Un
  // sector cerrado no tiene mesas disponibles; uno con un grupo las muestra
  // del color del sector (ver components/SectoresTurno.tsx).
  const gruposSector = sectores.length === 0
    ? []
    : [
        ...sectores.map((s) => {
          const g = s.estado === "grupo" ? reservas.find((r) => r.id === s.reservaId) : undefined;
          return {
            id: s.sectorId as number | null,
            nombre: s.nombre,
            color: s.color,
            nota: s.estado === "cerrado" ? `cerrado${s.motivo ? ` (${s.motivo.toLowerCase()})` : ""}` : g ? `${g.nombre ?? "grupo"}, ${g.pax ?? "?"} pax` : null,
            mesas: mesasOrdenadas.filter((m) => m.sectorId === s.sectorId),
          };
        }),
        {
          id: null,
          nombre: "Sin sector",
          color: "var(--color-borde)",
          nota: null,
          mesas: mesasOrdenadas.filter((m) => !sectores.some((s) => s.sectorId === m.sectorId)),
        },
      ].filter((g) => g.id !== null || g.mesas.length > 0);
  // Las de un sector cerrado ya se ven en su sector: el aviso es para las sueltas.
  const deSectoresCerrados = new Set(sectores.filter((s) => s.estado === "cerrado").flatMap((s) => s.mesaIds));
  const reducidasSueltas = mesasReducidas.filter((m) => !deSectoresCerrados.has(m.id));
  const colorDeGrupo = new Map(
    sectores.filter((s) => s.estado === "grupo").flatMap((s) => s.mesaIds.map((id) => [id, s.color] as const)),
  );

  function celda(m: Mesa) {
    const ocupada = ocupadas.has(m.id);
    const walkIn = walkIns.has(m.id);
    // Las mesas de un grupo que ocupa todo el sector van del color del sector
    // (y sin el anillo de "pedida", que lo tendrían todas).
    const colorGrupo = colorDeGrupo.get(m.id);
    const pedida = pedidas.has(m.id) && !colorGrupo;
    const reserva = reservas.find((r) => r.mesaIds.includes(m.id));
    // Una mesa larga de un evento se separa desde Ubicaciones, no se divide.
    const puedeDividir = m.mesaPadreId === null && m.capacidad >= 2 && !m.unidaCon;
    // Solo una mitad TEMPORAL (creada por esta misma feature) ofrece
    // "Unir" — una division permanente de /admin/mesas no se deshace
    // desde acá.
    // Si la otra mitad está pegada a otra mesa en Ubicaciones (no se ve en
    // este turno), primero hay que separarlas.
    const hermanaUnida = m.esTemporal && m.mesaPadreId !== null && mesas.filter((x) => x.mesaPadreId === m.mesaPadreId).length < 2;
    const puedeUnir = m.esTemporal && m.mesaPadreId !== null && !hermanaUnida;
    const enPunta = punteras.get(m.id) ?? 0;
    const unida = m.unidaCon ? ` (unida: ${m.unidaCon})` : "";
    const titulo = ocupada
      ? `Mesa ${m.codigo}${unida} — ${m.capacidad} pax${enPunta ? ` + ${textoPunteras(enPunta)}` : ""} — ocupada (${reserva?.nombre || "reserva"})${pedida ? ", pedida puntualmente" : ""}`
      : walkIn
        ? `Mesa ${m.codigo}${unida} — ${m.capacidad} pax — ocupada por un walk-in: tocá para liberarla`
        : `Mesa ${m.codigo}${unida} — ${m.capacidad} pax — libre`;
    return (
      <div key={m.id} className="relative">
        <button
          type="button"
          title={titulo}
          disabled={enviando === m.id}
          onClick={() => onTocarMesa(m)}
          style={ocupada && colorGrupo ? { background: colorGrupo, borderColor: colorGrupo } : undefined}
          className={`relative w-full rounded-lg border px-1 py-2 text-center text-xs font-semibold transition-opacity disabled:opacity-50 ${
            ocupada
              ? "border-ocupada bg-ocupada text-white"
              : walkIn
                ? "border-walkin bg-walkin text-white"
                : "border-borde bg-libre text-tinta-suave hover:bg-arena-suave"
          } ${pedida ? "mesa-pedida-oro" : ""}`}
        >
          {m.codigo}
          <span className="block text-[9px] font-normal opacity-75">{etiquetaLugares(m.capacidad, enPunta)}</span>
        </button>
        {pedida && (
          <span className="sello-pedida" aria-hidden="true">
            <IconoSello />
          </span>
        )}

        {menuAbiertoPara === m.id && (
          <>
            <button
              type="button"
              aria-label="Cerrar"
              className="fixed inset-0 z-40 cursor-default"
              onClick={cerrarMenus}
            />
            <div className="absolute top-full left-1/2 z-50 mt-1 w-40 -translate-x-1/2 rounded-lg border border-borde bg-superficie p-1 text-left shadow-lg">
              <button
                type="button"
                onClick={() => onOcupar(m)}
                className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs text-tinta hover:bg-arena-suave"
              >
                Ocupar (walk-in)
              </button>
              {puedeUnir ? (
                <button
                  type="button"
                  onClick={() => onUnir(m)}
                  className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs text-tinta hover:bg-arena-suave"
                >
                  Unir mesas
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!puedeDividir}
                  title={
                    puedeDividir
                      ? undefined
                      : m.unidaCon
                        ? "Es una mesa unida del evento: se separa desde Ubicaciones"
                        : hermanaUnida
                          ? "La otra mitad está unida a otra mesa: separalas en Ubicaciones para volver a armar esta"
                          : "No hay pax suficientes para dividir esta mesa"
                  }
                  onClick={() => onAbrirDividir(m)}
                  className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs text-tinta hover:bg-arena-suave disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  Dividir mesa
                </button>
              )}
              <button
                type="button"
                onClick={() => onAbrirEditar(m)}
                className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs text-tinta hover:bg-arena-suave"
              >
                Editar número
              </button>
              {m.codigoOriginal && (
                <button
                  type="button"
                  onClick={() => onRevertirNombre(m)}
                  className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs text-tinta hover:bg-arena-suave"
                >
                  Volver a mesa {m.codigoOriginal}
                </button>
              )}
            </div>
          </>
        )}

        {editandoPara === m.id && (
          <>
            <button
              type="button"
              aria-label="Cerrar"
              className="fixed inset-0 z-40 cursor-default"
              onClick={cerrarMenus}
            />
            <div className="absolute top-full left-1/2 z-50 mt-1 w-44 -translate-x-1/2 rounded-lg border border-borde bg-superficie p-2.5 text-left shadow-lg">
              <div className="mb-1.5 text-[11px] text-tinta-suave">
                Nuevo número para esta mesa, solo para este turno.
              </div>
              <div className="mb-2 flex items-center justify-center">
                <input
                  type="text"
                  autoFocus
                  value={codigoEditado}
                  onChange={(e) => setCodigoEditado(e.target.value)}
                  className="w-20 rounded-md border border-borde bg-fondo px-1.5 py-1 text-center text-xs text-tinta"
                />
              </div>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={cerrarMenus}
                  className="rounded-md px-2 py-1 text-xs text-tinta-suave hover:bg-arena-suave"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => onConfirmarEditar(m)}
                  className="rounded-md bg-marca px-2 py-1 text-xs text-marca-tinta"
                >
                  Guardar
                </button>
              </div>
            </div>
          </>
        )}

        {dividiendoPara === m.id && (
          <>
            <button
              type="button"
              aria-label="Cerrar"
              className="fixed inset-0 z-40 cursor-default"
              onClick={cerrarMenus}
            />
            <div className="absolute top-full left-1/2 z-50 mt-1 w-44 -translate-x-1/2 rounded-lg border border-borde bg-superficie p-2.5 text-left shadow-lg">
              <div className="mb-1.5 text-[11px] text-tinta-suave">
                Mesa {m.codigo} tiene {m.capacidad} pax. ¿Cuántos pasan a la mesa nueva?
              </div>
              <div className="mb-2 flex items-center justify-center">
                <input
                  type="number"
                  min={1}
                  max={m.capacidad - 1}
                  value={paxDivision}
                  onChange={(e) => setPaxDivision(e.target.value)}
                  className="w-16 rounded-md border border-borde bg-fondo px-1.5 py-1 text-center text-xs text-tinta"
                />
              </div>
              <div className="mb-2 text-center text-[11px] text-tinta-suave">
                Mesa {m.codigo} queda con {Math.max(m.capacidad - (Number(paxDivision) || 0), 0)} pax
              </div>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={cerrarMenus}
                  className="rounded-md px-2 py-1 text-xs text-tinta-suave hover:bg-arena-suave"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => onConfirmarDividir(m)}
                  className="rounded-md bg-marca px-2 py-1 text-xs text-marca-tinta"
                >
                  Dividir
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-borde bg-superficie p-4 shadow-sm">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="text-xs font-semibold tracking-wide text-tinta-suave uppercase">
          Mesas disponibles
        </div>
        <div className="text-xs text-tinta-suave">
          Total salón: <strong className="text-tinta">{totalPax} pax</strong>
        </div>
      </div>

      {error && (
        <div className="mb-2.5 rounded-lg bg-ocupada-suave px-2.5 py-2 text-xs text-ocupada">{error}</div>
      )}

      {gruposSector.length === 0 ? (
        <div className="grid grid-cols-4 gap-1.5">{mesasOrdenadas.map(celda)}</div>
      ) : (
        <div className="grid gap-2.5">
          {gruposSector.map((g) => (
            <div key={g.id ?? "sin"} className="grid gap-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-tinta-suave uppercase">
                <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: g.color }} />
                {g.nombre}
                {g.nota && <span className="font-normal tracking-normal normal-case">· {g.nota}</span>}
              </div>
              {g.mesas.length > 0 ? (
                <div className="grid grid-cols-4 gap-1.5">{g.mesas.map(celda)}</div>
              ) : (
                <div className="rounded-lg border border-dashed border-borde px-2 py-1.5 text-[11px] text-tinta-suave">
                  Sin mesas para reservas en este turno.
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 text-[11px] text-tinta-suave">
        <div className="flex flex-wrap gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full border border-borde bg-libre" />
            Libre
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-ocupada" />
            Ocupada
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-walkin" />
            Walk-in
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="sello-pedida sello-leyenda" aria-hidden="true">
              <IconoSello />
            </span>
            Pedida
          </span>
        </div>
        <Link href="/admin/mesas" className="underline hover:text-tinta">
          Administrar mesas
        </Link>
      </div>
      {reducidasSueltas.length > 0 && (
        <div className="mt-2 rounded-lg bg-arena-suave px-2.5 py-1.5 text-[11px] text-tinta-suave">
          Salón reducido para este turno: {reducidasSueltas.length === 1 ? "mesa" : "mesas"}{" "}
          {reducidasSueltas.map((m) => m.codigo).join(", ")} fuera de &quot;Mesas disponibles&quot;.
        </div>
      )}
    </div>
  );
}

// Candado del sello dorado de la mesa pedida (ver .sello-pedida).
function IconoSello() {
  return (
    <svg viewBox="0 0 24 24" width={10} height={10} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2.5" fill="currentColor" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </svg>
  );
}
