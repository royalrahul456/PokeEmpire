import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "@fontsource-variable/outfit/index.css";
import "./globals.css";
import "./trainer.css";
import "./night.css";
import "./glass.css";
import "./insignia.css";
import "./adventure.css";
import "./prism.css";
import "./arena.css";
import "./gallery.css";
import "./duel.css";
import { ThemeProvider } from "@/lib/themeContext";

export const metadata: Metadata = {
  title: "PokéEmpire",
  description: "Collect Pokémon, duel other trainers, and climb the ranks with your guild.",
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning className="dark h-full">
      <head>
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="beforeInteractive"
        />
      </head>
      <body className="min-h-full flex flex-col justify-start items-center">
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
