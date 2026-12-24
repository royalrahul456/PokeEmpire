export type Attack={name:string;type:string;power:number;special:boolean};
export type Member={name:string;art:string;shiny:boolean;level:number;types:string[];hp:number;maxHp:number;
  atk:number;def:number;specialAtk:number;specialDef:number;speed:number;moves:Attack[]};
export type Move={kind:"attack"|"switch";slot:number};
type Fighter={name:string;team:Member[];active:number;move:Move|null};
export type Arena={id:string;format:"teams";players:Fighter[];round:number;deadline:number;
  phase:"waiting"|"playing"|"finished";winner:number|null;log:string[]};
export const turnMs=20000,waitMs=60000,maxRounds=50;
const trainer=(name:string,team:Member[]):Fighter=>({name,team,active:0,move:null});
export function lobby(id:string,name:string,now:number,team:Member[]):Arena{
  if(team.length!==3)throw Error("Select three Pokémon.");
  return {id,format:"teams",players:[trainer(name,team)],round:0,deadline:now+waitMs,phase:"waiting",winner:null,log:[]};
}
export function enter(s:Arena,name:string,now:number,team:Member[]){
  if(s.phase!=="waiting"||now>=s.deadline||team.length!==3)return false;
  s.players.push(trainer(name,team));s.phase="playing";s.round=1;s.deadline=now+turnMs;
  return true;
}
function finish(s:Arena,winner:number|null,reason:string){
  s.phase="finished";s.winner=winner;s.log.unshift(reason);
  s.players.forEach(p=>{p.move=null;});
}
export function expire(s:Arena,now:number){
  if(s.phase==="finished"||now<s.deadline)return false;
  if(s.phase==="waiting")finish(s,null,"No opponent joined in time.");
  else{
    const played=s.players.findIndex(p=>p.move!==null);
    finish(s,played<0?null:played,played<0?"Both trainers ran out of time.":"Turn time expired.");
  }
  return true;
}
export function leave(s:Arena,seat:number){
  if(s.phase==="finished"||!s.players[seat])return false;
  if(s.phase==="waiting")finish(s,null,"Search cancelled.");
  else finish(s,1-seat,"A trainer left the match.");
  return true;
}

// Defender types taking double, half, and zero damage respectively.
const chart:Record<string,string[]>={
  Normal:["","Rock Steel","Ghost"],
  Fire:["Grass Ice Bug Steel","Fire Water Rock Dragon"],
  Water:["Fire Ground Rock","Water Grass Dragon"],
  Electric:["Water Flying","Electric Grass Dragon","Ground"],
  Grass:["Water Ground Rock","Fire Grass Poison Flying Bug Dragon Steel"],
  Ice:["Grass Ground Flying Dragon","Fire Water Ice Steel"],
  Fighting:["Normal Ice Rock Dark Steel","Poison Flying Psychic Bug Fairy","Ghost"],
  Poison:["Grass Fairy","Poison Ground Rock Ghost","Steel"],
  Ground:["Fire Electric Poison Rock Steel","Grass Bug","Flying"],
  Flying:["Grass Fighting Bug","Electric Rock Steel"],
  Psychic:["Fighting Poison","Psychic Steel","Dark"],
  Bug:["Grass Psychic Dark","Fire Fighting Poison Flying Ghost Steel Fairy"],
  Rock:["Fire Ice Flying Bug","Fighting Ground Steel"],
  Ghost:["Psychic Ghost","Dark","Normal"],
  Dragon:["Dragon","Steel","Fairy"],
  Dark:["Psychic Ghost","Fighting Dark Fairy"],
  Steel:["Ice Rock Fairy","Fire Water Electric Steel"],
  Fairy:["Fighting Dragon Dark","Fire Poison Steel"]
};
export function factor(type:string,types:string[]){
  const row=chart[type]??[];
  return types.reduce((n,t)=>n*(row[2]?.split(" ").includes(t)?0:row[0]?.split(" ").includes(t)?2:row[1]?.split(" ").includes(t)?0.5:1),1);
}
function resolve(s:Arena,now:number){
  const [a,b]=s.players;
  const events:string[]=[];
  for(const p of s.players){
    if(p.move?.kind==="switch"){
      p.active=p.move.slot;
      events.push(p.name+" sent out "+p.team[p.active].name);
    }
  }
  const diff=a.team[a.active].speed-b.team[b.active].speed;
  const order=diff>0||(!diff&&s.round%2)?[a,b]:[b,a];
  for(const p of order){
    const other=p===a?b:a;
    const source=p.team[p.active],target=other.team[other.active];
    if(!source.hp||p.move?.kind!=="attack")continue;
    const attack=source.moves[p.move.slot];
    const multiplier=factor(attack.type,target.types);
    const ratio=attack.special?source.specialAtk/target.specialDef:source.atk/target.def;
    const power=((2*source.level/5+2)*attack.power*ratio/50+2)*(source.types.includes(attack.type)?1.5:1);
    const loss=multiplier===0?0:Math.min(target.hp,Math.max(1,Math.floor(power*multiplier)));
    target.hp-=loss;
    events.push(source.name+" used "+attack.name+" · "+(loss?"−"+loss+" HP":"immune"));
    if(!target.hp)events.push(target.name+" fainted");
  }
  for(const p of s.players){
    p.move=null;
    if(!p.team[p.active].hp){
      const next=p.team.findIndex(m=>m.hp>0);
      if(next>=0){p.active=next;events.push(p.name+" sent out "+p.team[next].name);}
    }
  }
  s.log.unshift("R"+s.round+" · "+events.join(" · "));
  s.log.length=Math.min(s.log.length,12);
  const score=(p:Fighter)=>p.team.reduce((n,m)=>n+(m.hp?1000+Math.round(100*m.hp/m.maxHp):0),0);
  const left=score(a),right=score(b);
  if(!left||!right||s.round>=maxRounds){
    finish(s,left===right?null:left>right?0:1,!left||!right?"All three Pokémon fainted.":"Turn limit reached.");
  }else{s.round++;s.deadline=now+turnMs;}
}

export function play(s:Arena,seat:number,round:number,move:Move,now:number){
  const p=s.players[seat];
  if(expire(s,now)||s.phase!=="playing"||round!==s.round||!p||p.move||!move||
    !Number.isInteger(move.slot)||move.slot<0)return false;
  const {kind,slot}=move;
  if(kind==="switch"){
    if(slot===p.active||!p.team[slot]?.hp)return false;
  }else if(kind!=="attack"||!p.team[p.active].moves[slot])return false;
  p.move={kind,slot};
  if(s.players.every(t=>t.move))resolve(s,now);
  return true;
}
export function snapshot(s:Arena,seat:number,now:number){
  return {...s,seat,now,players:s.players.map(({name,active,team,move},i)=>({
    name,active,team:team.map(m=>({...m,moves:i===seat?m.moves:[]})),locked:!!move,move:i===seat?move:null
  }))};
}
export type ArenaView=ReturnType<typeof snapshot>;
