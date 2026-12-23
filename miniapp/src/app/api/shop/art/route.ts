import {NextRequest,NextResponse} from "next/server";
import {requireUser} from "@/lib/auth";
import {queryDb} from "@/lib/db";
import {dailyArt,artSql,type ArtRow} from "@/lib/dailyArt";

export async function GET(req:NextRequest){
  const auth=await requireUser(req);
  if(!auth.ok)return auth.response;
  try{
    const lineup=dailyArt(await queryDb<ArtRow>(artSql));
    return NextResponse.json(lineup,{headers:{"Cache-Control":"private, no-store"}});
  }catch{
    return NextResponse.json({error:"The art gallery is unavailable."},{status:503});
  }
}
