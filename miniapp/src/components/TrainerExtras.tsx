"use client";
import {apiFetch} from "@/lib/api";
import {useState,useEffect,useRef} from "react";
import {Award,ChevronDown,Flame,Gem,BookOpen,Medal,Shield,Palette} from "lucide-react";
import type {PokemonItem, PlayerProfile} from "@/types";

export function saved(key:string,fallback="") {
  try {return localStorage.getItem("pe_"+key) ?? fallback;} catch {return fallback;}
}
export function remember(key:string,value:string) {
  try {localStorage.setItem("pe_"+key,value);} catch { /* Keep the current session usable. */ }
}
export function useStyle(player:PlayerProfile|null,roster:PokemonItem[]) {
  const id=player?.id;
  const [prefs,setPrefs]=useState(()=>({
    cover:saved("cover_"+id,"Empire"),favorite:saved("favorite_"+id),
    tag:saved("tag_"+id,"⚡ Pokémon Master"),visible:false
  }));
  const [sync,status]=useState("Checking saved style…");
  const [saving,busy]=useState(false);
  const queue=useRef(Promise.resolve());
  const revision=useRef(0);
  const {cover,favorite}=prefs;
  function change(patch:Partial<typeof prefs>){
    if(!id)return;
    const version=++revision.current;
    busy(true);status("Saving…");
    setPrefs(old=>({...old,...patch}));
    queue.current=queue.current.then(async()=>{
      try{
        const res=await apiFetch("/api/player/style",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(patch)});
        const data=await res.json();
        if(!res.ok||!data.prefs)throw Error("Save failed");
        if(version!==revision.current)return;
        setPrefs(old=>({...old,...data.prefs}));
        for(const key of ["cover","favorite","tag"])if(typeof data.prefs[key]==="string")remember(key+"_"+id,data.prefs[key]);
        status("Style saved");
      }catch{
        if(version===revision.current){
          status("Could not save. Reopen your profile to reload saved settings.");
          if(patch.visible!==undefined)setPrefs(old=>({...old,visible:!patch.visible}));
        }
      }finally{if(version===revision.current)busy(false);}
    });
  }
  useEffect(()=>{
    if(!id)return;
    const controller=new AbortController();
    async function refresh(){
      const version=revision.current;
      await queue.current;
      try{
        const response=await apiFetch("/api/player/style",{signal:controller.signal,cache:"no-store"});
        const data=await response.json();
        if(!response.ok||!("prefs" in data))throw Error();
        if(controller.signal.aborted||version!==revision.current)return;
        if(data.prefs)setPrefs(old=>({...old,...data.prefs}));
        status(data.prefs?"Style synced":"Change your style to save it across devices.");
      }catch{if(!controller.signal.aborted&&version===revision.current)status("Offline · Showing local settings");}
    }
    const resume=()=>{if(!document.hidden)void refresh();};
    void refresh();
    document.addEventListener("visibilitychange",resume);
    const timer=setInterval(resume,30000);
    return ()=>{controller.abort();clearInterval(timer);document.removeEventListener("visibilitychange",resume);};
  },[id]);
  const partner=roster.find(m=>String(m.raw_id??m.id)===favorite);
  const badges=[
    {label:"Collector",value:new Set(roster.map(m=>m.pokemon_id)).size,goal:5,unit:"species",icon:BookOpen},
    {label:"Trailblazer",value:Math.max(player?.best_streak??0,player?.current_streak??0),goal:7,unit:"day streak",icon:Flame},
    {label:"Ace",value:player?.level??0,goal:20,unit:"levels",icon:Medal},
    {label:"Shiny hunter",value:roster.filter(m=>m.is_shiny).length,goal:1,unit:"shiny",icon:Gem},
    {label:"Guildmate",value:player?.guild_id?1:0,goal:1,unit:"guild",icon:Shield},
    {label:"Explorer",value:new Set(roster.flatMap(m=>m.types)).size,goal:12,unit:"types",icon:Award},
  ];
  const unlocked=badges.filter(b=>b.value>=b.goal).map(b=>b.label).join("|");
  const [recent,announce]=useState("");
  const [alerts,inbox]=useState<string[]>(()=>saved("alerts_"+id).split("|").filter(Boolean));
  useEffect(()=>{
    if(!id||!unlocked)return;
    const known=saved("unlocks_"+id).split("|").filter(Boolean);
    const added=unlocked.split("|").filter(name=>!known.includes(name));
    if(!added.length)return;
    const timer=setTimeout(()=>{
      remember("unlocks_"+id,[...known,...added].join("|"));
      const all=[...added,...saved("alerts_"+id).split("|").filter(Boolean)];
      remember("alerts_"+id,all.join("|"));
      inbox(all);
      announce(added.join(" · "));
    },0);
    return ()=>clearTimeout(timer);
  },[id,unlocked]);
  useEffect(()=>{
    if(!recent)return;
    const timer=setTimeout(()=>announce(""),4200);
    return ()=>clearTimeout(timer);
  },[recent]);
  const earned=badges.filter(b=>b.value>=b.goal).length;
  return {alerts,recent,clear:()=>{remember("alerts_"+id,"");inbox([]);},cover,favorite,partner,badges,earned,frame:earned>=5?"aurora":earned>=3?"gold":"silver",
    tag:prefs.tag,visible:prefs.visible,sync,saving,
    setCover:(cover:string)=>change({cover}), setTag:(tag:string)=>change({tag}),
    setVisible:(visible:boolean)=>change({visible}),setFavorite:(favorite:string)=>change({favorite})};
}

export function TrainerExtras({style,roster,title}:{style:ReturnType<typeof useStyle>;roster:PokemonItem[];title:(label:string)=>void}){
  return <section className="pe-pane pe-stack">
    {style.recent&&<div className="level-pop" role="status">Unlocked · {style.recent}</div>}
    <details><summary>Notifications · {style.alerts.length}<ChevronDown className="disclose" size={16}/></summary>
      {style.alerts.map(label=><p key={label}>Badge earned · {label}</p>)}
      {style.alerts.length?<button onClick={style.clear}>Mark all read</button>:<p>No new achievements</p>}
    </details>
    <details>
      <summary data-sound="reveal"><Award size={20}/> Achievements · {style.earned}/6 <ChevronDown className="disclose" size={16}/></summary>
      <p>Choose an earned title. Your frame turns gold at 3 badges and aurora at 5.</p>
      <div className="earned-grid">{style.badges.map(({label,value,goal,unit,icon:Icon})=>
        <button key={label} data-sound="reveal" disabled={value<goal} onClick={()=>title(label)}>
          <Icon size={23}/><strong>{label}</strong><small>{Math.min(value,goal)}/{goal} {unit}</small>
        </button>)}</div>
    </details>
    <details><summary data-sound="tap"><Palette size={19}/> Trainer style <ChevronDown className="disclose" size={16}/></summary>
      <div className="pe-stack">
        <button disabled={style.saving} aria-pressed={style.visible} onClick={()=>style.setVisible(!style.visible)}>Public trainer card · {style.visible?"On":"Off"}</button>
        <small>When on, other trainers can view your title, favorite species, guild and badges in search.</small>
        <label>Favorite Pokémon
          <select value={style.partner?style.favorite:""} onChange={e=>style.setFavorite(e.target.value)}>
            <option value="">No favorite</option>
            {roster.map(m=><option key={m.raw_id??m.id} value={m.raw_id??m.id}>{m.nickname||m.name} · Lv. {m.level}</option>)}
          </select>
        </label>
        <div className="pe-tabs">{["Empire","Lagoon","Ember"].map(c=>
          <button key={c} data-sound="tap" aria-pressed={style.cover===c} onClick={()=>style.setCover(c)}>{c}</button>)}</div>
      </div>
    </details>
    <small role="status">{style.sync}</small>
  </section>;
}
