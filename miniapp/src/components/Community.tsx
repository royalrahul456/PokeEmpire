"use client";

import { useEffect, useState } from "react";
import { Users, ChevronDown, Megaphone, Share2, UserPlus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { GuildData, PlayerProfile } from "@/types";
import { Avatar } from "./TrainerUI";

async function request(url:string,body?:object,signal?:AbortSignal) {
  const response=await apiFetch(url,{signal,...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if(!response.ok) throw Error(data.error || "Please try again.");
  return data;
}

type Contact={id:string;name:string;username:string;avatar_url?:string;level:number;state:"none"|"received"|"sent"|"friend"};
function TrainerCard({contact}:{contact:Contact}){
  const [card,setCard]=useState<{title:string;guild?:string;favorite?:string;badges:string[];cover?:string}>();
  const [message,notify]=useState("Loading card…");
  useEffect(()=>{
    const controller=new AbortController();
    request("/api/player/style?trainer="+encodeURIComponent(contact.id),undefined,controller.signal)
      .then(data=>setCard(data)).catch(e=>{if(!controller.signal.aborted)notify(e.message);});
    return ()=>controller.abort();
  },[contact.id]);
  return card?<div className="profile-id shared-card" data-cover={card.cover}>
    <div className="profile-cover"><strong>{contact.name}</strong></div>
    <div className="shared-info"><b>{card.title||"Trainer"}</b>
      <p>{card.guild||"No guild"} · {card.favorite||"No favorite"}</p>
      <small>{card.badges?.join(" · ")||"No badges yet"}</small></div>
  </div>:<p role="status">{message}</p>;
}
function Friends() {
  const [selected,pick]=useState<Contact|null>(null);
  const [q,input]=useState(""),[term,search]=useState("");
  const [rows,setRows]=useState<Contact[]>([]);
  const [status,notify]=useState("Loading…"),[busy,setBusy]=useState(false);
  const [revision,reload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    request("/api/friends?q="+encodeURIComponent(term),undefined,controller.signal).then(data=>{
      if(controller.signal.aborted) return;
      setRows(data.contacts);
      notify(data.contacts.length?"":term?"No matching trainers.":"Find a trainer by username to send a request.");
    }).catch(e=>{if(!controller.signal.aborted)notify(e.message);});
    return ()=>controller.abort();
  },[term,revision]);
  function load(value:string){pick(null);setRows([]);notify("Loading…");search(value);reload(n=>n+1);}
  async function change(c:Contact,action:string){
    if(c.state==="friend" && !window.confirm("Remove "+c.name+" from friends?"))return;
    setBusy(true);
    try {await request("/api/friends",{id:c.id,action});load(term);}
    catch(e){notify((e as Error).message);}
    finally{setBusy(false);}
  }
  return <div className="pe-stack">
    <form className="pe-line" onSubmit={e=>{e.preventDefault();load(q.trim());}}>
      <input aria-label="Trainer search" type="search" maxLength={48} placeholder="@username or exact nickname" value={q} onChange={e=>input(e.target.value)}/>
      <button>Search</button>
    </form>
    <button onClick={()=>{input("");load("");}}>{term?"Back to friends":"Refresh requests"}</button>
    {status&&<p role="status">{status}</p>}
    {selected&&<TrainerCard key={selected.id} contact={selected}/>}
    {rows.map(c=><div className="contact" key={c.id}>
      <Avatar name={c.name} src={c.avatar_url}/>
      <span><button aria-expanded={selected?.id===c.id} onClick={()=>pick(selected?.id===c.id?null:c)}>{c.name}</button><small>{c.username&&"@"+c.username+" · "}Lv. {c.level}</small></span>
      {c.state==="none"?<button disabled={busy} onClick={()=>change(c,"request")}><UserPlus size={15}/> Add</button>:
        <div>{c.state==="received"&&<button disabled={busy} onClick={()=>change(c,"accept")}>Accept</button>}
        <button disabled={busy} onClick={()=>change(c,"remove")}>{c.state==="friend"?"Remove":c.state==="sent"?"Cancel request":"Decline"}</button></div>}
    </div>)}
  </div>;
}

export function Social({player}:{player:PlayerProfile}){
  const [open,show]=useState(false),[message,notify]=useState("");
  const card=[player.nickname,player.username?"@"+player.username:"","Level "+player.level,player.pokemon_count+" caught",player.guild_name].filter(Boolean).join(" · ");
  async function share(){
    try{
      if(navigator.share) await navigator.share({title:"PokéEmpire trainer",text:card});
      else {await navigator.clipboard.writeText(card);notify("Trainer card copied");}
    }catch(e){if((e as Error).name!=="AbortError") notify(card);}
  }
  return <section className="pe-pane pe-stack">
    <details onToggle={e=>show(e.currentTarget.open)}>
      <summary data-sound="tap"><Users size={19}/> Friends & requests <ChevronDown className="disclose" size={16}/></summary>
      {open&&<Friends/>}
    </details>
    <button data-sound="tap" onClick={share}><Share2 size={16}/> Share trainer card</button>
    {message&&<p role="status">{message}</p>}
  </section>;
}

type Activity={created_at:string;name:string;kind:string;message:string};
export function GuildBoard({guild,me,refresh}:{guild:GuildData;me:number;refresh:()=>Promise<void>}) {
  const members=guild.members??[];
  const role=members.find(m=>m.user_id===me)?.role;
  const leader=guild.owner_id===me;
  const [notice,setNotice]=useState(""),[text,write]=useState(""),[msg,notify]=useState("");
  const [events,history]=useState<Activity[]>([]);
  const [target,select]=useState("");
  const [busy,setBusy]=useState(false),[version,update]=useState(0);
  const [xp,points]=useState(0),[visited,mark]=useState(false);
  const member=members.find(m=>String(m.user_id)===target);
  useEffect(()=>{
    const controller=new AbortController();
    request("/api/guild/board",undefined,controller.signal).then(data=>{
      if(controller.signal.aborted) return;
      points(data.xp??0);mark(!!data.visited);setNotice(data.notice);write(data.notice);history(data.events);
    }).catch(e=>{if(!controller.signal.aborted)notify(e.message);});
    return ()=>controller.abort();
  },[guild.id,version]);
  async function save(kind:"role"|"notice"|"visit"){
    setBusy(true);notify("");
    try{
      await request("/api/guild/board",{guild:guild.id,kind,message:text,user:target,role:member?.role==="co_leader"?"member":"co_leader"});
      if(kind==="role")await refresh();
      else {update(v=>v+1);notify(kind==="visit"?"Checked in · +100 guild XP":"Notice saved");}
    }catch(e){notify((e as Error).message);}
    finally{setBusy(false);}
  }
  const goal=(Math.floor(xp/1000)+1)*1000;
  const activity=[...events,...members.map(m=>({name:m.nickname||m.username,kind:"join",message:"Joined the guild",created_at:m.joined_at}))]
    .sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)).slice(0,20);
  return <section className="pe-pane pe-stack">
    <h3>Guild XP <small>{xp.toLocaleString()} / {goal.toLocaleString()}</small></h3>
    <progress aria-label="Guild XP milestone" max={1000} value={xp%1000}/>
    <small>Guild check-in level {goal/1000} · One check-in per trainer per UTC day</small>
    <button data-sound="reveal" className="guild-check" data-tier={xp>=5000?"aurora":xp>=1000?"gold":"sky"} disabled={busy||visited} onClick={()=>save("visit")}>{visited?"Checked in today":"Check in · +100 guild XP"}</button>
    <small>{xp>=5000?"Aurora trim unlocked":xp>=1000?"Gold trim unlocked · Aurora at 5,000 XP":"Gold trim at 1,000 XP"}</small>
    {notice&&<p className="guild-notice"><Megaphone size={17}/> {notice}</p>}
    {(leader||role==="co_leader")&&<details>
      <summary data-sound="tap">Manage guild <ChevronDown className="disclose" size={17}/></summary>
      <div className="pe-stack">
        <textarea aria-label="Guild notice" placeholder="Guild notice" maxLength={240} value={text} onChange={e=>write(e.target.value)}/>
        <button disabled={busy||notice===text.trim()} onClick={()=>save("notice")}>{text.trim()?"Post notice":"Clear notice"}</button>
        {leader&&<><select aria-label="Choose guild member" value={target} onChange={e=>select(e.target.value)}>
          <option value="">Choose a member</option>
          {members.filter(m=>m.user_id!==me&&m.role!=="leader").map(m=><option key={m.user_id} value={m.user_id}>{m.nickname||m.username} · {m.role}</option>)}
        </select>
        {member&&<button disabled={busy} onClick={()=>save("role")}>{member.role==="co_leader"?"Make member":"Make co-leader"}</button>}</>}
      </div>
    </details>}
    {msg&&<p role="status">{msg}</p>}
    <details><summary data-sound="tap">Recent activity <ChevronDown className="disclose" size={17}/></summary>
      {activity.map((a,i)=><p className="guild-event" key={i}><b>{a.name}</b> · {a.message||"Cleared the notice"}<small>{new Date(a.created_at).toLocaleDateString()}</small></p>)}
    </details>
  </section>;
}
