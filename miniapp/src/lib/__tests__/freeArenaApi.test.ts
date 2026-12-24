import {expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {POST} from "@/app/api/free-pvp/route";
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
  const res=await POST(new NextRequest("https://example.org/api/free-pvp",{method:"POST",body:JSON.stringify({action,...options})}));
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
  const move={id:first.id,round:1,move:"guard"};
  await call(1,"move",move);
  expect((await call(3,"sync")).players[0].move).toBeNull();
  await call(3,"move",{...move,move:"strike"});
  const updated=await call(1,"sync");
  expect(updated.round).toBe(2);
  expect(updated.players[1].hp).toBe(78);
  await call(1,"move",{...move,round:2});
  memory.rows[0].state.deadline=Date.now()-1;
  expect((await call(3,"sync")).winner).toBe(0);
  expect((await call(2,"sync")).phase).toBe("waiting");
});
