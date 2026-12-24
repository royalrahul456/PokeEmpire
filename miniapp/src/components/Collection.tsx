"use client";

import { lazy, Suspense, useState, useMemo, memo, useDeferredValue } from "react";
import {
  ArrowLeft, ChevronDown, Search, Sparkles, PawPrint, Flame, Leaf, Wind, Ghost, Snowflake,
  Gem, Zap, Mountain, Feather, Bug, Orbit, Moon, Swords, Hexagon, Droplets, Shield, Waves,
  Skull, type LucideIcon,
} from "lucide-react";
import type { PokemonItem } from "@/types";
import { Emblem } from "./TrainerUI";
import { FormArt } from "./FormArt";
import { Artwork } from "./Artwork";
import { tilt, typeLight } from "./Prism";

const Pokedex=lazy(()=>import("./Dex").then(m=>({default:m.Pokedex})));
const FieldNotes=lazy(()=>import("./Dex").then(m=>({default:m.FieldNotes})));

interface CollectionProps {
  startDex?: boolean;
  roster: PokemonItem[];
  error: boolean;
  onRetry: () => Promise<void>;
  onBack: () => void;
}

const pageSize = 30;
const elements: Record<string, LucideIcon> = {
  fire: Flame, water: Droplets, ice: Snowflake, grass: Leaf, electric: Zap,
  flying: Feather, ground: Mountain, rock: Gem, steel: Shield, bug: Bug, dragon: Waves,
  dark: Moon, ghost: Ghost, psychic: Orbit, poison: Skull, fighting: Swords, fairy: Sparkles,
  normal: Hexagon, forest: Leaf, wind: Wind,
};

export function ElementBadge({ type }: { type: string }) {
  const id = type.toLowerCase();
  const Icon = elements[id] ?? PawPrint;
  return <span className="element-badge" data-element={id} aria-hidden="true"><Icon size={23} /></span>;
}

function CollectionPortrait({ item }: { item: PokemonItem }) {
  const [failed, setFailed] = useState("");
  if(item.form_media)return <span className="collection-portrait">
    <FormArt key={item.form_media.src} media={item.form_media} fallback={<ElementBadge type={item.types[0]??"normal"}/>}/>
  </span>;
  if (!item.image_url || item.image_url === failed) {
    return <ElementBadge type={item.types[0] ?? "normal"} />;
  }
  return (
    <span className="collection-portrait">
      <Artwork src={item.image_url} size={64} failed={()=>setFailed(item.image_url)}/>
    </span>
  );
}

function Compare({roster}:{roster:PokemonItem[]}) {
  const [pair,choose]=useState(["",""]);
  const [open,setOpen]=useState(false);
  if(roster.length<2)return null;
  const id=(m:PokemonItem)=>String(m.raw_id??m.id);
  const first=roster.find(m=>id(m)===pair[0])??roster[0];
  const next=roster.find(m=>id(m)===pair[1]&&m!==first)??roster.find(m=>m!==first)!;
  return <details className="pe-pane compare" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Compare Pokémon <ChevronDown className="disclose" size={16}/></summary>
    {open&&<>
    <div className="versus">
      {[first,next].map((item,i)=><div key={i} style={typeLight(item.types)}>
        <select aria-label={i?"Second Pokémon":"First Pokémon"} value={id(item)}
          onChange={e=>choose(i?[id(first),e.target.value]:[e.target.value,id(next)])}>
          {roster.map(m=><option key={id(m)} value={id(m)} disabled={i===1&&m===first}>{m.nickname||m.name} · Lv. {m.level} · #{id(m)}</option>)}
        </select>
        <CollectionPortrait item={item}/>
        <small>{item.types.join(" / ")}</small>
      </div>)}
    </div>
    {([["max_hp","HP"],["atk","Attack"],["def","Defense"],["spd","Speed"]] as const).map(([k,label])=>
      <div className="compare-row" key={k}>
        <b data-best={first[k]>next[k]}>{first[k]}</b>{label}<b data-best={next[k]>first[k]}>{next[k]}</b>
      </div>)}
    </>}
  </details>
}

export function Collection({ startDex=false, roster, error, onRetry, onBack }: CollectionProps) {
  const [dex,setDex] = useState(startDex);
  const [search, setSearch] = useState("");
  const [rarity, setRarity] = useState("All");
  const [shinyOnly, setShinyOnly] = useState(false);
  const [order, setOrder] = useState("level");
  const [limit, setLimit] = useState(pageSize);
  const [retrying, setRetrying] = useState(false);
  const term = useDeferredValue(search.toLowerCase().trim());
  const shiny = useMemo(()=>roster.filter(item => item.is_shiny).length,[roster]);
  const matches = useMemo(()=>{
    if(dex)return [];
    const matches = roster.filter(item =>
    (!shinyOnly || item.is_shiny) &&
    (rarity === "All" || rarity === item.rarity) &&
    [item.name, item.nickname, ...item.types, "#" + String(item.pokemon_id).padStart(3, "0")]
      .some(value => value?.toLowerCase().includes(term))
  );
  if (order === "name") matches.sort((a, b) => (a.nickname || a.name).localeCompare(b.nickname || b.name));
  else matches.sort((a, b) => b.level - a.level);
    return matches;
  },[dex,term,roster,order,shinyOnly,rarity]);

  return (
    <section className="collection trainer-section">
      <button className="back-link" data-sound="slide" onClick={onBack}><ArrowLeft size={17} />Back</button>
      <div className="page-title">
        <Emblem name="collection" />
        <div><h1>{dex ? "Pokédex" : "Collection"}</h1><p>{roster.length.toLocaleString()} Pokémon</p></div>
      </div>
      <div className="pe-tabs"><button data-sound="tap" aria-pressed={!dex} onClick={()=>setDex(false)}>My collection</button><button data-sound="tap" aria-pressed={dex} onClick={()=>setDex(true)}>Pokédex</button></div>
      {error ? (
        <div className="empty-block" role="status">
          <strong>Couldn’t load your collection.</strong>
          <button className="show-all" data-sound="tap" disabled={retrying} onClick={async () => {
            setRetrying(true);
            try { await onRetry(); } finally { setRetrying(false); }
          }}>{retrying ? "Loading…" : "Try again"}</button>
        </div>
      ) : dex ? <Suspense fallback={<p role="status" className="dex-loading">Opening Pokédex…</p>}><Pokedex roster={roster}/></Suspense> : roster.length === 0 ? (
        <div className="empty-block">
          <PawPrint /><strong>Your collection is empty</strong>
          <p>Your catches in Telegram will appear here.</p>
        </div>
      ) : (
        <>
          <Compare roster={roster}/>
          <div className="collection-filters">
            <label className="search-field">
              <Search size={18} />
              <input type="search" value={search} placeholder="Name, # or type" aria-label="Search by name, number or type"
                onChange={e => { setSearch(e.target.value); setLimit(pageSize); }} />
            </label>
            <select aria-label="Rarity" value={rarity}
              onChange={e => { setRarity(e.target.value); setLimit(pageSize); }}>
              <option value="All">All rarities</option>
              {Array.from(new Set(roster.map(item => item.rarity))).sort().map(value => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </div>
          <div className="collection-sort">
            <button data-sound="tap" aria-pressed={shinyOnly} onClick={() => {
              setShinyOnly(!shinyOnly);
              setLimit(pageSize);
            }}>
              <Sparkles size={15} /> Shiny · {shiny}
            </button>
            <span role="status">{matches.length.toLocaleString()} found</span>
            <select aria-label="Sort collection" value={order} onChange={e => {
              setOrder(e.target.value);
              setLimit(pageSize);
            }}>
              <option value="level">Level ↓</option>
              <option value="name">Name A–Z</option>
            </select>
          </div>
          {matches.length === 0 && (
            <div className="empty-block">
              <strong>No matching Pokémon</strong>
              <button className="show-all" data-sound="tap" onClick={() => { setRarity("All"); setSearch(""); setShinyOnly(false); setLimit(pageSize); }}>Clear filters</button>
            </div>
          )}
          {matches.slice(0, limit).map(item => (
            <Specimen key={item.raw_id ?? item.id} item={item}/>
          ))}
          {matches.length > limit && (
            <button className="show-all" data-sound="tap" onClick={() => setLimit(limit + pageSize)}>Show more ({matches.length - limit} left)</button>
          )}
        </>
      )}
    </section>
  );
}

const Specimen=memo(function Specimen({item}:{item:PokemonItem}){
  const [expanded,setExpanded]=useState(false);
  return (
            <details className="specimen" onToggle={e=>setExpanded(e.currentTarget.open)} data-shiny={item.is_shiny}
              {...tilt} style={typeLight(item.types)}>
              <summary data-sound="reveal">
                <CollectionPortrait item={item} />
                <span className="specimen-name">
                  <strong>{item.nickname || item.name} {item.is_shiny && <Sparkles size={14} aria-label="Shiny" />}</strong>
                  <span>{item.rarity} · {item.types.join(" / ")}</span>
                </span>
                <b>Lv. {item.level}</b><ChevronDown className="disclose" size={16} />
              </summary>
              {expanded&&<>
              <dl>
                <div><dt>Species</dt><dd>{item.name} #{String(item.pokemon_id).padStart(3, "0")}</dd></div>
                <div><dt>Generation</dt><dd>{item.generation}</dd></div>
                <div><dt>Experience</dt><dd>{item.xp.toLocaleString()} XP</dd></div>
              </dl>
              <Suspense fallback={null}><FieldNotes id={item.pokemon_id} owned={item}/></Suspense>
              </>}
            </details>
  );
});
