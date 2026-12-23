import {NextRequest, NextResponse} from "next/server";
import {requireUser} from "@/lib/auth";
import {queryDb,withTransaction} from "@/lib/db";
import {ensureCommunity} from "@/lib/community";

export const dynamic="force-dynamic";
const error=(message:string,status=400)=>NextResponse.json({error:message},{status});

export async function GET(req: NextRequest) {
  const auth=await requireUser(req);
  if(!auth.ok) return auth.response;
  try {
    await ensureCommunity();
    const rows=await queryDb<{message:string;kind:string;created_at:string;name:string}>(
      `SELECT e.kind,e.message,e.created_at,COALESCE(u.nickname,u.username,'Trainer') AS name
       FROM miniapp_guild_events e JOIN guild_members gm ON gm.guild_id=e.guild_id
       LEFT JOIN users u ON u.id=e.actor_id
       WHERE gm.user_id=$1 AND (e.kind='notice' OR e.id IN
         (SELECT id FROM miniapp_guild_events WHERE guild_id=gm.guild_id ORDER BY id DESC LIMIT 20))
       ORDER BY e.id DESC LIMIT 21`,[auth.userId]);
    const [progress]=await queryDb("SELECT count(*)::int * 100 AS xp, bool_or(v.user_id=$1 AND v.day=(now() AT TIME ZONE 'UTC')::date) AS visited FROM miniapp_guild_visits v JOIN guild_members m ON m.guild_id=v.guild_id WHERE m.user_id=$1",[auth.userId]);
    return NextResponse.json({xp:progress.xp,visited:!!progress.visited,notice:rows.find(r=>r.kind==="notice")?.message??"",events:rows.slice(0,20)});
  } catch { return error("Guild activity unavailable.",503); }
}

export async function POST(req: NextRequest) {
  const auth=await requireUser(req);
  if(!auth.ok) return auth.response;
  const body=await req.json().catch(()=>null);
  const kind=body?.kind;
  if(kind==="visit"){
    try{
      await ensureCommunity();
      const added=await queryDb("INSERT INTO miniapp_guild_visits(guild_id,user_id) SELECT guild_id,user_id FROM guild_members WHERE user_id=$1 AND guild_id=$2 ON CONFLICT DO NOTHING RETURNING guild_id",[auth.userId,body.guild]);
      return added.length?NextResponse.json({ok:true}):error("Already checked in today or membership changed.",409);
    }catch{return error("Check-in unavailable.",503);}
  }
  if(kind!=="notice" && kind!=="role") return error("Invalid change.");
  const text=typeof body.message==="string"?body.message.trim():"";
  const target=Number(body.user);
  if(kind==="notice" && text.length>240) return error("Limit notices to 240 characters.");
  if(kind==="role" && (!["co_leader","member"].includes(body.role)||!Number.isSafeInteger(target)||target===auth.userId)) return error("Invalid role change.");
  try {
    await ensureCommunity();
    return await withTransaction(async client=>{
      const result=await client.query(`SELECT g.id,g.owner_id,gm.role FROM guild_members gm
        JOIN guilds g ON g.id=gm.guild_id WHERE gm.user_id=$1 AND g.id=$2 FOR UPDATE`,[auth.userId,body.guild]);
      const guild=result.rows[0];
      const leader=guild?.role==="leader" && Number(guild.owner_id)===auth.userId;
      if(!leader && !(kind==="notice"&&guild?.role==="co_leader")) return error("Guild permission required.",403);
      let message=text;
      if(kind==="role"){
        const changed=await client.query(`UPDATE guild_members gm SET role=$1
          FROM users u WHERE gm.guild_id=$2 AND gm.user_id=$3 AND gm.role IN ('co_leader','member')
          AND gm.user_id=u.id RETURNING COALESCE(u.nickname,u.username,'Trainer') AS name`,[body.role,guild.id,target]);
        if(!changed.rowCount) return error("Member unavailable.",409);
        message=changed.rows[0].name+" is now a "+(body.role==="co_leader"?"co-leader":"member");
      }
      await client.query("INSERT INTO miniapp_guild_events(guild_id,actor_id,kind,message) VALUES ($1,$2,$3,$4)",[guild.id,auth.userId,kind,message]);
      return NextResponse.json({ok:true});
    });
  } catch {return error("Could not update guild.",503);}
}
