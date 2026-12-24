import stats from "./pokemonBaseStats.json";
import learned from "./freeLearnsets.json";
import type {Attack,Member} from "./freeArena";

export type TeamRow={id:string;pokemon_id:number;name:string;nickname?:string;image_url?:string;level:number;
  iv_hp:number;iv_atk:number;iv_def:number;iv_spd:number;is_shiny:boolean;form_index:number};
export function teamKeys(ids:unknown):string[]|null{
  if(!Array.isArray(ids)||ids.length!==3||ids.some(id=>typeof id!=="string"||!(/^[1-9]\d{0,18}$/).test(id)||BigInt(id)>BigInt("9223372036854775807")))return null;
  return new Set(ids).size===3?ids:null;
}

export function makeTeam(ids:string[],rows:TeamRow[]):Member[]|null{
  const team:Member[]=[];
  for(const id of ids){
    const r=rows.find(row=>String(row.id)===id);
    if(!r)return null;
    const key=String(r.pokemon_id) as keyof typeof stats;
    const base=stats[key];
    if(!base)return null;
    const level=Math.max(1,Math.min(100,Number(r.level)||1));
    const stat=(value:number,iv:number)=>Math.floor((2*value+Math.min(31,Math.max(0,Number(iv)||0)))*level/100);
    const hp=stat(base.hp,r.iv_hp)+level+10;
    const moves:Attack[]=((learned[key]??[]) as unknown as [string,string,number,boolean][]).map(([name,type,power,special])=>({name,type,power,special}));
    if(!moves.length)moves.push({name:"Struggle",type:"Neutral",power:50,special:false});
    team.push({name:r.name,level,types:base.types,hp,maxHp:hp,shiny:r.is_shiny,
      art:r.image_url?.startsWith("https://raw.githubusercontent.com/PokeAPI/sprites/")?r.image_url:`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${r.is_shiny?"shiny/":""}${key}.png`,
      atk:stat(base.atk,r.iv_atk)+5,def:stat(base.def,r.iv_def)+5,speed:stat(base.spd,r.iv_spd)+5,
      specialAtk:stat(base.sp_atk,r.iv_atk)+5,specialDef:stat(base.sp_def,r.iv_def)+5,moves});
  }
  return team;
}
