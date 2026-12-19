"use client";

import { useEffect, useMemo, useRef } from "react";
import { partesFecha } from "@/lib/date";
import { NOMBRE_CLIENTE, RUBRO_CLIENTE } from "@/lib/marca";
import { getNombre } from "@/lib/auth";
import { plata } from "@/lib/plata";
import { GRUPOS_VENDEDOR, type Turno, type VentaEvento, type VentasEvento } from "@/lib/types";
import { estaPagada, porGrupo, porMedio, porcentaje, totalesDe, type Grupo } from "@/lib/ventasResumen";
import { SimboloCapax, WordmarkCapax } from "./MarcaCapax";

// Reporte de ventas de un evento para imprimir o guardar en PDF (opción B
// del mockup "Claude outputs/capax-reporte-ventas-evento-v2.html"): arriba
// el resumen, lo recaudado por cada medio de pago y las ventas por grupo
// (Recepción / Salón, con los nombres adentro); después las ventas
// agrupadas por estado (sin pagar, con seña, pagadas), lo que falta
// entregar (factura, tarjeta) y las firmas.
//
// Se monta solo para imprimir: se arma oculto, se copia tal cual a <body>
// (#reporte-ventas) y se imprime esa copia; mientras tanto <html> lleva la
// clase "imprimiendo-ventas", que en la impresión esconde todo lo demás (ver
// «Reporte de ventas del evento» en globals.css; así no sale también el
// reporte del día). La copia no depende de React: si al imprimir el panel
// se reacomoda (en el papel el ancho es de celular), el reporte sigue ahí.
// Al cerrar el diálogo de impresión se borra la copia.

function imprimirCopia(nodo: HTMLElement) {
  document.getElementById("reporte-ventas")?.remove();
  const copia = nodo.cloneNode(true) as HTMLElement;
  copia.id = "reporte-ventas";
  // Los degradés del logo usan ids: en la copia van con otro nombre, si no
  // apuntarían a los del original (que está oculto).
  copia.querySelectorAll("[id]").forEach((el) => {
    const viejo = el.id;
    const nuevo = `${viejo}-imp`;
    el.id = nuevo;
    copia.querySelectorAll(`[fill="url(#${viejo})"], [stroke="url(#${viejo})"]`).forEach((x) => {
      if (x.getAttribute("fill") === `url(#${viejo})`) x.setAttribute("fill", `url(#${nuevo})`);
      if (x.getAttribute("stroke") === `url(#${viejo})`) x.setAttribute("stroke", `url(#${nuevo})`);
    });
  });
  document.body.appendChild(copia);
  const raiz = document.documentElement;
  raiz.classList.add("imprimiendo-ventas");
  const limpiar = () => {
    raiz.classList.remove("imprimiendo-ventas");
    copia.remove();
  };
  window.addEventListener("afterprint", limpiar, { once: true });
  window.print();
}

const NOMBRE_TURNO: Record<Turno, string> = { almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };
const CORTO: Record<string, string> = {
  Transferencia: "Transf.",
  "Tarjeta de crédito": "T. crédito",
  "Tarjeta de débito": "T. débito",
  "Mercado Pago": "M. Pago",
  "Cargo a habitación": "Cargo hab.",
};
const COLOR_GRUPO: Record<Grupo["grupo"], string> = { recepcion: "#a87a4c", salon: "#2b2b2b", sin: "#9a9893" };

const normalizar = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const porNombre = (a: VentaEvento, b: VentaEvento) => normalizar(a.nombre).localeCompare(normalizar(b.nombre));

function fechaLarga(iso: string) {
  const p = partesFecha(iso);
  return `${p.diaSemana.toLowerCase()} ${p.dia} de ${p.mes.toLowerCase()} de ${p.anio}`;
}

// montos = false: el reporte sale sin plata (ni totales, ni pagos, ni saldos):
// nombres, comensales, estado y quién vendió (mockup capax-montos-ocultos).
export default function ReporteVentasEvento({ datos, montos = true, onListo }: { datos: VentasEvento; montos?: boolean; onListo: () => void }) {
  const { evento, ventas, vendedores } = datos;

  const nodo = useRef<HTMLDivElement>(null);

  // Imprime apenas se monta (ya con todo dibujado) y avisa para desmontarlo.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (nodo.current) imprimirCopia(nodo.current);
      onListo();
    });
    return () => cancelAnimationFrame(id);
  }, [onListo]);

  const t = useMemo(() => totalesDe(ventas), [ventas]);
  const medios = useMemo(() => porMedio(ventas), [ventas]);
  const grupos = useMemo(() => porGrupo(ventas, vendedores), [ventas, vendedores]);
  const grupoDe = useMemo(() => {
    const m = new Map<number, string>();
    for (const x of vendedores) m.set(x.id, GRUPOS_VENDEDOR.find((g) => g.grupo === x.grupo)?.nombre ?? "");
    return m;
  }, [vendedores]);

  const sinPagar = ventas.filter((v) => !estaPagada(v)).sort(porNombre);
  const conSena = ventas.filter((v) => estaPagada(v) && v.saldo > 0).sort(porNombre);
  const pagadas = ventas.filter((v) => estaPagada(v) && v.saldo <= 0).sort(porNombre);
  // A los huéspedes la factura y la tarjeta se les entregan al ingresar: van
  // en su propia lista, no como pendientes.
  const pendientes = ventas.filter((v) => estaPagada(v) && !v.huesped && (!v.facturaEnviada || !v.tarjetaEntregada)).sort(porNombre);
  const huespedes = ventas.filter((v) => v.huesped).sort(porNombre);
  const cantidadPagos = medios.reduce((s, m) => s + m.pagos, 0);
  const ahora = new Date();
  const impreso = `${fechaLarga(ahora.toISOString().slice(0, 10))}, ${ahora.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}`;
  const quien = getNombre();

  const fila = (v: VentaEvento, i: number) => {
    const estado = !estaPagada(v) ? ["sin", "Sin pagar"] : v.saldo > 0 ? ["sena", "Seña"] : ["ok", "Pagado"];
    return (
      <tr key={v.id}>
        <td className="rve-num">{i + 1}</td>
        <td className="rve-nom">
          <b>
            {v.nombre}
            {v.huesped && <span className="rve-hu">Huésped</span>}
          </b>
          {v.comentarios && <i>{v.comentarios}</i>}
        </td>
        <td className="rve-nw">{v.habitacion ? `Hab. ${v.habitacion}` : (v.telefono ?? "—")}</td>
        <td className="rve-pax">
          {v.adultos}
          <span>·</span>
          {v.menores}
          <span>·</span>
          {v.sinCargo}
        </td>
        {montos && (
          <>
            <td className="rve-r">{plata(v.total)}</td>
            <td className="rve-r">{v.pagado > 0 ? plata(v.pagado) : "—"}</td>
            <td className={`rve-r ${v.saldo > 0 ? "rve-saldo" : ""}`}>{v.saldo > 0 ? plata(v.saldo) : "—"}</td>
          </>
        )}
        <td>
          <span className={`rve-est ${estado[0]}`}>{estado[1]}</span>
          {v.pagos.map((p) => (
            <small key={p.id} className="rve-nw">
              {CORTO[p.metodoPago] ?? p.metodoPago}
              {montos ? ` ${plata(p.monto)}` : ""}
            </small>
          ))}
        </td>
        {v.huesped ? (
          <td className="rve-c rve-ingr" colSpan={2}>
            al ingresar
          </td>
        ) : (
          <>
            <td className="rve-c">
              <span className={`rve-ck ${v.facturaEnviada ? "on" : ""}`}>{v.facturaEnviada ? "✓" : ""}</span>
            </td>
            <td className="rve-c">
              <span className={`rve-ck ${v.tarjetaEntregada ? "on" : ""}`}>{v.tarjetaEntregada ? "✓" : ""}</span>
            </td>
          </>
        )}
        <td className="rve-resp">
          <b>{v.vendedor ?? "Sin asignar"}</b>
          {v.vendedorId !== null && grupoDe.get(v.vendedorId) && <small>{grupoDe.get(v.vendedorId)}</small>}
        </td>
      </tr>
    );
  };

  const tabla = (titulo: string, sub: string, clase: string, lista: VentaEvento[]) =>
    lista.length === 0 ? null : (
      <section className="rve-bloque">
        <h2 className={`rve-g ${clase}`}>
          {titulo}{" "}
          <small>
            {lista.length === 1 ? "1 venta" : `${lista.length} ventas`} · {sub}
          </small>
        </h2>
        <table className="rve-tab">
          <thead>
            <tr>
              <th>#</th>
              <th>Apellido y nombre</th>
              <th>Tel. / Hab.</th>
              <th className="rve-pax">Ad · Inf · S/C</th>
              {montos && (
                <>
                  <th className="rve-r">Total</th>
                  <th className="rve-r">Pagado</th>
                  <th className="rve-r">Saldo</th>
                </>
              )}
              <th>Pago</th>
              <th className="rve-c">Fact.</th>
              <th className="rve-c">Tarj.</th>
              <th>Vendió</th>
            </tr>
          </thead>
          <tbody>
            {lista.map(fila)}
            <tr className="rve-tot">
              <td />
              <td colSpan={2}>Subtotal</td>
              <td className="rve-pax">
                {lista.reduce((s, v) => s + v.adultos, 0)}
                <span>·</span>
                {lista.reduce((s, v) => s + v.menores, 0)}
                <span>·</span>
                {lista.reduce((s, v) => s + v.sinCargo, 0)}
              </td>
              {montos && (
                <>
                  <td className="rve-r">{plata(lista.reduce((s, v) => s + v.total, 0))}</td>
                  <td className="rve-r">{plata(lista.reduce((s, v) => s + v.pagado, 0))}</td>
                  <td className="rve-r">{plata(lista.reduce((s, v) => s + v.saldo, 0))}</td>
                </>
              )}
              <td colSpan={4} />
            </tr>
          </tbody>
        </table>
      </section>
    );

  const contenido = (
    <div ref={nodo} className="rve" aria-hidden="true">
      <header className="rve-cab">
        <div className="rve-cab-izq">
          <SimboloCapax size={34} tono="claro" />
          <div>
            <div className="rve-cab-t">
              {NOMBRE_CLIENTE} · {RUBRO_CLIENTE} · Ventas del evento{montos ? "" : " (sin montos)"}
            </div>
            <div className="rve-cab-s">
              {evento.nombre} · {fechaLarga(evento.fecha)} · {NOMBRE_TURNO[evento.turno]}, inicio {evento.horaInicio}
            </div>
          </div>
        </div>
        <WordmarkCapax size={15} tono="claro" />
      </header>

      <dl className={`rve-res ${montos ? "" : "sin-montos"}`}>
        <div>
          <dt>Ventas</dt>
          <dd>{t.ventas}</dd>
          <small>{t.conPago} con pago</small>
        </div>
        <div>
          <dt>Comensales</dt>
          <dd>
            {t.comensales} {evento.cupo ? <em>de {evento.cupo}</em> : null}
          </dd>
          <small>
            {t.adultos} adultos · {t.menores} infantil · {t.sinCargo} s/c
          </small>
        </div>
        {montos && (
        <>
        <div>
          <dt>Total vendido</dt>
          <dd>{plata(t.vendido)}</dd>
          <small>
            Adulto {plata(evento.precioAdulto)} · Inf. {plata(evento.precioMenor)}
          </small>
        </div>
        <div>
          <dt>Recaudado</dt>
          <dd>{plata(t.cobrado)}</dd>
          <small>{porcentaje(t.cobrado, t.vendido)}% del total vendido</small>
        </div>
        <div className="rve-aviso">
          <dt>Por cobrar</dt>
          <dd>{plata(t.porCobrar)}</dd>
          <small>Saldos y ventas sin pagar</small>
        </div>
        </>
        )}
      </dl>

      {montos && medios.length > 0 && (
        <section className="rve-bloque">
          <h2>
            Recaudado por medio de pago <small>suma de cada pago registrado (señas y saldos), con el medio en que entró</small>
          </h2>
          <div className="rve-medios">
            {medios.map((m) => (
              <div key={m.metodo} className="rve-medio">
                <dt>{m.metodo}</dt>
                <dd>{plata(m.cobrado)}</dd>
                <div className="rve-barra">
                  <i style={{ width: `${(m.cobrado / Math.max(1, t.cobrado)) * 100}%` }} />
                </div>
                <small>
                  {porcentaje(m.cobrado, t.cobrado)}% de lo recaudado · {m.pagos === 1 ? "1 pago" : `${m.pagos} pagos`}
                </small>
              </div>
            ))}
            <div className="rve-medio rve-medio-tot">
              <dt>Total recaudado</dt>
              <dd>{plata(t.cobrado)}</dd>
              <small>
                {cantidadPagos === 1 ? "1 pago" : `${cantidadPagos} pagos`} en {t.conPago === 1 ? "1 venta" : `${t.conPago} ventas`}
              </small>
            </div>
          </div>
        </section>
      )}

      {t.ventas > 0 && (
        <section className="rve-bloque">
          <h2>
            Ventas por grupo <small>quién vendió: grupo y nombre del responsable{montos ? "" : " (sin montos)"}</small>
          </h2>
          {montos && (
          <div className="rve-reparto">
            {grupos
              .filter((g) => g.vendido > 0)
              .map((g) => (
                <i key={g.grupo} style={{ width: `${(g.vendido / Math.max(1, t.vendido)) * 100}%`, background: COLOR_GRUPO[g.grupo] }} />
              ))}
          </div>
          )}
          {montos && (
          <div className="rve-reparto-ley">
            {grupos.map((g) => (
              <span key={g.grupo}>
                {g.nombre} {porcentaje(g.vendido, t.vendido)}% · {plata(g.vendido)}
              </span>
            ))}
          </div>
          )}
          <div className="rve-grupos">
            {grupos.map((g) => (
              <div key={g.grupo} className="rve-grupo">
                <div className="rve-grupo-cab">
                  <span className="rve-gpunto" style={{ background: COLOR_GRUPO[g.grupo] }} />
                  <b>{g.nombre}</b>
                  {montos && (
                  <span className="rve-gpct">
                    {porcentaje(g.vendido, t.vendido)}% <small>de lo vendido</small>
                  </span>
                  )}
                </div>
                <dl className="rve-grupo-num">
                  <div>
                    <dt>Ventas</dt>
                    <dd>{g.ventas}</dd>
                  </div>
                  <div>
                    <dt>Comensales</dt>
                    <dd>{g.comensales}</dd>
                  </div>
                  {montos && (
                  <>
                  <div>
                    <dt>Vendido</dt>
                    <dd>{plata(g.vendido)}</dd>
                  </div>
                  <div>
                    <dt>Recaudado</dt>
                    <dd>{plata(g.cobrado)}</dd>
                  </div>
                  </>
                  )}
                </dl>
                {g.grupo !== "sin" &&
                  (g.personas.length === 0 ? (
                    <p className="rve-vacio">Sin ventas.</p>
                  ) : (
                    <table className="rve-tab rve-chica">
                      <thead>
                        <tr>
                          <th>Nombre</th>
                          <th className="rve-r">Ventas</th>
                          <th className="rve-r">Com.</th>
                          {montos && (
                            <>
                              <th className="rve-r">Vendido</th>
                              <th className="rve-r">% grupo</th>
                              <th className="rve-r">Recaudado</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {g.personas.map((p) => (
                          <tr key={p.id}>
                            <td>{p.nombre}</td>
                            <td className="rve-r">{p.ventas}</td>
                            <td className="rve-r">{p.comensales}</td>
                            {montos && (
                              <>
                                <td className="rve-r">{plata(p.vendido)}</td>
                                <td className="rve-r">
                                  <b>{porcentaje(p.vendido, g.vendido)}%</b>
                                </td>
                                <td className="rve-r">{plata(p.cobrado)}</td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ))}
              </div>
            ))}
          </div>
        </section>
      )}

      {tabla("Sin pagar", "no están en Reservas", "sin", sinPagar)}
      {tabla("Con seña", "falta cobrar el saldo", "sena", conSena)}

      {pendientes.length > 0 && (
        <section className="rve-bloque">
          <h2>
            Pendientes de entrega <small>con pago, a las que les falta la factura o la tarjeta</small>
          </h2>
          <ul className="rve-pend">
            {pendientes.map((v) => (
              <li key={v.id}>
                <b>{v.nombre}</b>
                <span>{[!v.facturaEnviada && "factura", !v.tarjetaEntregada && "tarjeta"].filter(Boolean).join(", ")}</span>
                <em>
                  {v.vendedor ?? "Sin asignar"}
                  {v.vendedorId !== null && grupoDe.get(v.vendedorId) ? ` · ${grupoDe.get(v.vendedorId)}` : ""}
                </em>
              </li>
            ))}
          </ul>
        </section>
      )}

      {huespedes.length > 0 && (
        <section className="rve-bloque">
          <h2 className="rve-g hu">
            Se entrega en el check-in{" "}
            <small>
              huéspedes: factura y tarjeta al ingresar · {huespedes.length === 1 ? "1 venta" : `${huespedes.length} ventas`}
            </small>
          </h2>
          <table className="rve-tab rve-chica">
            <thead>
              <tr>
                <th>Apellido y nombre</th>
                <th>Hab.</th>
                <th className="rve-c">Com.</th>
                <th>Pago</th>
                <th>Vendió</th>
              </tr>
            </thead>
            <tbody>
              {huespedes.map((v) => (
                <tr key={v.id}>
                  <td>
                    <b>{v.nombre}</b>
                  </td>
                  <td>{v.habitacion ?? "—"}</td>
                  <td className="rve-c">{v.adultos + v.menores + v.sinCargo}</td>
                  <td>
                    {!estaPagada(v) ? (
                      <span className="rve-est sin">Sin pagar</span>
                    ) : v.saldo > 0 ? (
                      <span className="rve-est sena">{montos ? `Seña · falta ${plata(v.saldo)}` : "Seña"}</span>
                    ) : (
                      <span className="rve-est ok">Pagado</span>
                    )}
                  </td>
                  <td>
                    {v.vendedor ?? "Sin asignar"}
                    {v.vendedorId !== null && grupoDe.get(v.vendedorId) ? ` · ${grupoDe.get(v.vendedorId)}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tabla("Pagadas", "sin saldo", "ok", pagadas)}

      {t.ventas === 0 && <p className="rve-vacio">Todavía no hay ventas cargadas.</p>}

      <div className="rve-firmas">
        <div>Controló caja</div>
        <div>Responsable del evento</div>
      </div>
      <footer className="rve-pie">
        <span>
          Impreso el {impreso}
          {quien ? ` · por ${quien}` : ""}
        </span>
        <span>{NOMBRE_CLIENTE} · Ventas del evento · capax</span>
      </footer>
    </div>
  );

  return contenido;
}
