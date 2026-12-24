"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {ArrowLeft,Flag,Swords,Timer,ChevronRight} from "lucide-react";
import {roomForJoin} from "@/lib/arenaRoom";
import {apiFetch} from "@/lib/api";
import {getTelegramWebApp,triggerTelegramHaptic} from "@/lib/telegram";
import {withDeadline} from "@/lib/requestDeadline";
import {Avatar} from "./TrainerUI";
import type {PokemonItem} from "@/types";
import {factor,maxRounds,type Move,type ArenaView} from "@/lib/freeArena";
import {TrainerShell} from "./TrainerShell";

function Picker({ids,pick}:{ids:string[];pick:(ids:string[])=>void}){
  const [items,set]=useState<PokemonItem[]>([]);
  const [q,search]=useState("");
  const [status,info]=useState("Loading your collection…");
  const [version,reload]=useState(0);
  const [limit,more]=useState(24);
  useEffect(()=>{
    let disposed=false;
    async function load(){
      try{
        const data=await withDeadline(async signal=>{
          const res=await apiFetch("/api/pokemon",{signal,cache:"no-store"});
          if(!res.ok)throw Error((await res.json()).error||"Couldn’t load your collection.");
          return res.json();
        });
        if(!disposed){set(data.roster);info(data.roster.length<3?"Catch at least three Pokémon to enter.":"");}
      }catch(e){if(!disposed)info((e as Error).message||"Couldn’t load your collection.");}
    }
    void load();
    return ()=>{disposed=true;};
  },[version]);
  const key=(p:PokemonItem)=>String(p.raw_id??p.id);
  const term=q.toLowerCase().trim();
  const matches=items.filter(p=>[p.nickname,p.name,...p.types,String(p.pokemon_id)].some(v=>v?.toLowerCase().includes(term)));
  function choose(id:string){
    if(ids.includes(id))pick(ids.filter(k=>k!==id));
    else if(ids.length<3)pick([...ids,id]);
  }
  return <section className="team-picker pe-pane">
    <header><strong>Your team · {ids.length}/3</strong><button onClick={()=>{pick([]);reload(v=>v+1);}}>Refresh</button></header>
    <div className="team-slots">{[0,1,2].map(i=>{
      const p=items.find(p=>key(p)===ids[i]);
      return <button key={i} disabled={!ids[i]} onClick={()=>choose(ids[i])}>
        <small>{i===0?"Lead":"Reserve "+i}</small>
        <b>{p?p.nickname||p.name:"＋"}</b>{p&&<small>Lv. {p.level} · Remove</small>}
      </button>;
    })}</div>
    {status&&<p role="status">{status}</p>}
    <input type="search" placeholder="Find by name, type or number" aria-label="Search your Pokémon" value={q} onChange={e=>{search(e.target.value);more(24);}}/>
    <div className="team-list">
      {matches.slice(0,limit).map(p=>{
        const id=key(p),pos=ids.indexOf(id);
        return <button key={id} aria-pressed={pos>=0} disabled={ids.length===3&&pos<0} onClick={()=>choose(id)}>
          <Avatar src={p.image_url} name={p.name}/>
          <span><b>{p.nickname||p.name}{p.is_shiny?" ✦":""}</b>
          <small>Lv. {p.level} · {p.types.join(" / ")} · {p.max_hp} HP</small></span>
          <strong>{pos>=0?pos+1:"+"}</strong>
        </button>;
      })}
      {matches.length>limit&&<button onClick={()=>more(n=>n+24)}>Show more</button>}
      {!matches.length&&!status&&<p>No matching Pokémon</p>}
    </div>
  </section>;
}

function Clock({end}:{end:number}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),250);
    return ()=>clearInterval(timer);
  },[]);
  const seconds=Math.max(0,Math.ceil((end-now)/1000));
  return <b className="arena-clock" data-low={seconds<=5}><Timer size={17}/>{seconds}s</b>;
}

export default function FreeArena({room:initialRoom,close}:{room:string;close:()=>void}){
  const [room,setRoom]=useState(initialRoom);
  const [code,setCode]=useState("");
  const targetRoom=roomForJoin(code,room);
  const restoreRoom=useRef(!initialRoom);
  const [ids,pick]=useState<string[]>([]);
  const [match,setMatch]=useState<ArenaView|null>(null);
  const [end,setEnd]=useState(0);
  const [error,report]=useState("");
  const [busy,pending]=useState(true);
  const [confirm,ask]=useState(false);
  const current=useRef<ArenaView|null>(null);
  const request=useRef(0);
  const acting=useRef(false);
  const stopRequests=useCallback(()=>{request.current+=1;acting.current=false;},[]);
  function switchRoom(value:string){
    restoreRoom.current=false;
    if(value===room){setCode("");report("");return;}
    stopRequests();current.current=null;setMatch(null);report("");setCode("");pending(true);setRoom(value);
  }
  const running=match?.phase==="playing"||match?.phase==="waiting";
  const send=useCallback(async(action:"sync"|"join"|"move"|"leave",move?:Move,team?:string[],destination=room)=>{
    if(acting.current)return;
    const serial=++request.current;
    const last=current.current;
    if(action!=="sync"){acting.current=true;pending(true);}
    try{
      async function requestMatch(operation:typeof action){
        return withDeadline(async signal=>{
          const res=await apiFetch("/api/free-pvp",{method:"POST",signal,headers:{"Content-Type":"application/json"},
            body:JSON.stringify({action:operation,move,team,room:destination,resume:operation==="sync"&&restoreRoom.current,id:last?.id,round:last?.round})});
          const result=await res.json().catch(()=>null);
          if(!res.ok || !result || !("match" in result)){
            const message=res.status===401?"Reopen the Mini App from Telegram to refresh your session.":
              result?.error||"Could not connect to the arena.";
            throw Object.assign(Error(message+" ("+res.status+")"),{status:res.status});
          }
          return result;
        },15000);
      }
      let data;
      try{
        data=await requestMatch(action);
      }catch(error){
        // A lost response can still mean the server paired us. Read back the
        // same room before asking the trainer to submit their team again.
        const status=(error as {status?:number}).status;
        if(action!=="join" || (status && status<500) || serial!==request.current)throw error;
        const recovered=await requestMatch("sync");
        if(!recovered.match || recovered.match.phase==="finished")throw error;
        data=recovered;
      }
      if(serial!==request.current)return;
      const next:ArenaView|null=data.match;
      restoreRoom.current=false;
      if(action==="join")setCode("");
      if(next && typeof data.room==="string")setRoom(data.room);
      else if(action==="join")setRoom(destination);
      report("");
      if(next&&next.round!==last?.round){try{triggerTelegramHaptic("light");}catch{/* Optional on older Telegram clients. */}}
      if(next&&next.deadline!==last?.deadline)setEnd(Date.now()+next.deadline-next.now);
      if(next?.phase==="waiting"&&last?.phase!=="waiting")window.scrollTo(0,0);
      if(next?.phase==="playing"&&last?.phase!=="playing")window.scrollTo(0,0);
      current.current=next;
      if(!next||!last||last.id!==next.id||last.phase!==next.phase||last.round!==next.round||
          next.players.some((p,i)=>p.locked!==last.players[i]?.locked))setMatch(next);
      if(next?.phase!==last?.phase)ask(false);
    }catch(e){
      if(serial===request.current){
        report((e as Error).name==="AbortError"?"Connection timed out. Tap Reconnect.":(e as Error).message||"Reconnect to the arena.");
        if(action==="join")window.scrollTo(0,0);
      }
    }finally{
      if(serial===request.current){acting.current=false;pending(false);}
    }
  },[room]);
  useEffect(()=>{
    const tg=getTelegramWebApp();
    tg?.ready();tg?.expand();
    const back=()=>{if(current.current&&current.current.phase!=="finished")ask(true);else close();};
    tg?.BackButton?.show();
    tg?.BackButton?.onClick(back);
    let timer:ReturnType<typeof setTimeout>,ended=false,cycle=0;
    async function poll(){
      const generation=++cycle;
      if(!document.hidden)await send("sync");
      if(!ended&&!document.hidden&&generation===cycle&&current.current&&current.current.phase!=="finished")timer=setTimeout(poll,1400);
    }
    const focus=()=>{clearTimeout(timer);if(!document.hidden)void poll();};
    timer=setTimeout(poll,0);
    document.addEventListener("visibilitychange",focus);
    return ()=>{
      ended=true;clearTimeout(timer);stopRequests();
      document.removeEventListener("visibilitychange",focus);
      tg?.BackButton?.offClick(back);tg?.BackButton?.hide();
    };
  },[send,close,running,stopRequests]);

  const mine=match?.players[match.seat];
  const rival=match?.players[1-match.seat];
  const title=!match||match.phase==="waiting"?"3 vs 3":match.phase==="playing"?"Round "+match.round+" / "+maxRounds:
    !match.round?"Search ended":match.winner===null?"Draw":match.winner===match.seat?"Victory":"Defeat";
  return <TrainerShell view="arena">
    <main className="free-arena">
      <header><button className="back-link" onClick={()=>running?ask(true):close()}><ArrowLeft size={18}/> Home</button>
        <strong>FREE PVP</strong>{running&&<Clock end={end}/>}</header>
      {match?.phase==="playing"&&mine&&rival?<div className="duel match live-duel">
        <div className="duel-pane match-header">
          <div><small>Friendly duel · Turn {match.round}</small><strong>{rival.name}</strong></div>
          <button onClick={()=>ask(true)}><Flag size={16}/> Forfeit</button>
        </div>
        {confirm&&running&&<div className="pe-tabs">
          <button disabled={busy} onClick={()=>void send("leave")}>Confirm forfeit</button>
          <button onClick={()=>ask(false)}>Stay</button>
        </div>}
        <div className="duel-field live-field">
          {[rival,mine].map((p,i)=>{
            const active=p.team[p.active];
            const pct=100*active.hp/active.maxHp;
            return <section key={i} className={i?"ally":"rival"}>
              <div className="live-hud">
                <div><strong>{active.name}{active.shiny?" ✦":""}</strong><b>Lv.{active.level}</b></div>
                <div><small>HP</small><small>{active.hp}/{active.maxHp}</small></div>
                <div className="live-meter"><span style={{width:pct+"%",background:pct<=20?"#ff667a":pct<=50?"#ffcd60":"#00cc96"}}/></div>
                <div><small>{active.types.join(" / ")}</small><small>{p.team.filter(m=>m.hp).length}/3</small></div>
              </div>
              <Avatar key={p.active} name={active.name} src={active.art}/>
            </section>;
          })}
        </div>
      </div>:<section className="arena-field pe-pane">
        <Swords size={28}/><h1 aria-live="polite">{title}</h1>
        {match?.phase==="finished"&&<p>{rival?"vs "+rival.name+" · ":""}{match.log[0]}</p>}
        {running&&confirm&&<button onClick={()=>ask(false)}>Keep waiting</button>}
        <p>{running?room?"Waiting for your friend to join…":"Searching for a trainer…":room?"Both players must choose three Pokémon and tap Join room.":"Choose three Pokémon. Your first pick leads."}</p>
        {room&&<p>Room <code>{room}</code></p>}
        {!running&&<form className="live-room" onSubmit={e=>{
          e.preventDefault();
          if(targetRoom!==null && ids.length===3 && targetRoom)void send("join",undefined,ids,targetRoom);
          else if(targetRoom!==null)switchRoom(targetRoom);
          else report("Enter the complete room code from your friend.");
        }}>
          <input aria-label="Room code" disabled={busy} placeholder="Paste room code or Telegram invite" value={code} onChange={e=>setCode(e.target.value)} autoCapitalize="none" autoCorrect="off"/>
          <button disabled={busy||!code.trim()}>{ids.length===3?"Join room":"Use code"}</button>
          <button type="button" disabled={busy} onClick={()=>switchRoom(room?"":Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(16).padStart(2,"0")).join(""))}>
            {room?"Public queue":"Create room"}
          </button>
        </form>}
      </section>}
      {error&&<p role="alert">{error} <button onClick={()=>void send("sync",undefined,undefined,running?room:targetRoom??room)}>Reconnect</button></p>}
      {match?.phase==="playing"&&mine&&rival&&<>
        <p role="status">{mine.locked?"Choice locked. Waiting for your rival.":rival.locked?"Rival ready · Choose an attack or switch":"Attack or switch Pokémon"}</p>
        <div className="arena-actions">{mine.team[mine.active].moves.map((move,slot)=>
          <button key={slot} className="pe-pane" aria-pressed={mine.move?.kind==="attack"&&mine.move.slot===slot}
            data-sound="tap" disabled={busy||mine.locked} onClick={()=>void send("move",{kind:"attack",slot})}>
            <span><strong>{move.name}</strong><small>{move.type}</small></span>
            <span>PWR {move.power} <b>×{factor(move.type,rival.team[rival.active].types)}</b></span></button>)}</div>
      </>}
      {running&&mine&&<div className="team-slots">{mine.team.map((p,slot)=>
        <button key={slot} disabled={busy||mine.locked||slot===mine.active||!p.hp||!match?.round}
          aria-pressed={mine.move?.kind==="switch"&&mine.move.slot===slot}
          onClick={()=>void send("move",{kind:"switch",slot})}>
          <small>{!p.hp?"Fainted":slot===mine.active?"Active":match?.round?"Switch":"Reserve"}</small>
          <b>{p.name}</b><small>{p.hp}/{p.maxHp} HP</small>
        </button>)}</div>}
      {!running&&<Picker ids={ids} pick={pick}/>}
      {!running&&targetRoom===null&&<p role="alert">Enter a complete room code or a Telegram invitation.</p>}
      {!running&&<button className="arena-play" data-sound="reveal" disabled={busy||ids.length!==3||targetRoom===null}
        onClick={()=>{if(targetRoom!==null)void send("join",undefined,ids,targetRoom);}}>{busy?"Connecting…":targetRoom?"Join room · "+targetRoom:"Find public match"} <ChevronRight size={19}/></button>}
      {match?.phase==="waiting"&&<button className="arena-exit" disabled={busy} onClick={()=>void send("leave")}>Cancel search</button>}
      {match?.log.length?<section className="pe-pane arena-log"><h2>Match log</h2>
        {match.log.map((line,i)=><p key={i}>{line}</p>)}</section>:null}
      <details className="pe-pane"><summary>How to play</summary>
        <p>Pick 3 Pokémon from your own collection. Both trainers have 20 seconds to choose an attack or switch. Switches happen first and use the turn.</p>
        <p>Faster Pokémon attack first. Speed ties alternate. Type matchups affect damage. The next healthy teammate replaces a fainted Pokémon automatically.</p>
        <p>Defeat all three to win. After 50 rounds, remaining Pokémon count, then remaining HP percentage, decide the result. Missing a turn loses. Two timeouts draw.</p>
        <p>Free play. No entry cost, rewards or ranking changes.</p>
      </details>
    </main>
  </TrainerShell>;
}
