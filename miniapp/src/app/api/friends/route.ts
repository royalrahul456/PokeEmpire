import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";
import { ensureCommunity } from "@/lib/community";
import { trainerPhotos } from "@/lib/trainerPhotos";

export const dynamic = "force-dynamic";
const fail=(error:string,status=400)=>NextResponse.json({error},{status});

export async function GET(req:NextRequest) {
  const auth=await requireUser(req);
  if(!auth.ok) return auth.response;
  const q=(req.nextUrl.searchParams.get("q")??"").trim().replace(/^@/,"");
  if(q && (q.length<2 || q.length>48)) return fail("Search with 2 to 48 characters.");
  try {
    await ensureCommunity();
    const contacts=await queryDb<{id:string; name:string; level:number; username:string; state:string; avatar_url?:string}>(
      `SELECT u.id::text,COALESCE(NULLIF(u.nickname,''),u.username,'Trainer') AS name,u.username,
          u.trainer_level AS level,
          CASE WHEN f.accepted THEN 'friend' WHEN f.sender=$1 THEN 'sent'
               WHEN f.recipient=$1 THEN 'received' ELSE 'none' END AS state
       FROM users u LEFT JOIN miniapp_friends f ON
       (f.sender=$1 AND f.recipient=u.id) OR (f.recipient=$1 AND f.sender=u.id)
       WHERE u.id<>$1 AND (
         ($2='' AND f.sender IS NOT NULL) OR
         ($2<>'' AND (strpos(lower(u.username),lower($2))=1 OR lower(u.nickname)=lower($2)))
       ) ORDER BY f.created_at DESC NULLS LAST, u.username, u.id LIMIT CASE WHEN $2='' THEN 500 ELSE 20 END`,
       [auth.userId,q]);
    const photos=await trainerPhotos(contacts.filter(c=>c.state!=="none").map(c=>Number(c.id)));
    for(const c of contacts) c.avatar_url=photos.get(Number(c.id));
    return NextResponse.json({contacts});
  } catch {return fail("Friend list unavailable.",503);}
}

export async function POST(req:NextRequest) {
  const auth=await requireUser(req);
  if(!auth.ok) return auth.response;
  const body=await req.json().catch(()=>null);
  const id=Number(body?.id);
  if(!Number.isSafeInteger(id)||id<=0||id===auth.userId) return fail("Choose another trainer.");
  const actions = new Map([
    ["request",`INSERT INTO miniapp_friends(sender,recipient)
      SELECT $1,id FROM users WHERE id=$2 AND
        (SELECT count(*) FROM miniapp_friends WHERE sender=$1 AND NOT accepted)<25
      ON CONFLICT DO NOTHING RETURNING sender`],
    ["accept",`UPDATE miniapp_friends SET accepted=true WHERE sender=$2 AND recipient=$1 AND NOT accepted RETURNING sender`],
    ["remove",`DELETE FROM miniapp_friends WHERE (sender=$1 AND recipient=$2) OR
      (sender=$2 AND recipient=$1) RETURNING sender`],
  ]);
  const sql=actions.get(body?.action);
  if(!sql) return fail("Invalid action.");
  try {
    await ensureCommunity();
    const rows=await queryDb(sql,[auth.userId,id]);
    return rows.length ? NextResponse.json({ok:true}) : fail("Request unavailable. Check pending requests and refresh.",409);
  } catch {return fail("Could not save that change.",503);}
}
