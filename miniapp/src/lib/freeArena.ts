export const moves=["strike","guard","break"] as const;
export type Move=typeof moves[number];
export type Fighter={name:string;hp:number;move:Move|null};
export type Arena={
  id:string; players:Fighter[]; round:number; deadline:number;
  phase:"waiting"|"playing"|"finished"; winner:number|null; log:string[];
};
export const turnMs=20000;
export const waitMs=60000;
export const maxRounds=10;
export function fighter(name:string):Fighter{return {name,hp:100,move:null};}

export function lobby(id:string,name:string,now:number):Arena{
  return {id,players:[fighter(name)],round:0,deadline:now+waitMs,phase:"waiting",winner:null,log:[]};
}

export function enter(s:Arena,name:string,now:number){
  if(s.phase!=="waiting"||now>=s.deadline)return false;
  s.players.push(fighter(name));s.phase="playing";s.round=1;s.deadline=now+turnMs;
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

// Simultaneous choices. Strike interrupts Break, Guard counters Strike,
// and Break defeats Guard. Equal attacks trade damage.
const damage:Record<Move,Record<Move,number>>={
  strike:{strike:18,guard:0,break:28},
  guard:{strike:22,guard:0,break:0},
  break:{strike:0,guard:34,break:24}
};

export function play(s:Arena,seat:number,round:number,move:Move,now:number){
  if(expire(s,now)||s.phase!=="playing"||round!==s.round||!moves.includes(move)||
    !s.players[seat]||s.players[seat].move)return false;
  s.players[seat].move=move;
  const [a,b]=s.players;
  if(a.move&&b.move){
    const hitA=damage[b.move][a.move],hitB=damage[a.move][b.move];
    a.hp=Math.max(0,a.hp-hitA);b.hp=Math.max(0,b.hp-hitB);
    s.log.unshift("R"+round+" · "+a.name+" "+a.move+" (−"+hitA+") · "+b.name+" "+b.move+" (−"+hitB+")");
    a.move=b.move=null;
    if(!a.hp||!b.hp||s.round>=maxRounds){
      finish(s,a.hp===b.hp?null:a.hp>b.hp?0:1,a.hp&&b.hp?"Round limit reached.":"Knockout.");
    }else{s.round++;s.deadline=now+turnMs;}
  }
  return true;
}

export function snapshot(s:Arena,seat:number,now:number){
  return {...s,seat,now,players:s.players.map(({name,hp,move},i)=>({
    name,hp,locked:!!move,move:i===seat?move:null
  }))};
}
export type ArenaView=ReturnType<typeof snapshot>;
