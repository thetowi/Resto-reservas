"use client";

import { useEffect, useRef, useState } from "react";
import { CeldaDieta } from "./Dieta";
import CeldaPax from "./CeldaPax";
import { HuecoMarca, MarcaNombre } from "./MarcaNombre";
import InputAmpliable from "./TextoAmpliable";
import { ajustar as ajustarDesglose, desgloseDe } from "@/lib/desglose";
import { patchReserva, borrarReserva } from "@/lib/api";
import type { Mesa, Reserva, SectorTurno } from "@/lib/types";
import { TOLERANCIA_MINUTOS, excedioTolerancia } from "@/lib/tolerancia";
import { plata } from "@/lib/plata";
import { useConfirm } from "./ConfirmProvider";
import BorrarReserva, { filaConDatos } from "./BorrarReserva";
import { AsaArrastre, type Arrastre } from "./ArrastreReservas";
import { cuandoLlego, quienLaCargo, tieneReserva } from "@/lib/llegada";
import { repartirPunteras, textoPunteras, totalPunteras } from "@/lib/punteras";
import { MOTIVO_BLOQUEO, MOTIVO_SOLO_ADMIN, esMia, puedeEditarFila, usePermisos } from "@/lib/permisos";

interface Props {
  reserva: Reserva;
  mesas: Mesa[];
  reservas: Reserva[];
  mesasWalkIn: number[];
  impar: boolean;
  // Arrastrar la fila a otra fila vacia (cambio de horario), ver
  // components/ArrastreReservas.tsx. Lo maneja ShiftSection para todo el turno.
  arrastre?: Arrastre;
  // Reloj compartido de ShiftSection (se actualiza solo cada tanto): así
  // las 26 filas de un turno recalculan el aviso de tolerancia todas juntas
  // en vez de tener cada una su propio setInterval.
  ahora: Date;
  // Minutos de tolerancia del salón (ver lib/tolerancia.ts).
  tolerancia?: number;
  // Lugar en el orden de llegada del turno (1 = la primera que entró), ver
  // lib/llegada.ts. Undefined si la fila está vacía o no tiene ese dato.
  numeroLlegada?: number;
  // Si es el grupo que ocupa un sector completo, ese sector (para la etiqueta).
  sectorDelGrupo?: SectorTurno;
}

// Selector compartido de "celdas" de la grilla: inputs/checkboxes y el
// selector de mesas (que no es un <select> nativo, por eso se suma a mano
// via la clase "selector-mesas"). El resto de los botones de una fila
// (quitar fila, checkboxes del popover de mesas) a proposito NO entran en
// este recorrido — ni el de Enter ni el de las flechas.
function elementosFocables(contenedor: ParentNode): HTMLElement[] {
  return Array.from(
    contenedor.querySelectorAll<HTMLElement>(
      "input:not(:disabled):not([readonly]), select:not(:disabled), button.selector-mesas:not(:disabled)",
    ),
  );
}

// Enter avanza al siguiente campo de la grilla (ademas de Tab, que ya
// funciona solo con el orden nativo del navegador) — recorre los inputs
// enfocables de la MISMA tabla en el orden en que aparecen en el HTML, asi
// que tambien salta de una fila a la siguiente sin codificar a mano
// "despues de Hora viene Mesa". Mover el foco ya dispara el onBlur del
// campo que se deja, que es lo que efectivamente guarda el valor.
// Enter o Tab desde la caja grande de un texto largo (TextoAmpliable):
// sigue al campo siguiente o vuelve al anterior.
function moverFoco(actual: HTMLElement, hacia: 1 | -1) {
  if (hacia === 1) {
    enfocarSiguienteCampo(actual);
    return;
  }
  const tabla = actual.closest("table");
  if (!tabla) return;
  const focables = elementosFocables(tabla);
  focables[focables.indexOf(actual) - 1]?.focus();
}

function enfocarSiguienteCampo(actual: HTMLElement) {
  const tabla = actual.closest("table");
  if (!tabla) return;
  const focables = elementosFocables(tabla);
  const indice = focables.indexOf(actual);
  if (indice === -1) return;
  focables[indice + 1]?.focus();
}

// ¿El cursor de texto esta en la punta que corresponde (para no robarle
// Izquierda/Derecha a alguien que todavia esta editando el texto de la
// celda)? Los inputs sin edicion de texto real (checkboxes, el boton de
// mesas, el numerico de Pax — que en Chrome/Firefox ni siquiera soporta
// selectionStart) siempre cuentan como "en la punta", asi que ahi
// Izquierda/Derecha cambian de celda directamente.
function estaElCursorEnLaPunta(el: HTMLElement, hacia: "izquierda" | "derecha"): boolean {
  if (!(el instanceof HTMLInputElement)) return true;
  const tiposConCursor = new Set(["text", "search", "tel", "url", "password"]);
  if (!tiposConCursor.has(el.type)) return true;
  const { selectionStart, selectionEnd, value } = el;
  if (selectionStart === null || selectionEnd === null) return true;
  return hacia === "izquierda"
    ? selectionStart === 0 && selectionEnd === 0
    : selectionStart === value.length && selectionEnd === value.length;
}

// Navegacion de grilla tipo Excel/Google Sheets: Arriba/Abajo van a la
// misma columna de la fila anterior/siguiente (y siempre pisan el flechin
// nativo de +/- del input numerico de Pax, que aca no tiene sentido —
// tambien lo pisamos en los bordes de la tabla aunque no haya adonde ir,
// para que nunca alcance a sumar/restar). Izquierda/Derecha van al campo
// anterior/siguiente DENTRO de la misma fila, pero solo si el cursor de
// texto ya esta en la punta correspondiente — si no, primero mueve el
// cursor dentro del texto, como es normal.
function alPresionarFlecha(e: React.KeyboardEvent<HTMLElement>) {
  const tecla = e.key;
  if (tecla !== "ArrowUp" && tecla !== "ArrowDown" && tecla !== "ArrowLeft" && tecla !== "ArrowRight") {
    return;
  }

  const actual = e.currentTarget;
  const fila = actual.closest("tr");
  if (!fila) return;

  if (tecla === "ArrowUp" || tecla === "ArrowDown") {
    e.preventDefault();
    const tabla = actual.closest("table");
    if (!tabla) return;
    const columna = elementosFocables(fila).indexOf(actual);
    if (columna === -1) return;
    const filas = Array.from(tabla.querySelectorAll<HTMLTableRowElement>("tbody tr"));
    const indiceFila = filas.indexOf(fila);
    if (indiceFila === -1) return;
    const filaDestino = filas[tecla === "ArrowUp" ? indiceFila - 1 : indiceFila + 1];
    if (!filaDestino) return;
    const camposDestino = elementosFocables(filaDestino);
    camposDestino[Math.min(columna, camposDestino.length - 1)]?.focus();
    return;
  }

  if (!estaElCursorEnLaPunta(actual, tecla === "ArrowLeft" ? "izquierda" : "derecha")) return;
  const campos = elementosFocables(fila);
  const indice = campos.indexOf(actual);
  if (indice === -1) return;
  const siguiente = campos[tecla === "ArrowLeft" ? indice - 1 : indice + 1];
  if (!siguiente) return;
  e.preventDefault();
  siguiente.focus();
}

function alPresionarTecla(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key === "Enter") {
    e.preventDefault();
    enfocarSiguienteCampo(e.currentTarget);
    return;
  }
  alPresionarFlecha(e);
}

export default function ReservaRow({
  reserva,
  mesas,
  reservas,
  mesasWalkIn,
  impar,
  ahora,
  tolerancia = TOLERANCIA_MINUTOS,
  arrastre,
  numeroLlegada,
  sectorDelGrupo,
}: Props) {
  const { confirmar } = useConfirm();
  // Staff (ver lib/permisos.ts): completa lo vacío y cambia o vacía lo suyo;
  // mesas, hora, tildes y filas quedan para un Admin.
  const permisos = usePermisos();
  const staff = !permisos.admin;
  const mia = staff && esMia(reserva, permisos);
  // Reserva de otro usuario: toda la fila en gris con un candadito junto a
  // la hora (mockup capax-staff-filas-bloqueadas, opción C).
  const bloqueada = staff && !puedeEditarFila(reserva, permisos);
  const [local, setLocal] = useState(reserva);
  const focusedField = useRef<string | null>(null);

  // Animaciones al tildar (ver .fila-ola, .chk y .mesa-cierra en
  // globals.css): «Asistió» pinta la fila de verde con el tilde y un «+N
  // pax»; «Pidió» deja caer el candado sobre la mesa.
  const [efecto, setEfecto] = useState<{ tipo: "asistio" | "pidio"; n: number } | null>(null);
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  function disparar(tipo: "asistio" | "pidio") {
    if (reloj.current) clearTimeout(reloj.current);
    setEfecto({ tipo, n: Date.now() });
    reloj.current = setTimeout(() => setEfecto(null), 1100);
  }
  useEffect(() => () => {
    if (reloj.current) clearTimeout(reloj.current);
  }, []);

  // Mesas que no tiene sentido ofrecer en el selector de esta fila, porque
  // ya estan tomadas por otro lado: asignadas a OTRA reserva de este mismo
  // turno que todavia no se retiro (se excluye la propia reserva del
  // calculo, para no bloquearse a si misma las mesas que ya tiene
  // elegidas; una reserva retirada tampoco cuenta — su mesa ya esta libre,
  // ver types.ts), o marcadas como ocupadas por un walk-in (mesasWalkIn —
  // no son una reserva, pero la mesa esta igual de tomada: ver el
  // comentario de mesasWalkIn en types.ts).
  const ocupadasPorOtros = new Set([
    ...reservas.filter((r) => r.id !== reserva.id && !r.retirada).flatMap((r) => r.mesaIds),
    ...mesasWalkIn,
  ]);
  // Mesas de otro salón (las del evento que se sienta ahí, ver
  // UbicacionesEvento.tsx): no están en la lista de este salón, pero se
  // muestran con su número.
  const idsDelSalon = new Set(mesas.map((m) => m.id));
  const codigosFuera = local.mesaIds.map((id, i) => (idsDelSalon.has(id) ? null : (local.mesaCodigos[i] ?? null))).filter((c): c is string => !!c);

  const enTolerancia = excedioTolerancia(local, ahora, tolerancia);

  // Fila de una venta de un evento: sus datos se editan en la pestaña Ventas
  // (acá solo mesa y tildes), y no se arrastra ni se borra desde acá.
  const venta = reserva.venta ?? null;
  const soloLectura = venta ? { readOnly: true, title: "Se edita en la pestaña Ventas", tabIndex: -1 } : {};

  // Un campo de datos para un Staff: bloqueado (la reserva la cargó otro;
  // el gris lo pone la fila, ver tr.fila-bloqueada) o libre (fila vacía o
  // reserva suya), que se ve como cualquier celda.
  function permisoCampo(placeholder: string) {
    if (!bloqueada) return { className: "celda", placeholder };
    return { className: "celda celda-bloqueada", placeholder: "", readOnly: true, tabIndex: -1, title: MOTIVO_BLOQUEO };
  }
  const tildeStaff = staff ? { disabled: true, title: MOTIVO_SOLO_ADMIN } : {};

  useEffect(() => {
    setLocal((prev) => {
      const next: Reserva = { ...reserva };
      const campo = focusedField.current;
      if (campo) {
        (next as unknown as Record<string, unknown>)[campo] =
          (prev as unknown as Record<string, unknown>)[campo];
      }
      return next;
    });
  }, [reserva]);

  function commit<K extends keyof Reserva>(campo: K, valor: Reserva[K]) {
    setLocal((prev) => ({ ...prev, [campo]: valor }));
  }

  function enviar(payload: Record<string, unknown>) {
    patchReserva(reserva.id, payload).catch(() => {});
  }

  function onBlurTexto(campo: "hora" | "nombre" | "habTel" | "comentarios") {
    focusedField.current = null;
    if (local[campo] === reserva[campo]) return;
    enviar({ [campo]: local[campo] });
  }

  function onCambiarMesas(ids: number[]) {
    commit("mesaIds", ids);
    enviar({ mesaIds: ids });
  }

  // Filas intercaladas (zebra striping): --color-fila-zebra (mas marcado
  // que el gris genérico --color-arena-suave que se usa en hovers de
  // botones — ver globals.css) para que se distingan a simple vista sin
  // depender del hover. Prioridad de colores (la primera condicion que se
  // cumple gana): para un Staff, la reserva de otro usuario (gris
  // bloqueado, aunque tenga Asistió: el verde queda en el tilde) > "Asistio" (verde lima, --color-fila-asistio) > "Retirada"
  // (atenuada) > tolerancia vencida (ambar, todavia no llego) > intercalado
  // por defecto. Asistio queda por encima de Retirada a proposito: una vez
  // que se tildo que vino, el verde queda para siempre como registro de que
  // esa reserva se cumplio, aunque despues se tilde "Se fue" — la mesa se
  // libera igual para un walk-in (ver DiaService), eso no depende del color.
  const filaClase = bloqueada
    ? `fila-bloqueada${local.retirada ? " opacity-60" : ""}`
    : local.asistio
      ? "bg-fila-asistio"
      : local.retirada
        ? "opacity-60"
        : enTolerancia
          ? "bg-aviso-suave"
          : impar
            ? "bg-fila-zebra hover:bg-fila-zebra-hover"
            : "hover:bg-fila-zebra-hover";

  // Mientras se arrastra una reserva: la propia fila se atenua, las filas
  // vacias se marcan en verde (donde se puede soltar) y la que esta debajo
  // del dedo/mouse, mas fuerte.
  const arrastrando = arrastre?.origenId != null;
  const claseArrastre = !arrastrando
    ? ""
    : arrastre.origenId === reserva.id
      ? " opacity-40"
      : arrastre.destinoId === reserva.id
        ? " fila-destino-fuerte"
        : !filaConDatos(reserva)
          ? " fila-destino"
          : "";

  return (
    <tr
      className={filaClase + claseArrastre + (efecto?.tipo === "asistio" ? " fila-ola" : "") + (mia ? " fila-tuya" : "")}
      data-reserva-id={reserva.id}
      // El grupo que ocupa un sector completo se pinta del color del sector
      // (salvo que ya se haya tildado «Asistió», que tiene su propio verde).
      style={
        sectorDelGrupo && !local.asistio && !bloqueada
          ? { backgroundColor: `color-mix(in srgb, ${sectorDelGrupo.color} 30%, transparent)` }
          : undefined
      }
    >
      <td className="w-5 pr-0">
        <AsaArrastre reserva={reserva} arrastre={venta || staff ? undefined : arrastre} />
      </td>
      <td className="w-16">
        <div className="relative">
          <input
            className={staff ? "celda celda-fija" : "celda"}
            value={local.hora ?? ""}
            {...soloLectura}
            {...(staff ? { readOnly: true, tabIndex: -1, title: MOTIVO_SOLO_ADMIN } : {})}
            onFocus={() => (focusedField.current = "hora")}
            onChange={(e) => commit("hora", e.target.value)}
            onBlur={() => onBlurTexto("hora")}
            onKeyDown={alPresionarTecla}
            placeholder="hh:mm"
          />
          {enTolerancia && !staff && (
            <button
              type="button"
              onClick={() => onCambiarMesas([])}
              title={`Pasaron ${tolerancia}+ minutos de la hora reservada y todavía no llegó. Cambiá el horario si se corrió, o tocá acá para liberar su mesa y ofrecérsela a otra reserva o a un walk-in.`}
              className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-aviso text-[9px] leading-none text-white shadow"
            >
              ⏰
            </button>
          )}
        </div>
      </td>
      <td className="w-24">
        <MesaSelector
          mesas={mesas}
          seleccionadas={local.mesaIds}
          codigosFuera={codigosFuera}
          bloqueada={local.pidioMesa}
          retirada={local.retirada}
          pax={local.pax}
          ocupadasPorOtros={ocupadasPorOtros}
          onCambiar={onCambiarMesas}
          etiqueta={sectorDelGrupo ? `${sectorDelGrupo.nombre} (${local.mesaIds.length})` : undefined}
          animarCandado={efecto?.tipo === "pidio"}
          soloLectura={staff}
        />
      </td>
      <td className="w-14 text-center">
        <button
          type="button"
          role="checkbox"
          aria-checked={local.pidioMesa}
          aria-label="Pidió mesa"
          className={`chk chk-pidio ${local.pidioMesa ? "on" : ""}`}
          title="Tildar si la mesa fue pedida puntualmente (por llamada o el huésped la solicitó): bloquea el selector de Mesa"
          {...tildeStaff}
          onKeyDown={alPresionarTecla}
          onClick={() => {
            const nuevo = !local.pidioMesa;
            commit("pidioMesa", nuevo);
            enviar({ pidioMesa: nuevo });
            if (nuevo) disparar("pidio");
          }}
        >
          <IconoCandado />
        </button>
      </td>
      <td className="w-28">
        <CeldaPax
          valor={desgloseDe(local)}
          editable={!venta && !bloqueada}
          inputProps={{
            ...(() => {
              const c = permisoCampo("Ej: 4");
              return { ...c, className: `${c.className} text-center` };
            })(),
            ...soloLectura,
            onFocus: () => (focusedField.current = "pax"),
            onKeyDown: alPresionarTecla,
          }}
          onEscribir={(pax) => commit("pax", pax)}
          onSalir={() => {
            focusedField.current = null;
            if (local.pax === reserva.pax) return;
            // Si bajaron los pax, el desglose se acomoda (igual que en la API).
            const d = ajustarDesglose(desgloseDe(local));
            setLocal((prev) => ({ ...prev, infantiles: d.infantiles, bebes: d.bebes }));
            enviar({ pax: local.pax });
          }}
          onDesglose={(d) => {
            setLocal((prev) => ({ ...prev, pax: d.pax, infantiles: d.infantiles, bebes: d.bebes }));
            enviar({ pax: d.pax, infantiles: d.infantiles, bebes: d.bebes });
          }}
        />
      </td>
      <td>
        <div className="flex items-center gap-1">
          <InputAmpliable
            {...permisoCampo("Apellido / Nombre")}
            alSalir={moverFoco}
            value={local.nombre ?? ""}
            {...soloLectura}
            onFocus={() => (focusedField.current = "nombre")}
            onChange={(e) => commit("nombre", e.target.value)}
            onBlur={() => onBlurTexto("nombre")}
            onKeyDown={alPresionarTecla}
          />
          {venta ? <EtiquetaVenta venta={venta} /> : <EtiquetaOrigen origen={reserva.origen} estado={reserva.estado} />}
          {sectorDelGrupo && (
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap text-white shadow-sm"
              style={{ background: `color-mix(in srgb, ${sectorDelGrupo.color} 82%, black)` }}
              title={`Grupo con todo el sector ${sectorDelGrupo.nombre} (${sectorDelGrupo.mesaIds.length} mesas)`}
            >
              {sectorDelGrupo.nombre} completa
            </span>
          )}
        </div>
      </td>
      <td className="w-[92px]">
        <CeldaDieta
          dieta={local.dieta}
          otra={local.dietaOtra}
          nombre={local.nombre}
          pax={local.pax}
          detalle={[local.hora, local.mesaCodigos.length ? `Mesa ${local.mesaCodigos.join(" + ")}` : null].filter(Boolean).join(" · ")}
          editable={!bloqueada}
          onGuardar={(dieta, otra) => {
            commit("dieta", dieta);
            commit("dietaOtra", otra);
            enviar({ dieta, dietaOtra: otra });
          }}
        />
      </td>
      <td className="w-24">
        <InputAmpliable
          // En la fila de una venta sí se edita: a un huésped se le carga la
          // habitación cuando ingresa (va a la venta).
          title={venta ? (venta.huesped ? "Habitación del huésped" : "Teléfono de la venta") : undefined}
          {...permisoCampo(venta?.huesped ? "Hab." : "Hab / Tel")}
          alSalir={moverFoco}
          value={local.habTel ?? ""}
          onFocus={() => (focusedField.current = "habTel")}
          onChange={(e) => commit("habTel", e.target.value)}
          onBlur={() => onBlurTexto("habTel")}
          onKeyDown={alPresionarTecla}
        />
      </td>
      <td>
        <InputAmpliable
          {...permisoCampo("Comentarios")}
          alSalir={moverFoco}
          value={local.comentarios ?? ""}
          {...soloLectura}
          onFocus={() => (focusedField.current = "comentarios")}
          onChange={(e) => commit("comentarios", e.target.value)}
          onBlur={() => onBlurTexto("comentarios")}
          onKeyDown={alPresionarTecla}
        />
      </td>
      <td className="text-center">
        <button
          type="button"
          role="checkbox"
          aria-checked={local.asistio}
          aria-label="Asistió"
          className={`chk chk-asistio ${local.asistio ? "on" : ""} ${efecto?.tipo === "asistio" ? "pop" : ""}`}
          {...tildeStaff}
          onKeyDown={alPresionarTecla}
          onClick={() => {
            const nuevo = !local.asistio;
            commit("asistio", nuevo);
            enviar({ asistio: nuevo });
            if (nuevo) disparar("asistio");
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
          {efecto?.tipo === "asistio" && (
            <span key={efecto.n} aria-hidden="true">
              {local.pax ? <span className="chk-burbuja">+{local.pax} pax</span> : null}
              {Array.from({ length: 8 }, (_, k) => (
                <i
                  key={k}
                  className="chk-chispa"
                  style={{ "--dx": `${Math.cos((k / 8) * Math.PI * 2) * 18}px`, "--dy": `${Math.sin((k / 8) * Math.PI * 2) * 18}px` } as React.CSSProperties}
                />
              ))}
            </span>
          )}
        </button>
      </td>
      <td className="w-14 text-center">
        <button
          type="button"
          role="checkbox"
          aria-checked={local.retirada}
          aria-label="Se fue"
          className={`chk chk-sefue ${local.retirada ? "on" : ""}`}
          title={
            'Tildar cuando la reserva ya vino, comió y se fue: libera su mesa para un walk-in u otra reserva, sin borrar en qué mesa estuvo sentada (independiente de "Asistió")'
          }
          {...tildeStaff}
          onKeyDown={alPresionarTecla}
          onClick={() => {
            commit("retirada", !local.retirada);
            enviar({ retirada: !local.retirada });
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </button>
      </td>
      <td className="w-32">
        <CeldaRecibida reserva={reserva} numero={numeroLlegada} ahora={ahora} tuya={mia} />
      </td>
      <td className="w-14 text-right whitespace-nowrap">
        {/* Tachito: borra la reserva y deja la fila (con su horario) para
            cargar otra. La × de al lado quita la fila entera. */}
        {!venta && (!staff || mia) && <BorrarReserva reserva={reserva} />}
        {!venta && !staff && (
        <button
          title="Quitar fila"
          className="ml-1 text-tinta-suave opacity-40 hover:text-ocupada hover:opacity-100"
          onClick={async () => {
            if (!(await confirmar("¿Seguro que querés quitar esta fila?"))) return;
            borrarReserva(reserva.id).catch(() => {});
          }}
        >
          ×
        </button>
        )}
      </td>
    </tr>
  );
}

// Columna «Recibida»: número de llegada, cuándo entró y quién la cargó.
function CeldaRecibida({ reserva, numero, ahora, tuya = false }: { reserva: Reserva; numero?: number; ahora: Date; tuya?: boolean }) {
  if (!tieneReserva(reserva)) return null;
  if (!reserva.recibidaEn) {
    return (
      <span className="px-1.5 text-xs text-tinta-suave" title="Se cargó antes de que capax guardara la hora de llegada">
        —
      </span>
    );
  }
  const { dia, hora } = cuandoLlego(reserva.recibidaEn, ahora);
  const quien = quienLaCargo(reserva);
  return (
    <div
      className="flex items-center gap-2 px-1.5 whitespace-nowrap"
      title={[numero ? `Llegó ${numero}.ª` : null, `${dia} ${hora}`, quien].filter(Boolean).join(" · ")}
    >
      {numero && (
        <span
          className={`grid h-[22px] min-w-[26px] place-items-center rounded-md px-1 text-[11px] font-extrabold tabular-nums ${
            numero === 1 ? "bg-tinta text-fondo" : "bg-arena-suave text-tinta"
          }`}
        >
          {numero}.º
        </span>
      )}
      <span className="grid leading-tight">
        <span className="text-xs font-semibold tabular-nums">
          {dia} · {hora}
        </span>
        {quien && <span className="text-[11px] text-tinta-suave">{quien}</span>}
      </span>
      {tuya && (
        <span className="chip-tuya" title="La cargaste vos: la podés cambiar o vaciar">
          Tuya
        </span>
      )}
    </div>
  );
}

interface MesaSelectorProps {
  mesas: Mesa[];
  seleccionadas: number[];
  // Mesas elegidas que son de otro salón (un evento grande que se sienta en
  // otro salón, ver Ubicaciones): no están en la lista, solo se muestran.
  codigosFuera?: string[];
  bloqueada: boolean;
  // Al tildar «Pidió»: el candado cae sobre la mesa con un anillo.
  animarCandado?: boolean;
  // Reserva ya marcada "Se fue" (ver ReservaRow.tsx): las mesas elegidas se
  // siguen mostrando (historial de dónde estuvo sentada), pero atenuadas y
  // sin poder reasignarlas hasta destildar "Se fue" — mismo criterio que
  // "bloqueada" pero con su propio mensaje, para no confundir motivos.
  retirada: boolean;
  pax: number | null;
  ocupadasPorOtros: Set<number>;
  onCambiar: (ids: number[]) => void;
  // Texto corto en lugar de la lista de mesas (ej. "Terraza (13)").
  etiqueta?: string;
  // Staff: se ven las mesas, pero no se eligen (ver lib/permisos.ts).
  soloLectura?: boolean;
}

// Selector de mesas de una reserva: antes era un <select> de una sola
// opcion, ahora una reserva puede ocupar varias mesas (grupos grandes), asi
// que el trigger muestra los codigos elegidos como chips ("11, 12") y abre
// un popover con un checkbox por mesa. Si a lo elegido le faltan 1 o 2
// lugares, se suman punteras solas (ver lib/punteras.ts) y se ve
// «+1» en dorado al lado del número. Si ni con punteras alcanza para los
// pax cargados, se ve un aviso (⚠, en rojo) sin bloquear la carga — es
// solo una ayuda visual para el mozo/host.
function MesaSelector({
  mesas,
  seleccionadas,
  codigosFuera = [],
  bloqueada,
  retirada,
  pax,
  ocupadasPorOtros,
  onCambiar,
  etiqueta,
  animarCandado = false,
  soloLectura = false,
}: MesaSelectorProps) {
  const [abierto, setAbierto] = useState(false);
  const [estilo, setEstilo] = useState<React.CSSProperties | null>(null);
  const botonRef = useRef<HTMLButtonElement>(null);
  // Mesa pedida: el botón no se deshabilita (así se puede tocar), pero en
  // vez de abrir la lista vibra y avisa cómo destrabarla.
  const [vibrando, setVibrando] = useState(false);
  const vibraTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (vibraTimer.current) clearTimeout(vibraTimer.current);
  }, []);

  function vibrar() {
    if (vibraTimer.current) clearTimeout(vibraTimer.current);
    // Si ya estaba vibrando, se corta y se vuelve a arrancar la animación.
    setVibrando(false);
    requestAnimationFrame(() => setVibrando(true));
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(60);
    vibraTimer.current = setTimeout(() => setVibrando(false), 1800);
  }

  // Dos filtros sobre las opciones a mostrar:
  // 1) Una base ya dividida al toque (ver MesasPanel.tsx) queda en 0 pax
  //    propios: no tiene sentido ofrecerla, toda su capacidad pasó a sus
  //    dos mitades. Mismo filtro que usaba el <select> anterior.
  // 2) Una mesa ya asignada a OTRA reserva de este turno tampoco se
  //    ofrece: evita elegir por error una mesa que ya está ocupada por
  //    otro grupo. La propia mesa de ESTA fila nunca cae acá (ver cómo se
  //    calcula ocupadasPorOtros en ReservaRow), así que se sigue viendo.
  const mesasUsables = mesas.filter(
    (m) => !(m.mesaPadreId === null && m.capacidad === 0) && !ocupadasPorOtros.has(m.id),
  );
  const seleccionadasSet = new Set(seleccionadas);
  const elegidas = mesasUsables.filter((m) => seleccionadasSet.has(m.id));
  const codigos = [...elegidas.map((m) => m.codigo), ...codigosFuera];
  const capacidadTotal = elegidas.reduce((acc, m) => acc + m.capacidad, 0);
  // Punteras en el orden en que se eligieron las mesas (igual que
  // punterasDelTurno, que es lo que ven el panel de mesas y el plano).
  const cuenta = elegidas.length > 0 && codigosFuera.length === 0;
  const enOrden = seleccionadas.flatMap((id) => elegidas.find((m) => m.id === id) ?? []);
  const reparto = cuenta
    ? repartirPunteras(
        pax,
        enOrden.map((m) => m.capacidad),
        enOrden.map((m) => m.punteras ?? 0),
      )
    : null;
  const punteras = totalPunteras(reparto);
  const capacidadInsuficiente = pax !== null && cuenta && reparto === null;

  const tituloBase = codigos.length > 0 ? `Mesas: ${codigos.join(", ")}` : "Elegir mesa(s)";
  const titulo = retirada
    ? `${tituloBase} — reserva retirada, mesa liberada: destildá "Se fue" para poder reasignarla`
    : bloqueada
      ? "Mesa bloqueada: destildá \"Pidió mesa\" para poder cambiarla"
      : capacidadInsuficiente
        ? `${tituloBase} — capacidad ${capacidadTotal}p, no alcanza para ${pax} pax ni con punteras`
        : punteras > 0
          ? `${tituloBase} — ${capacidadTotal} lugares + ${textoPunteras(punteras)} para ${pax} pax`
          : tituloBase;

  function toggle(id: number) {
    const nuevas = seleccionadasSet.has(id)
      ? seleccionadas.filter((x) => x !== id)
      : [...seleccionadas, id];
    onCambiar(nuevas);
  }

  // Al abrir, medimos dónde está el botón en la pantalla (no en la tabla) y
  // decidimos si el popover entra hacia abajo o si conviene abrirlo hacia
  // arriba — así una fila cerca del borde inferior (típicamente la última)
  // no queda con las opciones recortadas/invisibles. position:fixed hace
  // que el popover no dependa del contenedor con scroll de la tabla.
  function alTocarBoton() {
    if (bloqueada) {
      vibrar();
      return;
    }
    if (abierto) {
      setAbierto(false);
      return;
    }
    const rect = botonRef.current?.getBoundingClientRect();
    if (rect) {
      const ALTO_ESTIMADO = 230; // ~ max-h-56 (224px) + margen
      const espacioAbajo = window.innerHeight - rect.bottom;
      const hayEspacioAbajo = espacioAbajo >= ALTO_ESTIMADO || espacioAbajo >= rect.top;
      setEstilo(
        hayEspacioAbajo
          ? { top: rect.bottom + 4, left: rect.left }
          : { bottom: window.innerHeight - rect.top + 4, left: rect.left },
      );
    }
    setAbierto(true);
  }

  return (
    // Ancho fijo: con muchas mesas (un grupo que ocupa un sector) la columna
    // no se estira; la lista completa está en el título y en el desplegable.
    <div className={`relative w-24 max-w-24 ${animarCandado ? "mesa-cierra" : ""}`}>
      <button
        ref={botonRef}
        type="button"
        disabled={retirada || soloLectura}
        aria-disabled={bloqueada || retirada || soloLectura}
        title={soloLectura ? `${codigos.length ? `${tituloBase} — ` : ""}${MOTIVO_SOLO_ADMIN}` : titulo}
        onClick={alTocarBoton}
        onKeyDown={alPresionarTecla}
        className={`selector-mesas celda flex w-full min-w-0 items-center justify-between gap-1 text-left disabled:cursor-not-allowed disabled:opacity-60 ${
          bloqueada ? "anillo-pedida cursor-not-allowed opacity-60" : ""
        } ${vibrando ? "mesa-vibra" : ""} ${capacidadInsuficiente ? "text-ocupada" : ""}`}
      >
        {bloqueada && <IconoCandado className="candado-mesa" />}
        <span className={`min-w-0 flex-1 truncate ${retirada ? "line-through" : ""}`}>
          {codigos.length === 0
            ? "—"
            : etiqueta
              ? etiqueta
              : codigos.length <= 3
                ? codigos.join(", ")
                : `${codigos.slice(0, 2).join(", ")} +${codigos.length - 2}`}
        </span>
        {punteras > 0 && !retirada && (
          <span className="puntera-chip" aria-label={`más ${textoPunteras(punteras)}`}>
            +{punteras}
          </span>
        )}
        {capacidadInsuficiente && <span aria-hidden="true">⚠</span>}
      </button>
      {vibrando && (
        <span role="status" className="mesa-vibra-aviso">
          Destildá «Pidió mesa» para cambiarla
        </span>
      )}

      {abierto && (
        <>
          {/* Backdrop invisible: cerrar el popover tocando afuera. */}
          <button
            type="button"
            aria-label="Cerrar"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setAbierto(false)}
          />
          <div
            className="fixed z-50 flex max-h-56 w-36 flex-col overflow-hidden rounded-lg border border-borde bg-superficie text-left shadow-lg"
            style={estilo ?? undefined}
          >
            {/* "Limpiar" fijo arriba de todo (fuera del área con scroll de
                abajo): si se eligieron muchas mesas y la lista quedó larga,
                sigue estando a la vista sin tener que scrollear hasta el
                final para encontrarlo. Se muestra siempre (no solo cuando
                hay algo elegido) para que no "aparezca y desaparezca" y sea
                facil de encontrar — si no hay nada elegido, queda
                deshabilitado en vez de ocultarse.
            */}
            <button
              type="button"
              disabled={seleccionadas.length === 0}
              onClick={() => onCambiar([])}
              className="block w-full shrink-0 border-b border-borde px-2 py-1.5 text-left text-xs font-medium text-tinta-suave hover:bg-arena-suave hover:text-ocupada disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-tinta-suave"
            >
              Limpiar selección
            </button>
            <div className="min-h-0 overflow-auto p-1">
              {mesasUsables.map((m) => (
                <label
                  key={m.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-arena-suave"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 cursor-pointer"
                    checked={seleccionadasSet.has(m.id)}
                    onChange={() => toggle(m.id)}
                  />
                  {m.codigo}
                </label>
              ))}
            </div>
            {cuenta && pax !== null && (
              <div className={`puntera-pie ${capacidadInsuficiente ? "falta" : ""}`}>
                {capacidadInsuficiente ? (
                  <>No alcanza para {pax}, ni con punteras</>
                ) : (
                  <>
                    {capacidadTotal} lugares{punteras > 0 && <b> + {textoPunteras(punteras)}</b>}
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Marca las reservas que entraron solas: por el link público (/reservar) o
// por el bot de WhatsApp. Las que quedaron "a confirmar" (grupos grandes,
// otros salones, sin mesa libre) se resaltan para que el equipo las llame.
// En la fila de una venta del evento: qué le falta (saldo, factura,
// tarjeta) o, si está todo, «Evento ✓». A un huésped del hotel la factura y
// la tarjeta se le entregan al ingresar: no le faltan, lleva «Huésped».
// Venta de un evento: marcas cortas al final de la celda del nombre (ver
// components/MarcaNombre.tsx). E en rojo si falta algo (saldo, factura o
// tarjeta) y H si es huésped; el detalle se despliega al pasar el mouse.
function EtiquetaVenta({ venta }: { venta: NonNullable<Reserva["venta"]> }) {
  const falta = [
    venta.saldo > 0 ? `saldo de ${plata(venta.saldo)}` : null,
    !venta.huesped && !venta.facturaEnviada ? "factura" : null,
    !venta.huesped && !venta.tarjetaEntregada ? "tarjeta" : null,
  ].filter(Boolean) as string[];
  const desglose = [
    `${venta.adultos} ${venta.adultos === 1 ? "adulto" : "adultos"}`,
    venta.menores ? `${venta.menores} menú infantil` : null,
    venta.sinCargo ? `${venta.sinCargo} sin cargo` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const lineas = [desglose, venta.vendedor ? `Responsable: ${venta.vendedor}` : null].filter(Boolean) as string[];
  const faltaTxt = falta.length <= 1 ? falta.join("") : `${falta.slice(0, -1).join(", ")} y ${falta.at(-1)}`;
  return (
    <span className="marcas-nom">
      {falta.length === 0 ? (
        <MarcaNombre letra="E" tono="evento" titulo="Venta del evento: completa" lineas={lineas} />
      ) : (
        <MarcaNombre letra="E" tono="falta" titulo={`Falta: ${faltaTxt}`} lineas={["Venta del evento", ...lineas]} />
      )}
      {venta.huesped ? (
        <MarcaNombre letra="H" tono="huesped" titulo="Huésped" lineas={["Se aloja en el hotel: factura y tarjeta se entregan al ingresar."]} />
      ) : (
        <HuecoMarca />
      )}
    </span>
  );
}

function EtiquetaOrigen({ origen, estado }: { origen?: Reserva["origen"]; estado?: Reserva["estado"] }) {
  if (!origen || origen === "staff") return null;
  const canal = origen === "web" ? "Web" : "WhatsApp";
  if (estado === "pendienteBot") {
    return (
      <span
        className="shrink-0 rounded-full bg-aviso-suave px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-aviso"
        title={`Pedido por ${canal === "Web" ? "el link de reservas" : "WhatsApp"}: falta confirmarlo con el cliente`}
      >
        {canal} · a confirmar
      </span>
    );
  }
  return (
    <span
      className="shrink-0 rounded-full bg-asistio-suave px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-asistio"
      title={`Reserva hecha por el cliente ${canal === "Web" ? "desde el link de reservas" : "por WhatsApp"}`}
    >
      {canal}
    </span>
  );
}

// Candado de «Pidió mesa» (en el tilde y sobre la mesa bloqueada).
function IconoCandado({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
