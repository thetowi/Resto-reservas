// Disposición de la cochera de huéspedes (mockup «Claude outputs/
// capax-cochera.html», según la describió el usuario, vista de izquierda a
// derecha): entrada arriba a la izquierda; 7 lugares contra la pared de
// arriba; 2 accesibles en el medio (y abajo el palier de los ascensores); 7
// arriba y 7 abajo a la derecha; salida arriba a la derecha. Abajo a la
// izquierda no hay lugares. Medidas en metros; x crece hacia la derecha y z
// hacia abajo (la pared de arriba está en z ≈ -8.9).
//
// La API valida la misma cantidad de lugares (CocheraController.Lugares): si
// cambia la disposición, hay que cambiar las dos.

export const W = 2.6; // ancho de un lugar común
export const D = 5.2; // largo de un lugar
export const WD = 3.5; // ancho de un lugar accesible
export const PASO_D = 1.5; // pasillo rayado entre los dos accesibles
export const ZA = -5.95; // centro del vehículo estacionado arriba
export const ZB = 5.95; // y abajo
export const XI = -24.75; // centro de la entrada
export const XS = 24.75; // centro de la salida
export const X_IZQ = -22.5; // donde empiezan los 7 de la izquierda
export const X_ACC = X_IZQ + 7 * W; // -4.3: lugares accesibles
export const X_DER = X_ACC + WD * 2 + PASO_D; // 4.2: los 7 de la derecha
export const X_FIN = X_DER + 7 * W; // 22.4
export const BORDE_IZQ = -27.2;
export const BORDE_DER = 27.2;

export type TipoVehiculo = "hatchback" | "sedan" | "suv" | "pickup" | "moto";

export const TIPOS: { id: TipoVehiculo; nombre: string }[] = [
  { id: "hatchback", nombre: "Hatchback" },
  { id: "sedan", nombre: "Sedán" },
  { id: "suv", nombre: "SUV" },
  { id: "pickup", nombre: "Pickup" },
  { id: "moto", nombre: "Moto" },
];
export const tipoDe = (id: TipoVehiculo) => TIPOS.find((t) => t.id === id) ?? TIPOS[1];

// Los mismos ids que acepta la API (CocheraController.Colores).
export const COLORES = [
  { id: "blanco", nombre: "Blanco", hex: "#e9e9e6" },
  { id: "plata", nombre: "Gris plata", hex: "#a8adb2" },
  { id: "gris", nombre: "Gris oscuro", hex: "#4a4f56" },
  { id: "negro", nombre: "Negro", hex: "#16181b" },
  { id: "rojo", nombre: "Rojo", hex: "#a11d1d" },
  { id: "bordo", nombre: "Bordó", hex: "#5d1a24" },
  { id: "azul", nombre: "Azul", hex: "#1f3f7a" },
  { id: "verde", nombre: "Verde", hex: "#2f4b3b" },
  { id: "beige", nombre: "Beige", hex: "#c8b18c" },
] as const;
export type ColorVehiculo = (typeof COLORES)[number]["id"];
export const colorDe = (id: string) => COLORES.find((c) => c.id === id) ?? COLORES[0];

export interface LugarCochera {
  n: number;
  fila: "A" | "B"; // A = arriba, B = abajo
  x: number; // centro
  ancho: number;
  accesible: boolean;
  z: number; // centro del vehículo estacionado
  zc: number; // centro de la parcela pintada
  // Pegados a la entrada se estacionan de culata (no hay lugar para doblar
  // de trompa): el vehículo queda mirando al pasillo.
  culata: boolean;
}

function armarLugares(): LugarCochera[] {
  const lista: LugarCochera[] = [];
  const agregar = (fila: "A" | "B", x0: number, ancho: number, accesible = false) => {
    const x = x0 + ancho / 2;
    lista.push({
      n: lista.length + 1,
      fila,
      x,
      ancho,
      accesible,
      z: fila === "A" ? ZA : ZB,
      zc: fila === "A" ? -5.85 : 5.85,
      culata: fila === "A" && x < XI + 9.5,
    });
  };
  // Numerados de izquierda a derecha: arriba del 1 al 16 (8 y 9 accesibles),
  // abajo del 17 al 23.
  for (let i = 0; i < 7; i++) agregar("A", X_IZQ + i * W, W);
  agregar("A", X_ACC, WD, true);
  agregar("A", X_ACC + WD + PASO_D, WD, true);
  for (let i = 0; i < 7; i++) agregar("A", X_DER + i * W, W);
  for (let i = 0; i < 7; i++) agregar("B", X_DER + i * W, W);
  return lista;
}

export const LUGARES: LugarCochera[] = armarLugares();
export const lugarDe = (n: number | null | undefined) => (n == null ? undefined : LUGARES.find((l) => l.n === n));

// Dónde está, en palabras: fila, vecinos y la referencia más cercana.
export function dondeEsta(l: LugarCochera): string {
  const fila = LUGARES.filter((x) => x.fila === l.fila);
  const i = fila.indexOf(l);
  const antes = fila[i - 1];
  const despues = fila[i + 1];
  const vecinos = antes && despues ? `entre el ${antes.n} y el ${despues.n}` : antes ? `al lado del ${antes.n}` : `al lado del ${despues?.n}`;
  const ref =
    l.x < XI + 9.5
      ? "pegado a la entrada"
      : l.x > XS - 6.5
        ? "junto a la salida"
        : Math.abs(l.x) < 7
          ? l.fila === "A"
            ? "frente a los ascensores"
            : "al lado de los ascensores"
          : "";
  return `${l.fila === "A" ? "Arriba" : "Abajo"}, ${vecinos}${ref ? ` · ${ref}` : ""}`;
}

// El libre común más cerca de la entrada (los accesibles se dejan para quien
// los necesita).
export function libreSugerido(ocupados: Set<number>): LugarCochera | undefined {
  const libres = LUGARES.filter((l) => !ocupados.has(l.n));
  return libres.filter((l) => !l.accesible).sort((a, b) => a.x - b.x || (a.fila === "A" ? -1 : 1))[0] ?? libres[0];
}

// Patente Mercosur (AB 123 CD, moto A 123 BCD) o vieja (ABC 123, moto 123 ABC).
export const esPatenteVieja = (p: string) => /^[A-Z]{3} \d{3}$/.test(p) || /^\d{3} [A-Z]{3}$/.test(p);
