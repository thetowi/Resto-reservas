import type { Metadata } from "next";
import "./globals.css";
import { NOMBRE_CLIENTE } from "@/lib/marca";
import { SCRIPT_TEMA_INICIAL } from "@/lib/tema";

import { ConfirmProvider } from "@/components/ConfirmProvider";
import AppConBarra from "@/components/AppConBarra";

export const metadata: Metadata = {
  // "capax" es el producto; el cliente de esta instancia va al lado (ver
  // lib/marca.ts). Los íconos de la pestaña y de la app son
  // app/favicon.ico, app/icon.png y app/apple-icon.png.
  title: `Capax · ${NOMBRE_CLIENTE}`,
  description: `Reservas y carta de ${NOMBRE_CLIENTE}`,
  applicationName: "Capax",
  // Instalable como app (ver app/manifest.ts): en el iPhone se abre a
  // pantalla completa desde el ícono, que es lo que permite los avisos.
  appleWebApp: { capable: true, title: "capax", statusBarStyle: "default" },
};

// Fija el tema (claro/oscuro) ANTES del primer render (ver lib/tema.ts):
// el que se fijó a mano o, en automático, el del turno de la hora. Va
// como script inline y bloqueante a propósito para evitar el «flash» de
// tema incorrecto. El link de reservas va siempre en claro.
const TEMA_SCRIPT = SCRIPT_TEMA_INICIAL;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TEMA_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-fondo text-tinta antialiased">
        <ConfirmProvider>
          <AppConBarra />
          {children}
        </ConfirmProvider>
      </body>
    </html>
  );
}