"use client";

import { useState } from "react";
import {
  Check, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Compass,
  Swords, Flame, MessageCircle, PawPrint, Shield, Sparkles, Star,
} from "lucide-react";
import type { BotQuest, PlayerProfile, NavTab } from "@/types";
import { MYSTERY_BOXES } from "@/lib/battleEngine";
import { displayName } from "@/lib/text";
import { CoinIcon } from "./Icons";
import { Avatar, Emblem } from "./TrainerUI";

interface HomeTabProps {
  player: PlayerProfile;
  quests: BotQuest[];
  onNavigate: (tab: NavTab) => void;
  onPvp: () => void;
  onDex: () => void;
  onCollection: () => void;
  onClaimDaily: () => Promise<void>;
  isClaiming: boolean;
}

function formatWait(seconds: number) {
  const minutes = Math.ceil(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${Math.max(1, minutes)}m`;
}

function QuestLog({ quests }: { quests: BotQuest[] }) {
  const [all, setAll] = useState(false);
  const completed = quests.filter((quest) => quest.completed).length;
  return (
    <section className="quest-log" aria-labelledby="quest-title">
      <div className="section-title">
        <h2 id="quest-title"><ClipboardList size={20} /> Quests
          {quests.length > 0 && <small>{completed}/{quests.length} done</small>}
        </h2>
        {quests.length > 3 && (
          <button data-sound="tap" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? "Show fewer" : "View all"}
          </button>
        )}
      </div>
      <div className="quest-list">
        {!quests.length && (
          <div className="empty-block">
            <Compass size={28} />
            <strong>No quests yet</strong>
            <p>Send <code>/quests</code> to the bot to get today’s quests.</p>
          </div>
        )}
        {(all ? quests : quests.slice(0, 3)).map((quest) => {
          const target = Math.max(1, quest.target_amount);
          const Icon = quest.completed ? Check : quest.id.includes("catch") ? PawPrint :
            quest.id.includes("chat") ? MessageCircle : Compass;
          return (
            <details key={quest.id} className="quest" data-complete={quest.completed}>
              <summary data-sound="tap">
                <span className="quest-icon"><Icon size={19} /></span>
                <span className="quest-copy">
                  <strong>{quest.name}</strong>
                  <span className="quest-progress">
                    <progress aria-label={quest.name} value={quest.completed ? target : quest.current_amount} max={target} />
                    {quest.completed ? "Done" : `${quest.current_amount}/${target}`}
                  </span>
                </span>
                <span className="quest-reward">
                  <b><CoinIcon size={15} />{quest.reward_coins.toLocaleString()}</b>
                  <span>+{quest.reward_xp.toLocaleString()} XP</span>
                </span>
                <ChevronDown size={15} className="disclose" />
              </summary>
              <p><b>{quest.type === "weekly" ? "Weekly" : "Daily"}</b> · {quest.description}</p>
            </details>
          );
        })}
      </div>
    </section>
  );
}

export function HomeTab({ onPvp, onDex, player, quests, onNavigate, onCollection, onClaimDaily, isClaiming }: HomeTabProps) {
  const name = displayName(player.nickname, player.username);
  const goal = Math.max(1, player.next_level_xp);
  const streak = player.current_streak;
  const guild = player.guild_name || (player.guild_tag ? `[${player.guild_tag}]` : "No guild yet");

  return (
    <div className="home-grid">
      <button className="trainer-card" data-sound="slide" onClick={() => onNavigate("profile")} aria-label={`View ${name}’s profile, level ${player.level}`}>
        <span className="constellation" aria-hidden="true"><i /><i /><i /><i /></span>
        <span className="card-identity">
          <Avatar name={name} src={player.avatar_url} />
          <span className="level-tag"><Star size={13} fill="currentColor" /> Level {player.level}</span>
          {player.is_vip && <span className="vip-tag">VIP</span>}
        </span>
        <strong className="trainer-name" title={name}>{name}</strong>
        <span className="trainer-guild"><Shield size={14} /><span>{guild}</span></span>
        <span className="xp-block">
          <span className="xp-label"><span><b>{player.xp.toLocaleString()}</b> / {goal.toLocaleString()} XP</span>
            <strong>{Math.min(100, Math.floor(player.xp / goal * 100))}%</strong>
          </span>
          <progress aria-label="Experience" max={goal} value={player.xp} />
        </span>
      </button>

      <section className="daily" aria-label="Daily reward">
        <Emblem name="gift" />
        <div>
          <h2 title="250–550 coins and 5 gems">Daily reward</h2>
          <p>
            <Flame size={15} fill="#ffad3e" color="#ec7635" />
            {player.can_claim_daily
              ? streak ? `${streak}-day streak` : "Start your streak"
              : `Next in ${formatWait(player.next_daily_seconds)}`}
          </p>
        </div>
        {player.can_claim_daily ? (
          <button className="claim-button" aria-label="Claim daily reward of 250 to 550 coins and 5 gems" disabled={isClaiming} onClick={() => void onClaimDaily()}>
            {isClaiming ? "Claiming…" : <>Claim <Sparkles size={15} /></>}
          </button>
        ) : (
          <span className="claimed"><CheckCircle2 size={16} /> Claimed</span>
        )}
      </section>

      <div className="streak-week" aria-label="Daily check-in streak" role="group">
        {Array.from({length:7},(_,i)=>{
          const day=Math.floor(Math.max(0,streak-1)/7)*7+i+1;
          return <span key={day} data-hit={day<=streak} aria-label={"Day "+day+(day<=streak?", claimed":", upcoming")}>{day<=streak?"✓ ":""}{day}</span>;
        })}
      </div>
      <button className="arena-launch" data-sound="slide" onClick={onPvp}>
        <Swords size={24}/><span><strong>Free PvP</strong><small>Live trainer duel · 20s turns</small></span>
        <ChevronRight size={19}/>
      </button>
      <nav className="destinations" aria-label="Shortcuts">
        <button data-sound="slide" onClick={onCollection}>
          <Emblem name="collection" />
          <strong>Collection</strong><span>{player.pokemon_count.toLocaleString()} caught</span>
        </button>
        <button data-sound="slide" onClick={onDex}>
          <Compass className="dex-compass"/>
          <strong>Pokédex</strong><span>1,025 species</span>
        </button>
        <button data-sound="slide" onClick={() => onNavigate("leaderboard")}>
          <Emblem name="ranks" />
          <strong>Rankings</strong><span>Top trainers</span>
        </button>
      </nav>

      <QuestLog quests={quests} />

      <details className="price-reference">
        <summary>Mystery box prices <ChevronRight className="disclose" size={16} /></summary>
        {MYSTERY_BOXES.slice(0, 4).map((box) => (
          <p key={box.id}>{box.name}<span>{box.price.toLocaleString()} coins</span></p>
        ))}
      </details>
    </div>
  );
}
