import {afterEach,describe,expect,it,vi} from "vitest";
import {NextRequest} from "next/server";
import {POST} from "@/app/api/guild/set-flag/route";
import {withDeadline} from "@/lib/requestDeadline";
import {queryDb} from "@/lib/db";

vi.mock("@/lib/auth",()=>({requireUser:async()=>({ok:true,userId:42})}));
vi.mock("@/lib/db",()=>({queryDb:vi.fn()}));

const change=(flag:string)=>POST(new NextRequest("https://example.org/api/guild/set-flag",{
  method:"POST", body:JSON.stringify({guildId:7,flag}),
}));

afterEach(()=>{vi.clearAllMocks();vi.useRealTimers();});

describe("guild logo",()=>{
  it("saves by authenticated owner ID without relying on the member role",async()=>{
    vi.mocked(queryDb).mockResolvedValueOnce([{flag:"phoenix"}]);
    const response=await change("phoenix");
    expect(queryDb).toHaveBeenCalledWith(expect.stringMatching(/WHERE id = \$2 AND owner_id = \$3 RETURNING flag/),["phoenix",7,42]);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({success:true,flag:"phoenix"});
  });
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
