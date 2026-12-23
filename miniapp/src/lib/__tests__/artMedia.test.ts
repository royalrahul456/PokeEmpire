import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {GET} from "@/app/api/shop/art-media/route";
import {mediaFor} from "@/lib/dailyArt";

const {query}=vi.hoisted(()=>({query:vi.fn()}));
vi.mock("@/lib/auth",()=>({requireUser:async()=>({ok:true,userId:77})}));
vi.mock("@/lib/db",()=>({queryDb:query}));
const row={pokemon_id:722,form_index:1,media_value:"video:syntheticFile12345",name:"Test",rarity:"Rare"};
const src=mediaFor(row)!.media.src;
const request=(url=src)=>GET(new NextRequest("https://example.org"+url));
const telegram=vi.fn();
const jpg=new Uint8Array([255,216,255,224]);
beforeEach(()=>{
  vi.stubEnv("TELEGRAM_MEDIA_BOT_TOKEN","test-token");
  vi.stubGlobal("fetch",telegram);
  query.mockResolvedValueOnce([row]);
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.resetAllMocks();});
describe("Telegram art",()=>{
  it("returns a saved poster without downloading a video",async()=>{
    query.mockResolvedValueOnce([{image:jpg}]);
    const res=await request(src+"&tile=1");
    expect(query.mock.calls[1][1]).toEqual([722,1,row.media_value,true]);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(telegram).not.toHaveBeenCalled();
  });
  it("uses actual image bytes for a mislabeled document with no filename extension",async()=>{
    query.mockRejectedValueOnce(new Error("no preview table"));
    telegram.mockResolvedValueOnce(Response.json({ok:true,result:{file_path:"docs/test file"}}))
      .mockResolvedValueOnce(new Response(jpg));
    const res=await request();
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(telegram.mock.calls[1][0]).toContain("/docs/test%20file");
    expect(telegram.mock.calls[0][1].body).toBe(JSON.stringify({file_id:"syntheticFile12345"}));
  });
  it("delivers the original video when opening a poster",async()=>{
    query.mockResolvedValueOnce([]);
    telegram.mockResolvedValueOnce(Response.json({ok:true,result:{file_path:"videos/file_1.mp4"}}))
      .mockResolvedValueOnce(new Response("0000ftypisom"));
    const res=await request();
    expect(query.mock.calls[1][1][3]).toBe(false);
    expect(res.headers.get("content-type")).toBe("video/mp4");
  });
  it("rejects a stale media version",async()=>{
    expect((await request(src+"x")).status).toBe(409);
    expect(telegram).not.toHaveBeenCalled();
  });
  it.each([["wrong file identifier","file_id"],["file is too big","size"]])("explains %s without returning private data",async(description,code)=>{
    query.mockResolvedValueOnce([]);
    telegram.mockResolvedValueOnce(Response.json({ok:false,description:description+" test-token"},{status:400}));
    expect(await (await request()).json()).toEqual({code});
  });
});
