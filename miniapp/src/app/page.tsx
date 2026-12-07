"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  BotQuest,
  mergePlayerSnapshot,
  NavTab,
  PlayerProfile,
  PlayerSnapshot,
  PokemonItem,
  PvpDuelSession,
} from "@/types";
import { Navigation } from "@/components/Navigation";
import { HomeTab } from "@/components/HomeTab";
import { BattleTab } from "@/components/BattleTab";
import { GuildTab } from "@/components/GuildTab";
import { LeaderboardTab } from "@/components/LeaderboardTab";
import { ProfileTab } from "@/components/ProfileTab";
import { LoadingScreen } from "@/components/LoadingScreen";
import { LiquidGlassScene } from "@/components/LiquidGlass";
import { apiFetch, AuthBlockReason } from "@/lib/api";
import {
  getTelegramWebApp,
  triggerTelegramHaptic,
} from "@/lib/telegram";
import { displayName, initial } from "@/lib/text";
import { useTheme } from "@/lib/themeContext";
import { Palette } from "lucide-react";

export default function PokeEmpireMiniApp() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const [player, setPlayer] = useState<PlayerProfile | null>(null);
  const [quests, setQuests] = useState<BotQuest[]>([]);
  const [roster, setRoster] = useState<PokemonItem[]>([]);
  const [battle, setBattle] = useState<PvpDuelSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverError, setServerError] = useState(false);
  const [notRegistered, setNotRegistered] = useState(false);
  const [authBlock, setAuthBlock] = useState<AuthBlockReason | null>(null);
  const [isClaiming, setIsClaiming] = useState(false);
  const [isBattleActionLoading, setIsBattleActionLoading] = useState(false);
  const [showForfeitConfirm, setShowForfeitConfirm] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>("");
  const [telegramPhoto, setTelegramPhoto] = useState<string | null>(null);
  const [greeting, setGreeting] = useState<string>("Good Morning!");

  // Dynamic Greeting based on time of day
  useEffect(() => {
    const updateGreeting = () => {
      const hour = new Date().getHours();
      if (hour >= 5 && hour < 12) {
        setGreeting("Good Morning!");
      } else if (hour >= 12 && hour < 17) {
        setGreeting("Good Afternoon!");
      } else if (hour >= 17 && hour < 22) {
        setGreeting("Good Evening!");
      } else {
        setGreeting("Good Night!");
      }
    };
    updateGreeting();
    const interval = setInterval(updateGreeting, 60000);
    return () => clearInterval(interval);
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 3500);
  };

  // Load User Pokemon Roster
  const loadUserData = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/pokemon`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.roster) setRoster(data.roster);
    } catch (e) {
      console.warn("Error loading user pokemon:", e);
    }
  }, []);

  const refreshPlayer = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/player`);
      if (!res.ok) {
        if (res.status >= 500) setServerError(true);
        return;
      }
      const data = await res.json();
      if (data.player) {
        setServerError(false);
        setPlayer((prev) => ({
          ...data.player,
          avatar_url: telegramPhoto || data.player.avatar_url || prev?.avatar_url,
        }));
      }
      if (Array.isArray(data.quests)) {
        setQuests(data.quests);
      }
    } catch {
      setServerError(true);
    }
  }, [telegramPhoto]);

  const initApp = useCallback(async () => {
    setLoading(true);
    setServerError(false);
    setNotRegistered(false);
    const tg = getTelegramWebApp();

    let initData = "";
    if (tg) {
      try {
        tg.expand();
        tg.ready();
        tg.setHeaderColor(resolvedTheme === "dark" ? "#06030c" : "#f5f6ff");
        tg.setBackgroundColor(resolvedTheme === "dark" ? "#06030c" : "#f5f6ff");
        initData = tg.initData || "";
      } catch (e) {
        console.warn("Telegram SDK initialization note:", e);
      }
    }

    try {
      const tgUser = tg?.initDataUnsafe?.user;
      const tgPhoto = tgUser?.photo_url;
      if (tgPhoto) {
        setTelegramPhoto(tgPhoto);
      }

      const authRes = await apiFetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ init_data: initData }),
      });

      if (!authRes.ok) {
        if (authRes.status === 404) {
          try {
            const errData = (await authRes.json()) as { error?: string };
            if (errData?.error === "not_registered") {
              setNotRegistered(true);
              return;
            }
          } catch {
            // ignore
          }
        }
        setServerError(true);
        return;
      }

      const authData = await authRes.json();
      if (authData.player) {
        if (tgPhoto) {
          authData.player.avatar_url = tgPhoto;
        }
        setPlayer(authData.player);
        await Promise.all([loadUserData(), refreshPlayer()]);

        try {
          const activeRes = await apiFetch("/api/battle/active");
          if (activeRes.ok) {
            const activeData = (await activeRes.json()) as {
              battle?: PvpDuelSession | null;
              player?: PlayerSnapshot | null;
            };
            if (activeData.player) {
              setPlayer((prev) => mergePlayerSnapshot(prev, activeData.player ?? null));
            }
            if (activeData.battle) {
              setBattle(activeData.battle);
              setActiveTab("battle");
            }
          }
        } catch {
          // Active battle check is best-effort on startup
        }
      } else {
        setServerError(true);
      }
    } catch (err) {
      console.error("Auth verify error:", err);
      setServerError(true);
    } finally {
      setLoading(false);
    }
  }, [loadUserData, refreshPlayer, resolvedTheme]);

  // 1. Initial Authentication & Telegram WebApp Initialization
  useEffect(() => {
    const t = setTimeout(() => {
      void initApp();
    }, 0);
    return () => clearTimeout(t);
  }, [initApp]);

  // 1b. Refresh player on focus (visibilitychange) and every 30s while open
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible" && player) {
        void refreshPlayer();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && player) {
        void refreshPlayer();
      }
    }, 30000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(timer);
    };
  }, [player, refreshPlayer]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<AuthBlockReason>;
      if (custom.detail === "banned" || custom.detail === "expired") {
        setAuthBlock(custom.detail);
      }
    };
    window.addEventListener("pokeempire:auth-state", handler);
    return () => window.removeEventListener("pokeempire:auth-state", handler);
  }, []);

  // 2. Telegram BackButton & ClosingConfirmation synchronization
  useEffect(() => {
    const tg = getTelegramWebApp();
    const isBattleActive =
      battle !== null &&
      (battle.status === "IN_PROGRESS" || battle.status === "AWAITING_SWITCH");

    if (isBattleActive) {
      tg?.enableClosingConfirmation?.();
    } else {
      tg?.disableClosingConfirmation?.();
    }

    if (!tg?.BackButton) {
      return () => {
        tg?.disableClosingConfirmation?.();
      };
    }

    if (isBattleActive) {
      tg.BackButton.show();
      const handleBack = () => {
        setShowForfeitConfirm(true);
      };
      tg.BackButton.onClick(handleBack);
      return () => {
        tg.BackButton?.offClick(handleBack);
        tg.disableClosingConfirmation?.();
      };
    } else if (battle) {
      tg.BackButton.show();
      const handleBack = () => {
        setBattle(null);
      };
      tg.BackButton.onClick(handleBack);
      return () => {
        tg.BackButton?.offClick(handleBack);
      };
    } else if (activeTab !== "home") {
      tg.BackButton.show();
      const handleBack = () => {
        setActiveTab("home");
      };
      tg.BackButton.onClick(handleBack);
      return () => {
        tg.BackButton?.offClick(handleBack);
      };
    } else {
      tg.BackButton.hide();
    }
  }, [battle, activeTab]);

  // Daily Claim
  const handleClaimDaily = async () => {
    if (!player || isClaiming) return;
    setIsClaiming(true);
    triggerTelegramHaptic("medium");

    try {
      const res = await apiFetch("/api/player/claim-daily", {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        triggerTelegramHaptic("success");
        showToast(data.message || "Daily reward claimed!");
        setPlayer({
          ...player,
          coins: Number(data.coins ?? player.coins + (data.reward_coins || 0)),
          gems: Number(data.gems ?? player.gems + (data.reward_gems || 0)),
          can_claim_daily: false,
          current_streak: Number(data.current_streak ?? player.current_streak + 1),
          best_streak: Number(data.best_streak ?? player.best_streak),
        });
      } else {
        triggerTelegramHaptic("error");
        showToast(data.error || "Could not claim daily reward");
      }
    } catch {
      triggerTelegramHaptic("error");
      showToast("Can't reach the server. Retry");
    } finally {
      setIsClaiming(false);
    }
  };

  const fetchActiveBattle = async () => {
    try {
      const res = await apiFetch("/api/battle/active");
      if (!res.ok) return;
      const data = (await res.json()) as {
        battle?: PvpDuelSession | null;
        player?: PlayerSnapshot | null;
      };
      if (data.player) {
        setPlayer((prev) => mergePlayerSnapshot(prev, data.player ?? null));
      }
      setBattle(data.battle ?? null);
    } catch {
      // ignore
    }
  };

  // Start Ghost / PvP Duel
  const handleStartBattle = async (bet: number, customTeam?: PokemonItem[]) => {
    if (!player || isBattleActionLoading) return;
    triggerTelegramHaptic("medium");

    const teamToSend = customTeam && customTeam.length > 0 ? customTeam : roster.slice(0, 3);
    if (teamToSend.length === 0) {
      showToast("⚠️ You need at least 1 Pokémon to battle!");
      return;
    }

    if (bet > player.coins) {
      showToast("⚠️ Insufficient coins for this wager!");
      return;
    }

    setIsBattleActionLoading(true);
    try {
      const res = await apiFetch("/api/battle/matchmake", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bet,
          team_ids: teamToSend.map((m) => m.raw_id ?? m.id),
        }),
      });

      const data = (await res.json()) as {
        battle?: PvpDuelSession;
        resumed?: boolean;
        player?: PlayerSnapshot | null;
        error?: string;
      };

      if (res.ok && data.battle) {
        if (data.player) {
          setPlayer((prev) => mergePlayerSnapshot(prev, data.player ?? null));
        }
        if (data.resumed) {
          showToast("⚔️ Resuming your active duel!");
        }
        setBattle(data.battle);
      } else {
        showToast(data.error || "Could not start battle");
      }
    } catch {
      showToast("Network error initiating duel");
    } finally {
      setIsBattleActionLoading(false);
    }
  };

  const dispatchBattleAction = async (
    payload: {
      action_type: "attack" | "switch" | "forfeit";
      move_index?: number;
      switch_idx?: number;
    },
    fallbackErrorMessage: string
  ) => {
    if (!battle || isBattleActionLoading) return;
    setIsBattleActionLoading(true);

    try {
      const res = await apiFetch("/api/battle/action", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          battle_id: battle.battle_id,
          turn: battle.turn,
          ...payload,
        }),
      });

      const data = (await res.json()) as {
        battle?: PvpDuelSession;
        player?: PlayerSnapshot | null;
        error?: string;
      };

      if (res.ok && data.battle) {
        setBattle(data.battle);
        if (data.player) {
          setPlayer((prev) => mergePlayerSnapshot(prev, data.player ?? null));
        }
        if (data.battle.status === "VICTORY") {
          triggerTelegramHaptic("success");
        } else if (data.battle.status === "DEFEAT") {
          triggerTelegramHaptic("error");
        }
      } else if (res.status === 409) {
        showToast(data.error || "Battle state synced");
        if (data.battle) {
          setBattle(data.battle);
        } else {
          await fetchActiveBattle();
        }
      } else if (res.status === 404 || res.status === 401 || res.status === 403) {
        showToast(data.error || "Battle session unavailable");
        await fetchActiveBattle();
      } else {
        showToast(data.error || fallbackErrorMessage);
      }
    } catch {
      showToast(fallbackErrorMessage);
    } finally {
      setIsBattleActionLoading(false);
    }
  };

  // Attack Action
  const handleAttack = async (moveIndex: number) => {
    if (!battle || battle.status !== "IN_PROGRESS") return;
    await dispatchBattleAction(
      { action_type: "attack", move_index: moveIndex },
      "Error executing move"
    );
  };

  // Switch Action
  const handleSwitch = async (switchIndex: number) => {
    if (!battle || (battle.status !== "IN_PROGRESS" && battle.status !== "AWAITING_SWITCH")) {
      return;
    }
    await dispatchBattleAction(
      { action_type: "switch", switch_idx: switchIndex },
      "Could not switch Pokémon"
    );
  };

  // Forfeit Action
  const handleForfeit = async () => {
    if (!battle) return;
    setShowForfeitConfirm(false);
    await dispatchBattleAction({ action_type: "forfeit" }, "Could not forfeit duel");
  };

  if (notRegistered) {
    const botUsername = process.env.NEXT_PUBLIC_BOT_USERNAME || "PokeEmpireBot";
    const botUrl = `https://t.me/${botUsername}`;
    const handleOpenBot = () => {
      const tg = getTelegramWebApp();
      if (tg?.openTelegramLink) {
        tg.openTelegramLink(botUrl);
      } else if (typeof window !== "undefined") {
        window.open(botUrl, "_blank", "noopener,noreferrer");
      }
    };
    return (
      <LiquidGlassScene className="w-full max-w-md min-h-screen flex flex-col items-center justify-center p-6 text-center bg-transparent">
        <div className="liquid-glass rounded-3xl p-6 space-y-4 max-w-xs w-full">
          <div className="text-4xl">⚡</div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Start the bot first
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Open @{botUsername} and send /start, then come back.
          </p>
          <div className="flex flex-col space-y-2 pt-1">
            <button
              onClick={handleOpenBot}
              className="btn-gold w-full py-2.5 rounded-xl text-xs font-bold"
            >
              Open @{botUsername}
            </button>
            <button
              onClick={() => void initApp()}
              className="glass-chip w-full py-2.5 rounded-xl text-xs font-bold border text-slate-700 dark:text-slate-200 active:scale-95 transition"
            >
              Retry
            </button>
          </div>
        </div>
      </LiquidGlassScene>
    );
  }

  if (authBlock === "banned") {
    return (
      <LiquidGlassScene className="w-full max-w-md min-h-screen flex flex-col items-center justify-center p-6 text-center bg-transparent">
        <div className="liquid-glass rounded-3xl p-6 space-y-3 max-w-xs w-full">
          <div className="text-4xl">🚫</div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Your account is restricted
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Access to PokéEmpire has been restricted for this account.
          </p>
        </div>
      </LiquidGlassScene>
    );
  }

  if (authBlock === "expired") {
    return (
      <LiquidGlassScene className="w-full max-w-md min-h-screen flex flex-col items-center justify-center p-6 text-center bg-transparent">
        <div className="liquid-glass rounded-3xl p-6 space-y-3 max-w-xs w-full">
          <div className="text-4xl">⏳</div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Session expired. Close and reopen the app.
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Your Telegram session token has expired. Please reopen the Mini App from the bot.
          </p>
        </div>
      </LiquidGlassScene>
    );
  }

  if (loading) {
    return <LoadingScreen />;
  }

  return (
    <LiquidGlassScene className="w-full max-w-md min-h-screen flex flex-col relative select-none overflow-x-hidden bg-transparent">
      {/* ============================================================== */}
      {/* TOP USER PROFILE & GREETING HEADER BAR                         */}
      {/* ============================================================== */}
      <header
        className="glass-header sticky top-0 z-40 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 flex items-center justify-between"
      >
        {/* Left: Circular Avatar + Dynamic Time Greeting + Trainer Name */}
        <div
          onClick={() => {
            triggerTelegramHaptic("light");
            setActiveTab("profile");
          }}
          className="flex items-center space-x-3 cursor-pointer group active:scale-98 transition-transform"
        >
          {/* Circular Telegram Avatar with clean subtle border */}
          <div className="relative w-10 h-10 rounded-full shrink-0">
            <div className="w-full h-full rounded-full overflow-hidden bg-gradient-to-br from-violet-600 to-indigo-600 border border-white/60 dark:border-white/20 shadow-md ring-2 ring-white/30 flex items-center justify-center text-white font-black text-sm">
              {telegramPhoto || player?.avatar_url ? (
                <img
                  src={telegramPhoto || player?.avatar_url}
                  alt={displayName(player?.nickname, player?.username)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{initial(displayName(player?.nickname, player?.username))}</span>
              )}
            </div>
            {/* Live Online Dot */}
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white/90 dark:border-[#1b1f33]" />
          </div>

          <div className="leading-tight">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {greeting}
            </div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center space-x-1.5 mt-0.5">
              <span>{displayName(player?.nickname, player?.username)}</span>
              {player?.is_vip && (
                <span className="bg-amber-400 text-slate-950 font-black text-[8px] px-1 py-0.2 rounded shadow-sm">
                  VIP
                </span>
              )}
            </h2>
          </div>
        </div>

        {/* Right: Currency Balance & Theme Palette Button (Search removed per request) */}
        <div className="flex items-center space-x-2 relative z-10">
          {/* Quick Currency Pill */}
          <div
            onClick={() => {
              triggerTelegramHaptic("light");
              setActiveTab("home");
            }}
            className="glass-chip px-3 py-1 rounded-full flex items-center space-x-1.5 text-xs font-bold font-mono cursor-pointer active:scale-95 transition-all border text-amber-700 dark:text-amber-300"
            title="Trainer Coins"
          >
            <span>🪙</span>
            <span>{(player?.coins ?? 0).toLocaleString()}</span>
          </div>

          {/* Circular Theme Palette Button */}
          <button
            onClick={() => {
              triggerTelegramHaptic("light");
              setTheme(resolvedTheme === "dark" ? "light" : "dark");
            }}
            className="glass-chip w-9 h-9 rounded-full flex items-center justify-center transition-all duration-200 active:scale-90 border text-slate-700 dark:text-slate-200"
            title="Switch Theme"
          >
            <Palette className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* TOAST POPUP NOTIFICATION */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 liquid-glass-accent px-4 py-2 rounded-2xl text-xs font-bold text-slate-900 dark:text-white animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

      {/* ============================================================== */}
      {/* PRIMARY TAB VIEWPORTS                                         */}
      {/* ============================================================== */}
      <div className="flex-1 p-3.5 relative z-10">
        {serverError && !player && (
          <div className="liquid-glass rounded-2xl p-6 text-center space-y-3 my-6">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Can&apos;t reach the server. Retry
            </p>
            <button
              onClick={() => void initApp()}
              className="px-4 py-2 rounded-xl text-xs font-black bg-violet-600 text-white active:scale-95 transition"
            >
              Retry
            </button>
          </div>
        )}

        {activeTab === "home" && (
          <HomeTab
            player={player}
            quests={quests}
            onNavigate={(tab) => {
              triggerTelegramHaptic("light");
              setActiveTab(tab);
            }}
            onClaimDaily={handleClaimDaily}
            isClaiming={isClaiming}
          />
        )}

        {activeTab === "battle" && (
          <BattleTab
            player={player}
            roster={roster}
            battle={battle}
            onStartBattle={handleStartBattle}
            onAttack={handleAttack}
            onSwitch={handleSwitch}
            onForfeit={handleForfeit}
            onCloseBattle={() => setBattle(null)}
            isActionLoading={isBattleActionLoading}
          />
        )}

        {activeTab === "guild" && (
          <GuildTab player={player} onRefreshPlayer={refreshPlayer} />
        )}

        {activeTab === "leaderboard" && (
          <LeaderboardTab player={player} />
        )}

        {activeTab === "profile" && (
          <ProfileTab player={player} roster={roster} onRefreshPlayer={refreshPlayer} />
        )}
      </div>

      {/* FORFEIT CONFIRMATION MODAL */}
      {showForfeitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-xs rounded-2xl p-5 space-y-4 border border-slate-200 dark:border-white/10 shadow-2xl text-center">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Forfeit this duel?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Forfeit this duel? You will lose your wager.
            </p>
            <div className="flex space-x-2">
              <button
                onClick={() => setShowForfeitConfirm(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#1a1e2b] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 active:scale-95 transition"
              >
                Stay in Duel
              </button>
              <button
                onClick={() => void handleForfeit()}
                disabled={isBattleActionLoading}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-red-500 text-white active:scale-95 disabled:opacity-50 transition"
              >
                Forfeit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* FLOATING 5-TAB NAVIGATION DOCK (Apple VisionOS LiquidGlass)     */}
      {/* ============================================================== */}
      {!battle && (
        <Navigation
          activeTab={activeTab}
          onTabChange={(tab) => setActiveTab(tab)}
        />
      )}
    </LiquidGlassScene>
  );
}
