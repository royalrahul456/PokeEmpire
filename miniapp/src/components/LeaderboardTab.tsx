"use client";

import { useEffect, useState } from "react";
import { Crown, Search } from "lucide-react";
import { triggerTelegramHaptic } from "@/lib/telegram";
import { apiFetch } from "@/lib/api";
import { displayName } from "@/lib/text";
import type { PlayerProfile, LeaderboardEntry } from "@/types";
import { GuildCrest } from "./Insignia";
import { Avatar, Emblem } from "./TrainerUI";

const categories = ["coins", "catches", "streak", "guilds"] as const;
type Category = typeof categories[number];

function Rankings({ category, player }: { category: Category; player: PlayerProfile | null }) {
  const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await apiFetch(`/api/leaderboard?type=${category}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Rankings unavailable");
        const data = await response.json();
        if (!controller.signal.aborted) setEntries(data.entries ?? []);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    };
    void load();
    return () => controller.abort();
  }, [category, attempt]);

  if (error) return (
    <div className="empty-block" role="status">
      Couldn’t load the rankings.
      <button className="show-all" onClick={() => { setError(false); setAttempt(attempt + 1); }}>Try again</button>
    </div>
  );
  if (!entries) return <p className="empty-block" role="status">Loading rankings…</p>;

  const query = search.trim().toLowerCase();
  const guilds = category === "guilds";
  const visible = entries.filter(e => `${e.nickname} ${e.username}`.toLowerCase().includes(query));

  return (
    <>
      {!query && entries.length >= 3 && (
        <ol className="podium" aria-label="Top three">
          {entries.slice(0, 3).map(entry => {
            const name = displayName(entry.nickname, entry.username);
            return (
              <li key={entry.rank}>
                {entry.rank === 1 && <Crown size={24} fill="currentColor" aria-hidden="true" />}
                {guilds ? <GuildCrest flag={entry.flag}/> : <Avatar name={name} src={entry.id === player?.id ? player.avatar_url : entry.avatar_url} />}
                <strong className="rank-name" title={name}>{name}</strong>
                <span>{entry.score.toLocaleString()}</span>
                <b>#{entry.rank}</b>
              </li>
            );
          })}
        </ol>
      )}
      <label className="search-field">
        <Search size={18} />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)}
          aria-label="Search rankings" placeholder={guilds ? "Guild name or tag" : "Trainer name or username"} />
      </label>
      <div className="rank-list">
        {!visible.length && <div className="empty-block">{query ? "No matches found" : "No rankings yet"}</div>}
        {visible.map(entry => {
          const name = displayName(entry.nickname, entry.username);
          const mine = entry.id === (guilds ? player?.guild_id : player?.id);
          return (
            <div className="rank-row" key={entry.rank} data-mine={mine}>
              <span>{entry.rank}</span>
              {guilds ? <GuildCrest flag={entry.flag}/> : <Avatar name={name} src={entry.id === player?.id ? player.avatar_url : entry.avatar_url} />}
              <div className="min-w-0">
                <strong className="rank-name">{name}</strong>
                <span className="rank-name">
                  {mine ? guilds ? "Your guild · " : "You · " : ""}Lv. {entry.level}
                  {entry.username && ` · ${guilds ? entry.username : "@" + entry.username}`}
                </span>
              </div>
              <div className="text-right">
                <strong>{entry.score.toLocaleString()}</strong>
                <span>{entry.sub_label}</span>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function LeaderboardTab({ player }: { player: PlayerProfile | null }) {
  const [category, setCategory] = useState<Category>("coins");
  return (
    <section className="trainer-section rankings">
      <div className="page-title">
        <Emblem name="ranks" />
        <div><h1>Rankings</h1><p>Top trainers and guilds</p></div>
      </div>
      <div className="rank-filters" role="group" aria-label="Rank by">
        {categories.map(item => (
          <button data-sound="tap" key={item} aria-pressed={item === category} onClick={() => {
            triggerTelegramHaptic("light");
            setCategory(item);
          }}>
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>
      <Rankings key={category} category={category} player={player} />
    </section>
  );
}
