import type { Reserva, Turno, TurnoData } from "@/lib/types";
import { partesFecha } from "@/lib/date";
import { cantidadTotal, nombreDieta, totalesDieta, type Dieta } from "@/lib/dieta";
import { compararCodigos, grillaCroquis, habitacionDe, type CeldaCroquis } from "@/lib/croquis";
import { punterasDelTurno, textoPunteras } from "@/lib/punteras";
import { IconoDieta } from "./IconoDieta";
import { totalesDesglose } from "@/lib/desglose";

// Croquis de ubicación para imprimir (opción B del mockup
// "Claude outputs/capax-croquis-mesas.html"): una hoja A4 apaisada por turno
// para la carpeta del servicio. A la izquierda, el plano chico (número y
// pax; las ocupadas en negro) y «Para cocina»; a la derecha, la lista por
// mesa con pax, nombre o habitación, dieta y comentarios. Como
// ReporteImpresion, vive oculto en pantalla y solo aparece al imprimir
// (page.tsx le pone la hoja apaisada). Estilos: «.cq-*» en globals.css.

const NOMBRE_TURNO: Record<Turno, string> = { almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };

interface Props {
  fecha: string;
  salonNombre: string | null;
  turno: Turno;
  data: TurnoData;
}

// Celda del plano chico: una mesa, o varias juntas de la misma reserva si
// quedan una al lado de la otra (se dibujan como una sola, «12+13»).
interface Bloque {
  clave: string;
  codigo: string;
  col: number;
  fila: number;
  ancho: number;
  alto: number;
  reserva: Reserva | null;
  walkIn: boolean;
  // Mesa de una reserva con varias que no quedaron juntas: «con 12».
  con: string | null;
}

function armarBloques(celdas: CeldaCroquis[], reservaDe: Map<number, Reserva>, walkIns: Set<number>): Bloque[] {
  const bloques: Bloque[] = [];
  const hechas = new Set<number>();
  for (const c of celdas) {
    if (hechas.has(c.mesa.id)) continue;
    const r = reservaDe.get(c.mesa.id) ?? null;
    const delGrupo = r && r.mesaIds.length > 1 ? celdas.filter((x) => r.mesaIds.includes(x.mesa.id)) : [];
    if (r && delGrupo.length > 1) {
      const misma = (k: "fila" | "col") => delGrupo.every((x) => x[k] === delGrupo[0][k]);
      const seguidas = (k: "fila" | "col") => {
        const v = delGrupo.map((x) => x[k]).sort((a, b) => a - b);
        return v.every((n, i) => i === 0 || n === v[i - 1] + 1);
      };
      const enFila = misma("fila") && seguidas("col");
      const enColumna = misma("col") && seguidas("fila");
      const ordenadas = [...delGrupo].sort((a, b) => a.fila - b.fila || a.col - b.col);
      if (enFila || enColumna) {
        ordenadas.forEach((x) => hechas.add(x.mesa.id));
        bloques.push({
          clave: `g${r.id}`,
          codigo: ordenadas
            .map((x) => x.mesa.codigo)
            .sort(compararCodigos)
            .join("+"),
          col: Math.min(...ordenadas.map((x) => x.col)),
          fila: Math.min(...ordenadas.map((x) => x.fila)),
          ancho: enFila ? ordenadas.length : 1,
          alto: enColumna ? ordenadas.length : 1,
          reserva: r,
          walkIn: false,
          con: null,
        });
        continue;
      }
      const primera = ordenadas[0].mesa;
      hechas.add(c.mesa.id);
      bloques.push({
        clave: `m${c.mesa.id}`,
        codigo: c.mesa.codigo,
        col: c.col,
        fila: c.fila,
        ancho: 1,
        alto: 1,
        reserva: r,
        walkIn: false,
        con: primera.id === c.mesa.id ? null : primera.codigo,
      });
      continue;
    }
    hechas.add(c.mesa.id);
    bloques.push({ clave: `m${c.mesa.id}`, codigo: c.mesa.codigo, col: c.col, fila: c.fila, ancho: 1, alto: 1, reserva: r, walkIn: walkIns.has(c.mesa.id), con: null });
  }
  return bloques;
}

// «Martes 8 de diciembre»
function fechaTitulo(fecha: string) {
  const p = partesFecha(fecha);
  return `${p.diaSemana} ${p.dia} de ${p.mes.toLowerCase()}`;
}

function DietaCroquis({ dieta, otra }: { dieta: Dieta[]; otra: string | null }) {
  return (
    <div className="cq-dietas">
      {dieta.map((d) => (
        <span key={d.tipo} className={`cq-di dt-${d.tipo}`}>
          <IconoDieta tipo={d.tipo} size={13} />
          {nombreDieta(d.tipo, otra)}
          {d.cantidad === 0 ? " ?" : d.cantidad > 1 ? ` ${d.cantidad}` : ""}
        </span>
      ))}
    </div>
  );
}

export default function ReporteCroquis({ fecha, salonNombre, turno, data }: Props) {
  const mesas = data.mesas.filter((m) => m.capacidad > 0 && !m.reducida);
  const reservas = data.reservas.filter((r) => r.pax !== null && !r.retirada);
  const reservaDe = new Map<number, Reserva>();
  for (const r of reservas) for (const id of r.mesaIds) reservaDe.set(id, r);
  const walkIns = new Set(data.mesasWalkIn);
  // Punteras que hay que poner (lib/punteras.ts): para que el salón las arme.
  const punteras = punterasDelTurno(reservas, mesas);
  const punterasDe = (ids: number[]) => ids.reduce((t, id) => t + (punteras.get(id) ?? 0), 0);
  const grilla = grillaCroquis(mesas);
  const bloques = armarBloques(grilla.celdas, reservaDe, walkIns);
  const libres = mesas
    .filter((m) => !reservaDe.has(m.id) && !walkIns.has(m.id))
    .map((m) => m.codigo)
    .sort(compararCodigos);
  const orden = [...reservas].sort((a, b) => {
    const ca = [...a.mesaCodigos].sort(compararCodigos)[0];
    const cb = [...b.mesaCodigos].sort(compararCodigos)[0];
    if (!ca || !cb) return ca ? -1 : cb ? 1 : (a.hora ?? "").localeCompare(b.hora ?? "");
    return compararCodigos(ca, cb);
  });
  const pax = reservas.reduce((s, r) => s + (r.pax ?? 0), 0);
  // Infantiles y sillas altas para preparar (lib/desglose.ts).
  const chicos = totalesDesglose(reservas);
  const cocina = totalesDieta(reservas);
  // Celdas más chicas si el salón tiene muchas columnas o filas.
  const anchoPlano = Math.min(470, Math.max(300, grilla.columnas * 56));
  const altoCelda = Math.max(34, Math.min(50, Math.floor(430 / Math.max(1, grilla.filas))));

  return (
    <div className="cq hidden print:block">
      <header className="cq-cab">
        <h1>
          Croquis de mesas{salonNombre ? ` · ${salonNombre}` : ""}{" "}
          <span>
            · {fechaTitulo(fecha)} · {NOMBRE_TURNO[turno]}
          </span>
        </h1>
        <div className="cq-tot">
          <span>
            <b>{reservas.length}</b>reservas
          </span>
          <span>
            <b>{pax}</b>pax
          </span>
          {chicos.infantiles > 0 && (
            <span>
              <b>{chicos.infantiles}</b>
              {chicos.infantiles === 1 ? "infantil" : "infantiles"}
            </span>
          )}
          {chicos.bebes > 0 && (
            <span className="cq-silla">
              <b>{chicos.bebes}</b>
              {chicos.bebes === 1 ? "silla alta" : "sillas altas"}
            </span>
          )}
          <span>
            <b>{libres.length}</b>libres
          </span>
        </div>
      </header>

      <div className="cq-izq" style={{ width: anchoPlano }}>
        {grilla.celdas.length > 0 && (
          <>
            <div className="cq-plano" style={{ gridTemplateColumns: `repeat(${grilla.columnas}, minmax(0, 1fr))`, gridAutoRows: altoCelda }}>
              {bloques.map((b) => (
                <div
                  key={b.clave}
                  className={`cq-m ${b.reserva ? "ocupada" : b.walkIn ? "walkin" : "libre"}`}
                  style={{ gridColumn: `${b.col + 1} / span ${b.ancho}`, gridRow: `${b.fila + 1} / span ${b.alto}` }}
                >
                  <b>{b.codigo}</b>
                  {b.reserva && (
                    <small>
                      {b.con ? `con ${b.con}` : `${b.reserva.pax} pax`}
                      {!b.con && punterasDe(b.reserva.mesaIds) > 0 && ` · +${punterasDe(b.reserva.mesaIds)}`}
                    </small>
                  )}
                  {b.walkIn && <small>walk-in</small>}
                  {b.reserva && !b.con && (b.reserva.dieta?.length ?? 0) > 0 && <i aria-hidden="true" />}
                </div>
              ))}
            </div>
            <div className="cq-ley">
              <span>
                <em />
                Con reserva
              </span>
              <span>
                <em className="l" />
                Libre
              </span>
              <span>
                <em className="d" />
                Tiene dieta
              </span>
            </div>
          </>
        )}
        {cocina.length > 0 && (
          <div className="cq-cocina">
            <h2>Para cocina</h2>
            {cocina.map((t) => (
              <div key={t.tipo} className={`dt-${t.tipo}`}>
                <span className="cq-di">
                  <IconoDieta tipo={t.tipo} size={13} />
                  {nombreDieta(t.tipo)}
                </span>
                <b>{cantidadTotal(t)}</b>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="cq-der">
        <table className="cq-lista">
          <thead>
            <tr>
              <th>Mesa</th>
              <th className="cq-c">Pax</th>
              <th>Nombre / Hab</th>
              <th>Dieta</th>
              <th>Comentarios</th>
            </tr>
          </thead>
          <tbody>
            {orden.length === 0 ? (
              <tr>
                <td colSpan={5} className="cq-vacio">
                  Sin reservas cargadas en este turno.
                </td>
              </tr>
            ) : (
              orden.map((r) => {
                const hab = habitacionDe(r.habTel);
                return (
                  <tr key={r.id}>
                    <td className="cq-cm">
                      <span className={`cq-num ${r.mesaCodigos.length === 0 ? "sin" : ""}`}>
                        {r.mesaCodigos.length > 0 ? [...r.mesaCodigos].sort(compararCodigos).join(" + ") : "sin mesa"}
                      </span>
                      {punterasDe(r.mesaIds) > 0 && <span className="cq-punta">+ {textoPunteras(punterasDe(r.mesaIds))}</span>}
                    </td>
                    <td className="cq-c cq-pax">
                      {r.pax}
                      {((r.infantiles ?? 0) > 0 || (r.bebes ?? 0) > 0) && (
                        <span className="cq-desg">
                          {(r.infantiles ?? 0) > 0 && <span>{r.infantiles} inf</span>}
                          {(r.bebes ?? 0) > 0 && <span className="cq-silla">{r.bebes} silla{r.bebes === 1 ? "" : "s"} alta{r.bebes === 1 ? "" : "s"}</span>}
                        </span>
                      )}
                    </td>
                    <td className="cq-nom">
                      {hab && <span className="cq-hab">HAB {hab}</span>}
                      {r.nombre}
                    </td>
                    <td className="cq-cd">{r.dieta && r.dieta.length > 0 && <DietaCroquis dieta={r.dieta} otra={r.dietaOtra ?? null} />}</td>
                    <td className="cq-com">{r.comentarios}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {libres.length > 0 && (
          <p className="cq-libres">
            Libres: <b>{libres.join(" · ")}</b>
          </p>
        )}
      </div>
    </div>
  );
}
