"use client";

import React from "react";
import { BotQuest, PlayerProfile, NavTab } from "@/types";
import { Swords, Backpack, Shield, Trophy, Flame } from "lucide-react";
import { triggerTelegramHaptic } from "@/lib/telegram";
import { MYSTERY_BOXES } from "@/lib/battleEngine";
import { displayName } from "@/lib/text";
import { CoinIcon, GemIcon, BallIcon } from "./Icons";

interface HomeTabProps {
  player: PlayerProfile | null;
  quests: BotQuest[];
  onNavigate: (tab: NavTab) => void;
  onClaimDaily: () => Promise<void>;
  isClaiming: boolean;
}

const BOX_COLORS: Record<string, string> = {
  Common: "#9aa9b8",
  Rare: "#4fa3d1",
  Epic: "#2fb7b1",
  Legendary: "#f4c13a",
  Mythical: "#e8412f",
};

function boxColor(id: string): string {
  const tier = id.replace("buy_box_", "");
  return BOX_COLORS[tier] ?? "#9aa9b8";
}

function formatWait(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  player,
  quests,
  onNavigate,
  onClaimDaily,
  isClaiming,
}) => {
  const level = player?.level ?? 1;
  const xp = player?.xp ?? 0;
  const nextXp = Math.max(1, player?.next_level_xp ?? 200);
  const filledNotches = Math.min(10, Math.floor((xp / nextXp) * 10));
  const streak = player?.current_streak ?? 0;
  const shownQuests = quests.slice(0, 3);
  const doneQuests = quests.filter((q) => q.completed).length;

  const go = (tab: NavTab) => {
    triggerTelegramHaptic("light");
    onNavigate(tab);
  };

  return (
    <div className="space-y-5 pb-28">
      {/* TRAINER LICENCE */}
      <section className="licence" aria-label="Trainer licence">
        <div className="licence-band">
          <span>PokéEmpire trainer licence</span>
          {player?.id ? <span className="font-mono">No. {String(player.id).slice(-6)}</span> : null}
        </div>

        <div className="flex items-start gap-3.5 px-3.5 pt-3.5">
          <img
            src={player?.avatar_url || "/profile-avatar.png"}
            alt=""
            className="licence-photo shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-xl font-bold leading-tight text-slate-900 dark:text-white">
                {displayName(player?.nickname, player?.username)}
              </h2>
              {player?.is_vip && (
                <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                  VIP
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-sm text-slate-500 dark:text-slate-400">
              {player?.guild_tag
                ? `${player.guild_name} [${player.guild_tag}]`
                : "No guild yet"}
            </p>
          </div>
          <div className="text-right leading-none">
            <div className="font-mono text-4xl font-bold text-slate-900 dark:text-white">{level}</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Level</div>
          </div>
        </div>

        <div className="px-3.5 pt-4">
          <div className="xp-notches" role="img" aria-label={`${xp} of ${nextXp} experience`}>
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i} data-on={i < filledNotches} />
            ))}
          </div>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono text-slate-700 dark:text-slate-200">
              {Math.max(0, nextXp - xp).toLocaleString()} XP
            </span>{" "}
            to level {level + 1}
          </p>
        </div>

        <div className="ledger mt-3.5 border-t" style={{ borderColor: "var(--hairline)" }}>
          <div>
            <div className="flex items-center gap-1.5 font-mono text-base font-semibold text-slate-900 dark:text-white">
              <CoinIcon size={14} />
              {(player?.coins ?? 0).toLocaleString()}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Coins</div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 font-mono text-base font-semibold text-slate-900 dark:text-white">
              <GemIcon size={14} />
              {(player?.gems ?? 0).toLocaleString()}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">PokéGems</div>
          </div>
          <div>
            <div className="font-mono text-base font-semibold text-slate-900 dark:text-white">
              {(player?.pokemon_count ?? 0).toLocaleString()}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Pokémon</div>
          </div>
        </div>
      </section>

      {/* DAILY REWARD */}
      <section className="liquid-glass flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Daily reward</h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            {player?.can_claim_daily ? (
              <>
                {streak > 0 && (
                  <>
                    <Flame className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                    <span>{streak}-day streak.</span>
                  </>
                )}
                <span>Pays 250 to 550 coins.</span>
              </>
            ) : (
              <span>Next claim in {formatWait(player?.next_daily_seconds ?? 0)}.</span>
            )}
          </p>
        </div>

        {player?.can_claim_daily ? (
          <button
            onClick={() => {
              triggerTelegramHaptic("medium");
              void onClaimDaily();
            }}
            disabled={isClaiming}
            className="btn-gold shrink-0 px-4 py-2 text-sm disabled:opacity-50"
          >
            {isClaiming ? "Claiming…" : "Claim coins"}
          </button>
        ) : (
          <span className="shrink-0 text-sm font-medium text-slate-500 dark:text-slate-400">
            Claimed today
          </span>
        )}
      </section>

      {/* SHORTCUTS */}
      <nav className="liquid-glass grid grid-cols-4 rounded-2xl" aria-label="Shortcuts">
        {[
          { tab: "battle" as NavTab, label: "Duel", Icon: Swords },
          { tab: "profile" as NavTab, label: "Collection", Icon: Backpack },
          { tab: "guild" as NavTab, label: "Guild", Icon: Shield },
          { tab: "leaderboard" as NavTab, label: "Ranks", Icon: Trophy },
        ].map(({ tab, label, Icon }, i) => (
          <button
            key={tab}
            onClick={() => go(tab)}
            className="flex flex-col items-center gap-1.5 py-3.5 text-slate-800 dark:text-slate-200"
            style={i > 0 ? { borderLeft: "1px solid var(--hairline)" } : undefined}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-medium">{label}</span>
          </button>
        ))}
      </nav>

      {/* QUESTS */}
      <section>
        <div className="mb-2 flex items-baseline justify-between px-0.5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">Quests</h3>
          {quests.length > 0 && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {doneQuests} of {quests.length} done
            </span>
          )}
        </div>

        <div className="liquid-glass panel-rows rounded-2xl">
          {shownQuests.length === 0 ? (
            <p className="px-4 py-4 text-sm text-slate-500 dark:text-slate-400">
              No quests yet. Send /quests to the bot to get today&apos;s set.
            </p>
          ) : (
            shownQuests.map((quest) => {
              const pct = Math.min(100, (quest.current_amount / Math.max(1, quest.target_amount)) * 100);
              return (
                <div key={quest.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <h4 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {quest.name}
                      </h4>
                      <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                        {quest.type === "weekly" ? "Weekly" : "Daily"}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2.5">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full rounded-full bg-violet-500" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {quest.current_amount}/{quest.target_amount}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="flex items-center justify-end gap-1 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                      +{quest.reward_coins.toLocaleString()}
                      <CoinIcon size={13} />
                    </div>
                    <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      +{quest.reward_xp} XP
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* MYSTERY BOXES */}
      <section>
        <div className="mb-2 flex items-baseline justify-between px-0.5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">Mystery boxes</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">Buy with /shop in the bot</span>
        </div>

        <div className="liquid-glass panel-rows rounded-2xl">
          {MYSTERY_BOXES.slice(0, 4).map((box) => (
            <div key={box.id} className="flex items-center gap-3 px-4 py-3">
              <BallIcon size={22} color={boxColor(box.id)} />
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{box.name}</h4>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">{box.description}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                <CoinIcon size={13} />
                {box.price.toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
