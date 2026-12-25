"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "./ConfirmProvider";
import PiezaPlano from "./PiezaPlano";
import { CirculoDieta } from "./IconoDieta";
import {
  GAP_PAR,
  MARGEN_SILLAS,
  SillaSvg,
  dimensionesPorCapacidad,
  etiquetasPar,
  sillasDeMesa,
} from "./PlanoSalon";
import { ordenarPiezas } from "@/lib/piezasPlano";
import { compararCodigos } from "@/lib/croquis";
import {
  MAX_PUNTERAS,
  alcanza,
  avisoPunteras,
  etiquetaLugares,
  fijasDeMesas,
  ladosPunteras,
  punterasPorMesa,
  repartirPunteras,
  sumaPunteras,
  textoPunteras,
  totalPunteras,
  type LadoPuntera,
} from "@/lib/punteras";
import { nombreDieta, type TipoDieta } from "@/lib/dieta";
import type { ElementoPlano, Salon } from "@/lib/types";

// Pestaña «Ubicaciones» de un evento grande (la arma UbicacionesEvento.tsx
// con los datos del turno; nació del prototipo /eventos/ubicar, mockup
// capax-evento-ubicacion). El plano es el real de cada salón del evento
// (posición, forma, rotación y piezas del Mapa del salón). Se arrastran las
// reservas a las mesas (o se toca la reserva y después la mesa) y las
// ubicadas salen de la lista; se pueden dividir y unir mesas, agregar mesas
// que solo existen para el evento, moverlas y cambiarles el número: todo
// eso vale solo para el evento, el Mapa del salón no cambia. Cada salón
// tiene zoom (botones o Ctrl + rueda / pellizco) y el croquis para imprimir
// sale de esta misma organización (CroquisEvento, abajo).
//
// Este componente no guarda nada: cada cambio lo hace `acciones` (la API).
// Mientras se guarda, lo arrastrado ya se ve en su lugar nuevo (posLocal y
// asigLocal) para que no "salte" hasta que vuelva la respuesta.

export interface MesaU {
  id: string;
  // Id de la mesa en la base.
  realId: number;
  codigo: string;
  capacidad: number;
  forma: "redonda" | "cuadrada";
  rotacion: number;
  x: number;
  y: number;
  salonId: number;
  // Mesa agregada solo para el evento (alquilada o armada para la ocasión).
  extra: boolean;
  // Mitad de una mesa dividida para el evento: el id de la mesa original.
  base?: string;
  // Lugar y número de siempre (solo las mesas del salón; las del turno no
  // tienen): para saber si se movió o se renombró y poder volver.
  orig?: { x: number; y: number; codigo: string };
  // La tiene alguien que no es del evento (otra reserva del salón o un
  // walk-in): no se le puede sentar a nadie.
  ocupada?: boolean;
  // Mesa larga (mesas pegadas para el evento): las que la forman, «45 + 46 + 47».
  unida?: string;
  // Punteras puestas a mano (solo las mesas del evento): ya cuentan como lugares.
  punteras?: number;
}

export interface ReservaU {
  id: number;
  nombre: string;
  pax: number;
  infantiles?: number;
  dieta?: TipoDieta[];
  hab?: string;
  mesas: string[];
}

export interface AccionesUbicacion {
  asignar: (cambios: { id: number; mesas: string[] }[]) => Promise<void>;
  mover: (m: MesaU, x: number, y: number) => Promise<void>;
  dividir: (m: MesaU) => Promise<void>;
  unir: (base: string) => Promise<void>;
  agregar: (
    salonId: number,
    forma: "redonda" | "cuadrada",
    capacidad: number,
    codigo: string,
    x: number,
    y: number,
    rotacion: 0 | 90,
    punteras: number,
  ) => Promise<void>;
  renombrar: (m: MesaU, codigo: string) => Promise<void>;
  cambiarMesa: (m: MesaU, cambios: { capacidad?: number; forma?: "redonda" | "cuadrada"; rotacion?: 0 | 90; punteras?: number }) => Promise<void>;
  quitar: (m: MesaU) => Promise<void>;
  // Pegar `arrastrada` a `quieta` (que pone el número): queda una mesa larga
  // en (x, y), acostada (0) o parada (90). `separar` la deshace.
  unirMesas: (quieta: MesaU, arrastrada: MesaU, x: number, y: number, rotacion: 0 | 90) => Promise<void>;
  separar: (m: MesaU) => Promise<void>;
  salones: (ids: number[]) => Promise<void>;
  restaurar: (salonId: number) => Promise<void>;
}

type Arrastre =
  | { tipo: "reserva"; resId: number; desdeMesa?: string; x: number; y: number; x0: number; y0: number; movio: boolean }
  | {
      tipo: "mesa";
      mesaId: string;
      x0: number;
      y0: number;
      mx: number;
      my: number;
      escala: number;
      movio: boolean;
      // Tamaño del lienzo al empezar: queda fijo mientras se arrastra (si no,
      // la escala "ajustada" cambia bajo el dedo).
      w: number;
      h: number;
    };

const ESCALA_TODOS_MAX = 0.75;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2.5;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
// Lugar libre a la derecha y abajo del plano, para poder correr mesas.
const AIRE = 90;

// Caja que se ve de una mesa: una mesa parada (rotada 90°) es más alta que
// ancha. x/y de la mesa son los de la caja acostada (la rotación se aplica
// sobre su centro).
function cajaVisible(m: MesaU, x = m.x, y = m.y) {
  const d = dimensionesPorCapacidad(m.capacidad, m.forma);
  const parada = Math.abs(m.rotacion % 180) === 90;
  const w = parada ? d.alto : d.ancho;
  const h = parada ? d.ancho : d.alto;
  return { x: x + (d.ancho - w) / 2, y: y + (d.alto - h) / 2, w, h };
}
// Pegar mesas: a cuántos px de pantalla del borde de otra mesa se pega sola
// (también si se suelta con el centro encima de otra), a cuántos se alinea
// con ella, y cuáles se pueden pegar (las redondas y las que tiene otra
// reserva del salón, no; las mitades de una dividida, sí). Se mide en la
// pantalla para que con cualquier zoom se sienta igual. Antes eran 30 px del
// plano y bastaba rozar otra mesa para que se pegara: no dejaba acomodar las
// mesas libremente (pedido del 25/12/2026).
const IMAN_PX = 10;
const ALINEAR_PX = 8;
const pegable = (m: MesaU) => m.forma === "cuadrada" && !m.ocupada;
type Lado = "h" | "v";

// Lugares de una mesa: los suyos más las punteras puestas a mano.
const lugaresDe = (m?: MesaU) => (m ? m.capacidad + (m.punteras ?? 0) : 0);
const capDe = (r: ReservaU, mesas: Map<string, MesaU>) => r.mesas.reduce((t, id) => t + lugaresDe(mesas.get(id)), 0);
const capsDe = (ids: string[], mesas: Map<string, MesaU>) => ids.map((id) => mesas.get(id)?.capacidad ?? 0);
const fijasDe = (ids: string[], mesas: Map<string, MesaU>) => ids.map((id) => mesas.get(id)?.punteras ?? 0);
// Una reserva está ubicada si sus mesas alcanzan para todos sus pax,
// contando las punteras (las puestas a mano y las que se suman solas, hasta
// 2 por mesa armada, ver lib/punteras.ts).
const alcanzaEn = (pax: number, ids: string[], mesas: Map<string, MesaU>) => alcanza(pax, capsDe(ids, mesas), fijasDe(ids, mesas));
const ubicada = (r: ReservaU, mesas: Map<string, MesaU>) => alcanzaEn(r.pax, r.mesas, mesas);
// Cuántas punteras se suman solas para sentar `pax` en esas mesas (sin
// contar las puestas a mano).
const automaticasEn = (pax: number | undefined, ids: string[], mesas: Map<string, MesaU>) => {
  const fijas = fijasDe(ids, mesas);
  const reparto = repartirPunteras(pax, capsDe(ids, mesas), fijas);
  return reparto ? totalPunteras(reparto) - fijas.reduce((a, n) => a + n, 0) : 0;
};
// Punteras de cada mesa del evento (las puestas a mano y las que se suman
// según quién está sentado), y en qué punta va la puntera de una reserva
// con varias mesas (la de afuera).
const punterasDeEvento = (reservas: ReservaU[], mesas: Map<string, MesaU>) =>
  punterasPorMesa(reservas, (id) => mesas.get(id)?.capacidad, fijasDeMesas([...mesas.values()]));
const ladosDeEvento = (reservas: ReservaU[], punteras: Map<string, number>, mesas: Map<string, MesaU>) =>
  ladosPunteras(reservas, punteras, (id) => {
    const m = mesas.get(id);
    if (!m) return undefined;
    const c = cajaVisible(m);
    return { x: c.x + c.w / 2, y: c.y + c.h / 2, rotacion: m.rotacion };
  });
const apellido = (n: string) => n.split(",")[0];
// «46, 47 y 60»
const conY = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);
const mensajeError = (e: unknown) => (e instanceof Error && e.message ? e.message : "No se pudo guardar el cambio");

export default function UbicacionEvento({
  salones,
  mesas: mesasProp,
  reservas: reservasProp,
  enEvento,
  elementos,
  salonPrincipal,
  nombreEvento,
  acciones,
  soloLeer = false,
}: {
  salones: Salon[];
  mesas: MesaU[];
  reservas: ReservaU[];
  // Salones del evento: el suyo primero y los sumados.
  enEvento: number[];
  elementos: ElementoPlano[];
  salonPrincipal: number;
  nombreEvento: string;
  acciones: AccionesUbicacion;
  soloLeer?: boolean;
}) {
  const { confirmar } = useConfirm();
  // Lo que se está guardando: ya se ve en su lugar nuevo.
  const [posLocal, setPosLocal] = useState<Record<string, { x: number; y: number }>>({});
  const [asigLocal, setAsigLocal] = useState<Record<number, string[]>>({});
  const [guardando, setGuardando] = useState(0);
  const mesas = useMemo(() => mesasProp.map((m) => (posLocal[m.id] ? { ...m, ...posLocal[m.id] } : m)), [mesasProp, posLocal]);
  const reservas = useMemo(() => reservasProp.map((r) => (asigLocal[r.id] ? { ...r, mesas: asigLocal[r.id] } : r)), [reservasProp, asigLocal]);
  const [vista, setVista] = useState<"todos" | number>("todos");
  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  const [destino, setDestino] = useState<string | "lista" | null>(null);
  const [elegida, setElegida] = useState<number | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [buscar, setBuscar] = useState("");
  const [orden, setOrden] = useState<"pax" | "nombre">("pax");
  const [escalas, setEscalas] = useState<Record<number, number>>({});
  const [nuevaEn, setNuevaEn] = useState<number | null>(null);
  const [modo, setModo] = useState<"ubicar" | "croquis">("ubicar");
  // Pegar mesas: la quieta que se marca mientras se arrastra una mesa cerca
  // (iman) y, al soltarla pegada, la pregunta «Unir a la 45» (pegar).
  const [iman, setIman] = useState<{ quieta: string; lado: Lado } | null>(null);
  const imanRef = useRef<{ quieta: string; lado: Lado } | null>(null);
  const [pegar, setPegar] = useState<{ arrastrada: string; quieta: string; x: number; y: number; lado: Lado } | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const contenedor = useRef<HTMLDivElement>(null);
  const [anchoCont, setAnchoCont] = useState(900);
  // Si la vista era un salón que se sacó del evento, vuelve a «Todos».
  const vistaReal = vista !== "todos" && !enEvento.includes(vista) ? "todos" : vista;

  useEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAnchoCont(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [modo]);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 3200);
    return () => clearTimeout(t);
  }, [aviso]);

  function zoomEn(v: HTMLElement, salonId: number, actual: number, nueva: number, px: number, py: number) {
    const k = nueva / actual;
    const sx = v.scrollLeft;
    const sy = v.scrollTop;
    setEscalas((z) => ({ ...z, [salonId]: nueva }));
    requestAnimationFrame(() => {
      v.scrollLeft = (sx + px) * k - px;
      v.scrollTop = (sy + py) * k - py;
    });
  }

  // Ctrl + rueda (y el pellizco del trackpad, que llega igual) acerca o aleja
  // el salón que está debajo del mouse, dejando quieto el punto apuntado.
  useEffect(() => {
    const el = raiz.current;
    if (!el) return;
    function rueda(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      const v = (e.target as HTMLElement).closest<HTMLElement>("[data-salon]");
      if (!v) return;
      e.preventDefault();
      const actual = Number(v.dataset.escala) || 1;
      const nueva = clampZoom(actual * Math.exp(-e.deltaY * 0.0018));
      const r = v.getBoundingClientRect();
      zoomEn(v, Number(v.dataset.salon), actual, nueva, e.clientX - r.left, e.clientY - r.top);
    }
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  }, []);

  const porId = useMemo(() => new Map(mesas.map((m) => [m.id, m])), [mesas]);
  const duenio = useMemo(() => {
    const d = new Map<string, ReservaU>();
    for (const r of reservas) for (const id of r.mesas) d.set(id, r);
    return d;
  }, [reservas]);
  const salonesEvento = enEvento.map((id) => salones.find((s) => s.id === id)).filter((s): s is Salon => !!s);
  const mesasEvento = mesas.filter((m) => enEvento.includes(m.salonId));

  const completa = (r: ReservaU) => ubicada(r, porId);
  const punteras = useMemo(() => punterasDeEvento(reservas, porId), [reservas, porId]);
  const ladoPuntera = useMemo(() => ladosDeEvento(reservas, punteras, porId), [reservas, punteras, porId]);
  const pendientes = reservas
    .filter((r) => !completa(r))
    .filter((r) => !buscar.trim() || r.nombre.toLowerCase().includes(buscar.trim().toLowerCase()))
    .sort((a, b) => (orden === "pax" ? b.pax - a.pax || a.nombre.localeCompare(b.nombre) : a.nombre.localeCompare(b.nombre)));
  const vendidos = reservas.reduce((t, r) => t + r.pax, 0);
  const ubicados = reservas.filter(completa).reduce((t, r) => t + r.pax, 0);
  const lugares = mesasEvento.filter((m) => !m.ocupada).reduce((t, m) => t + m.capacidad + (punteras.get(m.id) ?? 0), 0);
  const cantPunteras = sumaPunteras(punteras);
  const libres = mesasEvento.filter((m) => !m.ocupada && !duenio.has(m.id)).reduce((t, m) => t + lugaresDe(m), 0);
  const cantExtras = mesas.filter((m) => m.extra).length;

  // ---------------------------------------------------------------- acciones

  async function correr(tarea: () => Promise<unknown>) {
    setGuardando((n) => n + 1);
    try {
      await tarea();
      return true;
    } catch (e) {
      setAviso(mensajeError(e));
      return false;
    } finally {
      setGuardando((n) => n - 1);
    }
  }

  async function guardarAsignaciones(cambios: { id: number; mesas: string[] }[]) {
    if (cambios.length === 0) return;
    setAsigLocal((a) => ({ ...a, ...Object.fromEntries(cambios.map((c) => [c.id, c.mesas])) }));
    await correr(() => acciones.asignar(cambios));
    setAsigLocal((a) => {
      const n = { ...a };
      for (const c of cambios) delete n[c.id];
      return n;
    });
  }

  async function guardarPosicion(m: MesaU, x: number, y: number) {
    setPosLocal((p) => ({ ...p, [m.id]: { x, y } }));
    await correr(() => acciones.mover(m, x, y));
    setPosLocal((p) => {
      const n = { ...p };
      delete n[m.id];
      return n;
    });
  }

  function asignar(resId: number, mesaId: string, desdeMesa?: string) {
    const ocupante = duenio.get(mesaId);
    const r = reservas.find((x) => x.id === resId);
    const mesa = porId.get(mesaId);
    if (!r || !mesa) return;
    if (mesa.ocupada) {
      setAviso(`La mesa ${mesa.codigo} ya la tiene otra reserva del salón`);
      return;
    }
    if (ocupante && ocupante.id !== resId) {
      if (desdeMesa) {
        // Intercambio: la otra reserva pasa a la mesa de donde vino esta.
        void guardarAsignaciones([
          { id: resId, mesas: r.mesas.map((id) => (id === desdeMesa ? mesaId : id)) },
          { id: ocupante.id, mesas: ocupante.mesas.map((id) => (id === mesaId ? desdeMesa : id)) },
        ]);
        setAviso(`${apellido(r.nombre)} y ${apellido(ocupante.nombre)} cambiaron de mesa`);
        return;
      }
      setAviso(`La mesa ${mesa.codigo} ya es de ${apellido(ocupante.nombre)}`);
      return;
    }
    if (ocupante?.id === resId) return;
    const nuevas = desdeMesa ? r.mesas.map((id) => (id === desdeMesa ? mesaId : id)) : [...r.mesas, mesaId];
    const punta = punterasAlSentar(r, nuevas);
    if (punta) setAviso(punta);
    void guardarAsignaciones([{ id: resId, mesas: nuevas }]);
  }

  // «Se agregó 1 puntera a la 12» si con esas mesas la reserva suma
  // punteras que antes no tenía; si no, null.
  function punterasAlSentar(r: ReservaU, nuevas: string[]) {
    const antes = automaticasEn(r.pax, r.mesas, porId);
    const despues = automaticasEn(r.pax, nuevas, porId);
    if (despues <= antes) return null;
    const fijas = fijasDe(nuevas, porId);
    const reparto = repartirPunteras(r.pax, capsDe(nuevas, porId), fijas) ?? [];
    return avisoPunteras(despues, nuevas.filter((_, i) => (reparto[i] ?? 0) > fijas[i]).map((id) => porId.get(id)?.codigo ?? "?"));
  }

  function sacar(resId: number, mesaId: string) {
    const r = reservas.find((x) => x.id === resId);
    if (r) void guardarAsignaciones([{ id: resId, mesas: r.mesas.filter((id) => id !== mesaId) }]);
  }

  // Las reservas que tienen alguna de esas mesas, sin ellas.
  function sinMesas(ids: string[]) {
    return reservas.filter((r) => r.mesas.some((id) => ids.includes(id))).map((r) => ({ id: r.id, mesas: r.mesas.filter((id) => !ids.includes(id)) }));
  }

  function dividir(m: MesaU) {
    setMenu(null);
    void correr(async () => {
      const libres = sinMesas([m.id]);
      if (libres.length) await acciones.asignar(libres);
      await acciones.dividir(m);
    });
  }

  function unir(base: string) {
    setMenu(null);
    const mitades = mesas.filter((x) => x.base === base).map((x) => x.id);
    void correr(async () => {
      const libres = sinMesas(mitades);
      if (libres.length) await acciones.asignar(libres);
      await acciones.unir(base);
    }).then(() =>
      setPosLocal((p) => {
        const n = { ...p };
        for (const id of mitades) delete n[id];
        return n;
      }),
    );
  }

  function codigoLibre(codigo: string, salvo?: string) {
    const c = codigo.trim().toLowerCase();
    return !mesas.some((m) => m.id !== salvo && enEvento.includes(m.salonId) && m.codigo.toLowerCase() === c);
  }

  function siguienteExtra() {
    let n = 1;
    while (!codigoLibre(`E${n}`)) n++;
    return `E${n}`;
  }

  async function agregarExtra(salonId: number, forma: "redonda" | "cuadrada", capacidad: number, codigo: string, rotacion: 0 | 90, punteras: number) {
    const cod = codigo.trim() || siguienteExtra();
    if (!codigoLibre(cod)) {
      setAviso(`Ya hay una mesa ${cod} en el evento`);
      return false;
    }
    const delSalon = mesas.filter((m) => m.salonId === salonId);
    const fondo = Math.max(0, ...delSalon.filter((m) => !m.extra).map((m) => m.y + dimensionesPorCapacidad(m.capacidad, m.forma).alto));
    const yaExtras = delSalon.filter((m) => m.extra).length;
    const x = 40 + (yaExtras % 5) * 150;
    const y = fondo + 90 + Math.floor(yaExtras / 5) * 130;
    const ok = await correr(() => acciones.agregar(salonId, forma, capacidad, cod, x, y, rotacion, punteras));
    if (ok) setAviso(`Mesa ${cod} agregada: arrastrala a su lugar`);
    return ok;
  }

  function renombrar(m: MesaU, codigo: string) {
    const cod = codigo.trim();
    if (!cod || cod === m.codigo) return;
    if (!codigoLibre(cod, m.id)) {
      setAviso(`Ya hay una mesa ${cod} en el evento`);
      return;
    }
    void correr(async () => {
      await acciones.renombrar(m, cod);
      setAviso(m.orig && cod === m.orig.codigo ? `La mesa vuelve a ser la ${cod}` : `La mesa ${m.codigo} pasa a ser ${cod} (solo en este evento)`);
    });
  }

  function cambiarForma(m: MesaU, forma: "redonda" | "cuadrada") {
    const capacidad = forma === "cuadrada" ? Math.max(2, Math.ceil(m.capacidad / 2) * 2) : m.capacidad;
    void correr(() => acciones.cambiarMesa(m, { forma, capacidad }));
  }

  function girar(m: MesaU) {
    void correr(() => acciones.cambiarMesa(m, { rotacion: Math.abs(m.rotacion % 180) === 90 ? 0 : 90 }));
  }

  function cambiarPunteras(m: MesaU, delta: number) {
    const punteras = Math.min(MAX_PUNTERAS, Math.max(0, (m.punteras ?? 0) + delta));
    if (punteras !== (m.punteras ?? 0)) void correr(() => acciones.cambiarMesa(m, { punteras }));
  }

  function cambiarCapacidad(m: MesaU, delta: number) {
    const paso = m.forma === "cuadrada" ? 2 : 1;
    const capacidad = Math.min(20, Math.max(2, m.capacidad + delta * paso));
    if (capacidad !== m.capacidad) void correr(() => acciones.cambiarMesa(m, { capacidad }));
  }

  function volverAlLugar(m: MesaU) {
    setMenu(null);
    if (m.orig) void guardarPosicion(m, m.orig.x, m.orig.y);
  }

  function restaurarPlano(salonId: number) {
    void correr(async () => {
      await acciones.restaurar(salonId);
      setAviso("Las mesas del salón volvieron a su lugar y número de siempre");
    });
  }

  function quitarMesa(m: MesaU) {
    setMenu(null);
    void correr(() => acciones.quitar(m));
  }

  async function alternarSalon(id: number) {
    if (id === salonPrincipal) return;
    if (enEvento.includes(id)) {
      const sentadas = reservas.filter((r) => r.mesas.some((mid) => porId.get(mid)?.salonId === id));
      const nombre = salones.find((s) => s.id === id)?.nombre ?? "este salón";
      if (
        sentadas.length > 0 &&
        !(await confirmar(`¿Sacar ${nombre} del evento? ${sentadas.length} ${sentadas.length === 1 ? "reserva queda" : "reservas quedan"} sin esas mesas.`))
      ) {
        return;
      }
      void correr(() => acciones.salones(enEvento.filter((x) => x !== id && x !== salonPrincipal)));
    } else {
      void correr(() => acciones.salones([...enEvento.filter((x) => x !== salonPrincipal), id]));
    }
  }

  async function desubicarTodo() {
    const conMesa = reservas.filter((r) => r.mesas.length > 0);
    if (conMesa.length === 0) return;
    if (!(await confirmar(`¿Sacar de sus mesas a las ${conMesa.length} reservas ubicadas? Vuelven a la lista (y la planilla queda sin mesa).`))) return;
    await guardarAsignaciones(conMesa.map((r) => ({ id: r.id, mesas: [] })));
    setAviso("Todas las reservas volvieron a la lista");
  }

  // Ubicar automáticamente: primero los grupos grandes. A cada uno, en este
  // orden: la mesa libre más chica en la que entra; si no hay, la mesa en la
  // que entra con 1 o 2 punteras (la que necesite menos); si no, mesas
  // libres cercanas del mismo salón hasta sumar sus pax, y por último esas
  // mismas mesas contando punteras.
  function ubicarAuto() {
    const asig = new Map<number, string[]>();
    const usadas = new Set<string>();
    for (const r of reservas) if (completa(r)) r.mesas.forEach((id) => usadas.add(id));
    const libresDe = () => mesasEvento.filter((m) => !usadas.has(m.id) && !m.ocupada);
    const orden = reservas.filter((r) => !completa(r)).sort((a, b) => b.pax - a.pax);
    // Las mesas de las que quedan incompletas se vuelven a repartir.
    for (const r of orden) r.mesas.forEach((id) => usadas.delete(id));
    const juntar = (r: ReservaU, lib: MesaU[], conPunteras: boolean) => {
      let mejor: string[] | null = null;
      for (const s of enEvento) {
        const ms = lib.filter((m) => m.salonId === s);
        if (ms.length === 0) continue;
        const ancla = [...ms].sort((a, b) => b.capacidad - a.capacidad)[0];
        const cerca = [...ms].sort((a, b) => Math.hypot(a.x - ancla.x, a.y - ancla.y) - Math.hypot(b.x - ancla.x, b.y - ancla.y));
        const el: MesaU[] = [];
        const entra = () => {
          const caps = el.map((m) => m.capacidad);
          return conPunteras
            ? alcanza(r.pax, caps, el.map((m) => m.punteras ?? 0))
            : el.length > 0 && el.reduce((t, m) => t + lugaresDe(m), 0) >= r.pax;
        };
        for (const m of cerca) {
          if (entra()) break;
          el.push(m);
        }
        if (entra() && (!mejor || el.length < mejor.length)) mejor = el.map((m) => m.id);
      }
      return mejor;
    };
    for (const r of orden) {
      const lib = libresDe().sort((a, b) => lugaresDe(a) - lugaresDe(b));
      const una = lib.find((m) => lugaresDe(m) >= r.pax) ?? [...lib].reverse().find((m) => alcanza(r.pax, [m.capacidad], [m.punteras ?? 0]));
      const elegidas = una ? [una.id] : (juntar(r, lib, false) ?? juntar(r, lib, true));
      if (elegidas) {
        asig.set(r.id, elegidas);
        elegidas.forEach((id) => usadas.add(id));
      }
    }
    const cambios = orden.filter((r) => asig.has(r.id)).map((r) => ({ id: r.id, mesas: asig.get(r.id)! }));
    void guardarAsignaciones(cambios);
    const sinLugar = orden.filter((r) => !asig.has(r.id)).length;
    const conPunta = cambios.reduce((t, c) => t + automaticasEn(reservas.find((r) => r.id === c.id)?.pax, c.mesas, porId), 0);
    const yPunteras = conPunta ? ` (se agregaron ${textoPunteras(conPunta)})` : "";
    setAviso(sinLugar ? `Quedaron ${sinLugar} sin lugar: sumá un salón o mesas del evento${yPunteras}` : `Listo: todas las reservas tienen mesa${yPunteras}`);
  }

  function tocarMesa(mesaId: string) {
    if (soloLeer) return;
    if (elegida !== null) {
      asignar(elegida, mesaId);
      const r = reservas.find((x) => x.id === elegida);
      const m = porId.get(mesaId);
      if (r && m && alcanzaEn(r.pax, [...r.mesas, m.id], porId)) setElegida(null);
      return;
    }
    setMenu((x) => (x === mesaId ? null : mesaId));
  }

  // La mesa pegable más cerca de la que se arrastra (con la caja de la
  // arrastrada en p): si algún borde queda a menos de IMAN_PX de pantalla, o
  // si quedó con el centro encima de otra, dónde tiene que quedar para estar
  // pegada (con la misma separación que los cuadrados de una mesa, del lado
  // que menos la corra) y de qué lado ("h": a la izquierda o derecha; "v":
  // arriba o abajo). `escala`: la del plano, para pasar px de pantalla a px
  // del plano.
  function buscarIman(mesaId: string, p: { x: number; y: number }, escala: number) {
    const m = porId.get(mesaId);
    if (!m || !pegable(m)) return null;
    const iman = IMAN_PX / escala;
    const alinear = ALINEAR_PX / escala;
    const D = cajaVisible(m, p.x, p.y);
    const centro = { x: D.x + D.w / 2, y: D.y + D.h / 2 };
    let mejor: { g: number; vx: number; vy: number; lado: Lado; quieta: string } | null = null;
    for (const q of mesas) {
      if (q.id === mesaId || q.salonId !== m.salonId || !pegable(q)) continue;
      const T = cajaVisible(q);
      const cruceX = Math.min(D.x + D.w, T.x + T.w) - Math.max(D.x, T.x);
      const cruceY = Math.min(D.y + D.h, T.y + T.h) - Math.max(D.y, T.y);
      // Encima: con el centro sobre la otra (rozarla no alcanza). Se pega a
      // lo largo de la mesa quieta (punta con punta), que es como se arma
      // una mesa larga.
      const encima = centro.x > T.x && centro.x < T.x + T.w && centro.y > T.y && centro.y < T.y + T.h;
      const acostada = T.w >= T.h;
      const enFila = encima ? acostada : cruceY > 16;
      const enColumna = encima ? !acostada : cruceX > 16;
      const casos: { g: number; vx: number; vy: number; lado: Lado }[] = [];
      if (enFila) {
        const vy = encima || Math.abs(D.y - T.y) < alinear ? T.y : D.y;
        casos.push({ g: Math.abs(T.x - GAP_PAR - D.w - D.x), vx: T.x - GAP_PAR - D.w, vy, lado: "h" });
        casos.push({ g: Math.abs(T.x + T.w + GAP_PAR - D.x), vx: T.x + T.w + GAP_PAR, vy, lado: "h" });
      }
      if (enColumna) {
        const vx = encima || Math.abs(D.x - T.x) < alinear ? T.x : D.x;
        casos.push({ g: Math.abs(T.y - GAP_PAR - D.h - D.y), vx, vy: T.y - GAP_PAR - D.h, lado: "v" });
        casos.push({ g: Math.abs(T.y + T.h + GAP_PAR - D.y), vx, vy: T.y + T.h + GAP_PAR, lado: "v" });
      }
      for (const c of casos) if ((c.g < iman || encima) && (!mejor || c.g < mejor.g)) mejor = { ...c, quieta: q.id };
    }
    if (!mejor) return null;
    return { quieta: mejor.quieta, lado: mejor.lado, p: { x: Math.round(mejor.vx - (D.x - p.x)), y: Math.round(mejor.vy - (D.y - p.y)) } };
  }

  // ---------------------------------------------------------------- arrastre

  useEffect(() => {
    if (!arrastre) return;
    function mover(e: PointerEvent) {
      setArrastre((a) => {
        if (!a) return a;
        const movio = a.movio || Math.hypot(e.clientX - a.x0, e.clientY - a.y0) > 5;
        if (a.tipo === "reserva") return { ...a, x: e.clientX, y: e.clientY, movio };
        return { ...a, movio };
      });
      if (arrastre!.tipo === "reserva") {
        const bajo = document.elementFromPoint(e.clientX, e.clientY);
        const mesa = bajo?.closest<HTMLElement>("[data-mesa]")?.dataset.mesa;
        setDestino(mesa ?? (bajo?.closest("[data-lista]") ? "lista" : null));
      } else {
        const a = arrastre as Extract<Arrastre, { tipo: "mesa" }>;
        const p = posicionArrastre(a, e);
        if (!p) return;
        // Cerca de otra mesa, se pega a su borde y la marca.
        const pegada = buscarIman(a.mesaId, p, a.escala);
        const nuevo = pegada ? { quieta: pegada.quieta, lado: pegada.lado } : null;
        if (imanRef.current?.quieta !== nuevo?.quieta || imanRef.current?.lado !== nuevo?.lado) {
          imanRef.current = nuevo;
          setIman(nuevo);
        }
        setPosLocal((x) => ({ ...x, [a.mesaId]: pegada?.p ?? p }));
      }
    }
    // Dónde queda la mesa arrastrada (de a 5 y con lo que se ve de ella
    // adentro del lienzo, aunque esté parada).
    function posicionArrastre(a: Extract<Arrastre, { tipo: "mesa" }>, e: PointerEvent) {
      const m = porId.get(a.mesaId);
      if (!m) return null;
      const c = cajaVisible(m, 0, 0);
      const dx = (e.clientX - a.x0) / a.escala;
      const dy = (e.clientY - a.y0) / a.escala;
      return {
        x: Math.min(a.w - c.w - 8, Math.max(0, Math.round((a.mx + c.x + dx) / 5) * 5)) - c.x,
        y: Math.min(a.h - c.h - 8, Math.max(0, Math.round((a.my + c.y + dy) / 5) * 5)) - c.y,
      };
    }
    function soltar(e: PointerEvent) {
      // El estado "movio" de este cierre puede estar viejo: se recalcula con el evento.
      const a = { ...arrastre!, movio: arrastre!.movio || Math.hypot(e.clientX - arrastre!.x0, e.clientY - arrastre!.y0) > 5 };
      if (a.tipo === "reserva") {
        if (!a.movio) {
          // Toque sin arrastrar: elegir la reserva (o soltarla) y tocar la mesa.
          setElegida((x) => (x === a.resId ? null : a.resId));
        } else if (destino === "lista" && a.desdeMesa) {
          sacar(a.resId, a.desdeMesa);
        } else if (destino && destino !== "lista") {
          asignar(a.resId, destino, a.desdeMesa);
          setElegida(null);
        }
      } else if (!a.movio) {
        tocarMesa(a.mesaId);
      } else {
        const m = porId.get(a.mesaId);
        const p = posicionArrastre(a, e);
        const pegada = m && p && imanRef.current ? buscarIman(m.id, p, a.escala) : null;
        if (m && pegada) {
          // Quedó pegada a otra: se pregunta si unirlas (ver pegar).
          setPosLocal((x) => ({ ...x, [m.id]: pegada.p }));
          setPegar({ arrastrada: m.id, quieta: pegada.quieta, x: pegada.p.x, y: pegada.p.y, lado: pegada.lado });
        } else if (m && p && (p.x !== a.mx || p.y !== a.my)) {
          void guardarPosicion(m, p.x, p.y);
        }
      }
      imanRef.current = null;
      setIman(null);
      setArrastre(null);
      setDestino(null);
    }
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar, { once: true });
    return () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrastre?.tipo, arrastre?.tipo === "reserva" ? arrastre.resId : arrastre?.mesaId, destino]);

  // La mesa larga que queda al unir: una fila de cuadrados con la suma de
  // los lugares, acostada si se pegaron de costado y parada si se pegaron
  // arriba o abajo, en el lugar de las dos.
  function mesaLarga(q: MesaU, m: MesaU, pg: { x: number; y: number; lado: Lado }) {
    const d = dimensionesPorCapacidad(q.capacidad + m.capacidad, "cuadrada");
    const Q = cajaVisible(q);
    const D = cajaVisible(m, pg.x, pg.y);
    if (pg.lado === "h") return { x: Math.round(Math.min(Q.x, D.x)), y: Math.round(Q.y + Q.h / 2 - d.alto / 2), rotacion: 0 as const };
    // Parada: x/y son los de la caja acostada, girada sobre su centro.
    const cx = Q.x + Q.w / 2;
    const cy = Math.min(Q.y, D.y) + d.ancho / 2;
    return { x: Math.round(cx - d.ancho / 2), y: Math.round(cy - d.alto / 2), rotacion: 90 as const };
  }

  // «Solo dejarla acá»: la mesa queda donde se soltó, sin unir.
  function dejarPegada() {
    const pg = pegar;
    if (!pg) return;
    setPegar(null);
    const m = porId.get(pg.arrastrada);
    if (m) void guardarPosicion(m, pg.x, pg.y);
  }

  async function unirPegada() {
    const pg = pegar;
    if (!pg) return;
    const q = porId.get(pg.quieta);
    const m = porId.get(pg.arrastrada);
    if (!q || !m) return;
    const rq = duenio.get(q.id);
    const rm = duenio.get(m.id);
    if (rm && rq && rm.id !== rq.id) {
      const quien = `${apellido(rm.nombre)} (${rm.pax})`;
      if (!(await confirmar(`La ${m.codigo} tiene a ${quien} y la ${q.codigo} a ${apellido(rq.nombre)}. Si las unís, ${apellido(rm.nombre)} vuelve a la lista. ¿Unir igual?`))) return;
    }
    setPegar(null);
    const { x, y, rotacion } = mesaLarga(q, m, pg);
    const ok = await correr(() => acciones.unirMesas(q, m, x, y, rotacion));
    setPosLocal((p) => {
      const n = { ...p };
      delete n[m.id];
      return n;
    });
    if (ok) setAviso(`Listo: la ${q.codigo} quedó de ${q.capacidad + m.capacidad} lugares`);
  }

  function separar(m: MesaU) {
    setMenu(null);
    void correr(async () => {
      await acciones.separar(m);
      setAviso(`La ${m.codigo} se separó: cada mesa vuelve a donde estaba`);
    });
  }

  function empezarReserva(e: React.PointerEvent, resId: number, desdeMesa?: string) {
    e.preventDefault();
    if (soloLeer) return;
    if (pegar) dejarPegada();
    e.stopPropagation();
    setMenu(null);
    setArrastre({ tipo: "reserva", resId, desdeMesa, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, movio: false });
  }

  function empezarMesa(e: React.PointerEvent, m: MesaU, escala: number) {
    e.preventDefault();
    if (soloLeer) return;
    if (pegar) dejarPegada();
    // Cualquier mesa se puede correr, solo para este evento.
    const { w, h } = medidas(m.salonId);
    setArrastre({ tipo: "mesa", mesaId: m.id, x0: e.clientX, y0: e.clientY, mx: m.x, my: m.y, escala, movio: false, w, h });
  }

  // Imprime las hojas del croquis (una por salón, A4 apaisada): se copia el
  // croquis al <body> y se oculta el resto, como el reporte de ventas.
  function imprimirCroquis() {
    const orig = raiz.current?.querySelector(".ue-croquis");
    if (!orig) return;
    const copia = orig.cloneNode(true) as HTMLElement;
    copia.id = "croquis-evento-imp";
    document.body.appendChild(copia);
    const hoja = document.createElement("style");
    hoja.textContent = "@page { size: A4 landscape; margin: 8mm; }";
    document.head.appendChild(hoja);
    const html = document.documentElement;
    html.classList.add("imprimiendo-croquis-ev");
    const limpiar = () => {
      html.classList.remove("imprimiendo-croquis-ev");
      copia.remove();
      hoja.remove();
    };
    window.addEventListener("afterprint", limpiar, { once: true });
    window.print();
  }

  // ---------------------------------------------------------------- dibujo

  const arrastrada = arrastre?.tipo === "reserva" ? reservas.find((r) => r.id === arrastre.resId) : undefined;

  function medidas(salonId: number) {
    const ms = mesas.filter((m) => m.salonId === salonId);
    const els = elementos.filter((e) => e.salonId === salonId);
    let w = 400;
    let h = 260;
    for (const m of ms) {
      const c = cajaVisible(m);
      w = Math.max(w, c.x + c.w + MARGEN_SILLAS + AIRE);
      h = Math.max(h, c.y + c.h + MARGEN_SILLAS + AIRE);
    }
    for (const e of els) {
      w = Math.max(w, e.posX + e.ancho + 20);
      h = Math.max(h, e.posY + e.alto + 20);
    }
    return { w, h };
  }

  function dibujarSalon(salon: Salon, ancho: number) {
    const congelado = arrastre?.tipo === "mesa" && porId.get(arrastre.mesaId)?.salonId === salon.id ? arrastre : null;
    const { w, h } = congelado ? { w: congelado.w, h: congelado.h } : medidas(salon.id);
    const ajuste = Math.min(vistaReal === "todos" ? ESCALA_TODOS_MAX : 1, ancho / w);
    const escala = escalas[salon.id] ?? ajuste;
    const ms = mesas.filter((m) => m.salonId === salon.id);
    const libresS = ms.filter((m) => !duenio.has(m.id)).reduce((t, m) => t + lugaresDe(m), 0);
    const paxS = reservas.filter((r) => r.mesas.some((id) => porId.get(id)?.salonId === salon.id)).reduce((t, r) => t + r.pax, 0);
    const movidas = ms.filter((m) => {
      const o = m.orig;
      return o && (o.x !== m.x || o.y !== m.y);
    }).length;
    const renumeradas = ms.filter((m) => {
      const o = m.orig;
      return o && o.codigo !== m.codigo;
    }).length;
    const zoomBoton = (factor: number) => (e: React.MouseEvent) => {
      const v = (e.currentTarget as HTMLElement).closest("section")?.querySelector<HTMLElement>("[data-salon]");
      if (!v) return;
      zoomEn(v, salon.id, escala, clampZoom(escala * factor), v.clientWidth / 2, v.clientHeight / 2);
    };
    const cambios = [movidas ? `${movidas} ${movidas === 1 ? "mesa movida" : "mesas movidas"}` : "", renumeradas ? `${renumeradas} con otro número` : ""]
      .filter(Boolean)
      .join(" · ");
    return (
      <section key={salon.id} className="ue-salon">
        <header>
          <b>{salon.nombre}</b>
          {salon.id !== salonPrincipal && <span className="ue-tag">sumado al evento</span>}
          <span className="ue-salon-n">
            {paxS} ubicados · {libresS} lugares libres
          </span>
          <span className="ue-zoom" role="group" aria-label={`Zoom de ${salon.nombre}`}>
            <button type="button" onClick={zoomBoton(1 / 1.25)} aria-label="Alejar" disabled={escala <= ZOOM_MIN}>
              −
            </button>
            <button
              type="button"
              className="ue-zoom-n"
              onClick={() =>
                setEscalas((z) => {
                  const n = { ...z };
                  delete n[salon.id];
                  return n;
                })
              }
              title="Ajustar al ancho"
            >
              {Math.round(escala * 100)}%
            </button>
            <button type="button" onClick={zoomBoton(1.25)} aria-label="Acercar" disabled={escala >= ZOOM_MAX}>
              +
            </button>
          </span>
          {!soloLeer && (
            <button type="button" className="ue-btn ev chico" onClick={() => setNuevaEn((x) => (x === salon.id ? null : salon.id))} aria-expanded={nuevaEn === salon.id}>
              + Mesa del evento
            </button>
          )}
        </header>
        {cambios && (
          <div className="ue-cambios">
            <span>
              {cambios} <em>· solo para este evento, el Mapa del salón no cambia</em>
            </span>
            {!soloLeer && (
              <button type="button" onClick={() => restaurarPlano(salon.id)}>
                Restaurar plano
              </button>
            )}
          </div>
        )}
        {nuevaEn === salon.id && (
          <NuevaMesa
            sugerido={siguienteExtra()}
            onCerrar={() => setNuevaEn(null)}
            onAgregar={async (forma, cap, cod, rot, punt) => {
              if (await agregarExtra(salon.id, forma, cap, cod, rot, punt)) setNuevaEn(null);
            }}
          />
        )}
        <div
          className="ue-vista plano-marco"
          data-salon={salon.id}
          data-escala={escala}
          style={{ maxHeight: vistaReal === "todos" ? 560 : "calc(100vh - 220px)" }}
        >
          <div className="ue-lienzo" style={{ width: w * escala, height: h * escala }}>
            <div className="ue-mundo" style={{ width: w, height: h, transform: `scale(${escala})` }}>
              {ordenarPiezas(elementos.filter((e) => e.salonId === salon.id)).map((el) => (
                <div key={el.id} className="pointer-events-none absolute" style={{ left: el.posX, top: el.posY, width: el.ancho, height: el.alto }}>
                  <PiezaPlano elemento={el} ancho={el.ancho} alto={el.alto} />
                </div>
              ))}
              {ms.map((m) => {
                const o = m.orig;
                return (
                  <MesaPlano
                    key={m.id}
                    m={m}
                    reserva={duenio.get(m.id)}
                    punteras={punteras.get(m.id) ?? 0}
                    ladoPuntera={ladoPuntera.get(m.id)}
                    iman={iman?.quieta === m.id || pegar?.quieta === m.id}
                    falta={(() => {
                      const r = duenio.get(m.id);
                      return r && !completa(r) ? Math.max(0, r.pax - capDe(r, porId)) : 0;
                    })()}
                    renumerada={!!o && o.codigo !== m.codigo}
                    soloLeer={soloLeer}
                    destino={destino === m.id}
                    elegida={elegida !== null && duenio.get(m.id)?.id === elegida}
                    modoElegir={elegida !== null}
                    abierta={menu === m.id}
                    arrastrando={arrastre?.tipo === "mesa" && arrastre.mesaId === m.id && arrastre.movio}
                    onPointerDown={(e) => empezarMesa(e, m, escala)}
                    onChip={(e, r) => empezarReserva(e, r.id, m.id)}
                  />
                );
              })}
            </div>
            {(() => {
              // Mientras se arrastra una mesa cerca de otra.
              const q = iman ? porId.get(iman.quieta) : undefined;
              if (!q || q.salonId !== salon.id) return null;
              const c = cajaVisible(q);
              const abajo = (c.y - MARGEN_SILLAS) * escala < 40;
              return (
                <div
                  className={`ue-pista ${abajo ? "abajo" : ""}`}
                  style={{ left: (c.x + c.w / 2) * escala, top: abajo ? (c.y + c.h + MARGEN_SILLAS) * escala + 6 : (c.y - MARGEN_SILLAS) * escala - 6 }}
                >
                  Soltá para unir a la {q.codigo}
                </div>
              );
            })()}
            {(() => {
              // Soltada pegada a otra: ¿unirlas?
              const q = pegar ? porId.get(pegar.quieta) : undefined;
              const a = pegar ? porId.get(pegar.arrastrada) : undefined;
              if (!q || !a || q.salonId !== salon.id) return null;
              // Las dos mitades de la misma mesa: se vuelve a armar la mesa.
              const mitades = !!a.base && a.base === q.base;
              const c = cajaVisible(q);
              const W = w * escala;
              const cx = Math.min(Math.max((c.x + c.w / 2) * escala, 130), Math.max(130, W - 130));
              const arriba = c.y * escala > 200;
              const top = arriba ? (c.y - MARGEN_SILLAS) * escala - 6 : (c.y + c.h + MARGEN_SILLAS) * escala + 6;
              return (
                <div className={`ue-menu-ancla ${arriba ? "" : "abajo"}`} style={{ left: cx, top }}>
                  <div className="ue-menu ue-pegar" role="dialog" aria-label="Unir mesas" onPointerDown={(e) => e.stopPropagation()}>
                    <p>
                      {a.unida ? `La mesa unida ${a.codigo}` : `La ${a.codigo}`} quedó pegada a la <b>{q.codigo}</b>.
                    </p>
                    <div className="ue-menu-acc">
                      {mitades ? (
                        <button
                          type="button"
                          className="prim"
                          onClick={() => {
                            setPegar(null);
                            unir(q.base!);
                          }}
                        >
                          Volver a armar la mesa · {q.capacidad + a.capacidad} lugares
                        </button>
                      ) : (
                        <button type="button" className="prim" onClick={() => void unirPegada()}>
                          Unir a la {q.codigo} · {q.capacidad + a.capacidad} lugares
                        </button>
                      )}
                      <button type="button" onClick={dejarPegada}>
                        Solo dejarla acá
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
            {(() => {
              const m = menu ? porId.get(menu) : undefined;
              if (!m || m.salonId !== salon.id) return null;
              const c = cajaVisible(m);
              const W = w * escala;
              const cx = Math.min(Math.max((c.x + c.w / 2) * escala, 130), Math.max(130, W - 130));
              const arriba = c.y * escala > 250;
              const top = arriba ? c.y * escala - 6 : (c.y + c.h + MARGEN_SILLAS) * escala + 6;
              const o = m.orig;
              return (
                <div className={`ue-menu-ancla ${arriba ? "" : "abajo"}`} style={{ left: cx, top }}>
                  <MenuMesa
                    m={m}
                    original={o?.codigo}
                    movida={!!o && (o.x !== m.x || o.y !== m.y)}
                    reserva={duenio.get(m.id)}
                    onCerrar={() => setMenu(null)}
                    onSacar={(r) => {
                      sacar(r.id, m.id);
                      setMenu(null);
                    }}
                    onRenombrar={(c) => renombrar(m, c)}
                    onVolver={() => volverAlLugar(m)}
                    onDividir={() => dividir(m)}
                    onUnir={m.base && mesas.filter((x) => x.base === m.base).length === 2 ? () => unir(m.base!) : undefined}
                    onSeparar={m.unida ? () => separar(m) : undefined}
                    onCapacidad={m.extra ? (dd) => cambiarCapacidad(m, dd) : undefined}
                    onForma={m.extra ? (f) => cambiarForma(m, f) : undefined}
                    onGirar={m.extra && m.forma === "cuadrada" ? () => girar(m) : undefined}
                    onPunteras={m.extra ? (dd) => cambiarPunteras(m, dd) : undefined}
                    onQuitar={m.extra ? () => quitarMesa(m) : undefined}
                  />
                </div>
              );
            })()}
          </div>
        </div>
      </section>
    );
  }

  const anchoSalon = vistaReal === "todos" && salonesEvento.length > 1 && anchoCont > 1100 ? (anchoCont - 14) / 2 : anchoCont;

  return (
    <div className="ue" ref={raiz}>
      <p className="ue-nota" role="note">
        {soloLeer
          ? "Solo lectura: las ubicaciones las cambia un administrador. Podés ver el plano y el croquis."
          : "Lo que cambies acá se guarda solo. Mover mesas, cambiarles el número o agregar mesas vale solo para este evento: el Mapa del salón no cambia."}
        {guardando > 0 && <span className="ue-guardando">Guardando…</span>}
      </p>

      <div className="ue-cab">
        <div>
          <b>{nombreEvento}</b>
          <span>
            {" "}
            · {salonesEvento.map((s) => s.nombre).join(" + ")}
          </span>
        </div>
        <div className="ue-salones" role="group" aria-label="Salones del evento">
          <span>Salones:</span>
          {salones
            .filter((s) => s.activo)
            .map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={enEvento.includes(s.id)}
                disabled={s.id === salonPrincipal || soloLeer}
                onClick={() => void alternarSalon(s.id)}
                title={s.id === salonPrincipal ? "Salón del evento" : enEvento.includes(s.id) ? "Sacar del evento" : "Sumar al evento"}
              >
                {enEvento.includes(s.id) ? "✓ " : "+ "}
                {s.nombre}
              </button>
            ))}
        </div>
      </div>

      <div className="ue-cont">
        <span>
          Vendidos <b>{vendidos}</b>
        </span>
        <span>
          Ubicados <b className="ok">{ubicados}</b>
        </span>
        <span>
          Faltan ubicar <b className={vendidos - ubicados > 0 ? "av" : "ok"}>{vendidos - ubicados}</b>
        </span>
        <span title={cantPunteras ? `Incluye ${textoPunteras(cantPunteras)}` : undefined}>
          Lugares en mesas <b>{lugares}</b>
          {cantPunteras > 0 && <em className="ue-punt">con {textoPunteras(cantPunteras)}</em>}
        </span>
        <span>
          Libres <b>{libres}</b>
        </span>
        <span>
          Mesas del evento <b>{cantExtras}</b>
        </span>
        <span className="ue-acc">
          {modo === "croquis" ? (
            <>
              <button type="button" className="ue-btn" onClick={() => setModo("ubicar")}>
                ← Volver a ubicar
              </button>
              <button type="button" className="ue-btn ev" onClick={imprimirCroquis}>
                Imprimir croquis
              </button>
            </>
          ) : (
            <>
          {!soloLeer && (
            <>
              <button type="button" className="ue-btn" onClick={ubicarAuto}>
                Ubicar automáticamente
              </button>
              <button type="button" className="ue-btn" onClick={() => void desubicarTodo()}>
                Desubicar todo
              </button>
            </>
          )}
          <button
            type="button"
            className="ue-btn ev"
            onClick={() => {
              setMenu(null);
              setNuevaEn(null);
              setModo("croquis");
            }}
          >
            Ver croquis
          </button>
            </>
          )}
        </span>
      </div>

      {modo === "croquis" ? (
        <CroquisEvento nombreEvento={nombreEvento} salones={salonesEvento} mesas={mesas} elementos={elementos} reservas={reservas} />
      ) : (
      <div className="ue-cuerpo">
        <aside className={`ue-lista ${destino === "lista" ? "destino" : ""}`} data-lista="">
          <div className="ue-lista-cab">
            <b>Por ubicar · {pendientes.length}</b>
            <select value={orden} onChange={(e) => setOrden(e.target.value as "pax" | "nombre")} aria-label="Ordenar">
              <option value="pax">Más grandes primero</option>
              <option value="nombre">Por nombre</option>
            </select>
          </div>
          <input className="ue-buscar" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar reserva…" aria-label="Buscar reserva" />
          <p className="ue-ayuda">
            {elegida !== null
              ? `Tocá una mesa para ${apellido(reservas.find((r) => r.id === elegida)?.nombre ?? "")}.`
              : "Arrastrá una reserva a una mesa, o tocala y después tocá la mesa. Para sacarla, arrastrala de vuelta acá."}
          </p>
          <div className="ue-tarjetas">
            {pendientes.map((r) => {
              const cap = capDe(r, porId);
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`ue-res ${elegida === r.id ? "elegida" : ""} ${arrastrada?.id === r.id ? "arrastrando" : ""}`}
                  onPointerDown={(e) => empezarReserva(e, r.id)}
                >
                  <span className="ue-pax">{r.pax}</span>
                  <span className="ue-res-t">
                    <b>{r.nombre}</b>
                    <small>
                      {r.mesas.length > 0
                        ? `En ${r.mesas.map((id) => porId.get(id)?.codigo).join(" + ")} · faltan ${r.pax - cap} lugares`
                        : [r.infantiles ? `${r.infantiles} inf` : "", r.hab ? `Hab ${r.hab}` : ""].filter(Boolean).join(" · ") || "Sin mesa"}
                    </small>
                  </span>
                  <span className="ue-dietas">
                    {(r.dieta ?? []).slice(0, 2).map((d) => (
                      <CirculoDieta key={d} tipo={d} size={18} />
                    ))}
                  </span>
                </button>
              );
            })}
            {pendientes.length === 0 && <p className="ue-vacio">{buscar ? "Nada con ese nombre." : "Todas las reservas tienen mesa."}</p>}
          </div>
          <p className="ue-ubicadas">{reservas.filter(completa).length} reservas ubicadas en el mapa</p>
        </aside>

        <div className="ue-planos" ref={contenedor}>
          <div className="ue-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={vistaReal === "todos"} onClick={() => setVista("todos")}>
              Todos los salones
            </button>
            {salonesEvento.map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={vistaReal === s.id} onClick={() => setVista(s.id)}>
                {s.nombre}
              </button>
            ))}
            <span className="ue-ley">
              <i className="l" />
              Libre <i className="o" />
              Ubicada <i className="e" />
              Mesa del evento <i className="f" />
              Faltan lugares
            </span>
          </div>
          <div className={`ue-grilla ${vistaReal === "todos" && anchoSalon < anchoCont ? "dos" : ""}`}>
            {(vistaReal === "todos" ? salonesEvento : salonesEvento.filter((s) => s.id === vistaReal)).map((s) => dibujarSalon(s, anchoSalon - 2))}
          </div>
        </div>
      </div>
      )}

      {arrastrada && arrastre?.tipo === "reserva" && arrastre.movio && (
        <div className="ue-fantasma" style={{ left: arrastre.x + 12, top: arrastre.y + 10 }}>
          <span className="ue-pax">{arrastrada.pax}</span>
          {arrastrada.nombre}
          {destino && destino !== "lista" && porId.get(destino) && (
            <small>
              → mesa {porId.get(destino)!.codigo} ({porId.get(destino)!.capacidad} lug.
              {(() => {
                const nuevas = arrastre.desdeMesa ? arrastrada.mesas.map((id) => (id === arrastre.desdeMesa ? destino : id)) : [...arrastrada.mesas, destino];
                const n = automaticasEn(arrastrada.pax, nuevas, porId);
                return n ? ` + ${textoPunteras(n)}` : "";
              })()}
              )
            </small>
          )}
          {destino === "lista" && arrastre.desdeMesa && <small>→ sacar de la mesa</small>}
        </div>
      )}
      {aviso && (
        <div className="ue-aviso" role="status">
          {aviso}
        </div>
      )}
    </div>
  );
}

function MesaPlano({
  m,
  reserva,
  punteras,
  ladoPuntera,
  iman,
  falta,
  destino,
  elegida,
  modoElegir,
  abierta,
  renumerada,
  arrastrando,
  soloLeer,
  onPointerDown,
  onChip,
}: {
  m: MesaU;
  reserva?: ReservaU;
  // Punteras que lleva (lib/punteras.ts): sillas doradas en las puntas.
  punteras: number;
  ladoPuntera?: LadoPuntera;
  // Se está pegando otra mesa a esta (ver buscarIman).
  iman: boolean;
  falta: number;
  destino: boolean;
  elegida: boolean;
  modoElegir: boolean;
  abierta: boolean;
  renumerada: boolean;
  arrastrando: boolean;
  soloLeer: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onChip: (e: React.PointerEvent, r: ReservaU) => void;
}) {
  const dim = dimensionesPorCapacidad(m.capacidad, m.forma);
  const { ancho, alto, esPar, ladoPar, numCuadrados } = dim;
  const etiquetas = etiquetasPar(dim, m.rotacion);
  const sillas = sillasDeMesa(dim, m.forma, m.capacidad, punteras, ladoPuntera);
  // La caja que se ve (parada si está rotada 90°): es la que se toca y
  // arrastra; el dibujo gira sobre su centro.
  const caja = cajaVisible(m);
  const lugares = punteras ? `${m.capacidad}+${punteras}` : String(m.capacidad);
  const color = m.ocupada
    ? { fill: "#e4e0d8", stroke: "#b9b2a6", texto: "#8a857c" }
    : reserva
    ? { fill: m.extra ? "var(--color-evento-tinta)" : "var(--color-evento)", stroke: m.extra ? "var(--color-evento-tinta)" : "var(--color-evento)", texto: "var(--color-superficie)" }
    : m.extra
      ? { fill: "var(--color-evento-suave)", stroke: "var(--color-evento)", texto: "var(--color-evento-tinta)" }
      : { fill: "var(--color-libre)", stroke: "var(--color-borde)", texto: "var(--color-tinta)" };
  const punteada = m.extra || !!m.base;
  const forma = (extra = 0, clase?: string) =>
    esPar ? (
      Array.from({ length: numCuadrados }, (_, i) => (
        <rect
          key={`${clase}${i}`}
          className={clase}
          x={-ancho / 2 + i * (ladoPar + GAP_PAR) - extra}
          y={-alto / 2 - extra}
          width={ladoPar + extra * 2}
          height={alto + extra * 2}
          rx={10}
          fill={clase ? "none" : color.fill}
          stroke={clase ? undefined : color.stroke}
          strokeWidth={clase ? undefined : 2}
          strokeDasharray={!clase && punteada ? "5 4" : undefined}
        />
      ))
    ) : m.forma === "redonda" ? (
      <circle
        className={clase}
        r={ancho / 2 + extra}
        fill={clase ? "none" : color.fill}
        stroke={clase ? undefined : color.stroke}
        strokeWidth={clase ? undefined : 2}
        strokeDasharray={!clase && punteada ? "5 4" : undefined}
      />
    ) : (
      <rect
        className={clase}
        x={-ancho / 2 - extra}
        y={-alto / 2 - extra}
        width={ancho + extra * 2}
        height={alto + extra * 2}
        rx={12}
        fill={clase ? "none" : color.fill}
        stroke={clase ? undefined : color.stroke}
        strokeWidth={clase ? undefined : 2}
        strokeDasharray={!clase && punteada ? "5 4" : undefined}
      />
    );
  return (
    <>
      <div
        data-mesa={m.id}
        onPointerDown={onPointerDown}
        className={`ue-mesa ${destino ? "destino" : ""} ${modoElegir && !reserva ? "elegible" : ""} ${abierta ? "abierta" : ""} ${arrastrando ? "arrastrando" : ""} ${m.ocupada ? "ocupada" : ""} ${soloLeer ? "fija" : ""}`}
        style={{ left: caja.x, top: caja.y, width: caja.w, height: caja.h }}
        title={`Mesa ${m.codigo} · ${m.capacidad} lugares${punteras ? ` + ${textoPunteras(punteras)}` : ""}${m.unida ? ` · unida: ${m.unida}` : ""}${reserva ? ` · ${reserva.nombre} (${reserva.pax})` : ""}${m.extra ? " · mesa del evento" : ""}${m.ocupada ? " · ocupada por otra reserva del salón" : soloLeer ? "" : " · arrastrala para moverla"}`}
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute overflow-visible"
          style={{ left: -MARGEN_SILLAS, top: -MARGEN_SILLAS }}
          width={caja.w + MARGEN_SILLAS * 2}
          height={caja.h + MARGEN_SILLAS * 2}
        >
          <g transform={`translate(${caja.w / 2 + MARGEN_SILLAS}, ${caja.h / 2 + MARGEN_SILLAS}) rotate(${m.rotacion})`}>
            {sillas.map((s, i) => (
              <SillaSvg key={i} silla={s} />
            ))}
            {forma()}
            {iman && forma(8, "ue-anillo-iman")}
            {(destino || elegida) && forma(5, "ue-anillo")}
            {falta > 0 && !destino && forma(5, "ue-anillo-falta")}
          </g>
        </svg>
        {etiquetas ? (
          <>
            <span className={`ue-cod ${renumerada ? "renum" : ""}`} style={{ left: caja.w / 2 + etiquetas.codigo.x, top: caja.h / 2 + etiquetas.codigo.y, color: color.texto }}>
              {m.codigo}
            </span>
            <span className="ue-cap" style={{ left: caja.w / 2 + etiquetas.pax.x, top: caja.h / 2 + etiquetas.pax.y, color: color.texto }}>
              {reserva ? `${reserva.pax}/${lugares}` : etiquetaLugares(m.capacidad, punteras)}
            </span>
          </>
        ) : (
          <span className="ue-centro" style={{ color: color.texto }}>
            <b className={renumerada ? "renum" : undefined}>{m.codigo}</b>
            <small>{m.ocupada ? "ocup." : reserva ? `${reserva.pax}/${lugares}` : etiquetaLugares(m.capacidad, punteras)}</small>
          </span>
        )}
      </div>
      {reserva && (
        <button
          type="button"
          className={`ue-chip ${falta > 0 ? "falta" : ""}`}
          style={{ left: caja.x + caja.w / 2, top: caja.y + caja.h + MARGEN_SILLAS - 6 }}
          onPointerDown={(e) => onChip(e, reserva)}
          title="Arrastrá para mover a otra mesa, o a la lista para sacarla"
        >
          {apellido(reserva.nombre)} · {reserva.pax}
        </button>
      )}
    </>
  );
}

function MenuMesa({
  m,
  original,
  movida,
  reserva,
  onCerrar,
  onSacar,
  onRenombrar,
  onVolver,
  onDividir,
  onUnir,
  onSeparar,
  onCapacidad,
  onForma,
  onGirar,
  onPunteras,
  onQuitar,
}: {
  m: MesaU;
  original?: string;
  movida: boolean;
  reserva?: ReservaU;
  onCerrar: () => void;
  onSacar: (r: ReservaU) => void;
  onRenombrar: (codigo: string) => void;
  onVolver: () => void;
  onDividir: () => void;
  onUnir?: () => void;
  onSeparar?: () => void;
  onCapacidad?: (delta: number) => void;
  onForma?: (forma: "redonda" | "cuadrada") => void;
  onGirar?: () => void;
  onPunteras?: (delta: number) => void;
  onQuitar?: () => void;
}) {
  const renumerada = original !== undefined && original !== m.codigo;
  return (
    <div className="ue-menu" role="dialog" aria-label={`Mesa ${m.codigo}`} onPointerDown={(e) => e.stopPropagation()}>
      <div className="ue-menu-cab">
        <b>Mesa {m.codigo}</b>
        <span>
          {lugaresDe(m)} lugares{m.extra ? " · del evento" : m.base ? " · dividida" : m.unida ? " · unida" : ""}
        </span>
        <button type="button" onClick={onCerrar} aria-label="Cerrar">
          ×
        </button>
      </div>
      {reserva && (
        <div className="ue-menu-res">
          <span className="ue-pax">{reserva.pax}</span>
          <b>{reserva.nombre}</b>
          <button type="button" onClick={() => onSacar(reserva)}>
            Sacar de la mesa
          </button>
        </div>
      )}
      <label className="ue-menu-num">
        <span>Número</span>
        <input
          key={m.codigo}
          defaultValue={m.codigo}
          maxLength={8}
          aria-label="Número de la mesa para este evento"
          onBlur={(e) => onRenombrar(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.currentTarget.value = m.codigo;
              e.currentTarget.blur();
            }
          }}
        />
      </label>
      {(renumerada || movida) && (
        <p className="ue-menu-nota">
          Solo en este evento
          {renumerada && (
            <>
              {" · "}
              <button type="button" onClick={() => onRenombrar(original!)}>
                volver al {original}
              </button>
            </>
          )}
          {movida && (
            <>
              {" · "}
              <button type="button" onClick={onVolver}>
                volver a su lugar
              </button>
            </>
          )}
        </p>
      )}
      {onForma && (
        <div className="ue-forma" role="group" aria-label="Forma">
          {(["redonda", "cuadrada"] as const).map((f) => (
            <button key={f} type="button" aria-pressed={m.forma === f} onClick={() => onForma(f)}>
              <FormaIcono forma={f} />
              {f === "redonda" ? "Redonda" : "Cuadrada"}
            </button>
          ))}
        </div>
      )}
      {onCapacidad && (
        <div className="ue-menu-cap">
          <span>Lugares</span>
          <button type="button" onClick={() => onCapacidad(-1)} aria-label="Menos lugares">
            −
          </button>
          <b>{m.capacidad}</b>
          <button type="button" onClick={() => onCapacidad(1)} aria-label="Más lugares">
            +
          </button>
        </div>
      )}
      {onGirar && (
        <div className="ue-menu-cap">
          <span>Girar ({Math.abs(m.rotacion % 180) === 90 ? "parada" : "acostada"})</span>
          <button type="button" onClick={onGirar} aria-label="Girar la mesa" title="Girar">
            <IconoGirar />
          </button>
        </div>
      )}
      {onPunteras && (
        <div className="ue-menu-cap">
          <span>Punteras</span>
          <button type="button" onClick={() => onPunteras(-1)} aria-label="Menos punteras" disabled={(m.punteras ?? 0) <= 0}>
            −
          </button>
          <b>{m.punteras ?? 0}</b>
          <button type="button" onClick={() => onPunteras(1)} aria-label="Más punteras" disabled={(m.punteras ?? 0) >= MAX_PUNTERAS}>
            +
          </button>
        </div>
      )}
      {m.unida ? (
        <p className="ue-menu-nota">Unida con {conY(m.unida.split(" + ").slice(1))}. Para sumar otra, arrastrala hasta que quede pegada.</p>
      ) : m.base && !onUnir ? (
        <p className="ue-menu-nota">La otra mitad está unida a otra mesa: separala para volver a armar esta.</p>
      ) : (
        pegable(m) && <p className="ue-menu-nota">Para unirla con otra, arrastrala hasta que quede pegada.</p>
      )}
      <div className="ue-menu-acc">
        {onSeparar ? (
          <button type="button" className="rojo" onClick={onSeparar}>
            Separar mesas
          </button>
        ) : onUnir ? (
          <button type="button" onClick={onUnir}>
            Unir de nuevo
          </button>
        ) : (
          m.capacidad >= 2 &&
          !m.base && (
            <button type="button" onClick={onDividir}>
              Dividir en dos
            </button>
          )
        )}
        {onQuitar && (
          <button type="button" className="rojo" onClick={onQuitar}>
            Quitar mesa
          </button>
        )}
      </div>
    </div>
  );
}

function FormaIcono({ forma }: { forma: "redonda" | "cuadrada" }) {
  return (
    <svg width="26" height="16" viewBox="0 0 26 16" aria-hidden="true">
      {forma === "redonda" ? (
        <circle cx="13" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      ) : (
        <>
          <rect x="1.5" y="3" width="7" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="9.5" y="3" width="7" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="17.5" y="3" width="7" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </>
      )}
    </svg>
  );
}

// Elegir cómo es la mesa que se agrega para el evento: forma, lugares y
// número. La cuadrada es una fila de mesitas de 2 (como las del salón), por
// eso va de a 2 lugares. Sobre la vista previa (opción B del mockup
// «Claude outputs/capax-mesa-nueva-evento.html»): ↻ la gira (acostada o
// parada) y las sillas punteadas de las puntas suman punteras; tocar una
// dorada la saca.
function NuevaMesa({
  sugerido,
  onCerrar,
  onAgregar,
}: {
  sugerido: string;
  onCerrar: () => void;
  onAgregar: (forma: "redonda" | "cuadrada", capacidad: number, codigo: string, rotacion: 0 | 90, punteras: number) => void;
}) {
  const [forma, setForma] = useState<"redonda" | "cuadrada">("redonda");
  const [cap, setCap] = useState(10);
  const [codigo, setCodigo] = useState(sugerido);
  const [parada, setParada] = useState(false);
  const [punteras, setPunteras] = useState(0);
  const paso = forma === "cuadrada" ? 2 : 1;
  const dim = dimensionesPorCapacidad(cap, forma);
  const sillas = sillasDeMesa(dim, forma, cap, punteras);
  const rotacion: 0 | 90 = forma === "cuadrada" && parada ? 90 : 0;
  // Puntas libres (solo en las cuadradas): ahí va la silla punteada.
  const puntaX = dim.ancho / 2 + 9;
  const libres = forma === "cuadrada" ? (punteras === 0 ? [-puntaX, puntaX] : punteras === 1 ? [puntaX] : []) : [];
  const lado = Math.max(dim.ancho, dim.alto) + MARGEN_SILLAS * 2;
  return (
    <div className="ue-nueva" role="dialog" aria-label="Nueva mesa del evento">
      <div className="ue-menu-cab">
        <b>Nueva mesa del evento</b>
        <button type="button" onClick={onCerrar} aria-label="Cerrar">
          ×
        </button>
      </div>
      <div className="ue-nueva-cuerpo">
        <div className="ue-nueva-campos">
          <div className="ue-forma" role="group" aria-label="Forma">
            {(["redonda", "cuadrada"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={forma === f}
                onClick={() => {
                  setForma(f);
                  if (f === "cuadrada") setCap((c) => Math.max(2, Math.ceil(c / 2) * 2));
                }}
              >
                <FormaIcono forma={f} />
                {f === "redonda" ? "Redonda" : "Cuadrada"}
              </button>
            ))}
          </div>
          <div className="ue-menu-cap">
            <span>Lugares</span>
            <button type="button" onClick={() => setCap((c) => Math.max(2, c - paso))} aria-label="Menos lugares">
              −
            </button>
            <b>{cap}</b>
            <button type="button" onClick={() => setCap((c) => Math.min(20, c + paso))} aria-label="Más lugares">
              +
            </button>
          </div>
          <label className="ue-menu-num">
            <span>Número</span>
            <input value={codigo} maxLength={8} onChange={(e) => setCodigo(e.target.value)} />
          </label>
        </div>
        <div className="ue-nueva-vista plano-marco">
          <svg viewBox={`${-lado / 2} ${-lado / 2} ${lado} ${lado}`} className="ue-nueva-svg">
            <g transform={`rotate(${rotacion})`}>
              {sillas.map((si, i) =>
                si.puntera ? (
                  <g key={i} className="ue-nueva-punta" onClick={() => setPunteras((n) => Math.max(0, n - 1))}>
                    <title>Sacar la puntera</title>
                    <SillaSvg silla={si} />
                  </g>
                ) : (
                  <SillaSvg key={i} silla={si} />
                ),
              )}
              {libres.map((x) => (
                <g
                  key={x}
                  className="ue-nueva-fantasma"
                  transform={`translate(${x}, 0) rotate(${x < 0 ? 270 : 90})`}
                  onClick={() => setPunteras((n) => Math.min(MAX_PUNTERAS, n + 1))}
                >
                  <title>Sumar una puntera</title>
                  <rect x={-10.5} y={-10.5} width={21} height={20} rx={5} />
                  <text y={4} textAnchor="middle">
                    +
                  </text>
                </g>
              ))}
              {dim.esPar || forma === "cuadrada" ? (
                Array.from({ length: dim.numCuadrados }, (_, i) => (
                  <rect
                    key={i}
                    x={-dim.ancho / 2 + i * (dim.ladoPar + GAP_PAR)}
                    y={-dim.alto / 2}
                    width={dim.ladoPar}
                    height={dim.alto}
                    rx={10}
                    fill="var(--color-evento-suave)"
                    stroke="var(--color-evento)"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                ))
              ) : (
                <circle r={dim.ancho / 2} fill="var(--color-evento-suave)" stroke="var(--color-evento)" strokeWidth={2} strokeDasharray="5 4" />
              )}
            </g>
            <text textAnchor="middle" y={-1} fontSize="15" fontWeight="700" fill="var(--color-evento-tinta)">
              {codigo || sugerido}
            </text>
            <text textAnchor="middle" y={14} fontSize="10.5" fontWeight="700" fill="var(--color-evento-tinta)">
              {etiquetaLugares(cap, punteras)}
            </text>
          </svg>
          <button
            type="button"
            className="ue-nueva-girar"
            onClick={() => setParada((x) => !x)}
            disabled={forma === "redonda"}
            aria-label={parada ? "Acostar la mesa" : "Parar la mesa"}
            title={forma === "redonda" ? "Una redonda no se gira" : "Girar"}
          >
            <IconoGirar />
          </button>
        </div>
      </div>
      <p className="ue-nueva-ayuda">
        {forma === "cuadrada" ? (
          <>
            Tocá una <b>silla punteada</b> en la punta para sumar una puntera.
          </>
        ) : (
          <>
            En una redonda la puntera se suma alrededor:{" "}
            <button type="button" onClick={() => setPunteras((n) => Math.min(MAX_PUNTERAS, n + 1))} disabled={punteras >= MAX_PUNTERAS}>
              +1 puntera
            </button>
          </>
        )}
      </p>
      <p className="ue-nueva-total">
        Total: <b>{cap + punteras} lugares</b>
        {punteras > 0 && (
          <>
            {" "}
            · {cap} + <em>{textoPunteras(punteras)}</em>
          </>
        )}
      </p>
      <div className="ue-menu-acc">
        <button type="button" onClick={onCerrar}>
          Cancelar
        </button>
        <button type="button" className="prim" onClick={() => onAgregar(forma, cap, codigo, rotacion, punteras)}>
          Agregar mesa
        </button>
      </div>
    </div>
  );
}

function IconoGirar() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M13 8a5 5 0 1 1-1.6-3.7" />
      <path d="M13 2.5v3h-3" />
    </svg>
  );
}

// ---------------------------------------------------------------- croquis
//
// Croquis de la organización del evento: una hoja A4 apaisada por salón,
// con el plano (las mesas donde quedaron para el evento, con el número del
// evento; las ocupadas en negro con el apellido abajo) y la lista por mesa
// para la carpeta del servicio. Si quedan reservas sin mesa, van en una
// última hoja. Se ve igual en pantalla y en papel (imprimirCroquis).

const PLANO_W = 610;
const PLANO_H = 610;

// También lo imprime «Imprimir el día» en un turno con evento (ver
// ImpresionCroquisEvento en UbicacionesEvento.tsx): es el único croquis válido
// del evento, porque lo que se arma acá es lo que vale.
export function CroquisEvento({
  nombreEvento,
  salones,
  mesas,
  elementos,
  reservas,
  id,
}: {
  nombreEvento: string;
  salones: Salon[];
  mesas: MesaU[];
  elementos: ElementoPlano[];
  reservas: ReservaU[];
  id?: string;
}) {
  const porId = new Map(mesas.map((m) => [m.id, m]));
  const sinUbicar = reservas.filter((r) => !ubicada(r, porId));
  const punteras = punterasDeEvento(reservas, porId);
  const lados = ladosDeEvento(reservas, punteras, porId);
  return (
    <div className="ue-croquis" id={id}>
      {sinUbicar.length > 0 && (
        <p className="ue-croquis-av">
          Faltan ubicar {sinUbicar.length} {sinUbicar.length === 1 ? "reserva" : "reservas"} ({sinUbicar.reduce((t, r) => t + r.pax, 0)} pax): van en la última hoja.
        </p>
      )}
      {salones.map((s) => (
        <HojaSalon
          key={s.id}
          nombreEvento={nombreEvento}
          salon={s}
          mesas={mesas.filter((m) => m.salonId === s.id)}
          elementos={elementos.filter((e) => e.salonId === s.id)}
          reservas={reservas}
          porId={porId}
          punteras={punteras}
          lados={lados}
        />
      ))}
      {sinUbicar.length > 0 && (
        <section className="ue-hoja">
          <header className="ue-hoja-cab">
            <div>
              <b>{nombreEvento}</b>
              <span>Reservas sin mesa</span>
            </div>
            <div className="ue-hoja-tot">
              <span>
                <b>{sinUbicar.reduce((t, r) => t + r.pax, 0)}</b> pax
              </span>
              <span>
                <b>{sinUbicar.length}</b> reservas
              </span>
            </div>
          </header>
          <table className="ue-hoja-lista ancha">
            <thead>
              <tr>
                <th>Pax</th>
                <th>Reserva</th>
                <th>Mesa parcial</th>
                <th>Notas</th>
              </tr>
            </thead>
            <tbody>
              {sinUbicar.map((r) => (
                <tr key={r.id}>
                  <td className="n">{r.pax}</td>
                  <td>{r.nombre}</td>
                  <td>{r.mesas.map((id) => porId.get(id)?.codigo).join(" + ") || "—"}</td>
                  <td>
                    <Notas r={r} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function Notas({ r }: { r: ReservaU }) {
  return (
    <span className="ue-notas">
      {r.infantiles ? <span>{r.infantiles} inf</span> : null}
      {r.hab ? <span>Hab {r.hab}</span> : null}
      {(r.dieta ?? []).map((d) => (
        <span key={d} title={nombreDieta(d)}>
          <CirculoDieta tipo={d} size={14} />
        </span>
      ))}
    </span>
  );
}

function HojaSalon({
  nombreEvento,
  salon,
  mesas,
  elementos,
  reservas,
  porId,
  punteras,
  lados,
}: {
  nombreEvento: string;
  salon: Salon;
  mesas: MesaU[];
  elementos: ElementoPlano[];
  reservas: ReservaU[];
  porId: Map<string, MesaU>;
  punteras: Map<string, number>;
  lados: Map<string, LadoPuntera>;
}) {
  const duenio = new Map<string, ReservaU>();
  for (const r of reservas) for (const id of r.mesas) duenio.set(id, r);
  // Recorte: solo la zona con mesas y piezas (más un margen para las sillas
  // y los apellidos).
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const m of mesas) {
    const c = cajaVisible(m);
    x0 = Math.min(x0, c.x - 30);
    y0 = Math.min(y0, c.y - 20);
    x1 = Math.max(x1, c.x + c.w + 30);
    y1 = Math.max(y1, c.y + c.h + 34);
  }
  for (const e of elementos) {
    x0 = Math.min(x0, e.posX);
    y0 = Math.min(y0, e.posY);
    x1 = Math.max(x1, e.posX + e.ancho);
    y1 = Math.max(y1, e.posY + e.alto);
  }
  if (!Number.isFinite(x0)) {
    x0 = 0;
    y0 = 0;
    x1 = 400;
    y1 = 300;
  }
  const bw = x1 - x0;
  const bh = y1 - y0;
  const escala = Math.min(PLANO_W / bw, PLANO_H / bh, 1.1);
  const k = 1 / escala;
  // El número de pax va una sola vez por reserva: en su primera mesa.
  const primera = new Set(
    reservas.map((r) => [...r.mesas].sort((a, b) => compararCodigos(porId.get(a)?.codigo ?? "", porId.get(b)?.codigo ?? ""))[0]).filter(Boolean),
  );

  const filas = reservas
    .map((r) => ({ r, ms: r.mesas.map((id) => porId.get(id)).filter((m): m is MesaU => !!m && m.salonId === salon.id) }))
    .filter((f) => f.ms.length > 0)
    .map((f) => ({ ...f, codigos: f.ms.map((m) => m.codigo).sort(compararCodigos) }))
    .sort((a, b) => compararCodigos(a.codigos[0], b.codigos[0]));
  const pax = filas.reduce((t, f) => t + f.r.pax, 0);
  const ocupadas = mesas.filter((m) => duenio.has(m.id)).length;
  const dietas = new Map<TipoDieta, number>();
  for (const f of filas) for (const d of f.r.dieta ?? []) dietas.set(d, (dietas.get(d) ?? 0) + 1);

  return (
    <section className="ue-hoja">
      <header className="ue-hoja-cab">
        <div>
          <b>{nombreEvento}</b>
          <span>Croquis de ubicación · {salon.nombre}</span>
        </div>
        <div className="ue-hoja-tot">
          <span>
            <b>{pax}</b> pax
          </span>
          <span>
            <b>{ocupadas}</b> de {mesas.length} mesas
          </span>
          <span>
            <b>{filas.length}</b> reservas
          </span>
        </div>
      </header>
      <div className="ue-hoja-cuerpo">
        <div className="ue-hoja-plano plano-marco" style={{ width: PLANO_W, height: Math.min(PLANO_H, Math.ceil(bh * escala)) }}>
          <div className="ue-mundo" style={{ width: bw, height: bh, transform: `scale(${escala})` }}>
            <div className="absolute" style={{ left: -x0, top: -y0 }}>
              {ordenarPiezas(elementos).map((el) => (
                <div key={el.id} className="pointer-events-none absolute" style={{ left: el.posX, top: el.posY, width: el.ancho, height: el.alto }}>
                  <PiezaPlano elemento={el} ancho={el.ancho} alto={el.alto} />
                </div>
              ))}
              {mesas.map((m) => (
                <MesaCroquis key={m.id} m={m} reserva={duenio.get(m.id)} conPax={primera.has(m.id)} punteras={punteras.get(m.id) ?? 0} lado={lados.get(m.id)} k={k} />
              ))}
            </div>
          </div>
        </div>
        <div className="ue-hoja-der">
          <table className={`ue-hoja-lista ${filas.length > 26 ? "chica" : ""}`}>
            <thead>
              <tr>
                <th>Mesa</th>
                <th>Pax</th>
                <th>Reserva</th>
                <th>Notas</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.r.id}>
                  <td className="m">
                    {f.codigos.join(" + ")}
                    {(() => {
                      const n = f.ms.reduce((t, m) => t + (punteras.get(m.id) ?? 0), 0);
                      return n > 0 ? <small className="ue-hoja-punt">+ {textoPunteras(n)}</small> : null;
                    })()}
                  </td>
                  <td className="n">{f.r.pax}</td>
                  <td>{f.r.nombre}</td>
                  <td>
                    <Notas r={f.r} />
                  </td>
                </tr>
              ))}
              {filas.length === 0 && (
                <tr>
                  <td colSpan={4} className="vacio">
                    Todavía no hay reservas en este salón.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {dietas.size > 0 && (
            <div className="ue-hoja-cocina">
              <b>Para cocina</b>
              {[...dietas].map(([d, n]) => (
                <span key={d}>
                  <CirculoDieta tipo={d} size={14} /> {nombreDieta(d)} <em>×{n}</em>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function MesaCroquis({
  m,
  reserva,
  conPax,
  punteras,
  lado,
  k,
}: {
  m: MesaU;
  reserva?: ReservaU;
  conPax: boolean;
  punteras: number;
  lado?: LadoPuntera;
  k: number;
}) {
  const dim = dimensionesPorCapacidad(m.capacidad, m.forma);
  const etiquetas = etiquetasPar(dim, m.rotacion);
  const tinta = reserva ? "#fff" : "#55534e";
  const pax = reserva && conPax ? String(reserva.pax) : "";
  const { ancho, alto, esPar, ladoPar, numCuadrados } = dim;
  const ocupada = !!reserva;
  // La de otra reserva del salón (no del evento): gris.
  const fill = ocupada ? "#2a2a28" : m.ocupada ? "#dedad2" : "#ffffff";
  const stroke = ocupada ? "#2a2a28" : "#a39c90";
  const dash = m.extra ? "5 4" : undefined;
  // La caja que se ve (parada si está rotada 90°); el dibujo gira sobre su centro.
  const caja = cajaVisible(m);
  return (
    <div className="absolute" style={{ left: caja.x, top: caja.y, width: caja.w, height: caja.h }}>
      <svg aria-hidden="true" className="absolute overflow-visible" style={{ left: 0, top: 0 }} width={caja.w} height={caja.h}>
        <g transform={`translate(${caja.w / 2}, ${caja.h / 2}) rotate(${m.rotacion})`}>
          {/* El croquis no dibuja sillas: solo las punteras, para que el salón sepa dónde ponerlas. */}
          {punteras > 0 &&
            sillasDeMesa(dim, m.forma, m.capacidad, punteras, lado)
              .filter((sl) => sl.puntera)
              .map((sl, i) => <SillaSvg key={`p${i}`} silla={sl} />)}
          {esPar ? (
            Array.from({ length: numCuadrados }, (_, i) => (
              <rect
                key={i}
                x={-ancho / 2 + i * (ladoPar + GAP_PAR)}
                y={-alto / 2}
                width={ladoPar}
                height={alto}
                rx={8}
                fill={fill}
                stroke={stroke}
                strokeWidth={2 * Math.min(k, 2)}
                strokeDasharray={dash}
              />
            ))
          ) : m.forma === "redonda" ? (
            <circle r={ancho / 2} fill={fill} stroke={stroke} strokeWidth={2 * Math.min(k, 2)} strokeDasharray={dash} />
          ) : (
            <rect x={-ancho / 2} y={-alto / 2} width={ancho} height={alto} rx={10} fill={fill} stroke={stroke} strokeWidth={2 * Math.min(k, 2)} strokeDasharray={dash} />
          )}
        </g>
      </svg>
      {etiquetas ? (
        <>
          <span className="ue-cq-et" style={{ left: caja.w / 2 + etiquetas.codigo.x, top: caja.h / 2 + etiquetas.codigo.y, color: tinta, fontSize: 12 * k }}>
            {m.codigo}
          </span>
          {pax && (
            <span className="ue-cq-et" style={{ left: caja.w / 2 + etiquetas.pax.x, top: caja.h / 2 + etiquetas.pax.y, color: tinta, fontSize: 9 * k, fontWeight: 600 }}>
              {pax}p
            </span>
          )}
        </>
      ) : (
        <span className="ue-cq-cod" style={{ color: tinta, fontSize: 12 * k }}>
          {m.codigo}
          {pax && <small style={{ fontSize: 8.5 * k }}>{pax}p</small>}
        </span>
      )}
      {reserva && (
        <span className="ue-cq-nom" style={{ top: caja.h + 3 * k, fontSize: 8.5 * k, maxWidth: Math.max(caja.w + 40, 70 * k) }}>
          {apellido(reserva.nombre)}
        </span>
      )}
    </div>
  );
}
