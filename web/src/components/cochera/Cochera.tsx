"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, corregirCochera, getCochera, ingresarCochera, llaveCochera, moverCochera, salidaCochera } from "@/lib/api";
import { COLORES, LUGARES, TIPOS, colorDe, dondeEsta, esPatenteVieja, libreSugerido, lugarDe, tipoDe, type LugarCochera } from "@/lib/cochera/disposicion";
import { crearEscena, type EscenaCochera, type VehiculoEscena } from "@/lib/cochera/escena";
import { crearConexion } from "@/lib/signalr";
import type { Cochera as DatosCochera, DatosVehiculoCochera, MovimientoCochera, TipoVehiculo, VehiculoCochera } from "@/lib/types";
import { useConfirm } from "../ConfirmProvider";
import { IconoBuscar, IconoLlave, IconoLlaveChica, IconoSilla, IconoTipo } from "./iconos";

// Cochera de huéspedes (rol Recepción), como se aprobó en el mockup «Claude
// outputs/capax-cochera.html», opción B «Ficha sobre el auto»: la cochera en
// 3D (lib/cochera/escena.ts) con la ficha flotando al lado del vehículo
// elegido, y abajo el tablero de llaves y los movimientos de hoy.
//
// - Buscar (patente, habitación o huésped) o tocar un gancho del tablero:
//   foco sobre el vehículo (se oscurece el resto y la cámara se acerca).
// - Tocar fuera de la ficha (el piso, una pared o el fondo), Esc o «Ver toda
//   la cochera»: se cierra todo y el plano queda limpio.
// - Un lugar libre muestra el alta del ingreso; uno ocupado, los datos, la
//   llave, «Registrar salida», «Mover de lugar» y «Corregir datos».
// Lo que hace otra recepcionista llega por SignalR («CocheraActualizada»).

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const DIAS_LARGOS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const dosDigitos = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${dosDigitos(d.getHours())}:${dosDigitos(d.getMinutes())}`;
const isoLocal = (d: Date) => `${d.getFullYear()}-${dosDigitos(d.getMonth() + 1)}-${dosDigitos(d.getDate())}`;
function aFecha(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function sumarDias(iso: string, n: number) {
  const d = aFecha(iso);
  d.setDate(d.getDate() + n);
  return isoLocal(d);
}
const diaCorto = (iso: string) => {
  const d = aFecha(iso);
  return `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
};
function textoIngreso(iso: string, hoy: string) {
  const d = new Date(iso);
  const dia = isoLocal(d);
  if (dia === hoy) return `hoy ${hhmm(d)}`;
  if (dia === sumarDias(hoy, -1)) return `ayer ${hhmm(d)}`;
  return `${diaCorto(dia)} ${hhmm(d)}`;
}
function textoCheckOut(checkOut: string | null, hoy: string) {
  if (!checkOut) return "Sin cargar";
  if (checkOut === hoy) return "Hoy";
  if (checkOut < hoy) return `Se pasó (${diaCorto(checkOut)})`;
  if (checkOut === sumarDias(hoy, 1)) return `Mañana (${diaCorto(checkOut)})`;
  return diaCorto(checkOut);
}
const saleHoy = (v: VehiculoCochera, hoy: string) => v.checkOut != null && v.checkOut <= hoy;
const sinEspacios = (s: string) => s.toLowerCase().replace(/[\s-]+/g, "");

interface FormVehiculo {
  tipo: TipoVehiculo;
  patente: string;
  color: string;
  hab: string;
  checkOut: string;
  huesped: string;
  modelo: string;
  llave: boolean;
}
const formVacio = (): FormVehiculo => ({ tipo: "sedan", patente: "", color: "blanco", hab: "", checkOut: "", huesped: "", modelo: "", llave: true });
const formDe = (v: VehiculoCochera): FormVehiculo => ({
  tipo: v.tipo,
  patente: v.patente,
  color: v.color,
  hab: v.habitacion,
  checkOut: v.checkOut ?? "",
  huesped: v.huesped ?? "",
  modelo: v.modelo ?? "",
  llave: v.llaveEnTablero,
});
const datosDe = (f: FormVehiculo): DatosVehiculoCochera => ({
  patente: f.patente.trim(),
  tipo: f.tipo,
  color: f.color,
  modelo: f.modelo.trim() || null,
  habitacion: f.hab.trim(),
  huesped: f.huesped.trim() || null,
  checkOut: f.checkOut || null,
});

function Patente({ texto, grande = false }: { texto: string; grande?: boolean }) {
  return (
    <span className={`co-patente${esPatenteVieja(texto) ? " vieja" : ""}${grande ? " grande" : ""}`}>
      <i>REPÚBLICA ARGENTINA</i>
      <span>{texto}</span>
    </span>
  );
}

function Titulo({ l }: { l: LugarCochera }) {
  return (
    <span className="co-tit">
      <b>Lugar {l.n}</b>
      {l.accesible && (
        <span className="co-acc-pill">
          <IconoSilla />
          Accesible
        </span>
      )}
    </span>
  );
}

function textoMovimiento(m: MovimientoCochera): { ic: "in" | "out" | "k" | "mv"; det: string; extra: string } {
  switch (m.tipo) {
    case "ingreso":
      return { ic: "in", det: `Hab ${m.habitacion} · lugar ${m.lugar}`, extra: m.llaveEnTablero ? "llave al tablero" : "se llevó la llave" };
    case "salida":
      return { ic: "out", det: `Hab ${m.habitacion} · lugar ${m.lugar}`, extra: m.llaveEnTablero ? "llave entregada" : "tenía la llave" };
    case "llaveEntregada":
      return { ic: "k", det: `Hab ${m.habitacion} · llave entregada al huésped`, extra: m.usuario ?? "" };
    case "llaveRecibida":
      return { ic: "k", det: `Hab ${m.habitacion} · llave al gancho ${m.lugar}`, extra: m.usuario ?? "" };
    case "mudanza":
      return { ic: "mv", det: `Hab ${m.habitacion} · del lugar ${m.lugarAnterior ?? "?"} al ${m.lugar}`, extra: m.usuario ?? "" };
  }
}

export default function Cochera() {
  const { confirmar } = useConfirm();
  const escenaRef = useRef<HTMLDivElement>(null);
  const capaRef = useRef<HTMLDivElement>(null);
  const flotaRef = useRef<HTMLDivElement>(null);
  const vinetaRef = useRef<HTMLDivElement>(null);
  const motorRef = useRef<EscenaCochera | null>(null);
  const datosRef = useRef<DatosCochera | null>(null);
  const yaDibujado = useRef(false);

  const [datos, setDatos] = useState<DatosCochera | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const [foco, setFoco] = useState<number | null>(null);
  const [transito, setTransito] = useState<number[]>([]);
  // Alta a medio cargar: se conserva al elegir otro lugar libre.
  const [form, setForm] = useState<FormVehiculo>(formVacio);
  const [editando, setEditando] = useState<{ id: number; form: FormVehiculo } | null>(null);
  const [moviendo, setMoviendo] = useState<VehiculoCochera | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [etiquetas, setEtiquetas] = useState(true);
  const [angulo, setAngulo] = useState(45);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [errorFicha, setErrorFicha] = useState<string | null>(null);
  const [movsNuevos, setMovsNuevos] = useState<Set<number>>(new Set());
  const avisoT = useRef<ReturnType<typeof setTimeout> | null>(null);

  const avisar = useCallback((txt: string) => {
    setAviso(txt);
    if (avisoT.current) clearTimeout(avisoT.current);
    avisoT.current = setTimeout(() => setAviso(null), 3400);
  }, []);

  // Llegan datos nuevos (de la API, propios o de otra recepcionista): la
  // escena hace entrar, salir o correr los vehículos que cambiaron.
  const aplicar = useCallback((c: DatosCochera) => {
    const antes = datosRef.current;
    datosRef.current = c;
    setDatos(c);
    if (antes) {
      const vistos = new Set(antes.movimientos.map((m) => m.id));
      setMovsNuevos(new Set(c.movimientos.filter((m) => !vistos.has(m.id)).map((m) => m.id)));
    }
    const motor = motorRef.current;
    if (motor) {
      motor.sincronizar(aEscena(c), yaDibujado.current);
      yaDibujado.current = true;
    }
  }, []);

  const recargar = useCallback(() => {
    getCochera()
      .then((c) => {
        setErrorCarga(null);
        aplicar(c);
      })
      .catch((e) => setErrorCarga(e instanceof ApiError ? e.message : "No se pudo cargar la cochera."));
  }, [aplicar]);

  // ---------------------------------------------------------------- toques
  const limpiar = useCallback(() => {
    motorRef.current?.enfocar(null, true);
    setFoco(null);
    setSeleccion(null);
    setBusqueda("");
    setMoviendo(null);
    setEditando(null);
    setErrorFicha(null);
  }, []);

  const enfocarEn = useCallback((n: number) => {
    motorRef.current?.enfocar(n);
    setFoco(n);
    setSeleccion(n);
    setEditando(null);
    setErrorFicha(null);
  }, []);

  const elegir = useCallback(
    (n: number, acercar: boolean) => {
      if (foco != null && n !== foco) {
        motorRef.current?.enfocar(null, false);
        setFoco(null);
      }
      setSeleccion(n);
      setEditando(null);
      setErrorFicha(null);
      if (acercar) motorRef.current?.acercarA(n);
    },
    [foco],
  );

  const mover = useCallback(
    async (v: VehiculoCochera, lugar: number) => {
      setEnviando(true);
      try {
        aplicar(await moverCochera(v.id, lugar));
        setMoviendo(null);
        setSeleccion(lugar);
        avisar(`${v.patente} pasó al lugar ${lugar}`);
      } catch (e) {
        avisar(e instanceof ApiError ? e.message : "No se pudo mover el vehículo.");
      } finally {
        setEnviando(false);
      }
    },
    [aplicar, avisar],
  );

  const vehiculoEn = (n: number | null) => (n == null ? undefined : datos?.vehiculos.find((v) => v.lugar === n));

  const tocar = (n: number | null, desdeEtiqueta: boolean) => {
    if (moviendo) {
      if (n == null) {
        setMoviendo(null);
      } else if (n === moviendo.lugar) {
        setMoviendo(null);
      } else if (vehiculoEn(n) || transito.includes(n)) {
        avisar("Ese lugar está ocupado: tocá uno verde.");
      } else if (!enviando) {
        void mover(moviendo, n);
      }
      return;
    }
    if (n == null) {
      if (seleccion != null || foco != null) limpiar();
      return;
    }
    elegir(n, desdeEtiqueta);
  };
  const tocarRef = useRef(tocar);
  useEffect(() => {
    tocarRef.current = tocar;
  });

  // ---------------------------------------------------------------- escena y datos
  useEffect(() => {
    const contenedor = escenaRef.current;
    const capa = capaRef.current;
    const flota = flotaRef.current;
    const vineta = vinetaRef.current;
    if (!contenedor || !capa || !flota || !vineta) return;
    const motor = crearEscena({
      contenedor,
      capa,
      flota,
      vineta,
      alTocar: (n, desdeEtiqueta) => tocarRef.current(n, desdeEtiqueta),
      alCambiarTransito: setTransito,
    });
    motorRef.current = motor;
    if (datosRef.current) {
      motor.sincronizar(aEscena(datosRef.current), false);
      yaDibujado.current = true;
    }
    return () => {
      motor.destruir();
      motorRef.current = null;
      yaDibujado.current = false;
    };
  }, []);

  useEffect(() => {
    recargar();
    const conexion = crearConexion();
    conexion.on("CocheraActualizada", recargar);
    conexion.onreconnected(() => {
      conexion.invoke("SuscribirseCochera").catch(() => {});
      recargar();
    });
    conexion
      .start()
      .then(() => conexion.invoke("SuscribirseCochera"))
      .catch(() => {
        // sin tiempo real: igual se refresca al volver a la pestaña
      });
    const alVolver = () => document.visibilityState === "visible" && recargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      conexion.stop().catch(() => {});
    };
  }, [recargar]);

  useEffect(() => {
    motorRef.current?.elegir(seleccion);
  }, [seleccion]);
  useEffect(() => {
    motorRef.current?.mostrarEtiquetas(etiquetas);
  }, [etiquetas]);
  useEffect(() => {
    motorRef.current?.resaltarLibres(moviendo != null);
  }, [moviendo]);

  // Celular: la ficha es una hoja abajo. Se corre la página para que el
  // centro de la cochera (donde la cámara deja el vehículo enfocado) quede
  // a la vista, arriba de la hoja.
  const fichaAbierta = seleccion != null && !moviendo && !transito.includes(seleccion);
  useEffect(() => {
    if (!fichaAbierta || !window.matchMedia("(max-width: 767px)").matches) return;
    const id = requestAnimationFrame(() => {
      const escena = escenaRef.current;
      const flota = flotaRef.current;
      if (!escena || !flota || flota.hidden) return;
      const r = escena.getBoundingClientRect();
      const libre = Math.max(160, window.innerHeight - 72 - flota.offsetHeight);
      window.scrollTo({ top: window.scrollY + r.top + r.height / 2 - libre / 2, behavior: "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [fichaAbierta, seleccion]);

  // Esc: plano limpio (salvo con un diálogo abierto, que se cierra solo).
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if ((e.target as HTMLElement | null)?.closest?.("[role='dialog'], [role='alertdialog']")) return;
      limpiar();
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [limpiar]);

  useEffect(
    () => () => {
      if (avisoT.current) clearTimeout(avisoT.current);
    },
    [],
  );

  // ---------------------------------------------------------------- acciones
  function buscar(texto: string) {
    setBusqueda(texto);
    const q = sinEspacios(texto);
    if (q.length < 2) {
      if (foco != null) limpiar();
      return;
    }
    const crudo = texto.trim().toLowerCase();
    const v = datos?.vehiculos.find(
      (x) => sinEspacios(x.patente).includes(q) || x.habitacion.toLowerCase() === crudo || (x.huesped ?? "").toLowerCase().includes(crudo),
    );
    if (v && v.lugar !== foco) enfocarEn(v.lugar);
  }

  function nuevoIngreso() {
    const ocupados = new Set([...(datos?.vehiculos.map((v) => v.lugar) ?? []), ...transito]);
    const l = libreSugerido(ocupados);
    if (!l) {
      avisar("No quedan lugares libres.");
      return;
    }
    setMoviendo(null);
    elegir(l.n, true);
    setTimeout(() => document.getElementById("co-f-patente")?.focus(), 60);
  }

  async function registrarIngreso(l: LugarCochera) {
    if (!form.patente.trim()) {
      setErrorFicha("Falta la patente.");
      document.getElementById("co-f-patente")?.focus();
      return;
    }
    if (!form.hab.trim()) {
      setErrorFicha("Falta la habitación.");
      document.getElementById("co-f-hab")?.focus();
      return;
    }
    setEnviando(true);
    setErrorFicha(null);
    try {
      const c = await ingresarCochera({ ...datosDe(form), lugar: l.n, llaveEnTablero: form.llave });
      aplicar(c);
      const v = c.vehiculos.find((x) => x.lugar === l.n);
      setForm(formVacio());
      avisar(v ? `Ingresa ${v.patente} (Hab ${v.habitacion}) al lugar ${l.n}` : `Ingreso registrado en el lugar ${l.n}`);
    } catch (e) {
      setErrorFicha(e instanceof ApiError ? e.message : "No se pudo registrar el ingreso.");
    } finally {
      setEnviando(false);
    }
  }

  async function guardarCorreccion(v: VehiculoCochera) {
    if (!editando) return;
    if (!editando.form.patente.trim() || !editando.form.hab.trim()) {
      setErrorFicha(!editando.form.patente.trim() ? "Falta la patente." : "Falta la habitación.");
      return;
    }
    setEnviando(true);
    setErrorFicha(null);
    try {
      aplicar(await corregirCochera(v.id, datosDe(editando.form)));
      setEditando(null);
      avisar("Datos corregidos");
    } catch (e) {
      setErrorFicha(e instanceof ApiError ? e.message : "No se pudieron guardar los cambios.");
    } finally {
      setEnviando(false);
    }
  }

  async function registrarSalida(v: VehiculoCochera) {
    const llave = v.llaveEnTablero ? ` Su llave está en el gancho ${v.lugar}: entregásela al huésped.` : "";
    const ok = await confirmar(`¿Registrar la salida de ${v.patente} (Hab ${v.habitacion}) del lugar ${v.lugar}?${llave}`, {
      textoConfirmar: "Registrar salida",
    });
    if (!ok) return;
    setEnviando(true);
    try {
      aplicar(await salidaCochera(v.id));
      setSeleccion(null);
      if (foco != null) {
        motorRef.current?.enfocar(null, true);
        setFoco(null);
      }
      avisar(`Sale ${v.patente} (Hab ${v.habitacion}) del lugar ${v.lugar}`);
    } catch (e) {
      avisar(e instanceof ApiError ? e.message : "No se pudo registrar la salida.");
    } finally {
      setEnviando(false);
    }
  }

  async function cambiarLlave(v: VehiculoCochera, enTablero: boolean) {
    setEnviando(true);
    try {
      aplicar(await llaveCochera(v.id, enTablero));
    } catch (e) {
      avisar(e instanceof ApiError ? e.message : "No se pudo cambiar la llave.");
    } finally {
      setEnviando(false);
    }
  }

  function empezarMudanza(v: VehiculoCochera) {
    if (foco != null) {
      motorRef.current?.enfocar(null, true);
      setFoco(null);
    }
    setEditando(null);
    setMoviendo(v);
  }

  function tocarGancho(n: number) {
    if (moviendo) return tocar(n, false);
    if (vehiculoEn(n)) enfocarEn(n);
    else elegir(n, true);
  }

  // ---------------------------------------------------------------- vista
  const hoy = datos?.hoy ?? isoLocal(new Date());
  const vehiculos = datos?.vehiculos ?? [];
  const ocupados = vehiculos.length;
  const libres = LUGARES.length - ocupados;
  const enTablero = vehiculos.filter((v) => v.llaveEnTablero).length;
  const salen = vehiculos.filter((v) => saleHoy(v, hoy)).length;
  const lSel = lugarDe(seleccion);
  const vSel = vehiculoEn(seleccion);
  const fichaVisible = !!lSel && !!datos && !moviendo && !transito.includes(lSel.n);
  const lFoco = lugarDe(foco);
  const vFoco = vehiculoEn(foco);
  const fechaLarga = (() => {
    const d = aFecha(hoy);
    return `${DIAS_LARGOS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  })();

  return (
    <div className="co-pagina">
      <div className="co-cab">
        <div>
          <h1>Cochera</h1>
          <p>{fechaLarga}</p>
        </div>
      </div>

      {errorCarga && (
        <div role="alert" className="co-error">
          {errorCarga}{" "}
          <button type="button" onClick={recargar}>
            Reintentar
          </button>
        </div>
      )}

      <div className="co-app">
        <div className="co-kpis">
          <span className="co-kpi">
            <b>{LUGARES.length}</b> lugares
          </span>
          <span className="co-kpi l">
            <b>{datos ? libres : "–"}</b> libres
          </span>
          <span className="co-kpi o">
            <b>{datos ? ocupados : "–"}</b> ocupados
          </span>
          <span className="co-kpi">
            <b>{datos ? enTablero : "–"}</b> llaves en el tablero
          </span>
          <span className="co-kpi">
            <b>{datos ? salen : "–"}</b> salen hoy
          </span>
          <div className="co-acc">
            <label className="co-buscar">
              <IconoBuscar />
              <span className="sr-only">Buscar</span>
              <input
                id="co-buscar"
                type="search"
                placeholder="Patente, habitación o huésped"
                value={busqueda}
                onChange={(e) => buscar(e.target.value)}
                autoComplete="off"
              />
            </label>
            <button type="button" className="co-btn verde" onClick={nuevoIngreso} disabled={!datos}>
              + Ingreso
            </button>
          </div>
        </div>

        <div className="co-escena" ref={escenaRef}>
          <div className="co-vineta" ref={vinetaRef} />
          <div className="co-capa" ref={capaRef} />

          <div className="co-herr arriba" aria-hidden="true">
            <span className="co-chip">
              <i className="l" />
              Libre
            </span>
            <span className="co-chip">
              <i className="o" />
              Ocupado
            </span>
            <span className="co-chip">
              <i className="s" />
              Sale hoy
            </span>
          </div>
          <div className="co-herr der">
            <div className="co-grupo" role="group" aria-label="Ángulo de la vista">
              <span>Ángulo</span>
              {[40, 45, 50, 55, 60].map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={angulo === g}
                  onClick={() => {
                    setAngulo(g);
                    motorRef.current?.ponerAngulo(g);
                  }}
                >
                  {g}°
                </button>
              ))}
            </div>
            <button type="button" className="co-chip" aria-pressed={etiquetas} onClick={() => setEtiquetas((x) => !x)}>
              Patentes
            </button>
            <button type="button" className="co-chip" onClick={() => motorRef.current?.centrar()}>
              Centrar
            </button>
          </div>

          {lFoco && vFoco && (
            <div className="co-cartel-foco" role="status">
              <span>
                <b>{vFoco.patente}</b> · Hab {vFoco.habitacion} está en el <b>lugar {lFoco.n}</b>
                <small>{dondeEsta(lFoco)}</small>
              </span>
              <button type="button" onClick={limpiar}>
                Ver toda la cochera
              </button>
            </div>
          )}

          {moviendo && (
            <div className="co-cartel-foco" role="status">
              <span>
                Mover <b>{moviendo.patente}</b> (Hab {moviendo.habitacion}) del lugar {moviendo.lugar}
                <small>{enviando ? "Moviendo…" : "Tocá el lugar verde al que va."}</small>
              </span>
              <button type="button" onClick={() => setMoviendo(null)}>
                Cancelar
              </button>
            </div>
          )}

          <div className="co-flota" ref={flotaRef} hidden={!fichaVisible}>
            {fichaVisible && lSel && (
              <div className="co-bloque">
                <button type="button" className="co-cerrar" onClick={limpiar} aria-label="Cerrar la ficha">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
                {vSel ? (
                  editando?.id === vSel.id ? (
                    <>
                      <div className="co-ficha-cab">
                        <Titulo l={lSel} />
                        <span className="co-estado o">Corregir datos</span>
                      </div>
                      <FormularioVehiculo
                        f={editando.form}
                        cambiar={(f) => setEditando({ id: vSel.id, form: f })}
                        lugar={lSel}
                        hoy={hoy}
                        conLlave={false}
                        error={errorFicha}
                        enviando={enviando}
                        textoBoton="Guardar cambios"
                        alEnviar={() => guardarCorreccion(vSel)}
                        alCancelar={() => {
                          setEditando(null);
                          setErrorFicha(null);
                        }}
                      />
                    </>
                  ) : (
                    <FichaOcupado
                      v={vSel}
                      l={lSel}
                      hoy={hoy}
                      enviando={enviando}
                      alSalida={() => registrarSalida(vSel)}
                      alMover={() => empezarMudanza(vSel)}
                      alLlave={(enTablero) => cambiarLlave(vSel, enTablero)}
                      alCorregir={() => {
                        setErrorFicha(null);
                        setEditando({ id: vSel.id, form: formDe(vSel) });
                      }}
                    />
                  )
                ) : (
                  <>
                    <div className="co-ficha-cab">
                      <Titulo l={lSel} />
                      <span className="co-estado l">Libre</span>
                    </div>
                    <FormularioVehiculo
                      f={form}
                      cambiar={setForm}
                      lugar={lSel}
                      hoy={hoy}
                      conLlave
                      error={errorFicha}
                      enviando={enviando}
                      textoBoton={`Registrar ingreso al ${lSel.n}`}
                      alEnviar={() => registrarIngreso(lSel)}
                      nota={`${lSel.accesible ? "Lugar para personas con discapacidad. " : ""}Para usar otro lugar, tocá uno verde en la cochera.`}
                    />
                  </>
                )}
              </div>
            )}
          </div>

          {aviso && (
            <div className="co-aviso" role="status">
              {aviso}
            </div>
          )}
          {!datos && !errorCarga && <div className="co-cargando">Cargando la cochera…</div>}
        </div>

        <div className="co-abajo">
          <section className="co-bloque" aria-labelledby="co-t-llaves">
            <h2 id="co-t-llaves">
              Tablero de llaves{" "}
              <small>
                {enTablero} de {ocupados} vehículos
              </small>
            </h2>
            <div className="co-tablero">
              {LUGARES.map((l) => {
                const v = vehiculos.find((x) => x.lugar === l.n);
                const colgada = !!v?.llaveEnTablero;
                return (
                  <button
                    key={l.n}
                    type="button"
                    className={`co-gancho${l.n === seleccion ? " sel" : ""}`}
                    onClick={() => tocarGancho(l.n)}
                    title={v ? (colgada ? `${v.patente} · Hab ${v.habitacion}` : `${v.patente} · la llave la tiene el huésped`) : `Lugar ${l.n} libre`}
                  >
                    <span className="clavo" />
                    {colgada && v ? <IconoLlave hex={colorDe(v.color).hex} /> : <span className="sinllave" />}
                    <small>{l.n}</small>
                  </button>
                );
              })}
            </div>
            <div className="co-ley-llaves">
              <span>Llave colgada: está en recepción</span>
              <span>Gancho vacío: lugar libre o la llave la tiene el huésped</span>
            </div>
          </section>
          <section className="co-bloque" aria-labelledby="co-t-movs">
            <h2 id="co-t-movs">
              Movimientos de hoy <small>{datos?.movimientos.length ?? 0}</small>
            </h2>
            {datos && datos.movimientos.length === 0 ? (
              <p className="co-vacio">Todavía no hubo movimientos hoy.</p>
            ) : (
              <ul className="co-movs">
                {(datos?.movimientos ?? []).map((m) => {
                  const t = textoMovimiento(m);
                  return (
                    <li key={m.id} className={movsNuevos.has(m.id) ? "nuevo" : ""} title={m.usuario ? `Lo registró ${m.usuario}` : undefined}>
                      <time dateTime={m.fecha}>{hhmm(new Date(m.fecha))}</time>
                      <span className={`ic ${t.ic}`} aria-hidden="true">
                        {t.ic === "in" ? "→" : t.ic === "out" ? "←" : t.ic === "mv" ? "⇄" : <IconoLlaveChica />}
                      </span>
                      <span>
                        <b>{m.patente}</b> · {t.det}
                      </span>
                      <em>{t.extra}</em>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function aEscena(c: DatosCochera): VehiculoEscena[] {
  return c.vehiculos.map((v) => ({
    id: v.id,
    lugar: v.lugar,
    patente: v.patente,
    tipo: v.tipo,
    color: v.color,
    hab: v.habitacion,
    saleHoy: saleHoy(v, c.hoy),
  }));
}

function FichaOcupado({
  v,
  l,
  hoy,
  enviando,
  alSalida,
  alMover,
  alLlave,
  alCorregir,
}: {
  v: VehiculoCochera;
  l: LugarCochera;
  hoy: string;
  enviando: boolean;
  alSalida: () => void;
  alMover: () => void;
  alLlave: (enTablero: boolean) => void;
  alCorregir: () => void;
}) {
  const c = colorDe(v.color);
  const hoySale = saleHoy(v, hoy);
  return (
    <>
      <div className="co-ficha-cab">
        <Titulo l={l} />
        <span className={`co-estado ${hoySale ? "s" : "o"}`}>{hoySale ? "Sale hoy" : "Ocupado"}</span>
      </div>
      <p className="co-donde">{dondeEsta(l)}</p>
      <div>
        <Patente texto={v.patente} grande />
      </div>
      <dl className="co-datos">
        <dt>Color</dt>
        <dd>
          <span className="co-swatch" style={{ background: c.hex }} />
          {c.nombre}
        </dd>
        <dt>Vehículo</dt>
        <dd>
          <span className="co-tipo-ic">
            <IconoTipo tipo={v.tipo} ancho={26} />
          </span>
          {tipoDe(v.tipo).nombre}
          {v.modelo ? ` · ${v.modelo}` : ""}
        </dd>
        <dt>Habitación</dt>
        <dd>
          {v.habitacion}
          {v.huesped ? ` · ${v.huesped}` : ""}
        </dd>
        <dt>Ingresó</dt>
        <dd>{textoIngreso(v.ingreso, hoy)}</dd>
        <dt>Check-out</dt>
        <dd>{textoCheckOut(v.checkOut, hoy)}</dd>
      </dl>
      <div className="co-llave">
        <IconoLlave hex={c.hex} />
        <span>
          <b>{v.llaveEnTablero ? "En el tablero" : "La tiene el huésped"}</b>
          <small>{v.llaveEnTablero ? `Gancho ${l.n} · en recepción` : "Se la llevó; no está en recepción"}</small>
        </span>
        <span className="btns">
          {v.llaveEnTablero ? (
            <button type="button" className="co-btn chico" disabled={enviando} onClick={() => alLlave(false)}>
              Entregar al huésped
            </button>
          ) : (
            <button type="button" className="co-btn chico" disabled={enviando} onClick={() => alLlave(true)}>
              Recibir llave
            </button>
          )}
        </span>
      </div>
      <div className="co-acciones">
        <button type="button" className="co-btn rojo" disabled={enviando} onClick={alSalida}>
          Registrar salida
        </button>
        <button type="button" className="co-btn" disabled={enviando} onClick={alMover}>
          Mover de lugar
        </button>
        <button type="button" className="co-link" disabled={enviando} onClick={alCorregir}>
          Corregir datos
        </button>
      </div>
    </>
  );
}

function FormularioVehiculo({
  f,
  cambiar,
  lugar,
  hoy,
  conLlave,
  error,
  enviando,
  textoBoton,
  alEnviar,
  alCancelar,
  nota,
}: {
  f: FormVehiculo;
  cambiar: (f: FormVehiculo) => void;
  lugar: LugarCochera;
  hoy: string;
  conLlave: boolean;
  error: string | null;
  enviando: boolean;
  textoBoton: string;
  alEnviar: () => void;
  alCancelar?: () => void;
  nota?: string;
}) {
  const poner = <K extends keyof FormVehiculo>(k: K, valor: FormVehiculo[K]) => cambiar({ ...f, [k]: valor });
  return (
    <form
      className="co-form"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (!enviando) alEnviar();
      }}
    >
      <div>
        <span className="co-rot">Tipo de vehículo</span>
        <div className="co-tipos" role="group" aria-label="Tipo de vehículo">
          {TIPOS.map((t) => (
            <button key={t.id} type="button" aria-pressed={f.tipo === t.id} onClick={() => poner("tipo", t.id)}>
              <IconoTipo tipo={t.id} />
              <span>{t.nombre}</span>
            </button>
          ))}
        </div>
      </div>
      <label>
        Patente
        <input
          id="co-f-patente"
          type="text"
          className="co-in-patente"
          value={f.patente}
          onChange={(e) => poner("patente", e.target.value.toUpperCase())}
          placeholder={f.tipo === "moto" ? "A 123 BCD" : "AB 123 CD"}
          maxLength={10}
        />
      </label>
      <div>
        <span className="co-rot">Color</span>
        <div className="co-colores" role="group" aria-label="Color del vehículo">
          {COLORES.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.nombre}
              aria-label={c.nombre}
              aria-pressed={f.color === c.id}
              style={{ background: c.hex }}
              onClick={() => poner("color", c.id)}
            />
          ))}
        </div>
      </div>
      <div className="co-fila2">
        <label>
          Habitación
          <input id="co-f-hab" type="text" value={f.hab} onChange={(e) => poner("hab", e.target.value)} placeholder="214" maxLength={20} />
        </label>
        <label>
          Check-out
          <input id="co-f-sale" type="date" value={f.checkOut} min={conLlave ? hoy : undefined} onChange={(e) => poner("checkOut", e.target.value)} />
        </label>
      </div>
      <label>
        Huésped
        <input id="co-f-huesped" type="text" value={f.huesped} onChange={(e) => poner("huesped", e.target.value)} placeholder="Apellido, nombre" maxLength={80} />
      </label>
      <label>
        Marca y modelo (opcional)
        <input
          id="co-f-modelo"
          type="text"
          value={f.modelo}
          onChange={(e) => poner("modelo", e.target.value)}
          placeholder={f.tipo === "moto" ? "Honda Africa Twin" : "Toyota Corolla"}
          maxLength={60}
        />
      </label>
      {conLlave && (
        <div className="co-radios" role="radiogroup" aria-label="Llave">
          <label>
            <input type="radio" name="co-llave" checked={f.llave} onChange={() => poner("llave", true)} /> Deja la llave (gancho {lugar.n})
          </label>
          <label>
            <input type="radio" name="co-llave" checked={!f.llave} onChange={() => poner("llave", false)} /> Se la lleva el huésped
          </label>
        </div>
      )}
      {error && (
        <p className="co-error-form" role="alert">
          {error}
        </p>
      )}
      <div className="co-acciones">
        <button type="submit" className="co-btn verde" disabled={enviando}>
          {enviando ? "Guardando…" : textoBoton}
        </button>
        {alCancelar && (
          <button type="button" className="co-btn" onClick={alCancelar} disabled={enviando}>
            Cancelar
          </button>
        )}
      </div>
      {nota && <p className="co-nota-form">{nota}</p>}
    </form>
  );
}
