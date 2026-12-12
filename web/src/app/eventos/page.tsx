"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, getEventos, getSalones } from "@/lib/api";
import { haySesion } from "@/lib/auth";
import { todayISO } from "@/lib/date";
import { linkVentas } from "@/lib/irAVentas";
import type { Evento, Salon, Turno } from "@/lib/types";

// Eventos para el Staff (mockup capax-staff-eventos, opción A): una tarjeta
// por evento con «Ver ventas» y «+ Cargar venta», que abren el panel en ese
// turno ya en la pestaña Ventas (ver lib/irAVentas.ts). No se crea, cambia
// ni borra nada desde acá: los eventos los arma un administrador en
// /admin/eventos (y la API se lo rechaza al Staff igual).

const NOMBRE_TURNO: Record<Turno, string> = { almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function aFecha(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function Dia({ fecha, chico = false }: { fecha: string; chico?: boolean }) {
  const d = aFecha(fecha);
  return (
    <span className={`${chico ? "w-10 py-0.5" : "w-12 py-1"} flex-none rounded-[10px] bg-evento-suave text-center leading-tight text-evento-tinta`}>
      <b className={`block ${chico ? "text-[15px]" : "text-[19px]"}`}>{d.getDate()}</b>
      <small className="text-[10px] font-extrabold uppercase">{MES[d.getMonth()]}</small>
    </span>
  );
}

export default function EventosStaffPage() {
  const router = useRouter();
  const [listo, setListo] = useState(false);
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [salones, setSalones] = useState<Salon[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!haySesion()) {
      router.replace("/login");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setListo(true);
  }, [router]);

  useEffect(() => {
    if (!listo) return;
    Promise.all([getEventos(), getSalones()])
      .then(([ev, sal]) => {
        setEventos(ev);
        setSalones(sal);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "No se pudieron cargar los eventos"));
  }, [listo]);

  if (!listo) return null;

  const hoy = todayISO();
  const proximos = (eventos ?? []).filter((e) => e.fecha >= hoy);
  const pasados = (eventos ?? []).filter((e) => e.fecha < hoy).reverse();
  const lugar = (e: Evento) => `${NOMBRE_TURNO[e.turno]} · ${salones.find((s) => s.id === e.salonId)?.nombre ?? "—"}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link href="/" className="text-xs text-tinta-suave underline hover:text-tinta">
        ← Volver a reservas
      </Link>
      <h1 className="mt-1 text-lg font-bold">Eventos</h1>
      <p className="mt-1 mb-5 max-w-[70ch] text-sm text-tinta-suave">
        Elegí un evento para ver sus ventas o cargar una nueva. Los eventos los arma un administrador.
      </p>

      {error && (
        <div role="alert" className="mb-4 rounded-xl bg-ocupada-suave px-4 py-2.5 text-sm text-ocupada">
          {error}
        </div>
      )}

      {eventos === null ? (
        !error && <div className="p-10 text-center text-tinta-suave">Cargando…</div>
      ) : (
        <>
          <h2 className="mb-2 text-[11px] font-bold tracking-[0.08em] text-tinta-suave uppercase">Próximos</h2>
          {proximos.length === 0 ? (
            <p className="rounded-2xl border border-borde bg-superficie p-6 text-center text-sm text-tinta-suave">
              No hay eventos próximos.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
              {proximos.map((e) => {
                const pct = e.cupo ? Math.min(100, Math.round((e.vendidos / e.cupo) * 100)) : 0;
                return (
                  <article key={e.id} className="grid gap-3 rounded-2xl border border-borde bg-superficie p-3.5">
                    <div className="flex items-center gap-3">
                      <Dia fecha={e.fecha} />
                      <div className="min-w-0">
                        <b className="block truncate text-[15px]">{e.nombre}</b>
                        <small className="block truncate text-[12.5px] text-tinta-suave">
                          {lugar(e)} · {e.horaInicio}
                        </small>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1.5 flex justify-between gap-2 text-[12.5px] text-tinta-suave tabular-nums">
                        <span>
                          <b className="text-tinta">{e.vendidos}</b> pagados{e.cupo ? ` de ${e.cupo}` : ""}
                        </span>
                        <span>
                          {e.ventas} {e.ventas === 1 ? "venta" : "ventas"}
                        </span>
                      </div>
                      {e.cupo ? (
                        <div className="h-1.5 overflow-hidden rounded-full bg-arena-suave" role="img" aria-label={`${pct} % del cupo pagado`}>
                          <i className="block h-full rounded-full bg-evento" style={{ width: `${pct}%` }} />
                        </div>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={linkVentas(e.fecha, e.turno, e.salonId)}
                        className="rounded-[10px] bg-evento-tinta px-3.5 py-2 text-[13px] font-bold text-superficie"
                      >
                        Ver ventas →
                      </Link>
                      <Link
                        href={linkVentas(e.fecha, e.turno, e.salonId, true)}
                        className="rounded-[10px] border border-borde bg-superficie px-3.5 py-2 text-[13px] font-semibold hover:bg-arena-suave"
                      >
                        + Cargar venta
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {pasados.length > 0 && (
            <>
              <h2 className="mt-6 mb-2 text-[11px] font-bold tracking-[0.08em] text-tinta-suave uppercase">Pasados</h2>
              <div className="overflow-hidden rounded-2xl border border-borde bg-superficie">
                {pasados.map((e) => (
                  <div key={e.id} className="flex items-center gap-3 border-t border-borde px-3 py-2.5 first:border-t-0">
                    <Dia fecha={e.fecha} chico />
                    <div className="min-w-0 flex-1">
                      <b className="block truncate text-[14px]">{e.nombre}</b>
                      <small className="block truncate text-xs text-tinta-suave">
                        {lugar(e)} · {e.ventas} {e.ventas === 1 ? "venta" : "ventas"}, {e.vendidos} pagados
                      </small>
                    </div>
                    <Link href={linkVentas(e.fecha, e.turno, e.salonId)} className="text-[13px] font-bold whitespace-nowrap text-evento-tinta">
                      Ver ventas →
                    </Link>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
