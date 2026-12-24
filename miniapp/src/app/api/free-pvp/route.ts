import {makeTeam,teamKeys,type TeamRow} from "@/lib/freeTeams";
import {randomUUID} from "node:crypto";
import {NextRequest,NextResponse} from "next/server";
import {requireUser} from "@/lib/auth";
import {queryDb,withTransaction} from "@/lib/db";
import {enter,expire,leave,lobby,play,snapshot,type Arena} from "@/lib/freeArena";

let ready:Promise<unknown>|undefined;
function setup(){
  return ready??=queryDb(`
    CREATE TABLE IF NOT EXISTS miniapp_free_arena(
      id uuid PRIMARY KEY, host bigint NOT NULL, guest bigint,
      room text NOT NULL, state jsonb NOT NULL, touched timestamptz NOT NULL DEFAULT now(),
      CHECK(guest IS NULL OR host<>guest)
    );
    CREATE INDEX IF NOT EXISTS arena_host ON miniapp_free_arena(host,touched DESC);
    CREATE INDEX IF NOT EXISTS arena_guest ON miniapp_free_arena(guest,touched DESC);
    CREATE INDEX IF NOT EXISTS arena_queue ON miniapp_free_arena(room,touched) WHERE guest IS NULL;
  `).catch(err=>{ready=undefined;throw err;});
}
type Row={room:string;state:Arena;host:string;guest:string|null};
const reply=(match:ReturnType<typeof snapshot>|null,room?:string)=>NextResponse.json({match,room},{headers:{"Cache-Control":"no-store"}});

export async function POST(req:NextRequest){
  const auth=await requireUser(req);
  if(!auth.ok)return auth.response;
  const body=await req.json().catch(()=>null);
  if(!["join","sync","move","leave"].includes(body?.action))
    return NextResponse.json({error:"Unknown action"},{status:400});
  const room=body.room??"";
  if(typeof room!=="string"||!/^([a-zA-Z0-9_-]{12,48})?$/.test(room))
    return NextResponse.json({error:"Invalid room"},{status:400});
  const uid=auth.userId;
  try{
    await setup();
    return await withTransaction(async client=>{
      const joining=body.action==="join";
      if(joining){
        // Serialize the short pairing step across app instances.
        await client.query("SELECT pg_advisory_xact_lock(71240951)");
        await client.query("DELETE FROM miniapp_free_arena WHERE touched < now()-interval '1 day'");
      }
      const {rows}=await client.query<Row>(`
        SELECT room,host,guest,state FROM miniapp_free_arena
        WHERE (host=$1 OR guest=$1) AND state->>'format'='teams' AND touched > now()-interval '1 day'
        ORDER BY touched DESC LIMIT 1 FOR UPDATE`,[uid]);
      const current=rows[0];
      const now=Date.now();
      let previousQueue:string|undefined;
      if(current){
        const s=current.state;
        const seat=String(current.host)===String(uid)?0:1;
        let changed=expire(s,now);
        if(body.id===s.id&&!changed){
          if(body.action==="leave")changed=leave(s,seat);
          if(body.action==="move")changed=play(s,seat,body.round,body.move,now);
        }
        if(changed)await client.query("UPDATE miniapp_free_arena SET state=$1,touched=clock_timestamp() WHERE id=$2",[s,s.id]);
        // Never resume a different queue as if it were this invitation.
        // Active games always take precedence, even after reopening Telegram.
        const resume=body.action==="sync" && body.resume===true && room==="";
        if(s.phase==="playing" || (s.phase==="waiting" && (current.room===room || resume)))
          return reply(snapshot(s,seat,now),current.room);
        if(!joining){
          if(s.phase!=="finished" || (!s.round && current.room!==room && !resume))return reply(null);
          // On a fresh launch remember the invitation for a rematch. An
          // explicitly selected new room must never inherit the old code.
          return reply(snapshot(s,seat,now),resume?current.room:room);
        }
        if(s.phase==="waiting")previousQueue=s.id;
      }
      if(!joining)return reply(null);
      const ids=teamKeys(body.team);
      if(!ids)return NextResponse.json({error:"Choose three different Pokémon from your collection."},{status:400});
      const owned=await client.query<TeamRow>(
        `SELECT up.id::text AS id,up.pokemon_id,up.level,up.iv_hp,up.iv_atk,up.iv_def,up.iv_spd,
                up.is_shiny,up.form_index,p.name,p.image_url
         FROM user_pokemon up JOIN pokemon p ON p.id=up.pokemon_id
         WHERE up.user_id=$1 AND up.id=ANY($2::bigint[]) FOR SHARE OF up`,[uid,ids]);
      const team=makeTeam(ids,owned.rows);
      if(!team)return NextResponse.json({error:"Your team changed. Reload your collection and select three Pokémon."},{status:409});
      const names=await client.query("SELECT COALESCE(NULLIF(nickname,''),username,'Trainer') AS name FROM users WHERE id=$1",[uid]);
      if(!names.rows.length)return NextResponse.json({error:"Open the bot and use /start first."},{status:403});
      const name=String(names.rows[0].name).slice(0,32);
      // Switch only after validating the new team. The previous row is locked.
      if(previousQueue && current){
        leave(current.state,0);
        await client.query("UPDATE miniapp_free_arena SET state=$1 WHERE id=$2",[current.state,previousQueue]);
      }
      const waiting=await client.query<Row>(`
        SELECT room,host,guest,state FROM miniapp_free_arena
        WHERE guest IS NULL AND state->>'format'='teams' AND host<>$1 AND room=$2 AND state->>'phase'='waiting'
          AND (state->>'deadline')::bigint>$3 ORDER BY touched LIMIT 1 FOR UPDATE`,[uid,room,Date.now()]);
      const s=waiting.rows[0]?.state;
      const start=Date.now();
      if(s&&enter(s,name,start,team)){
        await client.query("UPDATE miniapp_free_arena SET guest=$1,state=$2,touched=clock_timestamp() WHERE id=$3",[uid,s,s.id]);
        return reply(snapshot(s,1,start),room);
      }
      const fresh=lobby(randomUUID(),name,start,team);
      if(room)fresh.deadline=start+180000;
      await client.query("INSERT INTO miniapp_free_arena(id,host,room,state,touched) VALUES($1,$2,$3,$4,clock_timestamp())",[fresh.id,uid,room,fresh]);
      return reply(snapshot(fresh,0,start),room);
    });
  }catch(err){
    console.error("Free arena request failed",body.action,(err as {code?:string})?.code);
    return NextResponse.json({error:"Arena unavailable. Try reconnecting."},{status:503});
  }
}
