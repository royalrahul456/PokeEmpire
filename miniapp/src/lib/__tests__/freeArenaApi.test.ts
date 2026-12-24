import {expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {POST} from "@/app/api/free-pvp/route";
import {roomForJoin} from "../arenaRoom";
import type {Arena} from "@/lib/freeArena";

const memory=vi.hoisted(()=>({
  uid:1, rows:[] as {host:number;guest?:number;room:string;state:Arena}[]
}));
vi.mock("@/lib/auth",()=>({requireUser:async()=>({ok:true,userId:memory.uid})}));
vi.mock("@/lib/db",()=>({
  queryDb:async()=>[],
  withTransaction:async(fn:(client:unknown)=>Promise<Response>)=>fn({query:async(sql:string,args:unknown[]=[])=>{
    const [first,second,third,fourth]=args;
    const rows=memory.rows;
    if(sql.includes("pg_advisory")||sql.includes("DELETE FROM"))return {rows:[]};
    if(sql.includes("FROM user_pokemon")){
      expect(sql).toContain("up.user_id=$1");
      const ids=first===1?[1,2,3]:first===2?[4,5,6]:[7,8,9];
      return {rows:ids.map(id=>({id:String(id),name:"Member "+id,pokemon_id:25,level:50,iv_hp:1,iv_atk:2,iv_spd:3,iv_def:4}))};
    }
    if(sql.includes("FROM users"))return {rows:[{name:"Trainer "+first}]};
    if(sql.includes("WHERE (host="))return {rows:structuredClone(rows.filter(r=>r.host===first||r.guest===first).slice(-1))};
    if(sql.includes("WHERE guest IS NULL"))return {rows:structuredClone(rows.filter(r=>!r.guest&&r.host!==first&&r.room===second&&r.state.phase==="waiting"))};
    if(sql.startsWith("INSERT INTO")){
      rows.push({host:Number(second),room:String(third),state:structuredClone(fourth as Arena)});
      return {rows:[]};
    }
    if(sql.includes("SET guest=")){
      const r=rows.find(row=>row.state.id===third)!;
      r.guest=Number(first);r.state=structuredClone(second as Arena);
      return {rows:[]};
    }
    if(sql.includes("SET state=")){
      rows.find(row=>row.state.id===second)!.state=structuredClone(first as Arena);
      return {rows:[]};
    }
    throw new Error("Unexpected test query");
  }})
}));

async function call(user:number,action:string,options:Record<string,unknown>={}){
  memory.uid=user;
  const res=await POST(new NextRequest("https://example.org/api/free-pvp",{method:"POST",body:JSON.stringify({action,team:[0,1,2].map(i=>String((user-1)*3+1+i)),...options})}));
  expect(res.status).toBe(200);
  return (await res.json()).match;
}
it("pairs distinct accounts within a room, protects choices, resumes and times out",async()=>{
  const room="sample_room_1234";
  const first=await call(1,"join",{room});
  expect((await call(1,"join",{room})).id).toBe(first.id);
  expect((await call(2,"join")).id).not.toBe(first.id);
  const second=await call(3,"join",{room});
  expect(second.id).toBe(first.id);
  expect(second.seat).toBe(1);
  expect(await call(4,"sync",{id:first.id})).toBeNull();
  const move={id:first.id,round:1,move:{kind:"switch",slot:1}};
  await call(1,"move",move);
  expect((await call(3,"sync")).players[0].move).toBeNull();
  await call(3,"move",{...move,move:{kind:"attack",slot:0}});
  const updated=await call(1,"sync");
  expect(updated.round).toBe(2);
  expect(updated.players[0].active).toBe(1);
  expect(updated.players[0].team[1].hp).toBeLessThan(updated.players[0].team[1].maxHp);
  expect(updated.players[1].team).toHaveLength(3);
  await call(1,"move",{...move,round:2,move:{kind:"attack",slot:0}});
  memory.rows[0].state.deadline=Date.now()-1;
  expect((await call(3,"sync")).winner).toBe(0);
  expect((await call(2,"sync")).phase).toBe("waiting");
});

it("rejects another trainer’s team without inserting a match",async()=>{
  memory.uid=4;
  const count=memory.rows.length;
  const response=await POST(new NextRequest("https://example.org/api/free-pvp",{method:"POST",body:JSON.stringify({action:"join",team:["1","2","3"]})}));
  expect(response.status).toBe(409);
  expect(memory.rows).toHaveLength(count);
});

it("switches from an old queue into a friend's invitation and synchronizes both seats",async()=>{
  memory.rows.length=0;
  const room="room_for_friends";
  const old=await call(1,"join");
  const waiting=await call(2,"join",{room});
  expect(waiting.deadline-waiting.now).toBe(180000);
  expect(await call(1,"sync",{room})).toBeNull();
  const guest=await call(1,"join",{room});
  const host=await call(2,"sync",{room});
  expect(host.id).toBe(guest.id);
  expect(host.phase).toBe("playing");
  expect(host.seat).toBe(0);
  expect(guest.seat).toBe(1);
  expect(memory.rows.find(r=>r.state.id===old.id)?.state.phase).toBe("finished");
  expect((await call(1,"join")).id).toBe(host.id);
  expect((await call(2,"sync",{room})).players).toHaveLength(2);
  expect(memory.rows).toHaveLength(2);
});

it("lets the original host rejoin after an expired private search",async()=>{
  memory.rows.length=0;
  const room="invite_12345678";
  await call(1,"join",{room});
  memory.rows[0].state.deadline=Date.now()-1;
  await call(1,"sync",{room});
  const next=await call(2,"join",{room});
  expect(next.phase).toBe("waiting");
  const rejoined=await call(1,"join",{room});
  expect(rejoined.id).toBe(next.id);
  expect(rejoined.phase).toBe("playing");
});

it("uses typed codes and pasted invitations without falling back to public play",()=>{
  const room="Abc_555-xyz789";
  expect(roomForJoin(" "+room+" ","")).toBe(room);
  expect(roomForJoin("https://t.me/TestBot?startapp=pvp_"+room,"another_room")).toBe(room);
  expect(roomForJoin("short","")).toBeNull();
  expect(roomForJoin("",room)).toBe(room);
  expect(roomForJoin("","")).toBe("");
});

it("retains a private queue on reopen and lets both trainers join again after a game",async()=>{
  memory.rows.length=0;
  const room="invite_12345678";
  const host=await call(1,"join",{room});
  expect((await call(1,"sync",{resume:true})).id).toBe(host.id);
  const guest=await call(2,"join",{room});
  expect(guest.id).toBe(host.id);
  await call(2,"leave",{id:host.id,room});
  const next=await call(2,"join",{room});
  expect(next.id).not.toBe(host.id);
  expect((await call(1,"join",{room})).id).toBe(next.id);
  expect((await call(2,"sync",{room})).phase).toBe("playing");
});
