import {describe,it,expect} from "vitest";
import {lobby,enter,play,snapshot,expire,leave,turnMs,waitMs,maxRounds} from "../freeArena";

function pair(){
  const s=lobby("test","Nova",0);
  expect(enter(s,"Sky",1)).toBe(true);
  return s;
}

describe("free trainer PvP",()=>{
  it("starts with two trainers and rejects a third",()=>{
    const s=pair();
    expect(enter(s,"Ash",2)).toBe(false);
    expect(s.players).toHaveLength(2);
    expect(s.deadline).toBe(turnMs+1);
  });
  it("keeps choices secret, locks taps, and rejects a replay from an earlier round",()=>{
    const s=pair();
    expect(play(s,0,1,"strike",2)).toBe(true);
    expect(snapshot(s,1,3).players[0].move).toBeNull();
    expect(snapshot(s,0,3).players[0].move).toBe("strike");
    expect(play(s,0,1,"guard",4)).toBe(false);
    expect(play(s,1,1,"break",5)).toBe(true);
    expect(s.players.map(p=>p.hp)).toEqual([100,72]);
    expect(s.round).toBe(2);
    expect(s.deadline).toBe(5+turnMs);
    expect(play(s,1,1,"guard",6)).toBe(false);
  });
  it("awards a timeout to the player who submitted",()=>{
    const s=pair();
    play(s,1,1,"guard",2);
    expect(play(s,0,1,"strike",s.deadline)).toBe(false);
    expect(s.phase).toBe("finished");
    expect(s.winner).toBe(1);
    expect(expire(s,s.deadline+10)).toBe(false);
  });
  it("expires the queue and draws on a double timeout",()=>{
    const empty=lobby("test","Nova",0);
    expect(enter(empty,"Rival",waitMs)).toBe(false);
    expect(expire(empty,waitMs)).toBe(true);
    const s=pair();
    expect(expire(s,turnMs+1)).toBe(true);
    expect(s.winner).toBeNull();
  });
  it("supports leaving before and after pairing",()=>{
    const s=pair();
    expect(leave(s,1)).toBe(true);
    expect(s.winner).toBe(0);
    expect(leave(s,0)).toBe(false);
    const q=lobby("test","Nova",0);
    leave(q,0);
    expect(q.winner).toBeNull();
    expect(enter(q,"Other",1)).toBe(false);
  });
  it("resolves a knockout once and clamps HP",()=>{
    const s=pair();
    for(let n=1;n<=3;n++){
      play(s,1,n,"guard",2*n);
      play(s,0,n,"break",2*n+1);
    }
    expect(s.players[1].hp).toBe(0);
    expect(s.winner).toBe(0);
    expect(play(s,1,3,"strike",8)).toBe(false);
  });
  it("ends at the round limit with higher HP or a draw",()=>{
    for(const tied of [true,false]){
      const s=pair();
      for(let n=1;n<=maxRounds;n++){
        play(s,0,n,"guard",n*2);
        play(s,1,n,n===1&&!tied?"strike":"guard",n*2+1);
      }
      expect(s.phase).toBe("finished");
      expect(s.winner).toBe(tied?null:0);
    }
  });
});
