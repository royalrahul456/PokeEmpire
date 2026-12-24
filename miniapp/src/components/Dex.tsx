"use client";

import { useState, useRef, useEffect } from "react";
import { Search, X, ChevronRight, Sparkles } from "lucide-react";
import stats from "@/lib/pokemonBaseStats.json";
import facts from "@/lib/speciesFacts.json";
import type { PokemonItem } from "@/types";
import { Artwork } from "./Artwork";
import { tilt, typeLight } from "./Prism";

const dex = Object.entries(stats).map(([key, row])=>{
  const id=Number(key);
  const [gen,parent,abilities,hidden] = facts[id-1] as [number,number,string[],string|null];
  return {...row,id,gen,parent,abilities,hidden,name:row.name.replaceAll("-"," ")};
});
const species = new Map(dex.map(m=>[m.id,m]));
const childrenOf=new Map<number,number[]>();
for(const entry of dex){
  if(!entry.parent)continue;
  const siblings=childrenOf.get(entry.parent)??[];
  siblings.push(entry.id);
  childrenOf.set(entry.parent,siblings);
}
const types = [...new Set(dex.flatMap(m=>m.types))].sort();
const no = (id:number) => "#"+String(id).padStart(3,"0");
const artwork = (id:number) => "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/"+id+".png";
const metrics = [["hp","HP"],["atk","Attack"],["def","Defense"],["spd","Speed"],["sp_atk","Sp. Atk"],["sp_def","Sp. Def"]] as const;

function Portrait({id,src}:{id:number;src?:string}) {
  const [failed,setFailed]=useState("");
  const url=src || artwork(id);
  if(failed===url) return <span className="dex-missing">{no(id)}</span>;
  return <Artwork src={url} size={128} failed={()=>setFailed(url)}/>;
}

function lineage(id:number): number[][] {
  const entry=species.get(id);
  if(!entry) return [];
  let root=entry;
  while(root.parent && species.has(root.parent)) root=species.get(root.parent)!;
  const branches=(n:number):number[][]=>{
    const children=childrenOf.get(n)??[];
    return children.length ? children.flatMap(c=>branches(c).map(path=>[n,...path])) : [[n]];
  };
  return branches(root.id);
}

export function FieldNotes({id,owned,onSelect}:{id:number;owned?:PokemonItem;onSelect?:(n:number)=>void}) {
  const m=species.get(id);
  const branches=lineage(id);
  return <div className="field-notes">
    {owned && <>
      <h3>Individual stats <small>Value · IV</small></h3>
      <div className="iv-grid">{(["hp","atk","def","spd"] as const).map((k,i)=>
        <span key={k}>{metrics[i][1]}<b>{k==="hp"?owned.max_hp:owned[k]} · {owned[("iv_"+k) as "iv_hp"|"iv_atk"|"iv_def"|"iv_spd"]}</b></span>)}</div>
    </>}
    {m && <>
      <h3>Base stats <small>Gen {m.gen}</small></h3>
      {metrics.map(([key,label])=><div className="base-row" key={key}>
        <span>{label}</span><progress aria-label={label} max={255} value={m[key]}/><b>{m[key]}</b>
      </div>)}
      <h3>Abilities</h3><p>{m.abilities.join(" · ")}{m.hidden && <span> · {m.hidden} (hidden)</span>}</p>
      <h3>Evolution family</h3>
      {branches[0]?.length>1 ? branches.map(path=><div className="evo-line" key={path.join("-")}>
        {path.map((n,i)=><span key={n}>
          {i>0&&<ChevronRight size={14}/>}
          <button data-sound="reveal" disabled={!onSelect||n===id} aria-current={n===id?"true":undefined} onClick={()=>onSelect?.(n)}>
            {species.get(n)?.name}
          </button>
        </span>)}
      </div>) : <p>No known evolutions.</p>}
    </>}
  </div>
}

function SpeciesSheet({initial,owned,close}:{initial:number;owned:Map<number,PokemonItem>;close:()=>void}) {
  const [id,setId]=useState(initial);
  const ref=useRef<HTMLDialogElement>(null);
  const m=species.get(id)!;
  useEffect(()=>{const dialog=ref.current!; dialog.showModal();return ()=>dialog.close();},[]);
  return <dialog className="species-sheet" ref={ref} onCancel={close} aria-label={m.name}
    style={typeLight(m.types)}>
    <header><b>{no(id)} · {owned.has(id)?"Caught":"Uncaught"}</b><button aria-label="Close" onClick={close}><X/></button></header>
    <div key={id} className="species-intro" data-reveal={id!==initial}>
      <Portrait id={id}/><h2>{m.name}</h2><p>{m.types.join(" / ")}</p>
    </div>
    <FieldNotes id={id} owned={owned.get(id)} onSelect={n=>{setId(n);ref.current?.scrollTo(0,0);}}/>
  </dialog>;
}

export function Pokedex({roster}:{roster:PokemonItem[]}) {
  const [query,setQuery]=useState(""),[gen,setGen]=useState(""),[type,setType]=useState("");
  const [caught,setCaught]=useState(""),[limit,setLimit]=useState(30),[focus,setFocus]=useState(0);
  const owned=new Map<number,PokemonItem>();
  for(const m of roster) if(species.has(m.pokemon_id) && (!owned.has(m.pokemon_id)||owned.get(m.pokemon_id)!.level<m.level)) owned.set(m.pokemon_id,m);
  const pool=dex.filter(m=>(!gen||String(m.gen)===gen)&&(!type||m.types.includes(type)));
  const seen=pool.filter(m=>owned.has(m.id)).length;
  const matches=pool.filter(m=>(!caught||owned.has(m.id)===(caught==="yes")) && (m.name+" "+no(m.id)).includes(query.trim().toLowerCase()));
  return <section className="dex-section">
    <div className="dex-completion"><strong>{seen} / {pool.length} caught</strong><b>{Math.floor(seen*100/(pool.length||1))}%</b>
    <progress aria-label="Pokédex completion" value={seen} max={pool.length||1}/></div>
    <div className="dex-filters" onChange={()=>setLimit(30)}>
      <label className="search-field"><Search size={17}/><input type="search" aria-label="Search Pokédex" placeholder="Search by name or number" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="Generation" value={gen} onChange={e=>setGen(e.target.value)}><option value="">All gens</option>{Array.from({length:9},(_,i)=><option key={i} value={i+1}>Gen {i+1}</option>)}</select>
      <select aria-label="Type" value={type} onChange={e=>setType(e.target.value)}><option value="">All types</option>{types.map(t=><option key={t}>{t}</option>)}</select>
      <select aria-label="Ownership" value={caught} onChange={e=>setCaught(e.target.value)}><option value="">All</option><option value="yes">Caught</option><option value="no">Uncaught</option></select>
    </div>
    <div className="dex-grid">{matches.slice(0,limit).map(m=><button key={m.id} data-sound="reveal" className="pe-pane" data-owned={owned.has(m.id)}
      {...tilt} style={typeLight(m.types)} onClick={()=>setFocus(m.id)}>
      <small>{no(m.id)} {owned.get(m.id)?.is_shiny&&<Sparkles size={12}/>}</small>
      <Portrait id={m.id}/><strong>{m.name}</strong><small>{m.types.join(" / ")}</small>
    </button>)}</div>
    {!matches.length&&<p className="empty-block">No species match these filters.</p>}
    {matches.length>limit&&<button className="show-all" onClick={()=>setLimit(limit+30)}>Show more · {matches.length-limit} left</button>}
    {focus>0&&<SpeciesSheet initial={focus} owned={owned} close={()=>setFocus(0)}/>}
  </section>;
}
