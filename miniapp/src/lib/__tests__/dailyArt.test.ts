import {beforeEach,describe,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {dailyArt,mediaFor,type ArtRow} from "@/lib/dailyArt";
import {POST} from "@/app/api/shop/buy-art/route";

const {query}=vi.hoisted(()=>({query:vi.fn()}));
vi.mock("@/lib/auth",()=>({requireUser:async()=>({ok:true,userId:77})}));
vi.mock("@/lib/db",()=>({withTransaction:(fn:(client:unknown)=>unknown)=>fn({query})}));
vi.mock("@/lib/notify",()=>({sendTelegramMessage:vi.fn()}));
vi.mock("@/lib/audit",()=>({recordTransaction:vi.fn()}));
const rows:ArtRow[]=Array.from({length:13},(_,i)=>({pokemon_id:i+1,form_index:1+i%6,name:"Species "+i,rarity:"Rare",media_value:"photo:sampleABCDEF1234"}));
const t=Date.UTC(2026,3,4);
describe("daily gallery",()=>{
  it("keeps the same offers all day independent of row order",()=>{
    const today=dailyArt(rows,t);
    expect(today.items).toHaveLength(6);
    expect(dailyArt([...rows].reverse(),today.resetsAt-1).items).toEqual(today.items);
    expect(today.resetsAt).toBe(t+86400000);
  });
  it("changes species at midnight even with a small catalog",()=>{
    for(let n=2;n<=rows.length;n++){
      const subset=rows.slice(0,n);
      const ids=dailyArt(subset,t).items.map(a=>a.pokemonId);
      expect(dailyArt(subset,t+86400000).items.every(a=>!ids.includes(a.pokemonId))).toBe(true);
    }
  });
  it("cycles forms without duplicate species",()=>{
    const pair=[rows[0],{...rows[0],form_index:6}];
    const [a]=dailyArt(pair,t).items;
    const [b]=dailyArt(pair,t+86400000).items;
    expect([a.gemCost,b.gemCost].sort()).toEqual([150,500]);
    expect(dailyArt([],t).items).toEqual([]);
  });
  it("rejects malformed media and hides Telegram IDs",()=>{
    expect(mediaFor({...rows[0],media_value:"javascript:bad"})).toBeNull();
    expect(mediaFor({...rows[0],media_value:"https://api.telegram.org/file/botSECRET/ab.jpg"})).toBeNull();
    expect(mediaFor({...rows[0],media_value:"video:opaque1234567890"})?.media.kind).toBe("video");
    expect(JSON.stringify(dailyArt(rows,t))).not.toContain("sampleABC");
    expect(mediaFor({...rows[0],media_value:"photo:https://example.org/a.jpg"})?.media.src).toBe("https://example.org/a.jpg");
  });
});
describe("direct art purchase",()=>{
  const art=[rows[5]];
  const buy=(itemId:string)=>POST(new NextRequest("https://example.org/api/shop/buy-art",{method:"POST",body:JSON.stringify({itemId,gemCost:1})}));
  beforeEach(()=>{query.mockReset().mockResolvedValueOnce({rows:[{id:77}]}).mockResolvedValueOnce({rows:art});});
  it("refuses stale offers before charging",async()=>{
    expect((await buy(dailyArt(art,Date.now()-86400000).items[0].id)).status).toBe(409);
    expect(query).toHaveBeenCalledTimes(2);
  });
  it("refuses duplicates",async()=>{
    query.mockResolvedValueOnce({rows:[{}]});
    expect((await buy(dailyArt(art).items[0].id)).status).toBe(409);
    expect(query).toHaveBeenCalledTimes(3);
  });
  it("uses the server price and delivers the selected shiny form",async()=>{
    query.mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[{poke_gems:20}]}).mockResolvedValueOnce({});
    expect((await buy(dailyArt(art).items[0].id)).status).toBe(200);
    expect(query.mock.calls[3][1]).toEqual([500,77]);
    expect(query.mock.calls[4][1]).toEqual([77,6,"Species 5 (Shiny)",true,6]);
  });
});
