"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ApiError,
  borrarEvento,
  borrarVendedor,
  crearEvento,
  crearVendedor,
  getEventos,
  getSalones,
  getVendedores,
  guardarEvento,
  patchVendedor,
  type GuardarEvento,
} from "@/lib/api";
import { esAdmin, haySesion } from "@/lib/auth";
import { addDays, todayISO } from "@/lib/date";
import { leerPlata, plata } from "@/lib/plata";
import { turnosDelSalon } from "@/lib/turno";
import { useConfirm } from "@/components/ConfirmProvider";
import { GRUPOS_VENDEDOR, type Evento, type GrupoVendedor, type Salon, type Turno, type Vendedor } from "@/lib/types";

// Eventos con menú especial (solo Admin, ver Models/Evento.cs en la API):
// una fecha y un turno de un salón con menú pagado por adelantado. Ese turno
// pasa a tener la pestaña «Ventas» en el panel, la planilla se arma sola con
// las ventas pagadas (todas a la hora de inicio) y el link de reservas lo
// manda a WhatsApp. Acá también se arma la lista global de responsables de
// venta (maîtres, recepción…), que sirve para todos los eventos.

type Vista = "eventos" | "responsables";

const METODOS = ["Efectivo", "Transferencia", "Tarjeta de crédito", "Tarjeta de débito", "Mercado Pago", "Cargo a habitación"];
const COLORES = ["#2f6f9f", "#a33b5c", "#2f7d6d", "#8a5a2b", "#7a4fb3", "#6b7a1f", "#c26a1b", "#13242e"];
const NOMBRE_TURNO: Record<Turno, string> = { almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

interface Form {
  id: number | null;
  nombre: string;
  fecha: string;
  turno: Turno;
  salonId: number;
  horaInicio: string;
  cupo: string;
  precioAdulto: string;
  precioMenor: string;
  edadMenuInfantil: string;
  edadSinCargo: string;
  metodosPago: string[];
  mensajeCliente: string;
}

function formDe(e: Evento): Form {
  return {
    id: e.id,
    nombre: e.nombre,
    fecha: e.fecha,
    turno: e.turno,
    salonId: e.salonId,
    horaInicio: e.horaInicio,
    cupo: e.cupo === null ? "" : String(e.cupo),
    precioAdulto: String(e.precioAdulto),
    precioMenor: String(e.precioMenor),
    edadMenuInfantil: String(e.edadMenuInfantil),
    edadSinCargo: String(e.edadSinCargo),
    metodosPago: e.metodosPago,
    mensajeCliente: e.mensajeCliente ?? "",
  };
}

function formNuevo(salonId: number): Form {
  return {
    id: null,
    nombre: "",
    fecha: addDays(todayISO(), 14),
    turno: "cena",
    salonId,
    horaInicio: "21:30",
    cupo: "",
    precioAdulto: "",
    precioMenor: "",
    edadMenuInfantil: "10",
    edadSinCargo: "3",
    metodosPago: METODOS,
    mensajeCliente: "",
  };
}

function aFecha(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function fechaLarga(iso: string) {
  const d = aFecha(iso);
  const dia = DIA[d.getDay()];
  return `${dia[0].toUpperCase()}${dia.slice(1)} ${d.getDate()} de ${MES[d.getMonth()]}`;
}

export default function AdminEventosPage() {
  const router = useRouter();
  const { confirmar } = useConfirm();
  const [listo, setListo] = useState(false);
  const [vista, setVista] = useState<Vista>("eventos");
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [salones, setSalones] = useState<Salon[]>([]);
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!haySesion()) {
      router.replace("/login");
      return;
    }
    if (!esAdmin()) {
      router.replace("/");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setListo(true);
  }, [router]);

  const cargar = useCallback(async () => {
    try {
      const [ev, sal, ven] = await Promise.all([getEventos(), getSalones(), getVendedores()]);
      setEventos(ev);
      setSalones(sal.sort((a, b) => a.orden - b.orden));
      setVendedores(ven);
      setForm((f) => {
        if (f) return f;
        const hoy = todayISO();
        const proximo = ev.find((e) => e.fecha >= hoy) ?? ev[ev.length - 1];
        return proximo ? formDe(proximo) : null;
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudieron cargar los eventos");
    }
  }, []);

  useEffect(() => {
    if (!listo) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargar();
  }, [listo, cargar]);

  function avisar(texto: string) {
    setAviso(texto);
    setTimeout(() => setAviso((a) => (a === texto ? null : a)), 2500);
  }

  const formId = form?.id ?? null;
  const original = useMemo(() => (formId ? (eventos?.find((e) => e.id === formId) ?? null) : null), [formId, eventos]);
  const hayCambios = !!form && (form.id === null || !original || JSON.stringify(formDe(original)) !== JSON.stringify(form));

  async function elegir(f: Form) {
    if (form && hayCambios && !(await confirmar("Hay cambios sin guardar en este evento. ¿Descartarlos?", { textoConfirmar: "Descartar", textoCancelar: "Seguir editando" }))) {
      return;
    }
    setError(null);
    setForm(f);
  }

  async function guardar() {
    if (!form) return;
    const precioAdulto = leerPlata(form.precioAdulto);
    const precioMenor = leerPlata(form.precioMenor);
    if (precioAdulto === null || precioMenor === null) {
      setError("Cargá los precios (adulto y menú infantil).");
      return;
    }
    const datos: GuardarEvento = {
      nombre: form.nombre.trim(),
      fecha: form.fecha,
      turno: form.turno,
      salonId: form.salonId,
      horaInicio: form.horaInicio,
      cupo: form.cupo.trim() === "" ? null : Number(form.cupo),
      precioAdulto,
      precioMenor,
      edadMenuInfantil: Number(form.edadMenuInfantil),
      edadSinCargo: Number(form.edadSinCargo),
      metodosPago: form.metodosPago,
      mensajeCliente: form.mensajeCliente.trim() || null,
    };
    setGuardando(true);
    try {
      const ev = form.id === null ? await crearEvento(datos) : await guardarEvento(form.id, datos);
      const lista = await getEventos();
      setEventos(lista);
      setForm(formDe(ev));
      setError(null);
      avisar(form.id === null ? `${ev.nombre}: creado` : "Guardado");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo guardar el evento");
    } finally {
      setGuardando(false);
    }
  }

  async function borrar() {
    if (!form?.id || !original) return;
    if (!(await confirmar(`¿Borrar ${original.nombre}? La planilla de ese turno vuelve a ser la de siempre.`, { textoConfirmar: "Borrar" }))) return;
    try {
      await borrarEvento(form.id);
      const lista = await getEventos();
      setEventos(lista);
      setForm(null);
      setError(null);
      avisar("Evento borrado");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No se pudo borrar el evento");
    }
  }

  if (!listo) return null;

  const hoy = todayISO();
  const proximos = (eventos ?? []).filter((e) => e.fecha >= hoy);
  const pasados = (eventos ?? []).filter((e) => e.fecha < hoy).reverse();
  const salonesActivos = salones.filter((s) => s.activo || s.id === form?.salonId);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/" className="text-xs text-tinta-suave underline hover:text-tinta">
            ← Volver a reservas
          </Link>
          <h1 className="mt-1 text-lg font-bold">Eventos</h1>
          <p className="mt-1 max-w-[80ch] text-sm text-tinta-suave">
            Fechas con menú especial pagado por adelantado. Ese turno tiene la pestaña «Ventas» en el panel, la planilla se arma
            sola con las ventas pagadas y el link de reservas lo manda a WhatsApp.
          </p>
        </div>
        <div role="tablist" className="inline-flex gap-1 rounded-[13px] border border-borde bg-arena-suave p-1">
          {(
            [
              ["eventos", "Eventos"],
              ["responsables", "Responsables de venta"],
            ] as [Vista, string][]
          ).map(([v, t]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={vista === v}
              onClick={() => setVista(v)}
              className={`rounded-[10px] px-3.5 py-1.5 text-sm font-semibold ${vista === v ? "bg-marca text-marca-tinta" : "text-tinta-suave hover:text-tinta"}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 rounded-xl bg-ocupada-suave px-4 py-2.5 text-sm text-ocupada">
          {error}
        </div>
      )}

      {vista === "responsables" ? (
        <Responsables vendedores={vendedores} onCambio={setVendedores} onError={setError} />
      ) : eventos === null ? (
        <div className="p-10 text-center text-tinta-suave">Cargando…</div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 rounded-2xl border border-borde bg-superficie p-2.5">
            <button
              type="button"
              disabled={salones.length === 0}
              onClick={() => elegir(formNuevo(salonesActivos[0]?.id ?? salones[0]?.id ?? 0))}
              className="mb-1 rounded-xl bg-evento px-3 py-2 text-sm font-bold text-white disabled:opacity-40"
            >
              + Nuevo evento
            </button>
            <ListaEventos titulo="Próximos" eventos={proximos} salones={salones} elegidoId={form?.id ?? null} onElegir={(e) => elegir(formDe(e))} />
            {pasados.length > 0 && (
              <ListaEventos titulo="Pasados" eventos={pasados} salones={salones} elegidoId={form?.id ?? null} onElegir={(e) => elegir(formDe(e))} />
            )}
            {proximos.length === 0 && pasados.length === 0 && (
              <p className="px-2 py-3 text-[13px] text-tinta-suave">Todavía no hay eventos. Creá el primero con «+ Nuevo evento».</p>
            )}
          </div>

          {form ? (
            <FichaEvento
              form={form}
              original={original}
              salones={salonesActivos}
              hayCambios={hayCambios}
              guardando={guardando}
              onCambiar={(p) => setForm({ ...form, ...p })}
              onGuardar={guardar}
              onDescartar={() => setForm(original ? formDe(original) : null)}
              onBorrar={borrar}
            />
          ) : (
            <div className="rounded-2xl border border-borde bg-superficie p-10 text-center text-sm text-tinta-suave">
              Elegí un evento de la lista o creá uno nuevo.
            </div>
          )}
        </div>
      )}

      {aviso && (
        <div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-tinta px-4 py-2.5 text-sm text-fondo shadow-lg">
          {aviso}
        </div>
      )}
    </div>
  );
}

function ListaEventos({
  titulo,
  eventos,
  salones,
  elegidoId,
  onElegir,
}: {
  titulo: string;
  eventos: Evento[];
  salones: Salon[];
  elegidoId: number | null;
  onElegir: (e: Evento) => void;
}) {
  if (eventos.length === 0) return null;
  return (
    <>
      <span className="px-2 pt-2 pb-1 text-[11px] font-bold tracking-[0.08em] text-tinta-suave uppercase">{titulo}</span>
      {eventos.map((e) => {
        const d = aFecha(e.fecha);
        const sel = e.id === elegidoId;
        return (
          <button
            key={e.id}
            type="button"
            onClick={() => onElegir(e)}
            aria-current={sel}
            className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left ${
              sel ? "border-evento bg-evento-suave" : "border-transparent hover:bg-arena-suave"
            }`}
          >
            <span className="w-11 rounded-lg bg-evento-suave py-1 text-center leading-tight text-evento-tinta">
              <b className="block text-[17px]">{d.getDate()}</b>
              <small className="text-[10px] font-extrabold uppercase">{MES[d.getMonth()]}</small>
            </span>
            <span className="min-w-0">
              <b className="block truncate text-[13.5px]">{e.nombre}</b>
              <small className="block truncate text-xs text-tinta-suave">
                {NOMBRE_TURNO[e.turno]} · {salones.find((s) => s.id === e.salonId)?.nombre ?? "—"} · {e.horaInicio}
              </small>
              <small className="block text-xs text-tinta-suave">
                {e.ventas === 0 ? "Sin ventas" : `${e.ventas} ${e.ventas === 1 ? "venta" : "ventas"} · ${e.vendidos} pagados`}
                {e.cupo ? ` de ${e.cupo}` : ""}
              </small>
            </span>
          </button>
        );
      })}
    </>
  );
}

function Fila({ titulo, ayuda, children, htmlFor }: { titulo: string; ayuda?: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="grid items-start gap-1.5 border-t border-borde/60 pt-3.5 first-of-type:border-t-0 first-of-type:pt-0 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-3.5">
      <div>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-[13.5px] font-bold">
            {titulo}
          </label>
        ) : (
          <b className="block text-[13.5px]">{titulo}</b>
        )}
        {ayuda && <small className="mt-0.5 block text-xs leading-snug text-tinta-suave">{ayuda}</small>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const campo = "w-full min-w-0 rounded-lg border border-borde bg-superficie px-3 py-2 text-sm";

function FichaEvento({
  form,
  original,
  salones,
  hayCambios,
  guardando,
  onCambiar,
  onGuardar,
  onDescartar,
  onBorrar,
}: {
  form: Form;
  original: Evento | null;
  salones: Salon[];
  hayCambios: boolean;
  guardando: boolean;
  onCambiar: (p: Partial<Form>) => void;
  onGuardar: () => void;
  onDescartar: () => void;
  onBorrar: () => void;
}) {
  const salon = salones.find((s) => s.id === form.salonId);
  const turnos = turnosDelSalon(salon);
  const conVentas = (original?.ventas ?? 0) > 0;
  const [otro, setOtro] = useState("");
  const metodos = [...METODOS, ...form.metodosPago.filter((m) => !METODOS.includes(m))];
  const edadInf = Number(form.edadMenuInfantil) || 10;
  const edadGratis = Number(form.edadSinCargo) || 0;
  const adulto = leerPlata(form.precioAdulto);
  const menor = leerPlata(form.precioMenor);

  function alternarMetodo(m: string) {
    onCambiar({ metodosPago: form.metodosPago.includes(m) ? form.metodosPago.filter((x) => x !== m) : [...form.metodosPago, m] });
  }

  return (
    <div className="grid min-w-0 gap-3.5">
      <section className="grid gap-4 rounded-2xl border border-borde bg-superficie p-4.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="text-[17px] font-bold">{form.id === null ? "Nuevo evento" : original?.nombre ?? "Evento"}</h2>
          {original && (
            <Link
              href={`/?fecha=${original.fecha}&turno=${original.turno}&salonId=${original.salonId}`}
              className="rounded-lg border border-borde px-3 py-1.5 text-[13px] font-bold hover:bg-arena-suave"
            >
              Ir a Ventas →
            </Link>
          )}
        </div>
        <Fila titulo="Nombre" ayuda="Se ve en el panel y en el aviso del link." htmlFor="ev-nombre">
          <input
            id="ev-nombre"
            className={`${campo} max-w-sm`}
            value={form.nombre}
            maxLength={80}
            placeholder="Ej: Cena de Nochebuena"
            onChange={(e) => onCambiar({ nombre: e.target.value })}
          />
        </Fila>
        <Fila titulo="Cuándo" ayuda={conVentas ? "Ya tiene ventas: el día, el turno y el salón quedan fijos." : "Una fecha y un turno de un salón."}>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
              Fecha
              <input id="ev-fecha" type="date" disabled={conVentas} className={campo} value={form.fecha} onChange={(e) => onCambiar({ fecha: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
              Salón
              <select
                id="ev-salon"
                disabled={conVentas}
                className={campo}
                value={form.salonId}
                onChange={(e) => {
                  const nuevo = salones.find((s) => s.id === Number(e.target.value));
                  const ts = turnosDelSalon(nuevo);
                  onCambiar({ salonId: Number(e.target.value), turno: ts.includes(form.turno) ? form.turno : ts[ts.length - 1] });
                }}
              >
                {salones.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
              Turno
              <select id="ev-turno" disabled={conVentas} className={campo} value={form.turno} onChange={(e) => onCambiar({ turno: e.target.value as Turno })}>
                {turnos.map((t) => (
                  <option key={t} value={t}>
                    {NOMBRE_TURNO[t]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {form.fecha && <p className="mt-1.5 text-xs text-tinta-suave">{fechaLarga(form.fecha)}</p>}
        </Fila>
        <Fila titulo="Hora de inicio y cupo" ayuda="Todas las reservas del evento quedan a esta hora. Sin cupo = sin límite.">
          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
              Comienza
              <input id="ev-hora" type="time" className={campo} value={form.horaInicio} onChange={(e) => onCambiar({ horaInicio: e.target.value })} />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-tinta-suave">
              Cupo (comensales)
              <input
                id="ev-cupo"
                type="number"
                min={1}
                inputMode="numeric"
                className={campo}
                placeholder="Sin límite"
                value={form.cupo}
                onChange={(e) => onCambiar({ cupo: e.target.value })}
              />
            </label>
          </div>
        </Fila>
        <Fila titulo="Precios y edades" ayuda="El total de cada venta se calcula solo con esto.">
          <div className="grid gap-2">
            <div className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-2.5 rounded-xl border border-borde/70 px-3 py-2.5">
              <span>
                <b className="block text-[13.5px]">Adulto</b>
                <small className="text-xs text-tinta-suave">Desde {edadInf} años</small>
              </span>
              <input
                id="ev-precio-adulto"
                aria-label="Precio adulto"
                inputMode="decimal"
                className={`${campo} text-right tabular-nums`}
                placeholder="$ 0"
                value={form.precioAdulto}
                onChange={(e) => onCambiar({ precioAdulto: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-2.5 rounded-xl border border-borde/70 px-3 py-2.5">
              <span className="text-xs text-tinta-suave">
                <b className="block text-[13.5px] text-tinta">Menú infantil</b>
                De {edadGratis} a{" "}
                <input
                  id="ev-edad-infantil"
                  aria-label="Edad hasta la que es menú infantil"
                  type="number"
                  min={1}
                  max={18}
                  className="w-12 rounded-md border border-borde bg-superficie px-1 py-0.5 text-center font-bold"
                  value={form.edadMenuInfantil === "" ? "" : Number(form.edadMenuInfantil) - 1}
                  onChange={(e) => onCambiar({ edadMenuInfantil: e.target.value === "" ? "" : String(Number(e.target.value) + 1) })}
                />{" "}
                años
              </span>
              <input
                id="ev-precio-menor"
                aria-label="Precio menú infantil"
                inputMode="decimal"
                className={`${campo} text-right tabular-nums`}
                placeholder="$ 0"
                value={form.precioMenor}
                onChange={(e) => onCambiar({ precioMenor: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-2.5 rounded-xl border border-borde/70 px-3 py-2.5">
              <span className="text-xs text-tinta-suave">
                <b className="block text-[13.5px] text-tinta">Sin cargo</b>
                Menores de{" "}
                <input
                  id="ev-edad-gratis"
                  aria-label="Edad hasta la que no pagan"
                  type="number"
                  min={0}
                  max={17}
                  className="w-12 rounded-md border border-borde bg-superficie px-1 py-0.5 text-center font-bold"
                  value={form.edadSinCargo}
                  onChange={(e) => onCambiar({ edadSinCargo: e.target.value })}
                />{" "}
                años · no comen menú
              </span>
              <span className="pr-1 text-right font-extrabold text-asistio-oscuro">$ 0</span>
            </div>
          </div>
        </Fila>
        <Fila titulo="Métodos de pago" ayuda="Los que se pueden elegir en cada venta.">
          <div className="flex flex-wrap gap-1.5">
            {metodos.map((m) => {
              const on = form.metodosPago.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={on}
                  onClick={() => alternarMetodo(m)}
                  className={`rounded-full border px-3 py-1.5 text-[12.5px] font-semibold ${on ? "border-marca bg-marca text-marca-tinta" : "border-borde bg-superficie text-tinta-suave"}`}
                >
                  {m}
                </button>
              );
            })}
            <span className="inline-flex gap-1">
              <input
                id="ev-otro-metodo"
                aria-label="Otro método de pago"
                className="w-32 rounded-full border border-dashed border-borde bg-superficie px-3 py-1.5 text-[12.5px]"
                placeholder="Otro…"
                value={otro}
                maxLength={40}
                onChange={(e) => setOtro(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && otro.trim()) {
                    onCambiar({ metodosPago: [...form.metodosPago.filter((x) => x !== otro.trim()), otro.trim()] });
                    setOtro("");
                  }
                }}
              />
            </span>
          </div>
        </Fila>
        <Fila titulo="Mensaje en el link" ayuda="Lo ve el cliente que quiere reservar ese turno por el link, con el botón de WhatsApp." htmlFor="ev-mensaje">
          <textarea
            id="ev-mensaje"
            rows={2}
            maxLength={300}
            className={`${campo} resize-y`}
            placeholder={`Ese día tenemos ${form.nombre.trim() || "un evento"} con menú especial. Escribinos por WhatsApp para reservar.`}
            value={form.mensajeCliente}
            onChange={(e) => onCambiar({ mensajeCliente: e.target.value })}
          />
        </Fila>
        <Fila titulo="Qué cambia ese día">
          <ul className="grid gap-1.5 rounded-xl border border-dashed border-borde bg-fondo/60 px-3.5 py-3 text-[13px] leading-snug text-tinta-suave">
            <li>
              • {NOMBRE_TURNO[form.turno]} del {form.fecha ? fechaLarga(form.fecha).toLowerCase() : "día elegido"} en {salon?.nombre ?? "el salón"}:
              pestañas <b className="text-tinta">Reservas</b> y <b className="text-tinta">Ventas</b>.
            </li>
            <li>
              • La planilla se arma sola con las ventas pagadas (seña o total), todas a las <b className="text-tinta">{form.horaInicio || "—"}</b>.
            </li>
            <li>• El link de reservas y el bot no toman ese turno: mandan a reservar por WhatsApp.</li>
            {adulto !== null && menor !== null && (
              <li>
                • Ejemplo: 2 adultos y 1 menú infantil = <b className="text-tinta">{plata(adulto * 2 + menor)}</b>.
              </li>
            )}
          </ul>
        </Fila>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {original ? (
          <button
            type="button"
            onClick={onBorrar}
            title={conVentas ? "Tiene ventas: borralas antes desde la pestaña Ventas" : undefined}
            className="rounded-lg border border-ocupada/40 bg-superficie px-3.5 py-2 text-[13.5px] font-bold text-ocupada hover:bg-ocupada-suave"
          >
            Borrar evento
          </button>
        ) : (
          <span />
        )}
        <span className="flex gap-2">
          {hayCambios && (
            <button type="button" onClick={onDescartar} className="rounded-lg border border-borde bg-superficie px-3.5 py-2 text-[13.5px] font-bold hover:bg-arena-suave">
              Descartar
            </button>
          )}
          <button
            type="button"
            onClick={onGuardar}
            disabled={guardando || !hayCambios}
            className="rounded-lg bg-marca px-4 py-2 text-[13.5px] font-bold text-marca-tinta disabled:opacity-40"
          >
            {guardando ? "Guardando…" : form.id === null ? "Crear evento" : "Guardar"}
          </button>
        </span>
      </div>
    </div>
  );
}

function Responsables({
  vendedores,
  onCambio,
  onError,
}: {
  vendedores: Vendedor[];
  onCambio: (v: Vendedor[]) => void;
  onError: (e: string | null) => void;
}) {
  const { confirmar } = useConfirm();

  async function hacer(accion: () => Promise<Vendedor[]>) {
    try {
      onCambio(await accion());
      onError(null);
      return true;
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "No se pudo completar la acción");
      return false;
    }
  }

  return (
    <section className="grid max-w-3xl gap-4 rounded-2xl border border-borde bg-superficie p-4.5">
      <div>
        <h2 className="text-[15.5px] font-bold">Responsables de venta</h2>
        <p className="mt-1 text-[13px] text-tinta-suave">
          Una sola lista para todos los eventos, en dos grupos: Recepción y Salón. En cada venta se elige quién la hizo, y las
          estadísticas y el reporte de ventas cuentan por grupo y por persona. No hace falta que tengan usuario en capax. Al que ya
          no vende, desactivalo: sus ventas viejas siguen contando.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {GRUPOS_VENDEDOR.map(({ grupo, nombre: nombreGrupo }) => {
          const otro = GRUPOS_VENDEDOR.find((g) => g.grupo !== grupo)!;
          const del = vendedores.filter((v) => v.grupo === grupo);
          return (
            <GrupoResponsables
              key={grupo}
              grupo={grupo}
              nombre={nombreGrupo}
              cantidad={del.filter((v) => v.activo).length}
              onAgregar={(nombre) => hacer(() => crearVendedor(nombre, grupo))}
            >
              {del.length === 0 && <p className="py-2 text-[13px] text-tinta-suave">Todavía no hay nadie en {nombreGrupo}.</p>}
              {del.map((v) => (
                <FilaVendedor
                  key={v.id}
                  vendedor={v}
                  otroGrupo={otro.nombre}
                  onRenombrar={(nombre) => hacer(() => patchVendedor(v.id, { nombre }))}
                  onColor={(color) => hacer(() => patchVendedor(v.id, { color }))}
                  onActivo={(activo) => hacer(() => patchVendedor(v.id, { activo }))}
                  onMover={() => hacer(() => patchVendedor(v.id, { grupo: otro.grupo }))}
                  onBorrar={async () => {
                    if (await confirmar(`¿Borrar a ${v.nombre} de la lista?`, { textoConfirmar: "Borrar" })) await hacer(() => borrarVendedor(v.id));
                  }}
                />
              ))}
            </GrupoResponsables>
          );
        })}
      </div>
    </section>
  );
}

function GrupoResponsables({
  grupo,
  nombre,
  cantidad,
  onAgregar,
  children,
}: {
  grupo: GrupoVendedor;
  nombre: string;
  cantidad: number;
  onAgregar: (nombre: string) => Promise<boolean>;
  children: React.ReactNode;
}) {
  const [nuevo, setNuevo] = useState("");

  async function agregar() {
    const n = nuevo.trim();
    if (!n) return;
    if (await onAgregar(n)) setNuevo("");
  }

  return (
    <div className="grid content-start gap-2 rounded-xl border border-borde/70 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold">
          <i aria-hidden className={`h-2.5 w-2.5 rounded-[3px] ${grupo === "recepcion" ? "bg-arena" : "bg-tinta"}`} />
          {nombre}
        </h3>
        <small className="text-xs text-tinta-suave">{cantidad === 1 ? "1 activo" : `${cantidad} activos`}</small>
      </div>
      <div className="grid gap-1.5">{children}</div>
      <div className="flex gap-1.5 border-t border-borde/70 pt-2.5">
        <input
          id={`nuevo-vendedor-${grupo}`}
          aria-label={`Nombre de la persona nueva en ${nombre}`}
          className="min-w-0 flex-1 rounded-lg border border-borde bg-superficie px-3 py-2 text-sm"
          placeholder={grupo === "recepcion" ? "Nombre (ej: Lucía)" : "Nombre (ej: Martín · maître)"}
          value={nuevo}
          maxLength={40}
          onChange={(e) => setNuevo(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && agregar()}
        />
        <button type="button" disabled={!nuevo.trim()} onClick={agregar} className="rounded-lg bg-marca px-3 py-2 text-[13px] font-bold text-marca-tinta disabled:opacity-40">
          + Agregar
        </button>
      </div>
    </div>
  );
}

function FilaVendedor({
  vendedor,
  otroGrupo,
  onRenombrar,
  onColor,
  onActivo,
  onMover,
  onBorrar,
}: {
  vendedor: Vendedor;
  otroGrupo: string;
  onRenombrar: (n: string) => void;
  onColor: (c: string) => void;
  onActivo: (a: boolean) => void;
  onMover: () => void;
  onBorrar: () => void;
}) {
  const [nombre, setNombre] = useState(vendedor.nombre);
  const [colores, setColores] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setNombre(vendedor.nombre), [vendedor.nombre]);

  return (
    <div className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl border border-borde/70 px-3 py-2 ${vendedor.activo ? "" : "bg-arena-suave/50"}`}>
      <span className="relative">
        <button
          type="button"
          aria-label={`Color de ${vendedor.nombre}`}
          onClick={() => setColores((c) => !c)}
          className="grid h-7 w-7 place-items-center rounded-full text-xs font-extrabold text-white"
          style={{ background: vendedor.color }}
        >
          {vendedor.nombre.trim()[0]?.toUpperCase()}
        </button>
        {colores && (
          <span className="absolute top-9 left-0 z-10 flex gap-1.5 rounded-xl border border-borde bg-superficie p-2 shadow-lg">
            {COLORES.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                onClick={() => {
                  onColor(c);
                  setColores(false);
                }}
                className="h-6 w-6 rounded-full"
                style={{ background: c, boxShadow: c === vendedor.color ? "0 0 0 2px var(--color-superficie), 0 0 0 4px var(--color-tinta)" : undefined }}
              />
            ))}
          </span>
        )}
      </span>
      <input
        aria-label="Nombre"
        className={`min-w-0 rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-sm font-semibold hover:border-borde focus:border-borde ${vendedor.activo ? "" : "text-tinta-suave"}`}
        value={nombre}
        maxLength={40}
        onChange={(e) => setNombre(e.target.value)}
        onBlur={() => nombre.trim() && nombre.trim() !== vendedor.nombre && onRenombrar(nombre.trim())}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <span className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onActivo(!vendedor.activo)}
          className={`rounded-full px-2.5 py-1 text-xs font-bold ${vendedor.activo ? "bg-asistio-suave text-asistio-oscuro" : "bg-arena-suave text-tinta-suave"}`}
        >
          {vendedor.activo ? "Activo" : "Inactivo"}
        </button>
        <button
          type="button"
          onClick={onMover}
          aria-label={`Pasar a ${vendedor.nombre} a ${otroGrupo}`}
          title={`Pasar a ${otroGrupo}`}
          className="rounded-lg px-2 py-1 text-xs font-semibold whitespace-nowrap text-tinta-suave hover:bg-arena-suave hover:text-tinta"
        >
          → {otroGrupo}
        </button>
        <button type="button" onClick={onBorrar} aria-label={`Borrar a ${vendedor.nombre}`} className="rounded-lg px-2 py-1 text-sm text-tinta-suave hover:bg-ocupada-suave hover:text-ocupada">
          ✕
        </button>
      </span>
    </div>
  );
}
