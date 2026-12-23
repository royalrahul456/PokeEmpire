"use client";

import {useEffect,useRef,useState} from "react";
import {ChevronRight,Clock3,Film,Sparkles,X} from "lucide-react";
import {apiFetch} from "@/lib/api";
import {triggerTelegramHaptic} from "@/lib/telegram";
import type {Offer} from "@/lib/dailyArt";
import type {PokemonItem} from "@/types";
import {withDeadline} from "@/lib/requestDeadline";
import {FormArt} from "./FormArt";
import {GemIcon} from "./Icons";

type Lineup={items:Offer[];now:number;resetsAt:number};
type Props={gems:number;roster:PokemonItem[];refresh:()=>Promise<void>};

export function ArtGallery({gems,roster,refresh}:Props){
  const [lineup,setLineup]=useState<Lineup>();
  const [error,report]=useState("");
  const [version,reload]=useState(0);
  const [selected,select]=useState<Offer>();
  const [ready,setReady]=useState(false);
  const [busy,wait]=useState(false);
  const [message,notify]=useState("");
  const [paid,receipt]=useState<number>();
  const dialog=useRef<HTMLDialogElement>(null);
  const lock=useRef(false);
  useEffect(()=>{
    let cancelled=false;
    let timer:ReturnType<typeof setTimeout>;
    let expires=Infinity;
    const update=()=>reload(v=>v+1);
    const focus=()=>{if(!document.hidden&&Date.now()>=expires)update();};
    async function load(){
      try{
        const data:Lineup=await withDeadline(async signal=>{
          const res=await apiFetch("/api/shop/art",{signal,cache:"no-store"});
          if(!res.ok)throw Error();
          return res.json();
        });
        if(cancelled)return;
        setLineup(data);report("");
        const remaining=Math.max(1000,data.resetsAt-data.now);
        expires=Date.now()+remaining;
        timer=setTimeout(update,remaining+100);
      }catch{if(!cancelled)report("Couldn’t load today’s art.");}
    }
    void load();
    document.addEventListener("visibilitychange",focus);
    return ()=>{cancelled=true;clearTimeout(timer);document.removeEventListener("visibilitychange",focus);};
  },[version]);

  useEffect(()=>{
    const el=dialog.current;
    if(!selected||!el)return;
    if(typeof el.showModal==="function")el.showModal();
    else el.setAttribute("open","");
    return ()=>el.close?.();
  },[selected]);

  const owns=(item:Offer)=>roster.some(m=>m.pokemon_id===item.pokemonId && m.form_index===item.formIndex);
  const expired=!!error||!lineup?.items.some(item=>item.id===selected?.id);
  async function buy(item:Offer){
    if(lock.current||expired||!ready||owns(item)||gems<item.gemCost)return;
    lock.current=true;wait(true);notify("");
    try{
      const result=await withDeadline(async signal=>{
        const res=await apiFetch("/api/shop/buy-art",{method:"POST",signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({itemId:item.id})});
        return {res,data:await res.json()};
      },20000);
      if(!result.res.ok||!result.data.success){
        notify(result.data.error||"Could not buy this artwork.");
        if(result.res.status===409){reload(v=>v+1);void refresh();}
        return;
      }
      receipt(result.data.remainingGems);
      triggerTelegramHaptic("success");
      void refresh();
    }catch{notify("Purchase unconfirmed. Check your collection before retrying.");void refresh();}
    finally{lock.current=false;wait(false);}
  }
  return <section className="art-gallery" aria-label="Daily art shop">
    <header><div><small><Sparkles size={14}/> DAILY GALLERY</small><h2>Pokémon art</h2></div>
      <span><GemIcon size={18}/>{gems.toLocaleString()}</span></header>
    <p><Clock3 size={14}/> New selection at 00:00 UTC</p>
    {error?<button className="art-retry" onClick={()=>reload(v=>v+1)}>{error} Retry</button>:
      !lineup?<div className="dex-loading" role="status">Opening the gallery…</div>:
      !lineup.items.length?<p>No alternate art has been uploaded yet.</p>:
      <div className="art-wall">{lineup.items.map((item,i)=>
        <button key={item.id} className="art-tile" data-form={item.formIndex} data-sound="reveal"
          style={{animationDelay:i*55+"ms"}} onClick={()=>{setReady(false);receipt(undefined);notify("");select(item);}}>
          <FormArt media={item}/>
          <small>{item.kind==="video"&&<Film size={13}/>}{item.formName}</small>
          <div><strong>{item.name}</strong><span>{owns(item)?"Owned":<><GemIcon size={15}/>{item.gemCost}</>}<ChevronRight size={15}/></span></div>
        </button>
      )}</div>}
    {selected&&<dialog ref={dialog} className="art-dialog" aria-label={selected.name+" art preview"} data-form={selected.formIndex}
      onCancel={e=>{e.preventDefault();if(!busy)select(undefined);}}>
      <button className="art-close" disabled={busy} aria-label="Close preview" onClick={()=>select(undefined)}><X size={20}/></button>
      <div className="art-stage" data-unlocked={paid!==undefined}>
        <FormArt key={selected.id} media={selected} preview onReady={()=>setReady(true)}/>
      </div>
      <div className="art-copy">
        <small>{selected.formName} · {selected.rarity} · Lv. 50</small>
        <h2>{selected.name}</h2>
        {paid!==undefined?<p role="status">Added to your collection · {paid} PokéGems left</p>:<>
          <p>{expired?"This selection has changed. Reopen the gallery.":owns(selected)?"Already in your collection":gems<selected.gemCost?"Not enough PokéGems":"Adds this exact form to your collection."}</p>
          {message&&<p role="alert">{message}</p>}
          <button className="art-confirm" disabled={expired||busy||!ready||owns(selected)||gems<selected.gemCost}
            onClick={()=>void buy(selected)}>{busy?"Saving…":<>Buy for <GemIcon size={18}/>{selected.gemCost}</>}</button>
        </>}
      </div>
    </dialog>}
  </section>;
}
