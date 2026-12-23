"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { initial } from "@/lib/text";
import { useTheme } from "@/lib/themeContext";
import { triggerTelegramHaptic } from "@/lib/telegram";
import type { PlayerProfile } from "@/types";
import { SoundToggle } from "./TrainerShell";
import { CoinIcon, GemIcon } from "./Icons";

type EmblemName = "collection" | "guild" | "ranks" | "gift";

export function Emblem({ name }: { name: EmblemName }) {
  return <span className={`emblem emblem-${name}`} aria-hidden="true" />;
}

export function Avatar({ name, src }: { name: string; src?: string }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  return (
    <span className="trainer-avatar" aria-hidden="true">
      {src && src !== failedUrl ? (
        <Image unoptimized src={src} width={96} height={96} alt="" referrerPolicy="no-referrer" onError={() => setFailedUrl(src)} />
      ) : initial(name)}
    </span>
  );
}

export function Wordmark({ player }: { player?: PlayerProfile }) {
  return (
    <span className="wordmark">
      {player?.avatar_url
        ? <Avatar name={player.nickname || player.username} src={player.avatar_url} />
        : <Image unoptimized src="/logo.png" width={40} height={40} alt="" />}
      <span>Poké<b>Empire</b></span>
    </span>
  );
}

function balance(value: number) {
  return value < 100000
    ? value.toLocaleString()
    : value.toLocaleString("en", { notation: "compact", maximumFractionDigits: 1 });
}

interface HeaderProps {
  player: PlayerProfile;
  onHome: () => void;
  children: ReactNode;
}

export function TrainerHeader({ player, onHome, children }: HeaderProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  return (
    <header className="trainer-header">
      <button data-sound="slide" onClick={onHome} aria-label="PokéEmpire home"><Wordmark player={player} /></button>
      {children}
      <div className="trainer-tools">
        <span className="balance" title={`${player.coins.toLocaleString()} coins`}>
          <CoinIcon size={18} />{balance(player.coins)}
        </span>
        <span className="balance" title={`${player.gems.toLocaleString()} PokéGems`}>
          <GemIcon size={18} />{balance(player.gems)}
        </span>
        <SoundToggle />
        <button data-sound="tap"
          className="theme-toggle"
          aria-label={`Switch to ${dark ? "light" : "dark"} theme`}
          onClick={() => {
            triggerTelegramHaptic("light");
            setTheme(dark ? "light" : "dark");
          }}
        >
          {dark ? <Sun size={19} /> : <Moon size={19} />}
        </button>
      </div>
    </header>
  );
}

export function AccountScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="account-screen">
      <section className="account-panel">
        <div className="account-art"><Wordmark /></div>
        <div className="account-body">
          <h1>{title}</h1>
          {children}
        </div>
      </section>
    </main>
  );
}
