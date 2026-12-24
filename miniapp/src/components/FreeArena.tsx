"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {ArrowLeft,Shield,Swords,Zap,Timer,ChevronRight} from "lucide-react";
import {apiFetch} from "@/lib/api";
import {getTelegramWebApp,triggerTelegramHaptic} from "@/lib/telegram";
import {withDeadline} from "@/lib/requestDeadline";
import {moves,maxRounds,type Move,type ArenaView} from "@/lib/freeArena";
import {TrainerShell} from "./TrainerShell";

const actions={
  strike:{Icon:Zap,label:"Strike",tip:"Beats Break · 28"},
  guard:{Icon:Shield,label:"Guard",tip:"Beats Strike · 22"},
  break:{Icon:Swords,label:"Break",tip:"Beats Guard · 34"}
};
function Clock({end}:{end:number}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),250);
    return ()=>clearInterval(timer);
  },[]);
  const seconds=Math.max(0,Math.ceil((end-now)/1000));
  return <b className="arena-clock" data-low={seconds<=5}><Timer size={17}/>{seconds}s</b>;
}

export default function FreeArena({room,close}:{room:string;close:()=>void}){
  const [match,setMatch]=useState<ArenaView|null>(null);
  const [end,setEnd]=useState(0);
  const [error,report]=useState("");
  const [busy,pending]=useState(true);
  const [confirm,ask]=useState(false);
  const current=useRef<ArenaView|null>(null);
  const request=useRef(0);
  const acting=useRef(false);
  const stopRequests=useCallback(()=>{request.current+=1;acting.current=false;},[]);
  const running=match?.phase==="playing"||match?.phase==="waiting";
  const send=useCallback(async(action:"sync"|"join"|"move"|"leave",move?:Move)=>{
    if(acting.current)return;
    const serial=++request.current;
    const last=current.current;
    if(action!=="sync"){acting.current=true;pending(true);}
    try{
      const data=await withDeadline(async signal=>{
        const res=await apiFetch("/api/free-pvp",{method:"POST",signal,headers:{"Content-Type":"application/json"},
          body:JSON.stringify({action,move,room,id:last?.id,round:last?.round})});
        const result=await res.json();
        if(!res.ok)throw Error(result.error||"Could not connect.");
        return result;
      },7000);
      if(serial!==request.current)return;
      const next:ArenaView|null=data.match;
      report("");
      if(next&&next.round!==last?.round)triggerTelegramHaptic("light");
      if(next&&next.deadline!==last?.deadline)setEnd(Date.now()+next.deadline-next.now);
      current.current=next;
      if(!next||!last||last.id!==next.id||last.phase!==next.phase||last.round!==next.round||
          next.players.some((p,i)=>p.locked!==last.players[i]?.locked))setMatch(next);
      if(next?.phase==="finished")ask(false);
    }catch(e){
      if(serial===request.current)report((e as Error).message||"Reconnect to the arena.");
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
  const title=!match||match.phase==="waiting"?"Find a rival":match.phase==="playing"?"Round "+match.round+" / "+maxRounds:
    !match.round?"Search ended":match.winner===null?"Draw":match.winner===match.seat?"Victory":"Defeat";
  return <TrainerShell view="arena">
    <main className="free-arena">
      <header><button className="back-link" onClick={()=>running?ask(true):close()}><ArrowLeft size={18}/> Home</button>
        <strong>FREE PVP</strong>{running&&<Clock end={end}/>}</header>
      <section className="arena-field pe-pane">
        <Swords size={34}/><h1 aria-live="polite">{title}</h1>
        {match&&match.round>0?<div className="arena-fighters">
          {match.players.map((p,i)=><section key={i} data-me={i===match.seat}>
            <small>{i===match.seat?"YOU":"RIVAL"}</small>
            <h2>{p.name}</h2><progress value={p.hp} max={100}/><b>{p.hp} HP</b>
            {running&&<small>{p.locked?"Ready":"Choosing…"}</small>}
          </section>)}
        </div>:<p>{running?"Waiting for another trainer…":room?"Open the same group invitation to face a friend.":"Join the queue to face another trainer."}</p>}
      </section>
      {error&&<p role="alert">{error} <button onClick={()=>void send("sync")}>Reconnect</button></p>}
      {match?.phase==="playing"&&<>
        <p role="status">{mine?.locked?"Move locked. Waiting for the round to resolve.":"Choose one move before time runs out."}</p>
        <div className="arena-actions">{moves.map(move=>{
          const {Icon,label,tip}=actions[move];
          return <button key={move} className="pe-pane" aria-pressed={mine?.move===move}
            data-sound="tap" disabled={busy||!!mine?.locked} onClick={()=>void send("move",move)}>
            <Icon/><strong>{label}</strong><small>{tip}</small></button>;
        })}</div>
      </>}
      {!running&&<button className="arena-play" data-sound="reveal" disabled={busy}
        onClick={()=>void send("join")}>{busy?"Connecting…":room?"Join group room":match?"Find another rival":"Find match"} <ChevronRight size={19}/></button>}
      {running&&(confirm?<div className="pe-tabs">
        <button disabled={busy} onClick={()=>void send("leave")}>{match?.phase==="playing"?"Forfeit match":"Cancel search"}</button>
        <button onClick={()=>ask(false)}>Stay</button></div>:<button className="arena-exit" disabled={busy}
          onClick={()=>match?.phase==="waiting"?void send("leave"):ask(true)}>{match?.phase==="waiting"?"Cancel search":"Leave match"}</button>)}
      {match?.log.length?<section className="pe-pane arena-log"><h2>Match log</h2>
        {match.log.map((line,i)=><p key={i}>{line}</p>)}</section>:null}
      <details className="pe-pane"><summary>How to play</summary>
        <p>Both trainers start with 100 HP. Choose secretly within 20 seconds. Strike interrupts Break, Guard counters Strike and Break beats Guard.</p>
        <p>Matching Strikes deal 18 each. Matching Breaks deal 24 each. Two Guards block everything.</p>
        <p>After 10 rounds the higher HP wins. Equal HP is a draw. Missing a turn loses the match. If both miss, it ends in a draw.</p>
        <p>Free play. No entry cost, rewards or ranking changes.</p>
      </details>
    </main>
  </TrainerShell>;
}
