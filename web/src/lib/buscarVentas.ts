import type { VentaEvento } from "./types";

// Buscador de la pestaña Ventas (mockup «Claude outputs/capax-buscar-ventas.
// html», opción A «Lupita que se abre»). Busca por nombre, teléfono,
// habitación y comentarios, sin importar tildes ni mayúsculas:
// - «gomez» encuentra a «Gómez, Laura» (y un comentario «…familia Gómez»);
// - un número suelto encuentra la habitación exacta («210») o, con 4 cifras
//   o más, un pedazo del teléfono sin espacios ni guiones («45328890»);
// - «hab 210» busca solo habitaciones (las que empiezan con 210).

type Buscable = Pick<VentaEvento, "nombre" | "telefono" | "habitacion" | "comentarios">;

export interface Trozo {
  texto: string;
  marca: boolean;
}

const soloDigitos = (t: string) => t.replace(/\D/g, "");
const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const esNumero = (q: string) => /^[\d\s.-]+$/.test(q);
const RE_HAB = /^hab(?:itaci[oó]n)?\.?\s*/i;
const pideHab = (q: string) => RE_HAB.test(q) && /\d/.test(q);

export function coincideVenta(v: Buscable, consulta: string): boolean {
  const q = consulta.trim();
  if (!q) return true;
  if (pideHab(q)) {
    const n = soloDigitos(q);
    return !!v.habitacion && v.habitacion.startsWith(n);
  }
  if (esNumero(q)) {
    const n = soloDigitos(q);
    if (!n) return false;
    if (v.habitacion === n) return true;
    return n.length >= 4 && !!v.telefono && soloDigitos(v.telefono).includes(n);
  }
  const s = sinTildes(q);
  return sinTildes(v.nombre).includes(s) || (!!v.comentarios && sinTildes(v.comentarios).includes(s));
}

const sinMarca = (texto: string): Trozo[] => [{ texto, marca: false }];
function partir(texto: string, desde: number, hasta: number): Trozo[] {
  return [
    { texto: texto.slice(0, desde), marca: false },
    { texto: texto.slice(desde, hasta), marca: true },
    { texto: texto.slice(hasta), marca: false },
  ].filter((t) => t.texto.length > 0);
}

// Nombre y comentarios: lo buscado, sin importar tildes.
export function resaltarTexto(texto: string, consulta: string): Trozo[] {
  const q = consulta.trim();
  if (!q || esNumero(q) || pideHab(q)) return sinMarca(texto);
  const buscado = sinTildes(q);
  // Cada letra normalizada recuerda de qué posición del texto vino.
  let normal = "";
  const origen: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const n = sinTildes(texto[i]);
    for (let k = 0; k < n.length; k++) origen.push(i);
    normal += n;
  }
  const pos = normal.indexOf(buscado);
  if (pos < 0) return sinMarca(texto);
  return partir(texto, origen[pos], origen[pos + buscado.length - 1] + 1);
}

// Teléfono: las cifras buscadas, salteando espacios y guiones.
export function resaltarTelefono(tel: string, consulta: string): Trozo[] {
  const q = consulta.trim();
  if (!esNumero(q)) return sinMarca(tel);
  const n = soloDigitos(q);
  if (n.length < 4) return sinMarca(tel);
  const cifras: number[] = [];
  for (let i = 0; i < tel.length; i++) if (/\d/.test(tel[i])) cifras.push(i);
  const pos = soloDigitos(tel).indexOf(n);
  if (pos < 0) return sinMarca(tel);
  return partir(tel, cifras[pos], cifras[pos + n.length - 1] + 1);
}

// «Hab. 210»: el número, si es la habitación buscada.
export function resaltarHab(hab: string, consulta: string): Trozo[] {
  const q = consulta.trim();
  const rotulo = `Hab. ${hab}`;
  const n = soloDigitos(q);
  const exacta = esNumero(q) && n === hab;
  const empieza = pideHab(q) && hab.startsWith(n);
  if (!n || (!exacta && !empieza)) return sinMarca(rotulo);
  return partir(rotulo, 5, 5 + n.length);
}
