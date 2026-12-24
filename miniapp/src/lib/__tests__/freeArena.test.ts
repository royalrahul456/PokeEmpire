import {describe,it,expect} from "vitest";
import {lobby,enter,play,snapshot,expire,leave,turnMs,waitMs,maxRounds,factor,type Move,type Member} from "../freeArena";
import {makeTeam,teamKeys} from "../freeTeams";
const attack:Move={kind:"attack",slot:0};
const swap:Move={kind:"switch",slot:1};
function team():Member[]{
  return ["Lead","Two","Three"].map(name=>({name,hp:100,maxHp:100,level:50,types:["Normal"],art:"",shiny:false,
    atk:100,def:100,speed:100,specialAtk:100,specialDef:100,moves:[{name:"Test",type:"Normal",power:50,special:false}]}));
}
function pair(){
  const s=lobby("test","Nova",0,team());
  expect(enter(s,"Sky",1,team())).toBe(true);
  return s;
}
describe("free three-on-three",()=>{
  it("requires three unique collection IDs and preserves bigint precision",()=>{
    for(const invalid of [[],["1","2"],["1","1","3"],["1","2","3","4"],[1,2,3],["0","2","3"],["9223372036854775808","2","3"]])expect(teamKeys(invalid)).toBeNull();
    expect(teamKeys(["9223372036854775807","2","3"])).toHaveLength(3);
  });
  it("respects team order and refuses a missing record",()=>{
    const rows=[1,6,25].map(id=>({id:String(id),pokemon_id:id,level:45,name:String(id),form_index:0,is_shiny:false,iv_hp:1,iv_atk:2,iv_def:3,iv_spd:4}));
    expect(makeTeam(["6","1","30"],rows)).toBeNull();
    const lead=makeTeam(["25","1","6"],rows)![0];
    expect(lead.moves.map(m=>m.name)).toContain("Thunderbolt");
    expect(lead.types).toContain("Electric");
  });
  it("pairs only two trainers with three each",()=>{
    const s=pair();
    expect(enter(s,"Other",2,team())).toBe(false);
    expect(s.players.flatMap(p=>p.team)).toHaveLength(6);
    expect(s.deadline).toBe(turnMs+1);
  });
  it("rejects old turns and invalid attacks, hides choices and opponent moves",()=>{
    const s=pair();
    expect(play(s,0,1,{kind:"attack",slot:999},2)).toBe(false);
    expect(play(s,0,1,attack,2)).toBe(true);
    expect(play(s,0,1,swap,3)).toBe(false);
    expect(snapshot(s,1,3).players[0].move).toBeNull();
    expect(snapshot(s,1,3).players[0].team[0].moves).toEqual([]);
    expect(snapshot(s,0,3).players[0].move).toEqual(attack);
    play(s,1,1,attack,4);
    expect(s.round).toBe(2);
    expect(play(s,0,1,attack,5)).toBe(false);
  });
  it("switches before damage and rejects switching to a fainted or active teammate",()=>{
    const s=pair();
    s.players[0].team[2].hp=0;
    for(const slot of [0,2,3,-1])expect(play(s,0,1,{kind:"switch",slot},2)).toBe(false);
    play(s,0,1,swap,2);play(s,1,1,attack,3);
    expect(s.players[0].active).toBe(1);
    expect(s.players[0].team[0].hp).toBe(100);
    expect(s.players[0].team[1].hp).toBeLessThan(100);
    expect(s.players[1].team[0].hp).toBe(100);
  });
  it("the faster Pokémon knocks out all three without taking a return hit",()=>{
    const s=pair();
    s.players[0].team[0].speed=150;
    s.players[0].team[0].atk=999;
    for(let turn=1;turn<=3;turn++){
      expect(s.phase).toBe("playing");
      expect(s.players[1].active).toBe(turn-1);
      play(s,1,turn,attack,turn*2);
      play(s,0,turn,attack,turn*2+1);
    }
    expect(s.phase).toBe("finished");expect(s.winner).toBe(0);
    expect(s.players[0].team[0].hp).toBe(100);
    expect(s.players[1].team.map(m=>m.hp)).toEqual([0,0,0]);
  });
  it("applies type resistance, dual weaknesses and immunity",()=>{
    expect(factor("Electric",["Water","Flying"])).toBe(4);
    expect(factor("Fire",["Water"])).toBe(.5);
    expect(factor("Electric",["Ground"])).toBe(0);
  });
  it("handles missed deadlines and cancellation",()=>{
    const s=pair();play(s,1,1,attack,5);
    expect(play(s,0,1,attack,s.deadline)).toBe(false);
    expect(s.winner).toBe(1);
    const q=lobby("test","Nova",0,team());
    expect(expire(q,waitMs)).toBe(true);
    const both=pair();expire(both,turnMs+1);expect(both.winner).toBeNull();
    const exited=pair();leave(exited,1);expect(exited.winner).toBe(0);
  });
  it("caps endless switching",()=>{
    const s=pair();s.round=maxRounds;
    play(s,1,maxRounds,swap,2);play(s,0,maxRounds,swap,3);
    expect(s.phase).toBe("finished");expect(s.winner).toBeNull();
  });
});
