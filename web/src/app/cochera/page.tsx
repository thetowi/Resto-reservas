"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { esRecepcion, haySesion } from "@/lib/auth";

// Cochera de huéspedes: solo para el rol Recepción (pedido del 21/12/2026).
// Admin y Staff no la ven en el menú y, si entran por el link, vuelven a la
// planilla (la API también se la rechaza). La escena 3D usa WebGL: se carga
// solo en el navegador.
const Cochera = dynamic(() => import("@/components/cochera/Cochera"), {
  ssr: false,
  loading: () => <div className="p-10 text-center text-tinta-suave">Cargando la cochera…</div>,
});

export default function CocheraPage() {
  const router = useRouter();
  const [listo, setListo] = useState(false);

  useEffect(() => {
    if (!haySesion()) {
      router.replace("/login");
      return;
    }
    if (!esRecepcion()) {
      router.replace("/");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setListo(true);
  }, [router]);

  if (!listo) return null;
  return <Cochera />;
}
