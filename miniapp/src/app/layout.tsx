import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Chakra_Petch, Figtree } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/lib/themeContext";

// Display and numerals: squared, console-like. Body: friendly and very legible on small phone screens.
const display = Chakra_Petch({
  weight: ["500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const body = Figtree({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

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
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning className={`dark h-full ${display.variable} ${body.variable}`}>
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
