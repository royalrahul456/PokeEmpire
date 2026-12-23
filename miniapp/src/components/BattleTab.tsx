"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  PlayerProfile,
  PokemonItem,
  PvpDuelSession
} from "@/types";
import { Swords, ArrowRightLeft, Flag, Search, X, Plus } from "lucide-react";
import { getTypeEffectiveness } from "@/lib/battleEngine";
import { ElementBadge } from "./Collection";
import { triggerTelegramHaptic } from "@/lib/telegram";

interface BattleTabProps {
  player: PlayerProfile | null;
  roster: PokemonItem[];
  battle: PvpDuelSession | null;
  onStartBattle: (customTeam: PokemonItem[]) => Promise<void>;
  onAttack: (moveIndex: number) => Promise<void>;
  onSwitch: (switchIndex: number) => Promise<void>;
  onForfeit: () => void;
  onCloseBattle: () => void;
  isActionLoading: boolean;
}

const keyOf = (mon: PokemonItem) => String(mon.raw_id ?? mon.id);

function Portrait({mon}: {mon: PokemonItem}) {
  const [failed, setFailed] = useState("");
  return mon.image_url && failed !== mon.image_url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img alt="" src={mon.image_url} onError={()=>setFailed(mon.image_url)} />
    : <ElementBadge type={mon.types[0] ?? "normal"}/>;
}

const TYPE_COLORS: Record<string, string> = {
  Fire: "bg-red-500/20 text-red-500 border-red-500/30",
  Water: "bg-blue-500/20 text-blue-500 border-blue-500/30",
  Grass: "bg-emerald-500/20 text-emerald-500 border-emerald-500/30",
  Electric: "bg-amber-500/20 text-amber-500 border-amber-500/30",
  Ice: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
  Fighting: "bg-orange-500/20 text-orange-500 border-orange-500/30",
  Poison: "bg-fuchsia-500/20 text-fuchsia-400 border-fuchsia-500/30",
  Ground: "bg-yellow-600/20 text-yellow-500 border-yellow-600/30",
  Flying: "bg-sky-500/20 text-sky-400 border-sky-500/30",
  Psychic: "bg-pink-500/20 text-pink-500 border-pink-500/30",
  Bug: "bg-lime-500/20 text-lime-500 border-lime-500/30",
  Rock: "bg-stone-500/20 text-stone-400 border-stone-500/30",
  Ghost: "bg-purple-500/20 text-purple-500 border-purple-500/30",
  Dragon: "bg-indigo-500/20 text-indigo-500 border-indigo-500/30",
  Dark: "bg-zinc-600/20 text-zinc-300 border-zinc-500/30",
  Steel: "bg-slate-400/20 text-slate-300 border-slate-400/30",
  Fairy: "bg-rose-400/20 text-rose-400 border-rose-400/30",
  Normal: "bg-slate-500/20 text-slate-400 border-slate-500/30",
};

const TYPE_BURST_COLORS: Record<string, string> = {
  Fire: "bg-orange-500/75",
  Water: "bg-blue-500/75",
  Electric: "bg-yellow-400/80",
  Grass: "bg-emerald-500/75",
  Psychic: "bg-pink-500/75",
  Ghost: "bg-purple-600/75",
  Dark: "bg-purple-900/80",
  Ice: "bg-cyan-400/75",
  Fighting: "bg-red-600/75",
  Poison: "bg-violet-500/75",
  Ground: "bg-amber-600/75",
  Rock: "bg-amber-700/75",
  Flying: "bg-sky-400/75",
  Bug: "bg-lime-500/75",
  Steel: "bg-slate-400/75",
  Dragon: "bg-indigo-600/75",
  Fairy: "bg-rose-400/75",
  Normal: "bg-white/80",
};

const EVENT_DURATIONS_MS: Record<string, number> = {
  attack: 900,
  miss: 700,
  crit: 1100,
  faint: 1000,
  switch: 800,
  effective: 700,
  info: 600,
};

interface ActiveFxState {
  attackerSide: "player" | "opponent" | null;
  targetSide: "player" | "opponent" | null;
  burstType: string | null;
  hitShakeSide: "player" | "opponent" | null;
  arenaCritShake: boolean;
  critFlashSide: "player" | "opponent" | null;
  floatingDamage: { side: "player" | "opponent"; amount: number; isCrit: boolean } | null;
  missSide: "player" | "opponent" | null;
  faintSide: "player" | "opponent" | null;
  faintedEmptySide: "player" | "opponent" | null;
  switchOutSide: "player" | "opponent" | null;
  switchInSide: "player" | "opponent" | null;
  effectiveBanner: { text: string; variant: "super" | "weak" | "immune" } | null;
  moveCaption: string | null;
}

const EMPTY_FX: ActiveFxState = {
  attackerSide: null,
  targetSide: null,
  burstType: null,
  hitShakeSide: null,
  arenaCritShake: false,
  critFlashSide: null,
  floatingDamage: null,
  missSide: null,
  faintSide: null,
  faintedEmptySide: null,
  switchOutSide: null,
  switchInSide: null,
  effectiveBanner: null,
  moveCaption: null,
};

export const BattleTab: React.FC<BattleTabProps> = ({
  player,
  roster,
  battle,
  onStartBattle,
  onAttack,
  onSwitch,
  onForfeit,
  onCloseBattle,
  isActionLoading,
}) => {
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [fx, setFx] = useState<ActiveFxState>(EMPTY_FX);
  const [displayPlayerHp, setDisplayPlayerHp] = useState<number[]>([]);
  const [displayOpponentHp, setDisplayOpponentHp] = useState<number[]>([]);
  const [displayPlayerIdx, setDisplayPlayerIdx] = useState<number>(0);
  const [displayOpponentIdx, setDisplayOpponentIdx] = useState<number>(0);
  const [replaySeed, setReplaySeed] = useState<number>(0);

  const prevSnapshotRef = useRef<{
    battleId: string;
    turn: number;
    playerHp: number[];
    opponentHp: number[];
    playerIdx: number;
    opponentIdx: number;
  } | null>(null);
  const lastTurnStartRef = useRef<{
    playerHp: number[];
    opponentHp: number[];
    playerIdx: number;
    opponentIdx: number;
  } | null>(null);
  const skipPlaybackRef = useRef<(() => void) | null>(null);

  const [editingSlot,setEditingSlot] = useState<number|null>(null);
  const [searchQuery,setSearchQuery] = useState("");
  const [teamIds,setTeamIds] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem("pokeempire_squad_ids") || "[]");
      return Array.isArray(ids) ? [...new Set(ids.map(String))].slice(0,3) : [];
    } catch { return []; }
  });
  const saved = teamIds.flatMap(id=>roster.filter(mon=>keyOf(mon)===id));
  const selectedSquad = saved.length ? saved : roster.slice(0,3);
  function saveTeam(team: PokemonItem[]) {
    const ids=team.map(keyOf);
    setTeamIds(ids);
    try {localStorage.setItem("pokeempire_squad_ids",JSON.stringify(ids));} catch { /* Session only */ }
    setEditingSlot(null);
    triggerTelegramHaptic("light");
  }
  const logEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel=logEndRef.current?.parentElement;
    if(panel) panel.scrollTop=panel.scrollHeight;
  }, [battle?.combat_log]);
  const lastReplay = useRef(0);
  const handleMoveClick = async (idx: number) => {
    if (isActionLoading || isAnimating || battle?.status !== "IN_PROGRESS") return;
    triggerTelegramHaptic("heavy");
    await onAttack(idx);
  };

  // Sequenced async event player for turn animations
  useEffect(() => {
    if (!battle) {
      prevSnapshotRef.current = null;
      lastTurnStartRef.current = null;
      skipPlaybackRef.current = null;
      const resetTimer = setTimeout(() => {
        setIsAnimating(false);
        setFx(EMPTY_FX);
      }, 0);
      return () => clearTimeout(resetTimer);
    }

    const serverPlayerHp = battle.player_team.map((m) => Math.max(0, m.hp));
    const serverOpponentHp = battle.opponent_team.map((m) => Math.max(0, m.hp));
    const prev = prevSnapshotRef.current;
    const isSameBattle = prev?.battleId === battle.battle_id;
    const isNewTurn = isSameBattle && prev.turn !== battle.turn;
    const isReplay = replaySeed !== lastReplay.current;
    lastReplay.current = replaySeed;
    const events = battle.last_events ?? [];

    const snapToServer = () => {
      setDisplayPlayerHp(serverPlayerHp);
      setDisplayOpponentHp(serverOpponentHp);
      setDisplayPlayerIdx(battle.player_active_idx);
      setDisplayOpponentIdx(battle.opponent_active_idx);
      setFx(EMPTY_FX);
      setIsAnimating(false);
      skipPlaybackRef.current = null;
    };

    const startState = isReplay && lastTurnStartRef.current
      ? lastTurnStartRef.current
      : isNewTurn && prev
      ? {
          playerHp: prev.playerHp,
          opponentHp: prev.opponentHp,
          playerIdx: prev.playerIdx,
          opponentIdx: prev.opponentIdx,
        }
      : null;

    prevSnapshotRef.current = {
      battleId: battle.battle_id,
      turn: battle.turn,
      playerHp: serverPlayerHp,
      opponentHp: serverOpponentHp,
      playerIdx: battle.player_active_idx,
      opponentIdx: battle.opponent_active_idx,
    };

    if (!startState || events.length === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.querySelector(".trainer-shell[data-motion=false]")) {
      const snapTimer = setTimeout(() => snapToServer(), 0);
      return () => clearTimeout(snapTimer);
    }

    lastTurnStartRef.current = startState;

    let cancelled = false;
    let activeTimer: ReturnType<typeof setTimeout> | null = null;
    let resolveActiveSleep: (() => void) | null = null;

    const cancellableSleep = (ms: number) =>
      new Promise<void>((resolve) => {
        resolveActiveSleep = resolve;
        activeTimer = setTimeout(() => {
          resolveActiveSleep = null;
          activeTimer = null;
          resolve();
        }, ms);
      });

    skipPlaybackRef.current = () => {
      cancelled = true;
      if (activeTimer) {
        clearTimeout(activeTimer);
        activeTimer = null;
      }
      if (resolveActiveSleep) {
        resolveActiveSleep();
        resolveActiveSleep = null;
      }
      snapToServer();
    };

    const runQueue = async () => {
      let curPlayerHp = [...startState.playerHp];
      let curOpponentHp = [...startState.opponentHp];
      let curPlayerIdx = startState.playerIdx;
      let curOpponentIdx = startState.opponentIdx;

      setDisplayPlayerHp(curPlayerHp);
      setDisplayOpponentHp(curOpponentHp);
      setDisplayPlayerIdx(curPlayerIdx);
      setDisplayOpponentIdx(curOpponentIdx);
      setIsAnimating(true);

      for (let i = 0; i < events.length; i++) {
        if (cancelled) return;
        const ev = events[i];
        const duration = EVENT_DURATIONS_MS[ev.kind] ?? 700;

        if (ev.kind === "attack") {
          const attackerSide = ev.actor === "player" ? "player" : "opponent";
          const targetSide = ev.target ?? (attackerSide === "player" ? "opponent" : "player");
          const attackerMon =
            attackerSide === "player"
              ? battle.player_team[ev.attacker_idx ?? curPlayerIdx]
              : battle.opponent_team[ev.attacker_idx ?? curOpponentIdx];
          const caption = ev.move_name
            ? `${attackerMon?.name || "Pokémon"} used ${ev.move_name}!`
            : ev.message;

          if (ev.hp_after !== undefined && ev.target_idx !== undefined) {
            if (targetSide === "opponent") {
              curOpponentHp = curOpponentHp.map((hp, idx) =>
                idx === ev.target_idx ? Math.max(0, ev.hp_after!) : hp
              );
              setDisplayOpponentHp(curOpponentHp);
            } else {
              curPlayerHp = curPlayerHp.map((hp, idx) =>
                idx === ev.target_idx ? Math.max(0, ev.hp_after!) : hp
              );
              setDisplayPlayerHp(curPlayerHp);
            }
          }

          triggerTelegramHaptic("light");
          setFx({
            ...EMPTY_FX,
            attackerSide,
            targetSide,
            burstType: ev.move_type || "Normal",
            hitShakeSide: targetSide,
            floatingDamage:
              ev.damage !== undefined
                ? { side: targetSide, amount: ev.damage, isCrit: false }
                : null,
            moveCaption: caption,
          });
        } else if (ev.kind === "crit") {
          const targetSide = ev.target ?? (ev.actor === "player" ? "opponent" : "player");
          triggerTelegramHaptic("heavy");
          setFx({
            ...EMPTY_FX,
            arenaCritShake: true,
            critFlashSide: targetSide,
            floatingDamage:
              ev.damage !== undefined
                ? { side: targetSide, amount: ev.damage, isCrit: true }
                : null,
            moveCaption: "🎯 A critical hit!",
          });
        } else if (ev.kind === "effective") {
          const eff = ev.effectiveness ?? 1;
          const variant = eff === 0 ? "immune" : eff >= 2 ? "super" : "weak";
          const text =
            eff === 0 ? "No effect" : eff >= 2 ? "Super effective!" : "Not very effective...";
          setFx({
            ...EMPTY_FX,
            effectiveBanner: { text, variant },
            moveCaption: ev.move_name ? `${ev.move_name}: ${text}` : text,
          });
        } else if (ev.kind === "miss") {
          const targetSide = ev.target ?? (ev.actor === "player" ? "opponent" : "player");
          const attackerSide = ev.actor === "player" ? "player" : "opponent";
          const attackerMon =
            attackerSide === "player"
              ? battle.player_team[ev.attacker_idx ?? curPlayerIdx]
              : battle.opponent_team[ev.attacker_idx ?? curOpponentIdx];
          setFx({
            ...EMPTY_FX,
            missSide: targetSide,
            moveCaption: ev.move_name
              ? `${attackerMon?.name || "Pokémon"} used ${ev.move_name}!`
              : ev.message,
          });
        } else if (ev.kind === "faint") {
          const targetSide = ev.target ?? (ev.actor === "player" ? "opponent" : "player");
          setFx({
            ...EMPTY_FX,
            faintSide: targetSide,
            moveCaption: ev.message,
          });
          await cancellableSleep(duration);
          if (cancelled) return;
          setFx({
            ...EMPTY_FX,
            faintedEmptySide: targetSide,
            moveCaption: ev.message,
          });
          await cancellableSleep(150);
          continue;
        } else if (ev.kind === "switch") {
          const side = ev.actor === "opponent" ? "opponent" : "player";
          const incoming = ev.incoming_idx ?? ev.target_idx ?? 0;
          setFx({
            ...EMPTY_FX,
            switchOutSide: side,
            moveCaption: ev.message,
          });
          await cancellableSleep(320);
          if (cancelled) return;
          if (side === "player") {
            curPlayerIdx = incoming;
            setDisplayPlayerIdx(incoming);
          } else {
            curOpponentIdx = incoming;
            setDisplayOpponentIdx(incoming);
          }
          setFx({
            ...EMPTY_FX,
            switchInSide: side,
            moveCaption: ev.message,
          });
          await cancellableSleep(Math.max(200, duration - 320));
          if (cancelled) return;
          await cancellableSleep(150);
          continue;
        } else {
          setFx({
            ...EMPTY_FX,
            moveCaption: ev.message,
          });
        }

        await cancellableSleep(duration);
        if (cancelled) return;
        if (i < events.length - 1) {
          await cancellableSleep(150);
          if (cancelled) return;
        }
      }

      if (!cancelled) {
        if (battle.status === "VICTORY") triggerTelegramHaptic("success");
        else if (battle.status === "DEFEAT") triggerTelegramHaptic("error");
        snapToServer();
      }
    };

    void runQueue();

    return () => {
      cancelled = true;
      if (activeTimer) clearTimeout(activeTimer);
      if (resolveActiveSleep) resolveActiveSleep();
      skipPlaybackRef.current = null;
    };
  }, [battle, replaySeed]);

  // ==============================================================
  // VIEW A: ACTIVE TURN-BASED COMBAT ARENA
  // ==============================================================
  if (battle) {
    const shownPlayerIdx = displayPlayerIdx < battle.player_team.length ? displayPlayerIdx : battle.player_active_idx;
    const shownOpponentIdx = displayOpponentIdx < battle.opponent_team.length ? displayOpponentIdx : battle.opponent_active_idx;
    const activePlayerMon = battle.player_team[shownPlayerIdx];
    const activeOpponentMon = battle.opponent_team[shownOpponentIdx];
    const shownPlayerHp = displayPlayerHp[shownPlayerIdx] ?? activePlayerMon.hp;
    const shownOpponentHp = displayOpponentHp[shownOpponentIdx] ?? activeOpponentMon.hp;

    const oppSpriteAnim =
      fx.faintedEmptySide === "opponent"
        ? "opacity-0"
        : fx.faintSide === "opponent"
        ? "battle-faint-sink"
        : fx.switchOutSide === "opponent"
        ? "battle-switch-out"
        : fx.switchInSide === "opponent"
        ? "battle-slide-in-right"
        : fx.attackerSide === "opponent"
        ? "battle-lunge-opponent"
        : fx.hitShakeSide === "opponent"
        ? "battle-hit-shake"
        : fx.missSide === "opponent"
        ? "battle-miss-dodge"
        : "";

    const playerSpriteAnim =
      fx.faintedEmptySide === "player"
        ? "opacity-0"
        : fx.faintSide === "player"
        ? "battle-faint-sink"
        : fx.switchOutSide === "player"
        ? "battle-switch-out"
        : fx.switchInSide === "player"
        ? "battle-switch-in"
        : fx.attackerSide === "player"
        ? "battle-lunge-player"
        : fx.hitShakeSide === "player"
        ? "battle-hit-shake"
        : fx.missSide === "player"
        ? "battle-miss-dodge"
        : "";

    const burstClass = fx.burstType ? TYPE_BURST_COLORS[fx.burstType] || TYPE_BURST_COLORS.Normal : TYPE_BURST_COLORS.Normal;

    return (
      <div className="duel match">
        <div className="duel-pane match-header">
          <div><small>Friendly duel · Turn {battle.turn}</small><strong>{battle.opponent_name}</strong></div>
          {["IN_PROGRESS","AWAITING_SWITCH"].includes(battle.status) &&
            <button data-sound="tap" disabled={isActionLoading || isAnimating} onClick={onForfeit}><Flag size={15}/> Forfeit</button>}
        </div>
        {/* MOVE CAPTION ABOVE ARENA */}
        {fx.moveCaption && (
          <div className="glass-pill px-3 py-1.5 rounded-xl border text-[11px] font-bold text-slate-900 dark:text-white text-center animate-fade-in">
            {fx.moveCaption}
          </div>
        )}

        {/* BATTLE STADIUM ARENA (tap to skip playback) */}
        <div
          onClick={() => {
            if (isAnimating && skipPlaybackRef.current) {
              skipPlaybackRef.current();
            }
          }}
          className={`duel-field relative rounded-2xl p-4 overflow-hidden bg-white dark:bg-[#141721] border border-slate-200 dark:border-white/[0.08] shadow-sm min-h-[300px] flex flex-col justify-between ${
            fx.arenaCritShake ? "battle-arena-crit-shake" : ""
          } ${isAnimating ? "cursor-pointer" : ""}`}
        >
          {/* Defeat grey desaturate overlay */}
          {!isAnimating && battle.status === "DEFEAT" && (
            <div className="pointer-events-none absolute inset-0 z-30 bg-slate-500/45 battle-defeat-desat" />
          )}

          {/* Effectiveness / Immune banner */}
          {fx.effectiveBanner && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-30 flex justify-center">
              <span
                className={`px-3 py-1 rounded-full text-xs font-extrabold tracking-wide shadow-md ${
                  fx.effectiveBanner.variant === "super"
                    ? "bg-orange-500 text-white"
                    : fx.effectiveBanner.variant === "immune"
                    ? "bg-slate-700 text-white border border-white/40"
                    : "bg-slate-500 text-white"
                }`}
              >
                {fx.effectiveBanner.variant === "immune" ? "🛡️ No effect" : fx.effectiveBanner.text}
              </span>
            </div>
          )}

          {/* 1. OPPONENT HUD & SPRITE */}
          <div className="flex items-start justify-between relative z-10">
            <div className="bg-slate-50 dark:bg-[#1a1e2b] border border-slate-200 dark:border-white/[0.08] px-3 py-2 rounded-xl max-w-[58%] w-full shadow-sm">
              <div className="flex items-center justify-between space-x-2">
                <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                  {activeOpponentMon.name}
                </span>
                <span className="text-[10px] font-mono font-bold text-violet-500">
                  Lv.{activeOpponentMon.level}
                </span>
              </div>
              <div className="mt-1 space-y-1">
                <div className="flex justify-between text-[9px] font-mono font-semibold text-slate-400">
                  <span>HP</span>
                  <span>{Math.max(0, shownOpponentHp)}/{activeOpponentMon.max_hp}</span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-[600ms] ease-out ${
                      shownOpponentHp / activeOpponentMon.max_hp > 0.5
                        ? "bg-emerald-500"
                        : shownOpponentHp / activeOpponentMon.max_hp > 0.2
                        ? "bg-amber-500"
                        : "bg-red-500"
                    }`}
                    style={{
                      width: `${Math.max(0, (shownOpponentHp / activeOpponentMon.max_hp) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
              {fx.missSide === "opponent" && (
                <div className="pointer-events-none absolute inset-0 w-full h-full object-contain battle-miss-ghost"><Portrait mon={activeOpponentMon}/></div>
              )}
              <div className={`w-full h-full object-contain filter drop-shadow-md ${oppSpriteAnim}`}><Portrait mon={activeOpponentMon}/></div>
              {fx.targetSide === "opponent" && fx.burstType && (
                <div className={`pointer-events-none absolute w-16 h-16 rounded-full ${burstClass} battle-burst-pop`} />
              )}
              {fx.switchOutSide === "opponent" && (
                <div className="pointer-events-none absolute w-8 h-8 rounded-full bg-red-500/80 border-2 border-white battle-burst-pop" />
              )}
              {fx.critFlashSide === "opponent" && (
                <span className="pointer-events-none absolute -top-3 text-xs font-black text-amber-400 tracking-wider battle-dmg-float">
                  CRITICAL!
                </span>
              )}
              {fx.floatingDamage?.side === "opponent" && (
                <span
                  className={`pointer-events-none absolute -top-1 font-mono font-black battle-dmg-float ${
                    fx.floatingDamage.isCrit ? "text-xl text-amber-400" : "text-base text-red-500"
                  }`}
                >
                  -{fx.floatingDamage.amount}
                </span>
              )}
              {fx.missSide === "opponent" && (
                <span className="pointer-events-none absolute -top-1 font-mono font-black text-sm text-slate-400 battle-dmg-float">
                  MISS
                </span>
              )}
            </div>
          </div>

          {/* 2. PLAYER HUD & SPRITE */}
          <div className="flex items-end justify-between relative z-10 mt-4">
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              {fx.missSide === "player" && (
                <div className="pointer-events-none absolute inset-0 w-full h-full object-contain battle-miss-ghost"><Portrait mon={activePlayerMon}/></div>
              )}
              <div className={`w-full h-full object-contain filter drop-shadow-md ${playerSpriteAnim}`}><Portrait mon={activePlayerMon}/></div>
              {fx.targetSide === "player" && fx.burstType && (
                <div className={`pointer-events-none absolute w-16 h-16 rounded-full ${burstClass} battle-burst-pop`} />
              )}
              {fx.switchOutSide === "player" && (
                <div className="pointer-events-none absolute w-8 h-8 rounded-full bg-red-500/80 border-2 border-white battle-burst-pop" />
              )}
              {fx.critFlashSide === "player" && (
                <span className="pointer-events-none absolute -top-3 text-xs font-black text-amber-400 tracking-wider battle-dmg-float">
                  CRITICAL!
                </span>
              )}
              {fx.floatingDamage?.side === "player" && (
                <span
                  className={`pointer-events-none absolute -top-1 font-mono font-black battle-dmg-float ${
                    fx.floatingDamage.isCrit ? "text-xl text-amber-400" : "text-base text-red-500"
                  }`}
                >
                  -{fx.floatingDamage.amount}
                </span>
              )}
              {fx.missSide === "player" && (
                <span className="pointer-events-none absolute -top-1 font-mono font-black text-sm text-slate-400 battle-dmg-float">
                  MISS
                </span>
              )}
            </div>

            <div className="bg-slate-50 dark:bg-[#1a1e2b] border border-slate-200 dark:border-white/[0.08] px-3 py-2 rounded-xl max-w-[58%] w-full shadow-sm">
              <div className="flex items-center justify-between space-x-2">
                <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                  {activePlayerMon.name}
                </span>
                <span className="text-[10px] font-mono font-bold text-violet-500">
                  Lv.{activePlayerMon.level}
                </span>
              </div>
              <div className="mt-1 space-y-1">
                <div className="flex justify-between text-[9px] font-mono font-semibold text-slate-400">
                  <span>HP</span>
                  <span>{Math.max(0, shownPlayerHp)}/{activePlayerMon.max_hp}</span>
                </div>
                <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-[600ms] ease-out ${
                      shownPlayerHp / activePlayerMon.max_hp > 0.5
                        ? "bg-emerald-500"
                        : shownPlayerHp / activePlayerMon.max_hp > 0.2
                        ? "bg-amber-500"
                        : "bg-red-500"
                    }`}
                    style={{
                      width: `${Math.max(0, (shownPlayerHp / activePlayerMon.max_hp) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* COMBAT ACTIONS (4 MOVES) OR BATTLE RESULT */}
        {isAnimating || battle.status === "IN_PROGRESS" || battle.status === "AWAITING_SWITCH" ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              {(activePlayerMon.moves || []).map((move, idx) => {
                const typeStyle = TYPE_COLORS[move.type || "Normal"] || TYPE_COLORS.Normal;
                const multiplier = getTypeEffectiveness(move.type, activeOpponentMon.types);

                return (
                  <button
                    key={idx}
                    data-sound="slide" onClick={() => handleMoveClick(idx)}
                    disabled={
                      isActionLoading ||
                      isAnimating ||
                      battle.status !== "IN_PROGRESS" ||
                      activePlayerMon.hp <= 0
                    }
                    className="duel-pane duel-move p-3 rounded-xl bg-white dark:bg-[#141721] border border-slate-200 dark:border-white/[0.08] flex flex-col justify-between hover:border-violet-500/50 active:scale-95 disabled:opacity-50 text-left transition-all shadow-sm group"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                        {move.name}
                      </span>
                      <span className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded border ${typeStyle}`}>
                        {move.type || "Normal"}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span>PWR {move.power}</span>
                      <span>ACC {Math.round(move.accuracy * 100)}%</span><b data-strong={multiplier > 1}>×{multiplier}</b>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex space-x-2">
              <button
                data-sound="tap" onClick={() => setShowSwitchModal(true)}
                disabled={isActionLoading || isAnimating}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 bg-slate-100 dark:bg-[#1a1e2b] border border-slate-200 dark:border-white/[0.08] text-violet-600 dark:text-violet-400 disabled:opacity-50 active:scale-95 transition"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Switch Pokémon</span>
              </button>
              {(battle.last_events?.length ?? 0) > 0 && (
                <button
                  onClick={() => setReplaySeed((s) => s + 1)}
                  disabled={isActionLoading || isAnimating}
                  className="px-3 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#1a1e2b] border border-slate-200 dark:border-white/[0.08] text-amber-500 disabled:opacity-50 active:scale-95 transition"
                >
                  Replay last turn
                </button>
              )}
            </div>
          </div>
        ) : (
          /* RESULT CARD */
          <div className="duel-pane relative overflow-hidden bg-white dark:bg-[#141721] border border-slate-200 dark:border-white/[0.08] rounded-2xl p-6 text-center space-y-3 shadow-md animate-fade-in">
            {battle.status === "VICTORY" && (
              <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-around text-lg">
                <span className="battle-confetti-pop">✨</span>
                <span className="battle-confetti-pop">🎉</span>
                <span className="battle-confetti-pop">⭐</span>
                <span className="battle-confetti-pop">✨</span>
              </div>
            )}
            <div className="text-4xl">
              {battle.status === "VICTORY" ? "🏆" : "💥"}
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              {battle.status === "VICTORY" ? "Duel Victory!" : "Defeat in Duel"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {battle.status === "VICTORY"
                ? battle.reward_capped
                  ? `You defeated ${battle.opponent_name}! Daily duel reward limit reached.`
                  : "You defeated " + battle.opponent_name + "! +" + (battle.rewards?.coins ?? 0) + " coins"
                : `${battle.opponent_name}'s Pokémon overcame your team.`}
            </p>
            <button
              onClick={() => {
                triggerTelegramHaptic("medium");
                onCloseBattle();
              }}
              className="btn-gold w-full py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider"
            >
              Continue
            </button>
          </div>
        )}

        {/* COMBAT LOG */}
        <div className="duel-pane p-3 rounded-2xl space-y-1.5 max-h-32 overflow-y-auto text-xs font-mono shadow-sm">
          <span className="text-[10px] uppercase font-bold text-slate-400 block pb-1 border-b border-slate-100 dark:border-white/5">
            Battle Chronicle
          </span>
          {battle.combat_log.map((log, i) => (
            <div key={i} className="text-[11px] text-slate-600 dark:text-slate-300 leading-tight">
              {log}
            </div>
          ))}
          <div ref={logEndRef} />
        </div>

        {/* SWITCH MODAL (auto-opens on AWAITING_SWITCH after animation finishes, with no cancel button) */}
        {(showSwitchModal || (!isAnimating && battle.status === "AWAITING_SWITCH")) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
            <div className="bg-white dark:bg-[#141721] border border-slate-200 dark:border-white/[0.08] w-full max-w-sm rounded-2xl p-4 space-y-3 shadow-2xl">
              <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-white/10">
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                  {battle.status === "AWAITING_SWITCH"
                    ? "Choose Next Pokémon"
                    : "Switch Active Pokémon"}
                </h4>
                {battle.status !== "AWAITING_SWITCH" && (
                  <button
                    onClick={() => setShowSwitchModal(false)}
                    className="p-1 rounded-full text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {battle.player_team.map((mon, idx) => (
                  <button
                    key={`${mon.id}-${idx}`}
                    disabled={
                      isActionLoading ||
                      isAnimating ||
                      idx === battle.player_active_idx ||
                      mon.hp <= 0
                    }
                    onClick={async () => {
                      triggerTelegramHaptic("medium");
                      setShowSwitchModal(false);
                      await onSwitch(idx);
                    }}
                    className="w-full p-2.5 rounded-xl flex items-center justify-between bg-slate-50 dark:bg-[#1a1e2b] border border-slate-200 dark:border-white/[0.08] disabled:opacity-40 active:scale-95 transition"
                  >
                    <div className="flex items-center space-x-2.5">
                      <div className="duel-mini"><Portrait mon={mon}/></div>
                      <div className="text-left">
                        <span className="font-bold text-xs text-slate-900 dark:text-white block">
                          {mon.name}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          HP {Math.max(0, mon.hp)}/{mon.max_hp}
                        </span>
                      </div>
                    </div>
                    {idx === battle.player_active_idx && (
                      <span className="text-[10px] font-bold text-violet-500">Active</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
  const candidates = roster.filter(mon =>
    [mon.name, mon.nickname, ...mon.types].join(" ").toLowerCase().includes(searchQuery.trim().toLowerCase())
  );
  return (
    <section className="trainer-section duel">
      <header className="duel-banner">
        <span><Swords size={16}/> FREE DUEL</span>
        <h1>Battle arena</h1>
        <p>Face a computer-controlled rival.</p>
        <strong>{player?.pvp_wins ?? 0} wins · {player?.pvp_losses ?? 0} losses</strong>
      </header>
      <div className="duel-heading"><h2>Your squad</h2><b>{selectedSquad.length} / 3</b></div>
      <div className="duel-slots">
        {[0,1,2].map(i => {
          const mon = selectedSquad[i];
          return <button key={i} data-sound="tap" aria-pressed={editingSlot === i}
            disabled={isActionLoading || i > selectedSquad.length || (!mon && roster.length <= i)}
            onClick={() => {setEditingSlot(editingSlot === i ? null : i);setSearchQuery("");}}>
            <small>{i === 0 ? "Lead" : "Slot " + (i+1)}</small>
            {mon ? <><Portrait mon={mon}/><strong>{mon.nickname || mon.name}</strong><small>Lv. {mon.level} · {mon.types[0]}</small></> :
              <><Plus/><strong>Empty</strong></>}
          </button>
        })}
      </div>
      {editingSlot !== null && <section className="duel-pane duel-picker">
        <div className="duel-heading"><h2>Choose slot {editingSlot+1}</h2>
          <button aria-label="Close selection" onClick={()=>setEditingSlot(null)}><X/></button>
        </div>
        <label className="search-field"><Search size={18}/><input value={searchQuery} placeholder="Search name or type" onChange={e=>setSearchQuery(e.target.value)}/></label>
        {selectedSquad[editingSlot] && selectedSquad.length > 1 &&
          <button data-sound="tap" onClick={()=>saveTeam(selectedSquad.filter((_,i)=>i!==editingSlot))}>Remove from squad</button>}
        <div>
          {candidates.map(mon => {
            const slot=selectedSquad.findIndex(m=>keyOf(m)===keyOf(mon));
            return <button key={keyOf(mon)} data-sound="tap" onClick={()=>{
              const next = [...selectedSquad];
              if (slot >= 0) next.splice(slot,1,selectedSquad[editingSlot] ?? mon);
              next[editingSlot]=mon;
              saveTeam(next);
            }} disabled={slot >= 0 && !selectedSquad[editingSlot]}>
              <Portrait mon={mon}/><strong>{mon.nickname || mon.name}</strong>
              <small>{slot>=0 ? "Slot "+(slot+1) : "Lv. "+mon.level} · {mon.types[0]}</small>
            </button>
          })}
          {!candidates.length && <p>No matches found.</p>}
        </div>
      </section>}
      {editingSlot === null && <>
        <p>{roster.length ? "Tap a slot to change your team. Your lead goes first." : "Catch a Pokémon in Telegram to start your first duel."}</p>
        <button className="duel-start" data-sound="reveal" disabled={!selectedSquad.length || isActionLoading}
          onClick={()=>void onStartBattle(selectedSquad)}>
          <Swords/> {isActionLoading ? "Preparing arena…" : "Start free battle"}
        </button>
        <section className="duel-pane duel-guide">
          <h2>How to play</h2>
          <p>Choose a move each turn. A ×2 hit deals double damage. Switch teammates to change the matchup.</p>
          <p>Win by knocking out the rival squad. You never spend coins to play.</p>
        </section>
      </>}
    </section>
  );
};
