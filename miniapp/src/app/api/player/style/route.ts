import {NextRequest,NextResponse} from "next/server";
import {requireUser} from "@/lib/auth";
import {queryDb} from "@/lib/db";
import {ensureCommunity} from "@/lib/community";

export const dynamic="force-dynamic";
const fail=(error:string,status=400)=>NextResponse.json({error},{status});

export async function GET(req:NextRequest){
  const auth=await requireUser(req);
  if(!auth.ok)return auth.response;
  try{
    await ensureCommunity();
    const id=req.nextUrl.searchParams.get("trainer");
    if(id!==null){
      if(!/^\d{1,18}$/.test(id))return fail("Invalid trainer.");
      const [card]=await queryDb(`
        SELECT s.prefs->>'tag' AS title, s.prefs->>'cover' AS cover, p.name AS favorite,
          g.name AS guild, u.trainer_level AS level, u.best_streak AS streak,
          (SELECT count(DISTINCT pokemon_id) FROM user_pokemon WHERE user_id=u.id) AS species,
          EXISTS(SELECT 1 FROM user_pokemon WHERE user_id=u.id AND is_shiny) AS shiny
        FROM miniapp_style s JOIN users u ON s.user_id=u.id
        LEFT JOIN guild_members gm ON gm.user_id=u.id LEFT JOIN guilds g ON gm.guild_id=g.id
        LEFT JOIN user_pokemon up ON up.user_id=u.id AND up.id::text=s.prefs->>'favorite'
        LEFT JOIN pokemon p ON up.pokemon_id=p.id
        WHERE s.user_id=$1 AND s.prefs @> '{"visible":true}'::jsonb`,[id]);
      if(!card)return fail("This trainer keeps their card private.",404);
      const badges=[Number(card.species)>=5&&"Collector",Number(card.streak)>=7&&"Trailblazer",
        Number(card.level)>=20&&"Ace",card.shiny&&"Shiny hunter",card.guild&&"Guildmate"].filter(Boolean);
      return NextResponse.json({title:card.title,cover:card.cover,favorite:card.favorite,guild:card.guild,badges});
    }
    const [row]=await queryDb("SELECT prefs FROM miniapp_style WHERE user_id=$1",[auth.userId]);
    return NextResponse.json({prefs:row?.prefs??null});
  }catch{return fail("Style sync unavailable.",503);}
}

export async function POST(req:NextRequest){
  const auth=await requireUser(req);
  if(!auth.ok)return auth.response;
  const patch=await req.json().catch(()=>null);
  if(!patch||typeof patch!=="object"||Array.isArray(patch)||!Object.keys(patch).length)return fail("Missing style.");
  for(const [k,v] of Object.entries(patch)){
    if(k==="visible" && typeof v==="boolean")continue;
    if(typeof v!=="string")return fail("Invalid value.");
    if(k==="cover"&&["Empire","Lagoon","Ember"].includes(v))continue;
    if(k==="tag"&&v.trim()&&v.length<=80)continue;
    if(k==="favorite"&&/^\d{0,19}$/.test(v))continue;
    return fail("Invalid style.");
  }
  try{
    await ensureCommunity();
    if(patch.favorite && !(await queryDb("SELECT 1 FROM user_pokemon WHERE user_id=$1 AND id::text=$2",[auth.userId,patch.favorite])).length)
      return fail("Favorite no longer owned.");
    const [row]=await queryDb(`INSERT INTO miniapp_style(user_id,prefs) VALUES($1,$2::jsonb)
      ON CONFLICT(user_id) DO UPDATE SET prefs=miniapp_style.prefs || EXCLUDED.prefs RETURNING prefs`,
      [auth.userId,JSON.stringify(patch)]);
    return NextResponse.json(row);
  }catch{return fail("Could not save style.",503);}
}
