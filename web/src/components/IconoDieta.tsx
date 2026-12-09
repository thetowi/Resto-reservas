import type { TipoDieta } from "@/lib/dieta";

// Íconos de las restricciones dietarias, sin nada más: los usan la planilla
// (components/Dieta.tsx) y el link público /reservar. Colores por
// restricción en globals.css («Restricciones dietarias», clases .dt-<tipo>).

const TRAZOS: Record<TipoDieta, React.ReactNode> = {
  celiaco: (
    <>
      <path d="M12 21V9" />
      <path d="M12 9c-2.2-.4-3.3-2-3.3-4 2.2.4 3.3 2 3.3 4Zm0 0c2.2-.4 3.3-2 3.3-4-2.2.4-3.3 2-3.3 4Z" />
      <path d="M12 13.5c-2.2-.4-3.3-2-3.3-4 2.2.4 3.3 2 3.3 4Zm0 0c2.2-.4 3.3-2 3.3-4-2.2.4-3.3 2-3.3 4Z" />
      <path d="M12 18c-2.2-.4-3.3-2-3.3-4 2.2.4 3.3 2 3.3 4Zm0 0c2.2-.4 3.3-2 3.3-4-2.2.4-3.3 2-3.3 4Z" />
      <path d="M4 4l16 16" />
    </>
  ),
  diabetico: (
    <>
      <path d="M12 3.5s-6 6.6-6 10.7a6 6 0 0 0 12 0C18 10.1 12 3.5 12 3.5Z" />
      <path d="M9.6 15.2h4.8M12 12.8v4.8" />
    </>
  ),
  lactosa: (
    <>
      <path d="M9 3h6v2.5l2 3V20a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8.5l2-3Z" />
      <path d="M7 12h10" />
      <path d="M4 4l16 16" />
    </>
  ),
  vegano: (
    <>
      <path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14Z" />
      <path d="M5 19 13 11" />
    </>
  ),
  vegetariano: (
    <>
      <path d="M14.5 9.5 5 19.5c-.6.6-1.5-.3-.9-.9L14 9" />
      <path d="M14 9c1.5-1.5 4-1.5 5 0s-.5 3.5-2 5l-2.5 2.5" />
      <path d="M16 8l2.5-4.5M17.5 9.5 21 8" />
    </>
  ),
  frutos_secos: (
    <>
      <path d="M12 4c3.5 0 6 2.6 6 7 0 5-3 9-6 9s-6-4-6-9c0-4.4 2.5-7 6-7Z" />
      <path d="M12 4v16M9 9.5c1 .6 2 .8 3 .8M15 13.5c-1-.6-2-.8-3-.8" />
    </>
  ),
  sin_sal: (
    <>
      <path d="M8 9h8l1 11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1Z" />
      <path d="M8.5 9 9.5 4h5l1 5" />
      <path d="M11 6.5h.01M13 6.5h.01" />
      <path d="M4 4l16 16" />
    </>
  ),
  otra: (
    <>
      <path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9 18 18M6 18l2.1-2.1M15.9 8.1 18 6" />
      <circle cx="12" cy="12" r="2.2" />
    </>
  ),
};

export function IconoDieta({ tipo, size = 16 }: { tipo: TipoDieta; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {TRAZOS[tipo]}
    </svg>
  );
}

/** El ícono en su círculo de color; con cantidad > 1 el número arriba, y «?» si no se sabe cuántos (0). */
export function CirculoDieta({ tipo, cantidad, size = 24 }: { tipo: TipoDieta; cantidad?: number; size?: number }) {
  return (
    <span className={`dieta-circulo dt-${tipo}`} style={{ width: size, height: size }}>
      <IconoDieta tipo={tipo} size={Math.round(size * 0.64)} />
      {cantidad !== undefined && (cantidad > 1 || cantidad === 0) && <sup>{cantidad === 0 ? "?" : cantidad}</sup>}
    </span>
  );
}

