import type { TipoVehiculo } from "@/lib/cochera/disposicion";

// Siluetas de perfil de cada tipo de vehículo (en el alta y en la ficha).
export function IconoTipo({ tipo, ancho = 34 }: { tipo: TipoVehiculo; ancho?: number }) {
  const alto = Math.round((ancho * 16) / 34);
  const rueda = (cx: number, r: number) => <circle cx={cx} cy="16.5" r={r} fill="currentColor" stroke="var(--co-sup)" strokeWidth="1.6" />;
  return (
    <svg viewBox="0 0 48 22" width={ancho} height={alto} aria-hidden="true">
      {tipo === "hatchback" && (
        <>
          <path d="M3 16v-4l4-1 5-6h14l8 6 9 1.5V16z" fill="currentColor" />
          {rueda(12, 3.6)}
          {rueda(36, 3.6)}
        </>
      )}
      {tipo === "sedan" && (
        <>
          <path d="M2 16v-3.5l5-1.2 6-5.3h13l7 5.5 11 1.2 2 1.2V16z" fill="currentColor" />
          {rueda(11, 3.6)}
          {rueda(37, 3.6)}
        </>
      )}
      {tipo === "suv" && (
        <>
          <path d="M3 16V9.5l3-1 4-5h20l7 5 8 1.5V16z" fill="currentColor" />
          {rueda(12, 4)}
          {rueda(36, 4)}
        </>
      )}
      {tipo === "pickup" && (
        <>
          <path d="M2 16v-5h16V4h10l6 6 10 1.5 2 1V16z" fill="currentColor" />
          <path d="M2 11V8.5h15" stroke="currentColor" strokeWidth="1.6" fill="none" />
          {rueda(11, 4)}
          {rueda(37, 4)}
        </>
      )}
      {tipo === "moto" && (
        <>
          <circle cx="11" cy="15.5" r="5" fill="none" stroke="currentColor" strokeWidth="2.4" />
          <circle cx="37" cy="15.5" r="5" fill="none" stroke="currentColor" strokeWidth="2.4" />
          <path
            d="M11 15.5 17 9h12l4-4 2 1-2 4 4 5.5M17 9l-3-2H8M29 9l-3 6h-8M31 3l3-1"
            stroke="currentColor"
            strokeWidth="2.2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="10" y="7" width="7" height="5" rx="1" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

// Una llave colgada, con el llavero del color del vehículo.
export function IconoLlave({ hex }: { hex: string }) {
  return (
    <svg viewBox="0 0 14 30" width="12" height="24" aria-hidden="true">
      <circle cx="7" cy="6" r="5" fill="none" stroke="#d9c7a7" strokeWidth="2" />
      <rect x="2" y="10" width="10" height="7" rx="2" fill={hex} stroke="rgba(0,0,0,.35)" />
      <path d="M6 17h2v11H6zM8 21h3v2H8zM8 25h2v2H8z" fill="#cfd3d6" />
    </svg>
  );
}

export function IconoSilla() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="4" r="1.6" fill="currentColor" />
      <path d="M11 7v6h6l2 5M11 10h5M8.5 11a6 6 0 1 0 7.6 7.2" />
    </svg>
  );
}

export function IconoLlaveChica() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5" />
      <path d="M11.5 11.5 21 21M17 17l2-2M19.5 19.5l1.5-1.5" />
    </svg>
  );
}

export function IconoBuscar() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
