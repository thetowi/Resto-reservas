"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HubConnectionState, type HubConnection } from "@microsoft/signalr";
import { getDia, getEspera, getFechasCerradasWeb, getMeta, ApiError } from "@/lib/api";
import { EVENTO_AVISOS_WEB, EVENTO_IMPRIMIR, guardarContextoPlano } from "@/components/BarraLateral";
import { esAdmin, haySesion } from "@/lib/auth";
import { addDays, todayISO } from "@/lib/date";
import { crearConexion } from "@/lib/signalr";
import { salonAbreElDia, turnoPorDefecto, turnoPorDefectoSinMerienda, turnosDelDia, turnosDelSalon } from "@/lib/turno";
import { EVENTO_MODO, aplicarTema, leerModo, temaPara } from "@/lib/tema";
import { LOGOS_CLIENTE, NOMBRE_PUBLICO } from "@/lib/marca";
import type { Dia, Espera, EventoTurno, FechaCerradaWeb, Mesa, Meta, Reserva, Salon, Turno, TurnoData } from "@/lib/types";
import DateNav from "@/components/DateNav";
import ReporteImpresion from "@/components/ReporteImpresion";
import ReporteCroquis from "@/components/ReporteCroquis";
import DialogoImprimir, { type TipoImpresion } from "@/components/DialogoImprimir";
import { ImpresionCroquisEvento } from "@/components/UbicacionesEvento";
import SalonSelector from "@/components/SalonSelector";
import ShiftSection from "@/components/ShiftSection";
import SolicitudesTurno from "@/components/SolicitudesTurno";
import TurnoToggle from "@/components/TurnoToggle";
import PanelCelular from "@/components/PanelCelular";
import { useEsCelular } from "@/lib/useEsCelular";
import { claveTurnoVentas, pedirVentas } from "@/lib/irAVentas";

// Una fila de reserva "vacía" (autogenerada al abrir el turno, con solo la
// hora default de esa franja) no cuenta como una reserva real cargada —
// para el aviso de "hay algo en otro salón" solo nos interesan las filas
// donde el staff efectivamente completó algún dato.
function tieneDatosCargados(r: Reserva): boolean {
  return (
    r.mesaIds.length > 0 ||
    r.pax !== null ||
    !!r.nombre?.trim() ||
    !!r.habTel?.trim() ||
    !!r.comentarios?.trim() ||
    r.asistio ||
    r.pidioMesa ||
    r.retirada
  );
}

export default function HomePage() {
  const router = useRouter();
  const [listo, setListo] = useState(false);
  const [fecha, setFecha] = useState(todayISO());
  const [turno, setTurno] = useState<Turno>(turnoPorDefecto);
  const [meta, setMeta] = useState<Meta | null>(null);
  // Salon elegido en pantalla (Restaurant, Bar, Aqua Bar, etc): arranca en
  // null hasta que "meta" carga, y ahi se fija al primero de la lista (por
  // Orden) — el usuario lo puede cambiar libremente con el selector.
  const [salonId, setSalonId] = useState<number | null>(null);
  const [dia, setDia] = useState<Dia | null>(null);
  const [espera, setEspera] = useState<Espera[]>([]);
  // Cuántas reservas tiene cada salón (Almuerzo/Cena) en la fecha elegida,
  // para poder avisar en el selector si HAY algo cargado en otro salón
  // distinto al que estás mirando ahora. Se recalcula por fecha (no por
  // turno: un solo getDia trae los dos turnos juntos), y no se toca al
  // cambiar de salón para no repetir pedidos de más.
  const [resumenSalones, setResumenSalones] = useState<
    Record<number, { almuerzo: number; cena: number; merienda: number }>
  >({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
  const avisosTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // En el celular el panel va en tarjetas (PanelCelular); en la compu y la
  // tablet, la planilla de siempre.
  const esCelular = useEsCelular();
  // Fechas sin reservas web (de hoy en adelante), para el boton/franja de
  // cada turno (ver components/CierreWeb.tsx).
  const [cierresWeb, setCierresWeb] = useState<FechaCerradaWeb[]>([]);
  const cargarCierresWeb = useCallback(() => {
    getFechasCerradasWeb()
      .then(setCierresWeb)
      .catch(() => {});
  }, []);
  // Datos para la vista de impresion (ver ReporteImpresion.tsx): a
  // diferencia de "espera" (que solo trae el turno seleccionado en
  // pantalla), la impresion necesita los dos turnos juntos, asi que se
  // piden aparte al apretar "Imprimir" en vez de mantenerlos siempre en
  // memoria.
  const [esperaImpresion, setEsperaImpresion] = useState<{
    almuerzo: Espera[];
    cena: Espera[];
    merienda: Espera[];
  } | null>(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  // «Imprimir el día» pregunta qué imprimir (ver DialogoImprimir.tsx); con
  // el croquis, croquisTurno es el turno que se está imprimiendo.
  const [eligiendoImpresion, setEligiendoImpresion] = useState(false);
  const [croquisTurno, setCroquisTurno] = useState<Turno | null>(null);
  // Turno con evento: el croquis que se imprime es el de Ubicaciones (ver
  // ImpresionCroquisEvento en UbicacionesEvento.tsx).
  const [croquisEvento, setCroquisEvento] = useState<{ evento: EventoTurno; turno: Turno } | null>(null);

  const fechaRef = useRef(fecha);
  const turnoRef = useRef(turno);
  const salonIdRef = useRef(salonId);
  const conexionRef = useRef<HubConnection | null>(null);
  // Si el salon actualmente elegido permite Merienda (ver Salon.permiteMerienda):
  // leido dentro de suscribirA/desuscribirDe via ref (mismo patron que
  // fechaRef/turnoRef/salonIdRef) para no tener que declararlas en las deps
  // de esos useCallback.
  const permiteMeriendaRef = useRef(false);

  useEffect(() => {
    fechaRef.current = fecha;
  }, [fecha]);

  useEffect(() => {
    turnoRef.current = turno;
  }, [turno]);

  useEffect(() => {
    salonIdRef.current = salonId;
  }, [salonId]);

  useEffect(() => {
    permiteMeriendaRef.current = meta?.salones.find((s) => s.id === salonId)?.permiteMerienda ?? false;
  }, [meta, salonId]);

  // Gate de sesion: solo se puede evaluar del lado del cliente (localStorage),
  // asi que necesariamente corre en un efecto post-montaje y actualiza estado
  // una unica vez. Es el patron estandar para paginas protegidas en el App
  // Router cuando la sesion vive en localStorage y no en una cookie legible
  // por el servidor.
  useEffect(() => {
    if (!haySesion()) {
      router.replace("/login");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAdmin(esAdmin());
    // Viene de "Panel →" en Reservas por el link: abre directo en esa
    // fecha, turno y salon (?fecha=&turno=&salonId=), y limpia la URL.
    const params = new URLSearchParams(window.location.search);
    const f = params.get("fecha");
    const t = params.get("turno");
    const s = Number(params.get("salonId"));
    if (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) setFecha(f);
    if (t === "almuerzo" || t === "cena" || t === "merienda") setTurno(t);
    if (Number.isInteger(s) && s > 0) setSalonId(s);
    // Desde Eventos (app/eventos): ir derecho a la pestaña Ventas.
    const v = params.get("ventas");
    if (v && f && t && s > 0) pedirVentas(claveTurnoVentas(f, t, s), v === "nueva");
    if (f || t || s) window.history.replaceState(null, "", "/");
    setListo(true);
  }, [router]);

  // Fechas sin reservas web: al entrar y cada minuto. (El contador de
  // "Reservas web" lo lleva la barra lateral, ver components/BarraLateral.)
  useEffect(() => {
    if (!listo) return;
    cargarCierresWeb();
    const cierres = setInterval(cargarCierresWeb, 60_000);
    return () => clearInterval(cierres);
  }, [listo, cargarCierresWeb]);

  // Cargar mesas/salones una sola vez
  useEffect(() => {
    if (!listo) return;
    getMeta()
      .then(setMeta)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Error cargando datos"));
  }, [listo]);

  // Apenas llega "meta" por primera vez, fija el salon elegido al primero de
  // la lista (por Orden) — no se vuelve a tocar despues, para no pisarle la
  // eleccion al usuario cuando "meta" se actualiza por otros motivos
  // (ej. alguien creo una mesa nueva).
  useEffect(() => {
    if (meta && salonId === null && meta.salones.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSalonId(meta.salones[0].id);
    }
  }, [meta, salonId]);

  // Resumen de reservas de TODOS los salones para la fecha elegida (no solo
  // el que está en pantalla): sirve para avisar en el SalonSelector cuando
  // otro salón tiene algo cargado. Ojo: NO estamos suscriptos por SignalR a
  // los salones que no son el elegido (suscribirA solo pide los grupos del
  // salon activo), así que esto no se actualiza solo cuando alguien carga
  // una reserva en otro salón mientras vos mirás este — por eso se repite
  // cada minuto (setInterval) y además cada vez que cambiás de salón
  // (salonId en las deps): ese es el momento en que más importa tener la
  // foto al día, porque es cuando el selector recién va a mostrar cuál de
  // los otros salones avisa. Depende de "meta.salones" (no de "meta"
  // entero) para no repetirse cada vez que llega un broadcast de mesas, que
  // cambia la referencia de "meta" pero no la lista de salones.
  useEffect(() => {
    if (!listo || !meta) return;
    let activo = true;
    // Capturado en una variable propia (en vez de usar "meta.salones"
    // directo adentro de cargarResumen): TypeScript no puede garantizar que
    // "meta" siga sin ser null para cuando corra el closure pasado a
    // setInterval más abajo (podría ejecutarse mucho después del chequeo de
    // arriba), así que no deja usar meta.salones ahí adentro sin repetir el
    // chequeo. Esto resuelve ese error de build sin cambiar el comportamiento.
    const salones = meta.salones;

    function cargarResumen() {
      Promise.all(
        salones.map((s) =>
          // Solo para contar: no abre la planilla de los otros salones (y no
          // compite con el pedido del salón elegido abriendo el mismo día).
          getDia(fecha, s.id, false)
            .then((data): [number, { almuerzo: number; cena: number; merienda: number }] => [
              s.id,
              {
                almuerzo: data.almuerzo.reservas.filter(tieneDatosCargados).length,
                cena: data.cena.reservas.filter(tieneDatosCargados).length,
                merienda: data.merienda ? data.merienda.reservas.filter(tieneDatosCargados).length : 0,
              },
            ])
            .catch((): [number, { almuerzo: number; cena: number; merienda: number }] => [
              s.id,
              { almuerzo: 0, cena: 0, merienda: 0 },
            ]),
        ),
      ).then((entradas) => {
        if (activo) setResumenSalones(Object.fromEntries(entradas));
      });
    }

    cargarResumen();
    const id = setInterval(cargarResumen, 60_000);

    return () => {
      activo = false;
      clearInterval(id);
    };
  }, [listo, meta?.salones, fecha, salonId]);

  // Si el salon elegido deja de ofrecer el turno que se estaba mirando (lo
  // cambiaron desde /admin/salones, o se cambio de salon), hay que sacarlo
  // de ahi para no dejarlo viendo un turno que ya no puede elegir.
  // También si ese día el salón no abre ese turno (ej. la Parrilla, que a la
  // noche abre solo los viernes): se pasa a uno que sí abra.
  useEffect(() => {
    if (!listo || !meta || salonId === null) return;
    const salon = meta.salones.find((s) => s.id === salonId);
    if (!salon) return;
    const delDia = turnosDelDia(salon, fecha);
    const ofrecidos = delDia.length > 0 ? delDia : turnosDelSalon(salon);
    if (ofrecidos.includes(turno)) return;
    const sinMerienda = turnoPorDefectoSinMerienda();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTurno(ofrecidos.includes(sinMerienda) ? sinMerienda : ofrecidos[0]);
  }, [listo, meta, salonId, turno, fecha]);

  // Salones que ese día no abren ningún turno (ej. la Parrilla, que abre
  // solo viernes y sábados): no se muestran en el selector, salvo que
  // tengan reservas cargadas ese día. Si el elegido es uno de esos, se pasa
  // al primero que abra (se puede volver desde el «+» del selector).
  const salonVisible = useCallback(
    (s: Salon) => {
      const r = resumenSalones[s.id];
      return salonAbreElDia(s, fecha) || (!!r && r.almuerzo + r.merienda + r.cena > 0);
    },
    [fecha, resumenSalones],
  );
  const salonElegidoAMano = useRef<number | null>(null);
  useEffect(() => {
    if (!listo || !meta || salonId === null) return;
    const actual = meta.salones.find((s) => s.id === salonId);
    if (!actual || salonVisible(actual) || salonElegidoAMano.current === salonId) return;
    const primero = meta.salones.find(salonVisible);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (primero) setSalonId(primero.id);
  }, [listo, meta, salonId, salonVisible]);

  // Modo claro / oscuro según el turno (ver lib/tema.ts): almuerzo y
  // merienda en claro, cena en oscuro, salvo que se haya fijado a mano.
  // Al cambiar de turno, el modo nuevo se abre en círculo desde el selector.
  const selectorTurnoRef = useRef<HTMLDivElement>(null);
  const turnoAnterior = useRef<Turno | null>(null);
  useEffect(() => {
    if (!listo) return;
    const cambio = turnoAnterior.current !== null && turnoAnterior.current !== turno;
    turnoAnterior.current = turno;
    aplicarTema(temaPara(leerModo(), turno), cambio ? selectorTurnoRef.current : null);
  }, [listo, turno]);
  // Si en la barra lateral vuelven al automático, el modo sigue al turno.
  useEffect(() => {
    const alCambiarModo = () => aplicarTema(temaPara(leerModo(), turnoAnterior.current ?? turnoPorDefecto()), selectorTurnoRef.current);
    window.addEventListener(EVENTO_MODO, alCambiarModo);
    return () => window.removeEventListener(EVENTO_MODO, alCambiarModo);
  }, []);

  const suscribirA = useCallback(async (f: string, s: number) => {
    const conexion = conexionRef.current;
    if (!conexion || conexion.state !== HubConnectionState.Connected) return;
    await conexion.invoke("Suscribirse", f, "almuerzo", s);
    if (permiteMeriendaRef.current) await conexion.invoke("Suscribirse", f, "merienda", s);
    await conexion.invoke("Suscribirse", f, "cena", s);
  }, []);

  const desuscribirDe = useCallback(async (f: string, s: number) => {
    const conexion = conexionRef.current;
    if (!conexion || conexion.state !== HubConnectionState.Connected) return;
    await conexion.invoke("Desuscribirse", f, "almuerzo", s).catch(() => {});
    if (permiteMeriendaRef.current) await conexion.invoke("Desuscribirse", f, "merienda", s).catch(() => {});
    await conexion.invoke("Desuscribirse", f, "cena", s).catch(() => {});
  }, []);

  // Conexion SignalR: se arma una vez, se re-suscribe cuando cambia la fecha
  // o el salon.
  useEffect(() => {
    if (!listo) return;
    const conexion = crearConexion();
    conexionRef.current = conexion;

    conexion.on("TurnoActualizado", (data: TurnoData) => {
      // Si entra una reserva por el link en el turno que se esta mirando,
      // llega como TurnoActualizado: se le avisa a la barra lateral para que
      // refresque el contador (agrupando cambios seguidos).
      if (avisosTimerRef.current) clearTimeout(avisosTimerRef.current);
      avisosTimerRef.current = setTimeout(() => window.dispatchEvent(new Event(EVENTO_AVISOS_WEB)), 1500);
      if (data.fecha !== fechaRef.current || data.salonId !== salonIdRef.current) return;
      setDia((prev) => (prev ? { ...prev, [data.turno]: data } : prev));
    });

    // Las mesas son globales (no dependen de fecha/turno/salon): cualquier
    // cambio hecho desde /admin/mesas, por cualquier persona conectada, se
    // refleja aca al instante sin recargar. El frontend filtra por salon
    // elegido donde haga falta.
    conexion.on("MesasActualizado", (mesas: Mesa[]) => {
      setMeta((prev) => (prev ? { ...prev, mesas } : prev));
    });

    conexion.on("SalonesActualizados", (salones: Salon[]) => {
      // Esta pantalla solo trabaja con salones ACTIVOS (mismo filtro que ya
      // aplica getMeta() en el fetch inicial, ver /lib/api.ts): el broadcast
      // en sí trae TODOS (activos e inactivos, lo necesita /admin/salones),
      // así que sin este filtro un salón recién desactivado por otra
      // persona volvía a aparecer acá en vivo.
      setMeta((prev) => (prev ? { ...prev, salones: salones.filter((s) => s.activo) } : prev));
    });

    // La lista de espera viaja en el mismo grupo fecha:turno:salon que las
    // reservas (ver suscribirA: nos suscribimos a almuerzo y cena de la
    // fecha+salon elegidos), asi que filtramos por turno y salon ademas de
    // fecha antes de aplicar la actualizacion.
    conexion.on(
      "EsperaActualizada",
      (data: { fecha: string; turno: Turno; salonId: number; lista: Espera[] }) => {
        if (
          data.fecha !== fechaRef.current ||
          data.turno !== turnoRef.current ||
          data.salonId !== salonIdRef.current
        ) {
          return;
        }
        setEspera(data.lista);
      },
    );

    // Ojo con el orden acá: start() es async, así que en el momento en que
    // se monta este efecto la conexión todavía NO está conectada. El efecto
    // de "cargar el día" (más abajo) también intenta suscribirse cuando
    // cambia la fecha, pero si corre antes de que esta promesa resuelva, se
    // encuentra la conexión sin conectar y se rinde sin reintentar — eso
    // hacía que el panel de mesas (que depende 100% del broadcast, a
    // diferencia de las filas de reserva que tienen su propio estado local)
    // se quedara pintado con el color viejo hasta recargar la página. Por
    // eso acá, apenas termina de conectar, nos suscribimos nosotros mismos
    // a la fecha/salon actual (vía las refs, no el closure de "fecha").
    conexion
      .start()
      .then(() => {
        if (salonIdRef.current !== null) suscribirA(fechaRef.current, salonIdRef.current);
      })
      .catch(() => {
        // si falla la conexion en tiempo real, la app sigue funcionando
        // igual con fetch normal, solo sin actualizaciones en vivo
      });

    // Si se corta y vuelve la conexion (wifi, servidor reiniciado, etc.),
    // SignalR reconecta solo (withAutomaticReconnect), pero los grupos hay
    // que volver a pedirlos a mano: el servidor no se acuerda a que grupos
    // estaba un ConnectionId que ya no existe.
    conexion.onreconnected(() => {
      if (salonIdRef.current !== null) suscribirA(fechaRef.current, salonIdRef.current);
    });

    return () => {
      if (avisosTimerRef.current) clearTimeout(avisosTimerRef.current);
      conexion.stop();
    };
  }, [listo, suscribirA]);

  // Cargar el dia + (re)suscribirse cuando cambia la fecha o el salon. El
  // fetch depende de "fecha"/"salonId" (estado de React), asi que tiene que
  // vivir en un efecto; el setCargando(true) inicial es necesario para
  // mostrar el loader mientras el fetch esta en vuelo.
  useEffect(() => {
    if (!listo || salonId === null) return;
    let activo = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCargando(true);

    getDia(fecha, salonId)
      .then((data) => {
        if (activo) setDia(data);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Error cargando el día"))
      .finally(() => activo && setCargando(false));

    suscribirA(fecha, salonId);

    return () => {
      activo = false;
      desuscribirDe(fecha, salonId);
    };
  }, [listo, fecha, salonId, suscribirA, desuscribirDe]);

  // La lista de espera es propia de fecha+turno+salon (a diferencia de
  // "dia", que ya trae los dos turnos juntos), asi que se recarga cuando
  // cambia cualquiera de los tres.
  useEffect(() => {
    if (!listo || salonId === null) return;
    let activo = true;
    getEspera(fecha, turno, salonId)
      .then((lista) => {
        if (activo) setEspera(lista);
      })
      .catch(() => {
        // si falla, la pantalla sigue funcionando igual sin lista de espera
      });
    return () => {
      activo = false;
    };
  }, [listo, fecha, turno, salonId]);

  // "Impresion del dia": trae los dos turnos completos (independiente de
  // cual este seleccionado en pantalla) antes de disparar window.print(),
  // para que ReporteImpresion tenga todo listo cuando el navegador arma el
  // documento. El requestAnimationFrame le da un tick al DOM para que el
  // bloque "print:block" recien montado (con los datos ya en estado) se
  // termine de renderizar antes de imprimir.
  async function imprimir() {
    if (salonId === null) return;
    setImprimiendo(true);
    try {
      const permiteMeriendaActual = meta?.salones.find((s) => s.id === salonId)?.permiteMerienda ?? false;
      const [datosAlmuerzo, datosCena, datosMerienda] = await Promise.all([
        getEspera(fecha, "almuerzo", salonId),
        getEspera(fecha, "cena", salonId),
        permiteMeriendaActual ? getEspera(fecha, "merienda", salonId) : Promise.resolve([]),
      ]);
      setEsperaImpresion({ almuerzo: datosAlmuerzo, cena: datosCena, merienda: datosMerienda });
      requestAnimationFrame(() => window.print());
    } catch {
      setError("No se pudo preparar la impresión del día");
    } finally {
      setImprimiendo(false);
    }
  }

  // "Mapa del salón" de la barra lateral: abre /plano con la fecha, turno y
  // salón que se están viendo acá (ver plano/page.tsx, que los lee de la
  // URL) en vez de caer siempre en hoy/turno actual/primer salón.
  useEffect(() => {
    guardarContextoPlano(`/plano?fecha=${fecha}&turno=${turno}${salonId !== null ? `&salonId=${salonId}` : ""}`);
  }, [fecha, turno, salonId]);

  // Croquis de ubicación (ver ReporteCroquis.tsx): hoja A4 apaisada solo
  // mientras se imprime; al terminar se desmonta y la impresión vuelve a ser
  // la del día.
  function imprimirCroquis(t: Turno) {
    const datos = t === "almuerzo" ? dia?.almuerzo : t === "merienda" ? dia?.merienda : dia?.cena;
    if (datos?.evento) {
      setImprimiendo(true);
      setCroquisEvento({ evento: datos.evento, turno: t });
      return;
    }
    setCroquisTurno(t);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const hoja = document.createElement("style");
        hoja.textContent = "@page { size: A4 landscape; margin: 9mm; }";
        document.head.appendChild(hoja);
        const fin = () => {
          hoja.remove();
          setCroquisTurno(null);
          window.removeEventListener("afterprint", fin);
        };
        window.addEventListener("afterprint", fin);
        window.print();
      }),
    );
  }

  function elegirImpresion(tipo: TipoImpresion, t: Turno) {
    setEligiendoImpresion(false);
    if (tipo === "croquis") imprimirCroquis(t);
    else void imprimir();
  }

  // "Imprimir el día" de la barra lateral: pregunta si el resumen del día o
  // el croquis de ubicación, de lo que se esta viendo.
  useEffect(() => {
    const alImprimir = () => setEligiendoImpresion(true);
    window.addEventListener(EVENTO_IMPRIMIR, alImprimir);
    return () => window.removeEventListener(EVENTO_IMPRIMIR, alImprimir);
  });

  // Atajos del encabezado: ← y → cambian de día, H vuelve a hoy. No se
  // toman mientras se escribe en una celda, con una ventana abierta o con
  // Ctrl/Cmd/Alt (para no pisar los del navegador).
  useEffect(() => {
    const alTeclado = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      // Ventanas (confirmaciones, borrar, cierre web, calendario) y menús
      // abiertos (que ponen una capa .fixed.inset-0 para cerrarse).
      if (document.querySelector("[role=dialog], [role=alertdialog], .fixed.inset-0")) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setFecha((f) => addDays(f, -1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setFecha((f) => addDays(f, 1));
      } else if (e.key === "h" || e.key === "H") {
        setFecha(todayISO());
      }
    };
    window.addEventListener("keydown", alTeclado);
    return () => window.removeEventListener("keydown", alTeclado);
  }, []);

  if (!listo) return null;

  // Mesas del salon elegido nada mas: se usa como fallback para el reporte
  // impreso (que necesita los dos turnos juntos y no tiene sentido pedirle
  // que resuelva divisiones puntuales). La grilla de reservas y el panel de
  // "Mesas disponibles" usan, en cambio, la lista propia de cada turno
  // (dia.almuerzo.mesas / dia.cena.mesas), que ya viene resuelta por el
  // backend con las mitades temporales si hubo una division por turno.
  const mesasDelSalon = meta?.mesas.filter((m) => m.salonId === salonId) ?? [];
  const salonActual = meta?.salones.find((s) => s.id === salonId) ?? null;
  // Salones (distintos al elegido) que tienen alguna reserva cargada en el
  // turno que estás mirando ahora — se lo pasamos al selector (ver
  // SalonSelector.tsx) para que anime el botón correspondiente. Si está
  // vacío en ese turno, no se marca nada.
  //
  // Caso especial (Merienda): si el salón donde estás parado NO ofrece
  // Merienda (ej. Restaurant), nunca vas a poder pararte en ese turno para
  // que el chequeo de arriba la detecte solo — "turno" siempre va a ser
  // almuerzo o cena ahí, así que una reserva de Merienda en OTRO salón
  // quedaría invisible para siempre. Por eso, en ese caso puntual, también
  // se suma el conteo de Merienda de los demás salones — pero SOLO si
  // estás mirando Almuerzo: si ya estás en Cena, la Merienda (16-18hs) ya
  // pasó, así que avisarla sería ruido, no una ayuda.
  const salonesConReservas = new Set(
    meta?.salones
      .filter((s) => {
        if (s.id === salonId) return false;
        if ((resumenSalones[s.id]?.[turno] ?? 0) > 0) return true;
        if (turno === "almuerzo" && !salonActual?.permiteMerienda && (resumenSalones[s.id]?.merienda ?? 0) > 0) {
          return true;
        }
        return false;
      })
      .map((s) => s.id) ?? [],
  );
  // Una vez que ya estás parado en el salón correcto (el que sí ofrece
  // Merienda y tiene la reserva), el aviso de Salones ya cumplió su función
  // de "traerte hasta acá" — lo que falta es terminar de guiarte hasta el
  // turno Merienda en sí, por si seguís mirando Almuerzo de ese mismo
  // salón. Mismo anillo rojo, ahora en TurnoToggle. Mismo criterio que
  // arriba: solo desde Almuerzo (en Cena la Merienda ya pasó).
  const turnosConAviso = new Set<Turno>();
  if (
    salonId !== null &&
    salonActual?.permiteMerienda &&
    turno === "almuerzo" &&
    (resumenSalones[salonId]?.merienda ?? 0) > 0
  ) {
    turnosConAviso.add("merienda");
  }

  const cierreWebDelDia = cierresWeb.find((c) => c.fecha === fecha) ?? null;

  // Selector de salón: los que abren ese día (y el elegido), con la cantidad
  // de reservas del turno; los demás van al «+».
  const salonesVisibles = meta?.salones.filter((s) => s.id === salonId || salonVisible(s)) ?? [];
  const salonesOcultos = meta?.salones.filter((s) => !salonesVisibles.includes(s)) ?? [];
  const turnoDia = dia ? (turno === "almuerzo" ? dia.almuerzo : turno === "merienda" ? dia.merienda : dia.cena) : null;
  const conteosSalones: Record<number, number> = Object.fromEntries(
    salonesVisibles.map((s) => [
      s.id,
      s.id === salonId && turnoDia ? turnoDia.reservas.filter((r) => r.pax !== null).length : (resumenSalones[s.id]?.[turno] ?? 0),
    ]),
  );
  const turnosParaElegir = (() => {
    const delDia = turnosDelDia(salonActual, fecha);
    return delDia.length > 0 ? delDia : turnosDelSalon(salonActual);
  })();

  return (
    <div>
      {/* Toda la UI interactiva se oculta al imprimir: lo unico que debe
          quedar en el papel es ReporteImpresion (mas abajo, "hidden
          print:block"). */}
      <div className="print:hidden">
      {/* Una sola fila con dos columnas en vez de una pila de renglones
          sueltos: la columna izquierda (marca+fecha arriba, acciones de
          usuario abajo) se estira a la misma altura que la columna derecha
          (Salones+Turno, que es más alta por la leyenda de "Hay reservas")
          — así no queda un hueco vacío al lado de esas cajas, y "Hola,
          Admin" cae justo debajo de la marca en vez de perdido en su
          propio renglón de ancho completo. Ningún cambio de ancho en un
          lado reacomoda al otro: son hermanos de flex, no se pisan. */}
      {!esCelular && (
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-borde bg-superficie px-7 py-3.5">
        {/* Opción A del mockup capax-encabezado-prototipo: la fecha en una
            línea a la izquierda (DateNav) y Salón / Turno a la derecha,
            donde estaban, como controles segmentados con su etiqueta (y el
            anillo rojo de siempre en el salón con reservas). El
            logo, los accesos y la cuenta están en la barra lateral. */}
        {/* Logo del restaurante (claro u oscuro según el modo, ver
            .logo-cliente) y la fecha, juntos a la izquierda. */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
        <span className="flex items-center gap-5">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG del cliente, sin optimizar */}
          <img src={LOGOS_CLIENTE.barra} alt={NOMBRE_PUBLICO} className="logo-cliente logo-cliente-claro h-8 w-auto" />
          {/* eslint-disable-next-line @next/next/no-img-element -- idem, para el modo oscuro */}
          <img src={LOGOS_CLIENTE.barraOscuro} alt={NOMBRE_PUBLICO} className="logo-cliente logo-cliente-oscuro h-8 w-auto" />
          <span aria-hidden className="hidden h-9 w-px bg-borde xl:block" />
        </span>
        <DateNav
          fecha={fecha}
          onPrev={() => setFecha((f) => addDays(f, -1))}
          onNext={() => setFecha((f) => addDays(f, 1))}
          onHoy={() => setFecha(todayISO())}
          onFecha={setFecha}
        />
        </div>
        <div className="ml-auto flex flex-wrap items-end gap-4">
          <div className="grid gap-1.5">
            <span className="flex items-center gap-3 pl-1 text-[10.5px] font-bold tracking-[0.12em] text-tinta-suave uppercase">
              Salón
              {/* Qué significa el anillo rojo que gira en un salón (ver
                  boton-salon-aviso en globals.css): solo cuando hay alguno. */}
              {salonesConReservas.size > 0 && (
                <span className="flex items-center gap-1.5 text-[11px] font-medium tracking-normal normal-case">
                  <span className="leyenda-salon-aviso" aria-hidden="true" />
                  Hay reservas
                </span>
              )}
            </span>
            {meta && salonId !== null && (
              <SalonSelector
                salones={salonesVisibles}
                salonId={salonId}
                onCambiar={(id) => {
                  salonElegidoAMano.current = id;
                  setSalonId(id);
                }}
                salonesConAviso={salonesConReservas}
                conteos={conteosSalones}
                ocultos={salonesOcultos}
              />
            )}
          </div>
          <div className="grid gap-1.5" ref={selectorTurnoRef}>
            <span className="pl-1 text-[10.5px] font-bold tracking-[0.12em] text-tinta-suave uppercase">Turno</span>
            <TurnoToggle
              turno={turno}
              onCambiar={setTurno}
              permiteMerienda={salonActual?.permiteMerienda ?? false}
              turnos={turnosParaElegir}
              turnosConAviso={turnosConAviso}
            />
          </div>
        </div>
      </header>
      )}

      {imprimiendo && (
        <div role="status" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-tinta px-4 py-2.5 text-sm text-fondo shadow-lg">
          Preparando la impresión…
        </div>
      )}

      {error && (
        <div className="mx-7 mt-4 rounded-xl bg-ocupada-suave px-4 py-2.5 text-sm text-ocupada">
          {error}
        </div>
      )}

      {!meta || salonId === null || cargando || !dia ? (
        <div className="p-16 text-center text-tinta-suave">Cargando…</div>
      ) : esCelular ? (
        <PanelCelular
          fecha={fecha}
          onFecha={setFecha}
          turno={turno}
          onTurno={setTurno}
          salones={salonesVisibles}
          salonId={salonId}
          onSalon={setSalonId}
          dia={dia}
          espera={espera}
          onEspera={setEspera}
          onTurnoData={(data) => setDia((prev) => (prev ? { ...prev, [data.turno]: data } : prev))}
          conteos={resumenSalones}
          salonesConAviso={salonesConReservas}
          turnosConAviso={turnosConAviso}
        />
      ) : (
        <main className="flex flex-col gap-7 px-7 py-6 pb-16">
          {/* Solicitudes del link para este turno (todavía fuera de la grilla). */}
          <SolicitudesTurno fecha={fecha} turno={turno} salonId={salonId} />
          {turno === "almuerzo" ? (
            <ShiftSection
              titulo="Almuerzo"
              fecha={fecha}
              turno="almuerzo"
              salonId={salonId}
              salones={meta.salones}
              data={dia.almuerzo}
              mesas={dia.almuerzo.mesas}
              espera={espera}
              admin={admin}
              onEsperaActualizada={setEspera}
              cierreWeb={cierreWebDelDia}
              onCierreWebCambio={cargarCierresWeb}
            />
          ) : turno === "merienda" ? (
            dia.merienda ? (
              <ShiftSection
                titulo="Merienda"
                fecha={fecha}
                turno="merienda"
                salonId={salonId}
                salones={meta.salones}
                data={dia.merienda}
                mesas={dia.merienda.mesas}
                espera={espera}
                admin={admin}
                onEsperaActualizada={setEspera}
                cierreWeb={cierreWebDelDia}
                onCierreWebCambio={cargarCierresWeb}
              />
            ) : (
              <div className="p-16 text-center text-tinta-suave">
                Este salón no tiene habilitado el turno Merienda.
              </div>
            )
          ) : (
            <ShiftSection
              titulo="Cena"
              fecha={fecha}
              turno="cena"
              salonId={salonId}
              salones={meta.salones}
              data={dia.cena}
              mesas={dia.cena.mesas}
              espera={espera}
              admin={admin}
              onEsperaActualizada={setEspera}
              cierreWeb={cierreWebDelDia}
              onCierreWebCambio={cargarCierresWeb}
            />
          )}
        </main>
      )}
      </div>

      {eligiendoImpresion && (
        <DialogoImprimir
          turnoActual={turno}
          conMerienda={!!dia?.merienda}
          eventos={{
            almuerzo: dia?.almuerzo.evento?.nombre,
            merienda: dia?.merienda?.evento?.nombre,
            cena: dia?.cena.evento?.nombre,
          }}
          onImprimir={elegirImpresion}
          onCerrar={() => setEligiendoImpresion(false)}
        />
      )}

      {croquisEvento && meta && (
        <ImpresionCroquisEvento
          evento={croquisEvento.evento}
          fecha={fecha}
          turno={croquisEvento.turno}
          salones={meta.salones}
          onListo={() => setImprimiendo(false)}
          onFin={() => setCroquisEvento(null)}
          onError={(mensaje) => {
            setImprimiendo(false);
            setCroquisEvento(null);
            setError(mensaje);
          }}
        />
      )}

      {dia && croquisTurno && (croquisTurno !== "merienda" || dia.merienda) && (
        <ReporteCroquis
          fecha={fecha}
          salonNombre={salonActual?.nombre ?? null}
          turno={croquisTurno}
          data={croquisTurno === "almuerzo" ? dia.almuerzo : croquisTurno === "cena" ? dia.cena : dia.merienda!}
        />
      )}

      {dia && meta && esperaImpresion && !croquisTurno && (
        <ReporteImpresion
          fecha={fecha}
          salonNombre={salonActual?.nombre ?? null}
          mesas={mesasDelSalon}
          almuerzo={dia.almuerzo}
          cena={dia.cena}
          merienda={dia.merienda}
          esperaAlmuerzo={esperaImpresion.almuerzo}
          esperaCena={esperaImpresion.cena}
          esperaMerienda={esperaImpresion.merienda}
        />
      )}
    </div>
  );
}