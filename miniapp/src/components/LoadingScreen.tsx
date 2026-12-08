"use client";

import React from "react";

export const LoadingScreen: React.FC = () => {
  return (
    <main
      className="w-full max-w-md min-h-screen flex flex-col items-center justify-center space-y-6 px-6 select-none relative overflow-hidden bg-transparent text-slate-900 dark:text-white transition-colors duration-200"
    >
      {/* Hero Emblem & Smooth Pulsing Halo */}
      <div className="relative z-10 flex flex-col items-center space-y-5">
        <div className="relative">
          {/* Glass avatar ring */}
          <div className="relative w-20 h-20 rounded-full p-1 border border-[var(--hairline)] flex items-center justify-center">
            <div className="w-full h-full rounded-full overflow-hidden bg-slate-900">
              <img
                src="/logo.png"
                alt="POKEEMPIRE"
                className="w-full h-full object-cover animate-poke-float"
                onError={(e) => {
                  (e.target as HTMLImageElement).src =
                    "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/384.png";
                }}
              />
            </div>
          </div>
        </div>

        {/* Clean Typography */}
        <div className="text-center space-y-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            PokéEmpire
          </h1>
          <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
            Loading your account…
          </p>
        </div>

        {/* Minimalist Spinner */}
        <div className="pt-1 flex items-center justify-center">
          <div className="w-5 h-5 rounded-full border-2 border-slate-300 dark:border-white/20 border-t-[var(--red)] animate-spin" />
        </div>
      </div>
    </main>
  );
};
