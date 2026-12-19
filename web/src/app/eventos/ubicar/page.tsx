"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// El prototipo de ubicación de eventos ahora es la pestaña «Ubicaciones» de
// cada evento (en el panel, junto a Reservas y Ventas): esta dirección vieja
// lleva a la lista de eventos.
export default function UbicarEventoPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/eventos");
  }, [router]);
  return null;
}
