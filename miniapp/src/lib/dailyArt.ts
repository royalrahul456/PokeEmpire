import {createHash} from "node:crypto";

export type Media={src:string;kind:"photo"|"video"};
export type Offer=Media & {id:string;pokemonId:number;name:string;formIndex:number;formName:string;gemCost:number;rarity:string};
export type ArtRow={pokemon_id:number;name:string;rarity:string;form_index:number;media_value:string};
const names=["","AMV","Dynamax","Gigantamax","Z-Move","Terastal","Shiny"];
const costs=[0,150,200,250,300,450,500];
const dayMs=86400000;

// Explicit uploads override older form columns.
export const artSql=`
 SELECT p.id AS pokemon_id,p.name,p.rarity,f.idx AS form_index,
        COALESCE(NULLIF(trim(m.media_value),''),trim(f.legacy)) AS media_value
 FROM pokemon p
 CROSS JOIN LATERAL (VALUES (1,p.video_url),(2,p.dmax_url),(3,p.gmax_url),
   (4,p.zmove_url),(5,p.terastal_url),(6,NULL)) AS f(idx,legacy)
 LEFT JOIN pokemon_form_media m ON m.pokemon_id=p.id AND m.form_index=f.idx
 WHERE COALESCE(NULLIF(trim(m.media_value),''),NULLIF(trim(f.legacy),'')) IS NOT NULL`;

export function mediaFor(r:ArtRow){
  const raw=r.media_value.trim();
  const value=raw.replace(/^(photo|video|animation):/i,"").trim();
  const remote=/^https:\/\//i.test(value);
  if(remote){
    try{
      const u=new URL(value);
      if(u.username||u.password||u.hostname==="api.telegram.org")return null;
    }catch{return null;}
  }else if(!/^[\w-]{12,512}$/.test(value))return null;
  const video=/^(video|animation):/i.test(raw)||(!/^photo:/i.test(raw)&&
    (remote?/\.(mp4|webm|mov)(\?|$)/i.test(value):!value.startsWith("AgAC")));
  const version=createHash("sha256").update(raw).digest("hex").slice(0,16);
  const media:Media={kind:video?"video":"photo",src:remote?value:
    "/api/shop/art-media?p="+r.pokemon_id+"&f="+r.form_index+"&v="+version};
  return {media,version,file:remote?null:value};
}

export function dailyArt(rows:ArtRow[],now=Date.now()){
  const day=Math.floor(now/dayMs);
  const bySpecies=new Map<number,Offer[]>();
  for(const r of rows){
    const pokemonId=Number(r.pokemon_id),formIndex=Number(r.form_index);
    const source=mediaFor(r);
    if(!source||!costs[formIndex])continue;
    const offers=bySpecies.get(pokemonId)??[];
    offers.push({...source.media,pokemonId,formIndex,name:r.name,rarity:r.rarity,
      formName:formIndex===1&&source.media.kind==="photo"?"Art":names[formIndex],gemCost:costs[formIndex],
      id:[day,pokemonId,formIndex,costs[formIndex],source.version].join("-")});
    bySpecies.set(pokemonId,offers);
  }
  // Stable species order regardless of PostgreSQL row order. Consecutive
  // days never overlap when there are at least two available species.
  const ids=[...bySpecies.keys()].sort((a,b)=>(a*7919%104729)-(b*7919%104729)||a-b);
  const size=Math.min(6,Math.max(1,Math.floor(ids.length/2)),ids.length);
  const items:Offer[]=[];
  for(let i=0;i<size;i++){
    const slot=day*size+i;
    const options=bySpecies.get(ids[slot%ids.length])!.sort((a,b)=>a.formIndex-b.formIndex);
    items.push(options[Math.floor(slot/ids.length)%options.length]);
  }
  return {items,now,resetsAt:(day+1)*dayMs};
}
