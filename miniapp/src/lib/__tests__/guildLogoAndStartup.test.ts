import {afterEach,describe,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {POST} from "@/app/api/guild/set-flag/route";
import {withDeadline} from "@/lib/requestDeadline";
import {queryDb} from "@/lib/db";

vi.mock("@/lib/auth",()=>({requireUser:async()=>({ok:true,userId:42})}));
vi.mock("@/lib/db",()=>({queryDb:vi.fn()}));

const change=(flag:unknown,legacy:Record<string,unknown>={})=>POST(new NextRequest("https://example.org/api/guild/set-flag",{
  method:"POST", body:JSON.stringify({...legacy,flag}),
}));

afterEach(()=>{vi.clearAllMocks();vi.useRealTimers();});

describe("guild logo",()=>{
  it("saves by authenticated owner ID without relying on the member role",async()=>{
    vi.mocked(queryDb).mockResolvedValueOnce([{flag:"phoenix"}]);
    const response=await change("phoenix");
    expect(queryDb).toHaveBeenCalledWith(expect.stringMatching(/g\.owner_id = \$2\s+AND g\.id = \(SELECT gm\.guild_id FROM guild_members AS gm WHERE gm\.user_id = \$2\)/),["phoenix",42]);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({success:true,flag:"phoenix"});
  });
  it.each([{guildId:null},{guildId:0},{guild_id:"9223372036854775807"},{guildId:777}])(
    "resolves membership server-side despite legacy input %j",async legacy=>{
      vi.mocked(queryDb).mockResolvedValueOnce([{flag:"shield"}]);
      expect((await change("shield",legacy)).status).toBe(200);
      expect(queryDb).toHaveBeenCalledWith(expect.any(String),["shield",42]);
    }
  );
  it("rejects non-owners or a concurrent transfer",async()=>{
    vi.mocked(queryDb).mockResolvedValueOnce([]);
    expect((await change("shield")).status).toBe(403);
  });
  it("rejects unrecognized logos before writing",async()=>{
    expect((await change("invalid")).status).toBe(400);
    expect(queryDb).not.toHaveBeenCalled();
  });
});

describe("startup deadline",()=>{
  it("cancels slow responses",async()=>{
    vi.useFakeTimers();
    const pending=withDeadline(signal=>new Promise((_,reject)=>{
      signal.addEventListener("abort",()=>reject(new Error("aborted")));
    }),15000);
    const check=expect(pending).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(15000);
    await check;
  });
  it("clears the timer after a successful response",async()=>{
    vi.useFakeTimers();
    expect(await withDeadline(async()=>"ok")).toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });
});
