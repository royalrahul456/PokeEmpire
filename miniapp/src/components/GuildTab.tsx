"use client";

import React, { useState, useEffect } from "react";
import { PlayerProfile, GuildData } from "@/types";
import {
  PlusCircle,
  Search,
  Crown,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Flag,
  X,
  Edit2
} from "lucide-react";
import { triggerTelegramHaptic } from "@/lib/telegram";
import { apiFetch } from "@/lib/api";
import { displayName, formatDate } from "@/lib/text";
import { CoinIcon } from "./Icons";
import { Avatar, Emblem } from "./TrainerUI";
import { GuildBoard } from "./Community";
import { withDeadline } from "@/lib/requestDeadline";
import { GuildCrest } from "./Insignia";
import { crests as GUILD_FLAG_PRESETS, findCrest } from "@/lib/crests";

const GUILD_FEE = 5000;

interface GuildTabProps {
  player: PlayerProfile | null;
  onRefreshPlayer: () => Promise<void>;
}


export const GuildTab: React.FC<GuildTabProps> = ({ player, onRefreshPlayer }) => {
  const [myGuild, setMyGuild] = useState<GuildData | null>(null);
  const [allGuilds, setAllGuilds] = useState<GuildData[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showFlagModal, setShowFlagModal] = useState(false);
  const picker = React.useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = picker.current;
    if (!showFlagModal || !dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    return () => dialog.close?.();
  }, [showFlagModal]);
  const [chosen, setChosen] = useState("");
  const [newGuildName, setNewGuildName] = useState("");
  const [newGuildTag, setNewGuildTag] = useState("");
  const [newGuildFlag, setNewGuildFlag] = useState("shield");
  const [actionMsg, setActionMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const playerId = player?.id;
  const fetchGuildData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      if (playerId) {
        const myData=await withDeadline(async signal=>{
          const res=await apiFetch("/api/guild/my",{signal,cache:"no-store"});
          if(!res.ok)throw new Error("Guild unavailable");
          return res.json();
        });
        if (myData.in_guild && myData.guild) {
          setMyGuild(myData.guild);
          return;
        } else {
          setMyGuild(null);
        }
      }

      const listData=await withDeadline(async signal=>{
        const res=await apiFetch("/api/guild/list",{signal});
        if(!res.ok)throw new Error("Guild directory unavailable");
        return res.json();
      });
      if (listData.guilds) {
        setAllGuilds(listData.guilds);
      }
    } catch (e) {
      setErrorMsg("Couldn’t load the guild directory.");
      console.warn("Error fetching guild data:", e);
    } finally {
      setLoading(false);
    }
  }, [playerId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchGuildData();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchGuildData]);

  const handleCreateGuild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!player) return;
    setSubmitting(true);
    setErrorMsg("");
    setActionMsg("");
    triggerTelegramHaptic("medium");

    try {
      const res = await apiFetch("/api/guild/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newGuildName,
          tag: newGuildTag,
          flag: newGuildFlag,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to create guild");
        triggerTelegramHaptic("error");
        return;
      }

      setActionMsg(data.message || "Guild created successfully!");
      triggerTelegramHaptic("success");
      setShowCreateModal(false);
      setNewGuildName("");
      setNewGuildTag("");
      await fetchGuildData();
      await onRefreshPlayer();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinGuild = async (guildId: number) => {
    if (!player) return;
    setErrorMsg("");
    setActionMsg("");
    triggerTelegramHaptic("medium");

    try {
      const res = await apiFetch("/api/guild/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guild_id: guildId,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to join guild");
        triggerTelegramHaptic("error");
        return;
      }

      setActionMsg("Successfully joined the guild!");
      triggerTelegramHaptic("success");
      await fetchGuildData();
      await onRefreshPlayer();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error joining guild");
    }
  };

  // Change Animated Guild Flag
  const handleUpdateFlag = async (flagId: string) => {
    if (!player || !myGuild || submitting) return;
    setActionMsg("");
    setErrorMsg("");
    triggerTelegramHaptic("medium");
    setSubmitting(true);

    try {
      const {res,data}=await withDeadline(async signal=>{
        const res=await apiFetch("/api/guild/set-flag", {
          method:"POST",signal,headers:{"Content-Type":"application/json"},
          body:JSON.stringify({guildId:myGuild.id,flag:flagId}),
        });
        return {res,data:await res.json()};
      });
      if (!res.ok || data.error || !data.flag) {
        setErrorMsg(data.error || "Could not save this logo. Try again.");
        triggerTelegramHaptic("error");
      } else {
        triggerTelegramHaptic("success");
        setActionMsg("Guild logo updated");
        setMyGuild({ ...myGuild, flag: data.flag });
        setAllGuilds(list=>list.map(g=>g.id===myGuild.id?{...g,flag:data.flag}:g));
        setShowFlagModal(false);
        void onRefreshPlayer().catch(()=>setErrorMsg("Logo saved. Refresh your profile to see it there."));
      }
    } catch {
      setErrorMsg("Network error updating flag.");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredGuilds = allGuilds.filter(
    (g) =>
      g.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      g.tag.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const isGuildLeader = Boolean(myGuild && player && String(myGuild.owner_id) === String(player.id));

  const current = findCrest(myGuild?.flag || "shield");
  const pickCrest = () => { setChosen(current?.id ?? ""); setErrorMsg(""); setShowFlagModal(true); };
  return (
    <div className="trainer-section guild-page space-y-4 relative">
      <div className="page-title">
        <Emblem name="guild" />
        <div><h1>{myGuild ? "My guild" : "Guilds"}</h1>
          <p>{loading ? "Loading guilds…" : myGuild ? "Roster and guild perks" : "Find your community of trainers"}</p>
        </div>
      </div>
      {/* Notifications */}
      {actionMsg && (
        <div className="p-3 rounded-2xl liquid-glass-accent border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-xs font-bold flex items-center space-x-2 animate-fade-in shadow-lg">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
          <span>{actionMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-2xl liquid-glass border-red-500/40 text-red-500 text-xs font-bold flex items-center space-x-2 animate-fade-in shadow-lg">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
          <button className="ml-auto" onClick={() => void fetchGuildData()}>Refresh</button>
        </div>
      )}

      {/* ============================================================== */}
      {/* 🚩 TELEGRAM ANIMATED GUILD FLAG MODAL                          */}
      {/* ============================================================== */}
      {showFlagModal && (
        <dialog ref={picker} className="crest-modal" aria-label="Guild logos"
          onCancel={e => { e.preventDefault(); if (!submitting) setShowFlagModal(false); }}>
            <header><h2><Flag size={19}/> Guild logos</h2>
              <button disabled={submitting} aria-label="Close" onClick={()=>setShowFlagModal(false)}><X/></button>
            </header>
            <div className="crest-grid">
              {GUILD_FLAG_PRESETS.map(c=><button key={c.id} aria-label={c.name} disabled={submitting} aria-pressed={chosen===c.id}
                data-sound="tap" onClick={()=>setChosen(c.id)}>
                <GuildCrest flag={c.id}/><span>{c.name}</span>
                {current?.id===c.id && <CheckCircle2 aria-label="Equipped" size={16}/>}
              </button>)}
            </div>
            {errorMsg && <p role="alert">{errorMsg}</p>}
            <button className="crest-save" data-sound="reveal" disabled={submitting || !chosen || chosen===current?.id}
              onClick={()=>void handleUpdateFlag(chosen)}>
              {submitting ? "Saving…" : chosen===current?.id ? "Equipped" : "Save " + (findCrest(chosen)?.name ?? "crest")}
            </button>
        </dialog>
      )}
      {loading ? null : myGuild ? (
        <div className="space-y-4">
          <div className="guild-banner" style={{"--crest-color":current?.color ?? "#268aff"} as React.CSSProperties}>
            <div className="guild-identity">
              <button
                aria-label={isGuildLeader ? "Edit guild logo" : "Guild flag"}
                disabled={!isGuildLeader}
                data-sound="tap"
                onClick={pickCrest}
                className="relative"
              >
                <GuildCrest flag={myGuild.flag || "shield"} />
                {isGuildLeader && <Edit2 size={17} className="absolute bottom-0 right-0" />}
              </button>
              <div>
                <span>[{myGuild.tag}] · Level {myGuild.level}</span>
                <h2>{myGuild.name}</h2>
                <p>Led by {myGuild.owner_name || "a trainer"}</p>
                <small>{current?.name || "Custom crest"}</small>
              </div>
            </div>
            <div className="guild-treasury">
              <span>Treasury</span>
              <strong><CoinIcon size={17} />{myGuild.treasury.toLocaleString()}</strong>
            </div>

            {/* Leader Action: Change Animated Flag Button */}
            {isGuildLeader && (
              <div className="mt-3 pt-2.5 border-t border-white/10 flex justify-end">
                <button
                  data-sound="tap" onClick={pickCrest}
                  className="liquid-glass-pill px-3 py-1 rounded-xl text-[10px] font-bold text-violet-600 dark:text-violet-300 flex items-center space-x-1.5 hover:scale-105 active:scale-95 transition-all"
                >
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>Change guild logo</span>
                </button>
              </div>
            )}

            <div className="guild-perks">
              <span><b>+5%</b> Shiny catch rate</span>
              <span><b>+10%</b> Coin boost</span>
            </div>
          </div>

          <GuildBoard guild={myGuild} me={playerId??0} refresh={fetchGuildData}/>
          <section>
            <h2 className="guilds-heading">
              Members <span>{myGuild.members?.length ?? myGuild.members_count}/{myGuild.max_members}</span>
            </h2>
            <progress className="guild-capacity" aria-label="Guild capacity" max={myGuild.max_members} value={myGuild.members?.length ?? myGuild.members_count} />
            <div className="rank-list">
              {myGuild.members?.map(member => {
                const name = displayName(member.nickname, member.username);
                return (
                  <div className="rank-row guild-member" data-mine={member.user_id===playerId} key={member.user_id}>
                    <Avatar name={name} src={member.user_id === player?.id ? player.avatar_url : member.avatar_url} />
                    <div className="min-w-0">
                      <strong className="rank-name" title={name}>{name}</strong>
                      <span className="rank-name">
                        Lv. {member.level}{member.username ? ` · @${member.username}` : ""}
                      </span>
                    </div>
                    <div className="text-right">
                      {member.role !== "member" && (
                        <span className="guild-role"><Crown size={13} />
                          {member.role === "leader" ? "Leader" : "Co-leader"}
                        </span>
                      )}
                      <span>{formatDate(member.joined_at)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        /* ============================================================== */
        /* VIEW B: PLAYER HAS NO GUILD - DIRECTORY & CREATION             */
        /* ============================================================== */
        <div className="space-y-4">
          {/* Join or Create CTA Card */}
          <div
            data-glass="true"
            className="guild-intro"
          >
            <div>
              <h2>Start a guild</h2>
              <p>Choose a name, a tag and a flag for your team.</p>
            </div>

            <button
              onClick={() => {
                triggerTelegramHaptic("medium");
                setShowCreateModal(true);
              }}
              className="btn-gold px-6 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider inline-flex items-center space-x-2 shadow-lg shadow-amber-500/20 active:scale-95"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Create for {GUILD_FEE.toLocaleString()} coins</span>
            </button>
          </div>

          {/* Search Directory */}
          <div className="search-field">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search guilds" placeholder="Search by guild name or tag"
              className="bg-transparent text-xs text-slate-900 dark:text-white outline-none w-full placeholder:text-slate-400 font-medium"
            />
          </div>

          <section>
            <h2 className="guilds-heading">Active guilds <span>{filteredGuilds.length}</span></h2>
            {!filteredGuilds.length && <p className="empty-block">No guilds found.</p>}
            {filteredGuilds.map(guild => (
              <div key={guild.id} className="guild-row">
                <GuildCrest flag={guild.flag || "shield"} />
                <div>
                  <h3>{guild.name} <span>[{guild.tag}]</span></h3>
                  <p>Lv. {guild.level} · {guild.members_count}/{guild.max_members} members</p>
                  <p><CoinIcon size={14} /> {guild.treasury.toLocaleString()}</p>
                </div>
                <button
                  onClick={() => handleJoinGuild(guild.id)}
                  disabled={guild.members_count >= guild.max_members || submitting}
                  className="btn-violet px-3.5 text-sm font-bold disabled:opacity-50"
                >
                  {guild.members_count >= guild.max_members ? "Full" : "Join"}
                </button>
              </div>
            ))}
          </section>
        </div>
      )}

      {/* CREATE GUILD MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in">
          <div className="liquid-glass-accent w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-[32px] p-6 space-y-4 border border-violet-500/50 relative shadow-2xl">
            <button
              aria-label="Close" onClick={() => setShowCreateModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white text-sm p-1"
            >
              ✕
            </button>

            <div className="text-center">
              <GuildCrest flag={newGuildFlag} />
              <h3 className="font-black text-base text-slate-900 dark:text-white mt-2">
                Found a Pokémon Guild
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Choose a flag · {GUILD_FEE.toLocaleString()} coins to create
              </p>
            </div>

            <form onSubmit={handleCreateGuild} className="space-y-3 relative z-10">
              <div>
                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                  Guild Name (3–20 characters)
                </label>
                <input
                  type="text"
                  required
                  maxLength={20}
                  value={newGuildName}
                  onChange={(e) => setNewGuildName(e.target.value)}
                  placeholder="e.g. Apex Predators"
                  className="w-full liquid-glass px-3.5 py-2 rounded-xl text-xs text-slate-900 dark:text-white outline-none placeholder:text-slate-400 font-semibold"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                  Guild Tag (2–5 uppercase letters)
                </label>
                <input
                  type="text"
                  required
                  maxLength={5}
                  value={newGuildTag}
                  onChange={(e) => setNewGuildTag(e.target.value.toUpperCase())}
                  placeholder="e.g. APEX"
                  className="w-full liquid-glass px-3.5 py-2 rounded-xl text-xs text-slate-900 dark:text-white outline-none placeholder:text-slate-400 font-mono font-bold uppercase"
                />
              </div>

              {/* Flag Selection */}
              <div>
                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                  Guild crest
                </label>
                <div className="crest-options">
                  {GUILD_FLAG_PRESETS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-label={f.name}
                      aria-pressed={newGuildFlag === f.id}
                      onClick={() => setNewGuildFlag(f.id)}
                      className={`p-1.5 rounded-xl border transition-all ${
                        newGuildFlag === f.id
                          ? "border-amber-400 bg-amber-400/20 scale-105"
                          : "border-white/20 hover:border-white/40"
                      }`}
                    >
                      <GuildCrest flag={f.id} />
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || (player?.coins || 0) < GUILD_FEE}
                className="btn-gold w-full py-3 rounded-2xl text-xs font-black uppercase tracking-wider disabled:opacity-40 shadow-lg mt-2"
              >
                {submitting ? "Founding Guild..." : `Create for ${GUILD_FEE.toLocaleString()} coins`}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
