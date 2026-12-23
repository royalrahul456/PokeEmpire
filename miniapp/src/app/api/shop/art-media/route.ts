import {NextRequest} from "next/server";
import {requireUser} from "@/lib/auth";
import {queryDb} from "@/lib/db";
import {artSql,mediaFor,type ArtRow} from "@/lib/dailyArt";

// Resolve only database references. Telegram download URLs stay on the server.
export async function GET(req:NextRequest){
  const auth=await requireUser(req);
  if(!auth.ok)return auth.response;
  const q=req.nextUrl.searchParams;
  const id=Number(q.get("p")),form=Number(q.get("f"));
  const missing=()=>new Response(null,{status:404});
  if(!Number.isSafeInteger(id)||id<1||!Number.isInteger(form)||form<1||form>6)return missing();
  try{
    const [row]=await queryDb<ArtRow>(artSql+" AND p.id=$1 AND f.idx=$2",[id,form]);
    const source=row&&mediaFor(row);
    const token=process.env.TELEGRAM_BOT_TOKEN;
    if(!source?.file||!token||source.version!==q.get("v"))return missing();
    const opts={signal:AbortSignal.timeout(18000),cache:"no-store",redirect:"error"} as const;
    const api="https://api.telegram.org/";
    const info=await fetch(api+"bot"+token+"/getFile?file_id="+encodeURIComponent(source.file),opts);
    if(!info.ok)return missing();
    const {result}=await info.json();
    const path=result?.file_path;
    if(!path||!/^[-\w/]+\.[a-z0-9]+$/i.test(path))return missing();
    const file=await fetch(api+"file/bot"+token+"/"+path,opts);
    if(!file.ok)return missing();
    const mime:Record<string,string>={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",mp4:"video/mp4",webm:"video/webm",mov:"video/quicktime"};
    const type=mime[path.split(".").pop().toLowerCase()];
    if(typeof type!=="string")return missing();
    return new Response(file.body,{headers:{"Content-Type":type,"Cache-Control":"private, max-age=3600","X-Content-Type-Options":"nosniff"}});
  }catch{return new Response(null,{status:502});}
}
