import {NextRequest, NextResponse} from "next/server";
import {requireUser} from "@/lib/auth";
import {queryDb} from "@/lib/db";
import {artSql,mediaFor,type ArtRow} from "@/lib/dailyArt";

export const runtime="nodejs";

function error(code:string,status:number){
  return NextResponse.json({code},{status,headers:{"Cache-Control":"no-store"}});
}

// Use the file signature, including for old image documents tagged as videos.
function contentType(b:Uint8Array){
  const tag=(start:number,n:number)=>String.fromCharCode(...b.subarray(start,start+n));
  if(b[0]===255&&b[1]===216&&b[2]===255)return "image/jpeg";
  if(b[0]===137&&tag(1,3)==="PNG")return "image/png";
  if(tag(0,3)==="GIF")return "image/gif";
  if(tag(0,4)==="RIFF"&&tag(8,4)==="WEBP")return "image/webp";
  if(tag(4,4)==="ftyp"){
    if(["avif","avis"].includes(tag(8,4)))return "image/avif";
    if(["heic","heix","mif1"].includes(tag(8,4)))return null;
    return tag(8,4)==="qt  "?"video/quicktime":"video/mp4";
  }
  if(b[0]===26&&b[1]===69&&b[2]===223&&b[3]===163)return "video/webm";
  return null;
}

function serve(bytes:Uint8Array){
  const type=contentType(bytes);
  if(!type)return error("unsupported",415);
  return new Response(new Uint8Array(bytes),{headers:{
    "Content-Type":type,"Cache-Control":"private, max-age=3600",
    "X-Content-Type-Options":"nosniff","Vary":"x-telegram-init-data"
  }});
}

export async function GET(req:NextRequest){
  const auth=await requireUser(req);
  if(!auth.ok)return auth.response;
  const q=req.nextUrl.searchParams;
  const id=Number(q.get("p")),form=Number(q.get("f"));
  if(!Number.isSafeInteger(id)||id<1||!Number.isInteger(form)||form<1||form>6)return error("missing",404);
  let stage="database";
  try{
    const [row]=await queryDb<ArtRow>(artSql+" AND p.id=$1 AND f.idx=$2",[id,form]);
    const source=row&&mediaFor(row);
    if(!source?.file||source.version!==q.get("v"))return error("changed",409);
    // The preview table is optional while the bot and mini app deploy separately.
    const [cached]=await queryDb<{image:Buffer}>(
      `SELECT image FROM pokemon_art_previews WHERE pokemon_id=$1 AND form_index=$2
         AND media_value=$3 AND (NOT is_poster OR $4::boolean)`,
      [id,form,row.media_value,q.get("tile")==="1"]
    ).catch(()=>[]);
    if(cached?.image&&contentType(cached.image))return serve(cached.image);

    const token=(process.env.TELEGRAM_MEDIA_BOT_TOKEN||process.env.TELEGRAM_BOT_TOKEN)?.trim();
    if(!token)return error("configuration",503);
    stage="telegram";
    const opts={signal:AbortSignal.timeout(18000),cache:"no-store",redirect:"error"} as const;
    const api="https://api.telegram.org/";
    const info=await fetch(api+"bot"+token+"/getFile",{
      ...opts,method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({file_id:source.file})
    });
    const data=await info.json();
    if(!info.ok||!data.ok){
      if(info.status===429)return error("busy",429);
      if(info.status===401)return error("configuration",503);
      if(/too big/i.test(data.description??""))return error("size",413);
      return error(info.status===400?"file_id":"telegram",502);
    }
    const path=data.result?.file_path;
    if(typeof path!=="string"||!path||path.split("/").some(s=>!s||s==="."||s===".."))return error("path",502);
    stage="download";
    const file=await fetch(api+"file/bot"+token+"/"+path.split("/").map(encodeURIComponent).join("/"),opts);
    if(!file.ok)return error("download",502);
    return serve(new Uint8Array(await file.arrayBuffer()));
  }catch{
    // Never log upstream URLs, tokens, or Telegram file identifiers.
    console.warn("Art preview request failed",{id,form,stage});
    return error(stage,502);
  }
}
