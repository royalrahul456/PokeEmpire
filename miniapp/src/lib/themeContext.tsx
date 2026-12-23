"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { ThemeMode } from "@/types";
import { getTelegramWebApp } from "./telegram";

interface ThemeContextType {
  theme: ThemeMode;
  resolvedTheme: "light" | "dark";
  setTheme: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "system",
  resolvedTheme: "dark",
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("system");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("dark");

  const modeRef = useRef<ThemeMode>("system");

  const applyTheme = (mode: ThemeMode) => {
    modeRef.current = mode;
    let active: "light" | "dark" = "dark";

    if (mode === "system") {
      const tg = getTelegramWebApp();
      if (tg?.initData && tg.colorScheme) {
        active = tg.colorScheme === "light" ? "light" : "dark";
      } else if (typeof window !== "undefined") {
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        active = prefersDark ? "dark" : "light";
      }
    } else {
      active = mode;
    }

    setResolvedTheme(active);

    if (typeof document !== "undefined") {
      const root = document.documentElement;
      root.setAttribute("data-theme", active);
      if (active === "dark") {
        root.classList.add("dark");
        root.classList.remove("light");
      } else {
        root.classList.add("light");
        root.classList.remove("dark");
      }

      // Update Telegram header color if running inside Telegram
      const tg = getTelegramWebApp();
      if (tg?.setHeaderColor) {
        try {
          const color = getComputedStyle(root).getPropertyValue("--bg").trim();
          tg.setHeaderColor(color);
          tg.setBackgroundColor(color);
        } catch {
          // ignore
        }
      }
    }
  };

  useEffect(() => {
    const saved = localStorage.getItem("pokeempire_theme") as ThemeMode | null;
    const initialMode = saved || "dark";
    const t = setTimeout(() => {
      setThemeState(initialMode);
      applyTheme(initialMode);
    }, 0);

    const tg = getTelegramWebApp();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleThemeChange = () => {
      if (modeRef.current === "system") applyTheme("system");
    };
    tg?.onEvent?.("themeChanged", handleThemeChange);
    media.addEventListener?.("change", handleThemeChange);
    return () => {
      clearTimeout(t);
      tg?.offEvent?.("themeChanged", handleThemeChange);
      media.removeEventListener?.("change", handleThemeChange);
    };
  }, []);

  const setTheme = (mode: ThemeMode) => {
    setThemeState(mode);
    localStorage.setItem("pokeempire_theme", mode);
    applyTheme(mode);
  };

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
