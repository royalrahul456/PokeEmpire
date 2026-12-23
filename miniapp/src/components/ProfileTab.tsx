"use client";

import Image from "next/image";
import React, { useState } from "react";
import { typeLight } from "./Prism";
import { PlayerProfile, PokemonItem } from "@/types";
import { getTelegramWebApp, triggerTelegramHaptic } from "@/lib/telegram";
import { ArtGallery } from "./ArtGallery";
import {FormArt} from "./FormArt";
import { displayName as formatDisplayName } from "@/lib/text";
import {
  ChevronRight,
  Crown,
  CheckCircle2,
  CreditCard,
  Tag,
  Edit3,
  X,
  Flame,
  PawPrint,
  Users,
} from "lucide-react";

import { useTheme } from "@/lib/themeContext";
import { Social } from "./Community";
import { TrainerExtras, useStyle } from "./TrainerExtras";
import { EffectsSettings } from "./TrainerShell";
import { GuildCrest, RankPath } from "./Insignia";
import { Avatar } from "./TrainerUI";
import { CoinIcon, GemIcon } from "./Icons";

interface ProfileTabProps {
  onCollection: () => void;
  player: PlayerProfile | null;
  roster: PokemonItem[];
  onRefreshPlayer: () => Promise<void>;
}

interface VipPlan {
  id: string;
  tier: string;
  badge: string;
  durationDays: number;
  inrPrice: number;
  isPopular?: boolean;
  perks: string[];
}

const VIP_PLANS: VipPlan[] = [
  {
    id: "weekly",
    tier: "Weekly VIP",
    badge: "🥉 7 Days Pass",
    durationDays: 7,
    inrPrice: 39,
    perks: [
      "Daily /vipclaim: Guaranteed Rare Alternate-Art Pokémon",
      "+2,500 Daily Coins & 2x Shiny Catch Boost",
      "VIP Crown Badge on profile & leaderboards",
    ],
  },
  {
    id: "monthly",
    tier: "Monthly VIP",
    badge: "🥈 30 Days Pass",
    durationDays: 30,
    inrPrice: 79,
    isPopular: true,
    perks: [
      "All Weekly privileges included",
      "Daily /vipdaily: 50-80 ⭐ PokeGems bundle",
      "Exclusive Violet Glow Profile Aura & Guild Boost",
      "7-Day Streak Milestones: +50 Bonus Gems",
    ],
  },
  {
    id: "bi_monthly",
    tier: "2 Months VIP",
    badge: "🥇 60 Days Pass",
    durationDays: 60,
    inrPrice: 129,
    perks: [
      "Full 60 Days VIP privileges",
      "Daily /vipclaim + /vipdaily rewards",
      "Guaranteed Epic Alternate-Art Form at activation",
      "Guild VIP Contributor Status",
    ],
  },
  {
    id: "quarterly",
    tier: "3 Months Elite",
    badge: "👑 90 Days Elite",
    durationDays: 90,
    inrPrice: 199,
    perks: [
      "Instant Mythical Terastal Alternate Art unlock",
      "150 Daily Gems & VIP priority catches",
      "Direct Developer / Support fast-track access",
      "Max Tier VIP Crown with Permanent Discord/TG role",
    ],
  },
];

const PRESET_TAGS = [
  "✨ Shiny Hunter",
  "⚔️ Pokémon Champion",
  "⚡ Pokémon Master",
  "👑 League Champion",
  "🌟 Elite Four Trainer",
  "🌿 Ace Trainer",
  "🐉 Dragon Tamer",
  "✨ Shiny Pokémon Hunter",
  "🥋 Gym Leader",
  "💥 Gigantamax Battler",
  "🧬 Terastal Specialist",
  "🌋 Legendary Catcher",
  "🔮 Psychic Master",
  "🎒 Rookie Trainer",
];

export const ProfileTab: React.FC<ProfileTabProps> = ({
  player,
  roster,
  onCollection,
  onRefreshPlayer,
}) => {
  const style = useStyle(player, roster);
  const { theme, setTheme } = useTheme();
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Custom Pokémon Tag state (Default: Pokémon Master)
  const userTag=style.tag;
  const [isTagModalOpen, setIsTagModalOpen] = useState(false);
  const [customTagInput, setCustomTagInput] = useState("");



  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  // Set / Save Tag
  const handleSaveTag = (tagToSave: string) => {
    const finalTag = tagToSave.trim();
    if (!finalTag) return;
    triggerTelegramHaptic("success");
    style.setTag(finalTag);
    setIsTagModalOpen(false);
    showToast(`✅ Trainer tag updated to: ${finalTag}`);
  };

  // Referral Invite
  const handleInvite = () => {
    triggerTelegramHaptic("medium");
    if (!player?.id) {
      showToast("⚠️ Profile not loaded yet.");
      return;
    }
    const refId = player.id;
    const botUrl = `https://t.me/PokeEmpire_bot?start=ref_${refId}`;
    const shareText = `Join me in PokeEmpire! Build your team, catch rare Pokémon, and battle together! 🎮⚡`;
    const tgShareUrl = `https://t.me/share/url?url=${encodeURIComponent(botUrl)}&text=${encodeURIComponent(shareText)}`;

    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(botUrl).catch(() => {});
    }

    const tg = getTelegramWebApp();
    if (tg?.initData && tg?.openTelegramLink) {
      tg.openTelegramLink(tgShareUrl);
    } else if (typeof window !== "undefined") {
      window.open(tgShareUrl, "_blank", "noopener,noreferrer");
    }

    showToast("📋 Referral link copied! Opening Telegram share...");
  };

  // Direct VIP Purchase (Cash / INR / UPI / Telegram Stars only - NOT PokeGems)
  const handleBuyVip = (plan: VipPlan) => {
    triggerTelegramHaptic("heavy");
    const trainerTag = player?.id ? `#${player.id}` : "";
    const paymentMsg = `Hi! I want to activate ${plan.tier} (₹${plan.inrPrice}) for my PokeEmpire Trainer ID ${trainerTag}.`;
    const tgUrl = `https://t.me/TheDarkKratosX?text=${encodeURIComponent(paymentMsg)}`;

    showToast(`💳 Opening payment for ${plan.tier} (₹${plan.inrPrice})...`);

    const tg = getTelegramWebApp();
    if (tg?.openTelegramLink) {
      tg.openTelegramLink(tgUrl);
    } else if (typeof window !== "undefined") {
      window.open(tgUrl, "_blank");
    }
  };

  // Profile data
  const displayName = formatDisplayName(player?.nickname, player?.username);
  const displayUsername = player?.username ? `@${player.username}` : "Trainer";
  const userCoins = player?.coins ?? 0;
  const userPokemon = player?.pokemon_count ?? roster.length ?? 0;
  const userStreak = player?.current_streak ?? 0;
  const userGems = player?.gems ?? 0;

  return (
    <div className="trainer-section space-y-4 relative">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 w-11/12 max-w-sm px-4 py-3 rounded-2xl bg-slate-900/90 dark:bg-slate-800/95 shadow-2xl border border-white/10 text-center text-xs font-bold text-white animate-fade-in backdrop-blur-xl">
          {toastMessage}
        </div>
      )}

      {isTagModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in">
          <div className="liquid-glass-accent w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-2xl p-5 space-y-4 border border-white/10 relative shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/10">
              <div className="flex items-center space-x-2">
                <Tag className="w-4 h-4 text-violet-500" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  Set Pokémon Trainer Tag
                </h3>
              </div>
              <button
                aria-label="Close"
                onClick={() => setIsTagModalOpen(false)}
                className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Custom Input */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-400">
                Custom Pokémon Title
              </label>
              <div className="flex space-x-2">
                <input
                  type="text"
                  value={customTagInput}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  placeholder="e.g. ⚡ Kanto Champion"
                  maxLength={30}
                  className="flex-1 px-3.5 py-2 rounded-xl text-xs text-slate-900 dark:text-white bg-slate-100 dark:bg-[#1a1e2b] border border-slate-300 dark:border-white/10 outline-none placeholder:text-slate-500"
                />
                <button
                  data-sound="reveal" onClick={() => handleSaveTag(customTagInput)}
                  disabled={!customTagInput.trim()}
                  className="btn-violet px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>

            {/* Preset Tags */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Quick Select Tag
              </span>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {PRESET_TAGS.map((t) => (
                  <button
                    key={t} data-sound="reveal"
                    onClick={() => handleSaveTag(t)}
                    className="p-2 rounded-xl text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100/80 dark:bg-white/5 hover:border-violet-500 border border-transparent active:scale-95 text-left truncate transition-all"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <section className="profile-id" style={style.partner?typeLight(style.partner.types):undefined} data-cover={style.cover} data-frame={style.frame}>
        <div className="profile-cover">
          <span>Trainer ID</span>
          <strong>#{player?.id}</strong>
          {style.partner&&<span className="favorite">{style.partner.form_media?<FormArt key={style.partner.form_media.src} media={style.partner.form_media}/>:<Image unoptimized width={82} height={82} alt="" src={style.partner.image_url}/>}{style.partner.nickname||style.partner.name}</span>}
        </div>
        <div className="profile-summary">
          <div className="profile-medallion"><Avatar name={displayName} src={player?.avatar_url} />
            {player?.guild_id && <GuildCrest flag={player.guild_flag}/>}
          </div>
          <div>
            <h1>{displayName}</h1>
            {player?.guild_name && <strong className="profile-guild">{player.guild_name}</strong>}
            <p>{displayUsername} · Level {player?.level}</p>
          </div>
          <button data-sound="tap" aria-label={`Edit trainer tag, currently ${userTag}`} onClick={() => {
            triggerTelegramHaptic("light");
            setCustomTagInput(userTag);
            setIsTagModalOpen(true);
          }}>
            {userTag}<Edit3 size={13} />
          </button>
        </div>
      </section>

      <RankPath wins={player?.pvp_wins} />
      <div className="trainer-stats">
        <div><CoinIcon size={19} /><b className={userCoins >= 1e6 ? "long-value" : ""}>{userCoins.toLocaleString()}</b> Coins</div>
        <div><GemIcon size={19} /><b className={userGems >= 1e6 ? "long-value" : ""}>{userGems.toLocaleString()}</b> PokéGems</div>
        <button data-sound="slide" onClick={onCollection}><PawPrint size={19} /><b>{userPokemon.toLocaleString()}</b> Collection <ChevronRight size={14} /></button>
        <div><Flame size={19} /><b>{userStreak}</b> Day streak</div>
      </div>

      <TrainerExtras style={style} roster={roster} title={label=>{style.setTag(label);showToast("Title equipped");}}/>
      {player&&<Social player={player}/>}
      <div className="theme-mode">
        <strong>Theme</strong>
        {(["light", "dark", "system"] as const).map(mode => (
          <button data-sound="tap" key={mode} aria-pressed={theme === mode} onClick={() => setTheme(mode)}>
            {mode === "system" ? "Auto" : mode === "dark" ? "Dark" : "Light"}
          </button>
        ))}
      </div>

      <EffectsSettings />

      {/* ============================================================== */}
      {/* 3. INVITE FRIENDS SECTION                                      */}
      {/* ============================================================== */}
      <div className="space-y-1.5 pt-1 animate-slide-up">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-1">
          INVITE
        </span>
        <button
          onClick={handleInvite}
          className="w-full text-left bg-white dark:bg-[#141721] border border-slate-200 dark:border-white/[0.08] rounded-2xl p-4 flex items-center justify-between cursor-pointer active:scale-98 transition-all shadow-sm group"
        >
          <div className="flex items-center space-x-3.5">
            <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-lg shrink-0">
              <Users size={20} color="var(--accent)" />
            </div>
            <div>
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                Invite friends
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                Tap to share your link — +5,000 coins per friend
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
        </button>
      </div>

      {/* ============================================================== */}
      <ArtGallery gems={userGems} roster={roster} refresh={onRefreshPlayer}/>

      {/* 5. DIRECT VIP MEMBERSHIP (Real ₹ / INR / Stars - NOT GEMS)    */}
      {/* ============================================================== */}
      <div className="space-y-3 pt-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center space-x-2">
            <span className="p-1 rounded-lg bg-amber-500/15 text-amber-500">
              <Crown className="w-4 h-4" />
            </span>
            <div>
              <h3 className="font-black text-xs uppercase tracking-wider text-slate-900 dark:text-white">
                VIP Trainer Plans
              </h3>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Direct buy via UPI / Telegram Stars • Grants daily PokeGems & exclusive art
              </p>
            </div>
          </div>

          {player?.is_vip ? (
            <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
              🟢 Active
            </span>
          ) : (
            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/20">
              Real Cash / Stars
            </span>
          )}
        </div>

        {/* VIP Plan Cards */}
        <div className="space-y-2.5">
          {VIP_PLANS.map((plan) => {
            return (
              <div
                key={plan.id}
                data-glass="true"
                className={`liquid-glass glass-sheen rounded-[24px] p-4 space-y-3 relative overflow-hidden hover:-translate-y-1 transition-all duration-300 ${
                  plan.isPopular ? "border-violet-500/60 shadow-violet-500/25 shadow-xl animate-pulse-border" : ""
                }`}
              >
                {plan.isPopular && (
                  <span className="absolute top-0 right-0 bg-gradient-to-l from-violet-600 via-fuchsia-600 to-pink-500 text-white font-black text-[9px] uppercase px-3 py-1 rounded-bl-xl shadow-md animate-shimmer">
                    🔥 Best Value
                  </span>
                )}

                <div className="flex items-center justify-between pr-14">
                  <div>
                    <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center space-x-1.5">
                      <span>{plan.tier}</span>
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        ({plan.badge})
                      </span>
                    </h4>
                    <div className="flex items-center space-x-2 text-xs font-mono mt-0.5">
                      <span className="font-black text-amber-500 text-base">₹{plan.inrPrice}</span>
                      <span className="text-[10px] text-slate-400 uppercase font-sans font-semibold">
                        Direct Activation
                      </span>
                    </div>
                  </div>
                </div>

                {/* Perks List */}
                <div className="space-y-1.5 pt-1">
                  {plan.perks.map((perk, i) => (
                    <div key={i} className="flex items-start space-x-2 text-[11px] text-slate-600 dark:text-slate-300">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{perk}</span>
                    </div>
                  ))}
                </div>

                {/* Direct Action Button (Cash / UPI / Stars Only) */}
                <div className="pt-1">
                  <button
                    onClick={() => handleBuyVip(plan)}
                    className="btn-gold w-full py-2.5 rounded-xl text-xs font-black flex items-center justify-center space-x-2 shadow-md active:scale-95"
                  >
                    <CreditCard className="w-3.5 h-3.5 text-slate-900" />
                    <span>Purchase {plan.tier} — ₹{plan.inrPrice}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
