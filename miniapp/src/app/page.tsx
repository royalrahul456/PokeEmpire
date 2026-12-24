"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  BotQuest,
  mergePlayerSnapshot,
  NavTab,
  PlayerProfile,
  PlayerSnapshot,
  PokemonItem,
  PvpDuelSession,
} from "@/types";
import { AccountScreen, TrainerHeader } from "@/components/TrainerUI";
import { lazy, Suspense } from "react";
const Collection = lazy(() => import("@/components/Collection").then(m=>({default:m.Collection})));
import { RankPath } from "@/components/Insignia";
import { Navigation } from "@/components/Navigation";
import { HomeTab } from "@/components/HomeTab";
import { BattleTab } from "@/components/BattleTab";
const GuildTab=lazy(()=>import("@/components/GuildTab").then(m=>({default:m.GuildTab})));
const LeaderboardTab=lazy(()=>import("@/components/LeaderboardTab").then(m=>({default:m.LeaderboardTab})));
const ProfileTab=lazy(()=>import("@/components/ProfileTab").then(m=>({default:m.ProfileTab})));
import { withDeadline } from "@/lib/requestDeadline";
import { LoadingScreen } from "@/components/LoadingScreen";
import { TrainerShell } from "@/components/TrainerShell";
import { apiFetch, AuthBlockReason } from "@/lib/api";
import {
  getTelegramWebApp,
  triggerTelegramHaptic,
} from "@/lib/telegram";

const FreeArena=lazy(()=>import("@/components/FreeArena"));

const subscribe=()=>()=>{};
export default function PokeEmpireMiniApp(){
  const hydrated=React.useSyncExternalStore(subscribe,()=>true,()=>false);
  if(!hydrated)return <LoadingScreen/>;
  return <Entry/>;
}

function Entry(){
  const [room,setRoom]=useState<string|null>(()=>{
    const start=new URLSearchParams(getTelegramWebApp()?.initData??"").get("start_param")||new URLSearchParams(window.location.search).get("tgWebAppStartParam")||"";
    if(start==="pvp")return "";
    return /^pvp_[a-zA-Z0-9_-]{12,48}$/.test(start)?start.slice(4):null;
  });
  const close=useCallback(()=>setRoom(null),[]);
  const open=useCallback(()=>{window.scrollTo(0,0);setRoom("");},[]);
  if(room!==null)return <Suspense fallback={<LoadingScreen/>}><FreeArena room={room} close={close}/></Suspense>;
  return <Dashboard openArena={open}/>;
}

function Dashboard({openArena}:{openArena:()=>void}) {
  const [startDex, setStartDex] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [rosterError, setRosterError] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const [player, setPlayer] = useState<PlayerProfile | null>(null);
  const [quests, setQuests] = useState<BotQuest[]>([]);
  const [roster, setRoster] = useState<PokemonItem[]>([]);
  const [battle, setBattle] = useState<PvpDuelSession | null>(null);
  const [stage,setStage]=useState<"connect"|"profile"|"sync">("connect");
  const [loading, setLoading] = useState(true);
  const [serverError, setServerError] = useState(false);
  const [notRegistered, setNotRegistered] = useState(false);
  const [authBlock, setAuthBlock] = useState<AuthBlockReason | null>(null);
  const [isClaiming, setIsClaiming] = useState(false);
  const [isBattleActionLoading, setIsBattleActionLoading] = useState(false);
  const [showForfeitConfirm, setShowForfeitConfirm] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>("");

  const navigate = (tab: NavTab) => {
    setCollectionOpen(false);
    setActiveTab(tab);
    window.scrollTo(0, 0);
  };

  const openCollection = (dex = false) => {
    setStartDex(dex);
    triggerTelegramHaptic("light");
    setCollectionOpen(true);
    window.scrollTo(0, 0);
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 3500);
  };

  // Load User Pokemon Roster
  const loadUserData = useCallback(async () => {
    try {
      const data=await withDeadline(async signal=>{
        const res=await apiFetch("/api/pokemon",{signal});
        if(!res.ok)throw new Error("Collection unavailable");
        return res.json();
      });
      if (!Array.isArray(data.roster)) throw new Error("Invalid collection");
      setRoster(data.roster);
      setRosterError(false);
    } catch (e) {
      setRosterError(true);
      console.warn("Error loading user pokemon:", e);
    }
  }, []);

  const refreshPlayer = useCallback(async () => {
    try {
      const data=await withDeadline(async signal=>{
        const res = await apiFetch("/api/player",{signal});
        if (!res.ok) throw new Error("Trainer unavailable");
        return res.json();
      });
      if (data.player) {
        setServerError(false);
        setPlayer(data.player);
      }
      if (Array.isArray(data.quests)) {
        setQuests(data.quests);
      }
    } catch {
      setServerError(true);
    }
  }, []);

  const initApp = useCallback(async () => {
    setLoading(true);
    setServerError(false);
    setNotRegistered(false);
    setStage("connect");
    const tg = getTelegramWebApp();
    const initData = tg?.initData || "";
    if (tg) {
      try {
        tg.ready();
        tg.expand();
      } catch (e) {
        console.warn("Telegram SDK initialization note:", e);
      }
    }

    let release:ReturnType<typeof setTimeout>|undefined;
    try {
      const {status,ok,authData}=await withDeadline(async signal=>{
        const res=await apiFetch("/api/auth/verify", {
          method:"POST", signal, headers:{"Content-Type":"application/json"},
          body:JSON.stringify({init_data:initData}),
        });
        setStage("profile");
        return {status:res.status,ok:res.ok,authData:await res.json()};
      },15000);
      if(!ok){
        if(status===404 && authData?.error==="not_registered") setNotRegistered(true);
        else setServerError(true);
        return;
      }
      if (authData?.player) {
        setStage("sync");
        // Once authenticated, slow background data must not hold the splash open.
        release=setTimeout(()=>setLoading(false),4000);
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
      clearTimeout(release);
      setLoading(false);
    }
  }, [loadUserData, refreshPlayer]);

  // 1. Initial Authentication & Telegram WebApp Initialization (run once on mount)
  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    const t = setTimeout(() => {
      didInitRef.current = true;
      void initApp();
    }, 0);
    return () => clearTimeout(t);
  }, [initApp]);

  const trainerId = player?.id;
  const lastLevel = useRef(0);
  const [levelUp,celebrate] = useState(0);
  useEffect(()=>{
    const level=player?.level??0;
    const raised=lastLevel.current>0 && level>lastLevel.current;
    lastLevel.current=level;
    if(!raised)return;
    const enter=setTimeout(()=>{ celebrate(level);triggerTelegramHaptic("success"); },0);
    const leave=setTimeout(()=>celebrate(0),2900);
    return ()=>{clearTimeout(enter);clearTimeout(leave);};
  },[player?.level]);

  // 1b. Refresh player on focus (visibilitychange) and every 30s while open
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible" && trainerId) {
        void refreshPlayer();
        void loadUserData();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && trainerId) {
        void refreshPlayer();
      }
    }, 30000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(timer);
    };
  }, [trainerId, refreshPlayer, loadUserData]);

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
    } else if (collectionOpen || activeTab !== "home") {
      tg.BackButton.show();
      const handleBack = () => {
        navigate(collectionOpen ? activeTab : "home");
      };
      tg.BackButton.onClick(handleBack);
      return () => {
        tg.BackButton?.offClick(handleBack);
      };
    } else {
      tg.BackButton.hide();
    }
  }, [battle, activeTab, collectionOpen]);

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
          next_daily_seconds: 86400,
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
  const handleStartBattle = async (customTeam?: PokemonItem[]) => {
    if (!player || isBattleActionLoading) return;
    triggerTelegramHaptic("medium");

    const teamToSend = customTeam && customTeam.length > 0 ? customTeam : roster.slice(0, 3);
    if (teamToSend.length === 0) {
      showToast("⚠️ You need at least 1 Pokémon to battle!");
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

  if (authBlock === "banned") {
    return <AccountScreen title="Account restricted"><p>This account can’t access PokéEmpire.</p></AccountScreen>;
  }

  const botUsername = process.env.NEXT_PUBLIC_BOT_USERNAME || "PokeEmpireBot";
  const openBot = () => {
    const botUrl = `https://t.me/${botUsername}`;
    const tg = getTelegramWebApp();
    if (tg?.openTelegramLink) tg.openTelegramLink(botUrl);
    else window.open(botUrl, "_blank", "noopener,noreferrer");
  };

  if (authBlock === "expired") {
    return (
      <AccountScreen title="Session expired">
        <p>Reopen the mini app from the bot to sign in again.</p>
        <button onClick={openBot}>Open @{botUsername}</button>
      </AccountScreen>
    );
  }

  if (loading) return <LoadingScreen stage={stage} />;

  if (!player) {
    const needsTelegram = notRegistered || !getTelegramWebApp()?.initData;
    return (
      <AccountScreen title={needsTelegram ? "Welcome to PokéEmpire" : "Connection lost"}>
        <p>{notRegistered
          ? `Send /start to @${botUsername}, then return here.`
          : needsTelegram ? "Open the mini app in Telegram to see your collection, quests and guild."
          : "We couldn’t load your trainer profile. Check your connection and try again."}</p>
        {needsTelegram && <button onClick={openBot}>Open @{botUsername}</button>}
        <button onClick={() => void initApp()}>Try again</button>
      </AccountScreen>
    );
  }

  return (
    <TrainerShell view={collectionOpen ? "collection" : activeTab}>
      <TrainerHeader player={player} onHome={() => { if (!battle) navigate("home"); }}>
        {!battle && <Navigation activeTab={activeTab} onTabChange={navigate} photo={player.avatar_url} />}
      </TrainerHeader>

      {levelUp>0 && <div role="status" className="trainer-toast level-pop">✦ Level {levelUp} reached! ✦</div>}
      {toastMessage && <div role="status" className="trainer-toast">{toastMessage}</div>}

      <main key={collectionOpen ? "collection" : activeTab} className={`trainer-main ${activeTab === "home" && !collectionOpen ? "dashboard" : "subpage"}`}>
        {serverError && !battle && (
          <p role="status" className="sync-error">
            Your progress may be out of date.
            <button onClick={() => void refreshPlayer()}>Refresh</button>
          </p>
        )}
        {collectionOpen ? (
          <Suspense fallback={<p role="status">Opening collection…</p>}><Collection startDex={startDex} roster={roster} error={rosterError} onRetry={loadUserData} onBack={() => navigate(activeTab)} /></Suspense>
        ) : activeTab === "home" ? (
          <HomeTab
            player={player}
            quests={quests}
            onNavigate={(tab) => {
              triggerTelegramHaptic("light");
              navigate(tab);
            }}
            onPvp={openArena}
            onDex={()=>openCollection(true)}
            onCollection={()=>openCollection()}
            onClaimDaily={handleClaimDaily}
            isClaiming={isClaiming}
          />
        ) : null}

        {activeTab === "battle" && !battle && <button className="arena-launch" onClick={openArena}>
          <span><strong>⚔ Live 3v3 · Play a friend</strong><small>Join by room code or find a trainer online</small></span>
        </button>}
        {activeTab === "battle" && !battle && <RankPath wins={player.pvp_wins} />}
        {activeTab === "battle" && (
          <BattleTab
            player={player}
            roster={roster}
            battle={battle}
            onStartBattle={handleStartBattle}
            onAttack={handleAttack}
            onSwitch={handleSwitch}
            onForfeit={() => setShowForfeitConfirm(true)}
            onCloseBattle={() => setBattle(null)}
            isActionLoading={isBattleActionLoading}
          />
        )}

        <Suspense fallback={<div className="dex-loading" role="status">Opening tab…</div>}>
        {!collectionOpen && activeTab === "guild" && (
          <GuildTab player={player} onRefreshPlayer={refreshPlayer} />
        )}

        {!collectionOpen && activeTab === "leaderboard" && (
          <LeaderboardTab player={player} />
        )}

        {!collectionOpen && activeTab === "profile" && (
          <ProfileTab onCollection={()=>openCollection()} player={player} roster={roster} onRefreshPlayer={async()=>{await Promise.all([refreshPlayer(),loadUserData()]);}} />
        )}
        </Suspense>
      </main>

      {/* FORFEIT CONFIRMATION MODAL */}
      {showForfeitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-xs rounded-2xl p-5 space-y-4 bg-white dark:bg-[#121e39] border border-slate-200 dark:border-white/10 shadow-2xl text-center">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Forfeit this duel?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              This duel will count as a loss. Your coins are safe.
            </p>
            <div className="flex space-x-2">
              <button
                onClick={() => setShowForfeitConfirm(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#1a1e2b] border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 active:scale-95 transition"
              >
                Keep fighting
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
    </TrainerShell>
  );
}
