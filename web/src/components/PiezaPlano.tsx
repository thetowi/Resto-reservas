import type { ReactNode } from "react";
import type { ElementoPlano } from "@/lib/types";
import { infoTipo, tipoDe, type PiezaPaleta, type TipoPieza } from "@/lib/piezasPlano";

// Dibujo de una pieza del plano (pared, ventana, ingreso, piso, barra,
// pileta…), estilo Corporativo: ver lib/piezasPlano.ts y los tokens --pl-*
// de globals.css. Ocupa exactamente la caja de la pieza (ancho × alto en
// unidades del lienzo); puertas e ingresos dibujan la hoja y la flecha por
// fuera de la caja (overflow visible). No maneja eventos: el arrastre y la
// selección los hace ElementoCaja (PlanoSalon.tsx).

interface Props {
  elemento: Pick<ElementoPlano, "tipo" | "etiqueta" | "variante" | "rotacion">;
  ancho: number;
  alto: number;
}

function Nombre({ texto, vertical = false, className = "" }: { texto: string; vertical?: boolean; className?: string }) {
  if (!texto) return null;
  return (
    <span className={`pz-nombre ${vertical ? "pz-vertical" : ""} ${className}`}>
      <span>{texto}</span>
    </span>
  );
}

function Svg({ ancho, alto, children }: { ancho: number; alto: number; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 overflow-visible"
      width={ancho}
      height={alto}
      viewBox={`0 0 ${ancho} ${alto}`}
    >
      {children}
    </svg>
  );
}

// Hojas de una puerta (o ingreso) con su arco de apertura. `rot` dice para
// qué lado abre: 0 abajo, 90 izquierda, 180 arriba, 270 derecha.
function Hojas({ ancho, alto, rot, doble }: { ancho: number; alto: number; rot: number; doble: boolean }) {
  const horizontal = rot === 0 || rot === 180;
  const largo = horizontal ? ancho : alto;
  const g = grosorHueco(ancho, alto, rot);
  const hoja = doble ? largo / 2 : largo;
  const sentido = rot === 0 || rot === 270 ? 1 : -1;
  const partes: string[] = [];
  const arcos: string[] = [];
  const bisagras = doble ? [0, largo] : [0];
  for (const b of bisagras) {
    const haciaAdentro = b === 0 ? 1 : -1;
    if (horizontal) {
      const y = rot === 0 ? g / 2 : alto - g / 2;
      const yFin = y + sentido * hoja;
      partes.push(`M${b} ${y} L${b} ${yFin}`);
      const barrido = (sentido > 0) === (haciaAdentro > 0) ? 0 : 1;
      arcos.push(`M${b} ${yFin} A${hoja} ${hoja} 0 0 ${barrido} ${b + haciaAdentro * hoja} ${y}`);
    } else {
      const x = rot === 270 ? g / 2 : ancho - g / 2;
      const xFin = x + sentido * hoja;
      partes.push(`M${x} ${b} L${xFin} ${b}`);
      const barrido = (sentido > 0) === (haciaAdentro > 0) ? 1 : 0;
      arcos.push(`M${xFin} ${b} A${hoja} ${hoja} 0 0 ${barrido} ${x} ${b + haciaAdentro * hoja}`);
    }
  }
  return (
    <>
      <path className="pz-hoja" d={partes.join(" ")} />
      <path className="pz-arco" d={arcos.join(" ")} />
    </>
  );
}

// Grosor del hueco de una puerta: el de una pared (hasta 10), pegado al
// lado de afuera (el contrario a donde abre). Un cartel viejo de «Entrada»
// más grande se ve igual que una puerta en la pared.
function grosorHueco(ancho: number, alto: number, rot: number) {
  return Math.min(rot === 0 || rot === 180 ? alto : ancho, 10);
}

function Hueco({ ancho, alto, rot }: { ancho: number; alto: number; rot: number }) {
  const g = grosorHueco(ancho, alto, rot);
  const horizontal = rot === 0 || rot === 180;
  return (
    <rect
      className="pz-hueco-rect"
      x={rot === 90 ? ancho - g : 0}
      y={rot === 180 ? alto - g : 0}
      width={horizontal ? ancho : g}
      height={horizontal ? g : alto}
    />
  );
}

// Flecha de ingreso por fuera de la caja, apuntando hacia adentro.
function FlechaIngreso({ ancho, alto, rot, texto }: { ancho: number; alto: number; rot: number; texto: string }) {
  const L = 22;
  let x1 = ancho / 2;
  let y1 = -L - 6;
  let x2 = ancho / 2;
  let y2 = -6;
  let tx = ancho / 2 + 10;
  let ty = -L + 2;
  let ancla: "start" | "end" | "middle" = "start";
  if (rot === 180) {
    y1 = alto + L + 6;
    y2 = alto + 6;
    ty = alto + L - 2;
  } else if (rot === 90) {
    x1 = ancho + L + 6;
    x2 = ancho + 6;
    y1 = y2 = alto / 2;
    tx = ancho + 8;
    ty = alto / 2 - 12;
  } else if (rot === 270) {
    x1 = -L - 6;
    x2 = -6;
    y1 = y2 = alto / 2;
    tx = -8;
    ty = alto / 2 - 12;
    ancla = "end";
  }
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const p = (a: number) => `${x2 - 6 * Math.cos(ang + a)} ${y2 - 6 * Math.sin(ang + a)}`;
  return (
    <>
      <line className="pz-flecha" x1={x1} y1={y1} x2={x2} y2={y2} />
      <path className="pz-flecha" d={`M${p(0.6)} L${x2} ${y2} L${p(-0.6)}`} />
      {texto && (
        <text className="pz-nombre-svg pz-fuerte" x={tx} y={ty} textAnchor={ancla}>
          {texto}
        </text>
      )}
    </>
  );
}

function Chevrones({ ancho, alto, rot }: { ancho: number; alto: number; rot: number }) {
  const horizontal = ancho >= alto;
  const largo = horizontal ? ancho : alto;
  const n = Math.max(1, Math.floor(largo / 110));
  const giro = rot === 0 ? 90 : rot === 90 ? 180 : rot === 180 ? 270 : 0;
  return (
    <>
      <line
        className="pz-pasillo-linea"
        x1={horizontal ? 4 : ancho / 2}
        y1={horizontal ? alto / 2 : 4}
        x2={horizontal ? ancho - 4 : ancho / 2}
        y2={horizontal ? alto / 2 : alto - 4}
      />
      {Array.from({ length: n }, (_, i) => {
        const t = (largo * (i + 0.5)) / n;
        const x = horizontal ? t : ancho / 2;
        const y = horizontal ? alto / 2 : t;
        return <path key={i} className="pz-chevron" transform={`translate(${x} ${y}) rotate(${giro})`} d="M-4 -3.5 L3 0 L-4 3.5Z" />;
      })}
    </>
  );
}

export default function PiezaPlano({ elemento, ancho, alto }: Props) {
  const tipo = tipoDe(elemento);
  const rot = elemento.rotacion ?? 0;
  const etiqueta = infoTipo(tipo).conNombre ? elemento.etiqueta : "";
  const horizontal = ancho >= alto;
  const vertical = alto > ancho * 1.6 && ancho < 90;
  const radio = Math.min(ancho, alto);

  switch (tipo) {
    case "piso":
      return <div className={`pz-tex pz-${elemento.variante || "madera"} absolute inset-0`} />;
    case "jardin":
      return (
        <div className="pz-tex pz-cesped pz-borde-cesped absolute inset-0 rounded-lg">
          <Nombre texto={etiqueta} />
        </div>
      );
    case "hall":
      return (
        <div className="pz-tex pz-porcelanato absolute inset-0">
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    case "cocina":
      return (
        <div className="pz-tex pz-ceramico pz-recinto absolute inset-0">
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    case "banos":
      return (
        <div className="pz-tex pz-porcelanato pz-recinto absolute inset-0">
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    case "pileta":
      return (
        <div className="pz-pileta absolute inset-0" style={{ borderRadius: radio * 0.22 }}>
          <div className="pz-tex pz-agua absolute inset-0" style={{ borderRadius: radio * 0.18 }} />
          <Svg ancho={ancho} alto={alto}>
            <g className="pz-escalera" transform={`translate(${ancho - 44} 16)`}>
              <line x1="0" y1="0" x2="0" y2="26" />
              <line x1="26" y1="0" x2="26" y2="26" />
              <line x1="0" y1="7" x2="26" y2="7" />
              <line x1="0" y1="14" x2="26" y2="14" />
              <line x1="0" y1="21" x2="26" y2="21" />
            </g>
          </Svg>
          <Nombre texto={etiqueta} className="pz-agua-nombre" />
        </div>
      );
    case "pasillo":
      return (
        <div className="pz-pasillo absolute inset-0">
          <Svg ancho={ancho} alto={alto}>
            <Chevrones ancho={ancho} alto={alto} rot={rot} />
          </Svg>
        </div>
      );
    case "ruta": {
      const vert = alto > ancho;
      return (
        <>
          <Svg ancho={ancho} alto={alto}>
            <line
              className="pz-ruta"
              x1={vert ? ancho / 2 : 2}
              y1={vert ? 2 : alto / 2}
              x2={vert ? ancho / 2 : ancho - 2}
              y2={vert ? alto - 2 : alto / 2}
            />
          </Svg>
          {etiqueta && (
            <span className={`pz-ruta-nombre ${vert ? "pz-ruta-vertical" : ""}`}>
              <span>{etiqueta}</span>
            </span>
          )}
        </>
      );
    }
    case "banqueta": {
      const r = radio / 2;
      return (
        <Svg ancho={ancho} alto={alto}>
          <circle className={elemento.variante === "agua" ? "pz-banqueta-agua" : "pz-banqueta"} cx={ancho / 2} cy={alto / 2} r={r - 0.5} />
        </Svg>
      );
    }
    case "cartel":
      return (
        <div className="pz-cartel absolute inset-0 rounded-lg">
          <Nombre texto={etiqueta} />
        </div>
      );
    case "mueble":
      return (
        <div className="pz-mueble absolute inset-0 rounded">
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    case "barra":
      return (
        <div className="pz-mueble absolute inset-0 rounded-lg">
          <div className="pz-marmol absolute inset-[5px] rounded" />
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    case "isla":
      return (
        <div className="pz-mueble absolute inset-0 rounded-lg">
          <div className="pz-mueble-linea absolute inset-[8px] rounded" />
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    case "aparador": {
      const largo = horizontal ? ancho : alto;
      const n = Math.max(2, Math.round(largo / 45));
      return (
        <div className="pz-mueble absolute inset-0 rounded">
          <Svg ancho={ancho} alto={alto}>
            {Array.from({ length: n - 1 }, (_, i) => {
              const t = (largo * (i + 1)) / n;
              return horizontal ? (
                <line key={i} className="pz-linea" x1={t} y1={4} x2={t} y2={alto - 4} />
              ) : (
                <line key={i} className="pz-linea" x1={4} y1={t} x2={ancho - 4} y2={t} />
              );
            })}
            {horizontal ? (
              <line className="pz-linea" x1={4} y1={alto - 6} x2={ancho - 4} y2={alto - 6} />
            ) : (
              <line className="pz-linea" x1={ancho - 6} y1={4} x2={ancho - 6} y2={alto - 4} />
            )}
          </Svg>
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    }
    case "cava": {
      const largo = horizontal ? ancho : alto;
      const n = Math.max(3, Math.floor((largo - 16) / 13));
      return (
        <div className="pz-tex pz-piedra pz-cava absolute inset-0">
          <Svg ancho={ancho} alto={alto}>
            {horizontal ? (
              <rect className="pz-estante" x={8} y={alto - 18} width={ancho - 16} height={12} />
            ) : (
              <rect className="pz-estante" x={ancho - 18} y={8} width={12} height={alto - 16} />
            )}
            {Array.from({ length: n }, (_, i) => {
              const t = 14 + i * 13;
              return horizontal ? (
                <circle key={i} className="pz-botella" cx={t} cy={alto - 12} r={3.4} />
              ) : (
                <circle key={i} className="pz-botella" cx={ancho - 12} cy={t} r={3.4} />
              );
            })}
          </Svg>
          <Nombre texto={etiqueta} vertical={vertical} />
        </div>
      );
    }
    case "planta":
    case "arbol": {
      const r = radio / 2;
      return (
        <Svg ancho={ancho} alto={alto}>
          {/* Copa vista desde arriba: sombra corrida, copa y una luz arriba a la izquierda. */}
          <g className={tipo === "arbol" ? "pz-arbol" : "pz-planta"}>
            <circle className="pz-copa-sombra" cx={ancho / 2} cy={alto / 2 + r * 0.12} r={r - 1} />
            <circle className="pz-copa" cx={ancho / 2} cy={alto / 2} r={r - 1} />
            <circle className="pz-copa-luz" cx={ancho / 2 - r * 0.25} cy={alto / 2 - r * 0.25} r={r * 0.6} />
            <circle className="pz-tronco" cx={ancho / 2} cy={alto / 2} r={Math.max(1.6, r * 0.08)} />
          </g>
        </Svg>
      );
    }
    case "sombrilla": {
      const r = radio / 2 - 1;
      return (
        <Svg ancho={ancho} alto={alto}>
          <g className="pz-sombrilla">
            <circle cx={ancho / 2} cy={alto / 2} r={r} />
            {Array.from({ length: 8 }, (_, k) => {
              const a = (k * Math.PI) / 4;
              return <line key={k} x1={ancho / 2} y1={alto / 2} x2={ancho / 2 + r * Math.cos(a)} y2={alto / 2 + r * Math.sin(a)} />;
            })}
          </g>
        </Svg>
      );
    }
    case "reposera":
      return (
        <Svg ancho={ancho} alto={alto}>
          <g className="pz-reposera">
            <rect x={0.5} y={0.5} width={ancho - 1} height={alto - 1} rx={2} />
            {horizontal ? (
              <line x1={ancho * 0.3} y1={1} x2={ancho * 0.3} y2={alto - 1} />
            ) : (
              <line x1={1} y1={alto * 0.3} x2={ancho - 1} y2={alto * 0.3} />
            )}
          </g>
        </Svg>
      );
    case "escalon": {
      const n = 4;
      const porLargo = rot === 0 || rot === 180;
      return (
        <div className="pz-mueble absolute inset-0">
          <Svg ancho={ancho} alto={alto}>
            {Array.from({ length: n - 1 }, (_, i) => {
              const t = ((porLargo ? alto : ancho) * (i + 1)) / n;
              return porLargo ? (
                <line key={i} className="pz-linea" x1={0} y1={t} x2={ancho} y2={t} />
              ) : (
                <line key={i} className="pz-linea" x1={t} y1={0} x2={t} y2={alto} />
              );
            })}
          </Svg>
        </div>
      );
    }
    case "cerco":
      return (
        <Svg ancho={ancho} alto={alto}>
          {horizontal ? (
            <line className="pz-cerco" x1={0} y1={alto / 2} x2={ancho} y2={alto / 2} />
          ) : (
            <line className="pz-cerco" x1={ancho / 2} y1={0} x2={ancho / 2} y2={alto} />
          )}
        </Svg>
      );
    case "pared":
      return <div className="pz-pared absolute inset-0" />;
    case "columna":
      return <div className={`absolute inset-0 rounded-[2px] ${elemento.variante === "madera" ? "pz-columna-madera" : "pz-columna"}`} />;
    case "ventana": {
      // Banda de vidrio del grosor de una pared (hasta 10), centrada en la
      // caja: un cartel viejo de «Ventana» más alto se ve igual de fino.
      const largo = horizontal ? ancho : alto;
      const g = Math.min(horizontal ? alto : ancho, 10);
      const n = Math.max(1, Math.round(largo / 48));
      const x0 = horizontal ? 0 : (ancho - g) / 2;
      const y0 = horizontal ? (alto - g) / 2 : 0;
      return (
        <Svg ancho={ancho} alto={alto}>
          <rect className="pz-vidrio" x={x0} y={y0} width={horizontal ? ancho : g} height={horizontal ? g : alto} />
          {horizontal ? (
            <line className="pz-vidrio-linea" x1={0} y1={alto / 2} x2={ancho} y2={alto / 2} />
          ) : (
            <line className="pz-vidrio-linea" x1={ancho / 2} y1={0} x2={ancho / 2} y2={alto} />
          )}
          {Array.from({ length: n - 1 }, (_, i) => {
            const t = (largo * (i + 1)) / n;
            return horizontal ? (
              <line key={i} className="pz-vidrio-linea" x1={t} y1={y0} x2={t} y2={y0 + g} />
            ) : (
              <line key={i} className="pz-vidrio-linea" x1={x0} y1={t} x2={x0 + g} y2={t} />
            );
          })}
        </Svg>
      );
    }
    case "puerta":
    case "ingreso":
      return (
        <>
          <Svg ancho={ancho} alto={alto}>
            <Hueco ancho={ancho} alto={alto} rot={rot} />
            <Hojas ancho={ancho} alto={alto} rot={rot} doble={tipo === "ingreso" || elemento.variante === "doble"} />
            {tipo === "ingreso" && <FlechaIngreso ancho={ancho} alto={alto} rot={rot} texto={etiqueta} />}
          </Svg>
        </>
      );
  }
}

// Iconos de la paleta «Agregar al plano» (40 × 24).
const ICONOS: Partial<Record<TipoPieza, ReactNode>> = {
  pared: <rect x="4" y="10" width="32" height="5" fill="currentColor" />,
  ventana: (
    <g fill="none" stroke="currentColor">
      <rect x="4" y="9" width="32" height="6" />
      <line x1="4" y1="12" x2="36" y2="12" />
      <line x1="15" y1="9" x2="15" y2="15" />
      <line x1="25" y1="9" x2="25" y2="15" />
    </g>
  ),
  puerta: (
    <g fill="none" stroke="currentColor">
      <line x1="8" y1="20" x2="8" y2="4" strokeWidth="1.6" />
      <path d="M8 4 A16 16 0 0 1 24 20" strokeDasharray="2 2" />
      <line x1="4" y1="20" x2="36" y2="20" />
    </g>
  ),
  ingreso: (
    <g fill="none" stroke="currentColor">
      <path d="M20 2 V14 M15 9 L20 15 L25 9" strokeWidth="1.6" />
      <line x1="4" y1="20" x2="14" y2="20" strokeWidth="3" />
      <line x1="26" y1="20" x2="36" y2="20" strokeWidth="3" />
    </g>
  ),
  columna: <rect x="13" y="5" width="14" height="14" fill="currentColor" />,
  escalon: <path d="M6 18 H16 V12 H26 V6 H34" fill="none" stroke="currentColor" strokeWidth="1.4" />,
  barra: <path d="M5 6 H35 V12 H14 V20 H5Z" fill="none" stroke="currentColor" strokeWidth="1.3" />,
  isla: <rect x="10" y="4" width="20" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.3" />,
  aparador: (
    <g fill="none" stroke="currentColor">
      <rect x="4" y="8" width="32" height="9" strokeWidth="1.3" />
      <path d="M12 8V17M20 8V17M28 8V17" strokeWidth=".7" />
    </g>
  ),
  cava: (
    <g fill="none" stroke="currentColor">
      <rect x="8" y="3" width="24" height="18" strokeWidth="1.6" />
      <circle cx="14" cy="8" r="2" />
      <circle cx="20" cy="8" r="2" />
      <circle cx="26" cy="8" r="2" />
    </g>
  ),
  mueble: <rect x="8" y="6" width="24" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" />,
  planta: (
    <g fill="none" stroke="currentColor">
      <circle cx="20" cy="12" r="7" strokeWidth="1.3" />
      <path d="M20 5 V19 M13 12 H27" strokeWidth=".6" />
    </g>
  ),
  cocina: (
    <g fill="none" stroke="currentColor">
      <rect x="4" y="4" width="32" height="16" rx="2" />
      <circle cx="14" cy="12" r="3" />
      <circle cx="26" cy="12" r="3" />
    </g>
  ),
  banos: (
    <g stroke="currentColor" fill="currentColor">
      <rect x="4" y="4" width="32" height="16" rx="2" fill="none" />
      <circle cx="15" cy="9" r="1.8" />
      <circle cx="25" cy="9" r="1.8" />
      <path d="M15 12 V17 M25 12 L22 17 H28Z" />
    </g>
  ),
  hall: (
    <g fill="none" stroke="currentColor">
      <rect x="4" y="4" width="32" height="16" rx="2" />
      <path d="M15 4V20M26 4V20M4 12H36" strokeWidth=".6" />
    </g>
  ),
  pasillo: (
    <g fill="none" stroke="currentColor">
      <path d="M4 12 H36" strokeDasharray="4 3" />
      <path d="M28 8 L34 12 L28 16" />
    </g>
  ),
  cartel: <rect x="6" y="5" width="28" height="14" rx="3" fill="none" stroke="currentColor" strokeDasharray="3 2" />,
  pileta: <path d="M8 6 C16 3 30 4 33 8 C36 12 34 18 28 19 C20 20 14 21 9 18 C5 15 5 9 8 6Z" fill="#cfe7f1" stroke="#7fb2c8" />,
  jardin: (
    <g>
      <rect x="4" y="4" width="32" height="16" rx="3" fill="#e2ebd6" stroke="#b7c99f" />
      <path d="M10 14 l1 -3 l1 3 M20 10 l1 -3 l1 3 M28 15 l1 -3 l1 3" stroke="#93ad74" fill="none" />
    </g>
  ),
  arbol: (
    <g>
      <circle cx="20" cy="12" r="9" fill="#c9dab5" stroke="#93ad74" />
      <circle cx="20" cy="12" r="1.8" fill="#93ad74" />
    </g>
  ),
  reposera: (
    <g fill="none" stroke="currentColor">
      <rect x="15" y="2" width="10" height="20" rx="2" />
      <line x1="15" y1="8" x2="25" y2="8" />
    </g>
  ),
  sombrilla: (
    <g fill="none" stroke="currentColor">
      <circle cx="20" cy="12" r="9" />
      <path d="M20 3V21M11 12H29M14 6L26 18M26 6L14 18" strokeWidth=".6" />
    </g>
  ),
  cerco: <line x1="4" y1="12" x2="36" y2="12" stroke="#5d8fb0" strokeWidth="2" strokeDasharray="7 2" />,
  banqueta: <circle cx="20" cy="12" r="5" fill="none" stroke="currentColor" strokeWidth="1.3" />,
  ruta: <path d="M4 12 H36" stroke="#a87a4c" strokeWidth="1.8" strokeDasharray="1.5 3.5" strokeLinecap="round" />,
};

const COLOR_PISO: Record<string, [string, string]> = {
  madera: ["#efe6da", "#d9c9b3"],
  porcelanato: ["#f6f5f2", "#d8d5cd"],
  ceramico: ["#edf1f2", "#cfd8db"],
  piedra: ["#e6e1da", "#cdc5ba"],
  deck: ["#e6dccb", "#c9b899"],
  cesped: ["#e2ebd6", "#b7c99f"],
  alfombra: ["#e9e1ea", "#cbbccd"],
};

export function IconoPieza({ pieza }: { pieza: PiezaPaleta }) {
  if (pieza.tipo === "piso") {
    const [relleno, linea] = COLOR_PISO[pieza.variante ?? "madera"] ?? COLOR_PISO.madera;
    return (
      <svg viewBox="0 0 40 24" width={40} height={24} aria-hidden="true">
        <rect x="4" y="4" width="32" height="16" rx="2" fill={relleno} stroke={linea} />
        <path d="M4 9.5H36M4 15H36" stroke={linea} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 40 24" width={40} height={24} aria-hidden="true">
      {ICONOS[pieza.tipo]}
    </svg>
  );
}
