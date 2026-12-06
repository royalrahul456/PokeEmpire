import { describe, expect, it, vi } from "vitest";
import {
  calculatePvpDamage,
  calculateTurn,
  DAILY_REWARDED_PVP_WIN_CAP,
  FRIENDLY_DUEL_PAYOUT,
  getPokemonMovesByTypes,
  getTypeEffectiveness,
  MAX_PVP_TURNS,
} from "../battleEngine";
import {
  createBattleWithEscrow,
  getActiveBattleForUser,
  resetDevBattleStoreForTest,
  setDevBattleUpdatedAtForTest,
  settleBattleInTx,
} from "../battleStore";
import { escapeHtml } from "../text";
import { PokemonItem, PvpDuelSession } from "@/types";

function makeMon(overrides: Partial<PokemonItem> = {}): PokemonItem {
  const types = overrides.types ?? ["Fire"];
  return {
    id: 1,
    pokemon_id: 6,
    name: "Charizard",
    rarity: "Epic",
    generation: 1,
    level: 50,
    xp: 0,
    types,
    hp: 150,
    max_hp: 150,
    atk: 120,
    def: 100,
    spd: 110,
    iv_hp: 25,
    iv_atk: 25,
    iv_def: 25,
    iv_spd: 25,
    image_url: "/profile-avatar.png",
    is_shiny: false,
    fainted: false,
    moves: getPokemonMovesByTypes(types),
    ...overrides,
  };
}

function makeSession(overrides: Partial<PvpDuelSession> = {}): PvpDuelSession {
  return {
    battle_id: "battle_test_1",
    user_id: 999,
    opponent_name: "Ghost Rival",
    opponent_avatar: "/profile-avatar.png",
    mode: "ghost",
    bet: 500,
    format_type: 3,
    player_team: [
      makeMon({ id: 1, name: "Charizard", types: ["Fire", "Flying"], spd: 120 }),
      makeMon({ id: 2, name: "Mew", types: ["Psychic"], spd: 110 }),
    ],
    opponent_team: [
      makeMon({ id: 10, name: "Gengar", types: ["Ghost", "Poison"], spd: 130 }),
    ],
    player_active_idx: 0,
    opponent_active_idx: 0,
    turn: 1,
    status: "IN_PROGRESS",
    combat_log: [],
    ...overrides,
  };
}

describe("battleEngine", () => {
  it("computes type effectiveness accurately (Fire vs Grass = 2x, Normal vs Ghost = 0x)", () => {
    expect(getTypeEffectiveness("Fire", ["Grass"])).toBe(2);
    expect(getTypeEffectiveness("Normal", ["Ghost"])).toBe(0);
    expect(getTypeEffectiveness("Electric", ["Water", "Flying"])).toBe(4);
  });

  it("applies 1.5x STAB bonus when move type matches attacker type", () => {
    const attacker = makeMon({ types: ["Fire"] });
    const defender = makeMon({ types: ["Dark"], def: 100 });
    const fixedRng = () => 0.5;

    const stabRes = calculatePvpDamage(
      attacker,
      defender,
      { name: "Flamethrower", power: 90, accuracy: 1, type: "Fire" },
      fixedRng
    );
    const nonStabRes = calculatePvpDamage(
      attacker,
      defender,
      { name: "Surf", power: 90, accuracy: 1, type: "Water" },
      fixedRng
    );

    expect(stabRes.stab).toBe(true);
    expect(nonStabRes.stab).toBe(false);
    expect(stabRes.damage).toBeGreaterThan(nonStabRes.damage);
    expect(Math.round(stabRes.damage / nonStabRes.damage * 10) / 10).toBe(1.5);
  });

  it("misses when accuracy roll exceeds move accuracy", () => {
    const attacker = makeMon({ types: ["Fire"] });
    const defender = makeMon({ types: ["Grass"] });
    // First rng() call is accuracy check: 0.95 > 0.85 -> miss
    const res = calculatePvpDamage(
      attacker,
      defender,
      { name: "Fire Blast", power: 110, accuracy: 0.85, type: "Fire" },
      () => 0.95
    );
    expect(res.missed).toBe(true);
    expect(res.damage).toBe(0);
  });

  it("transitions to AWAITING_SWITCH when player active faints and bench remains, and switch does not give opponent a free hit", () => {
    const session = makeSession({
      player_team: [
        makeMon({ id: 1, name: "Fragile", hp: 1, max_hp: 100, def: 10, spd: 50, types: ["Grass"] }),
        makeMon({ id: 2, name: "Mew", hp: 150, max_hp: 150, spd: 110, types: ["Psychic"] }),
      ],
      opponent_team: [
        makeMon({ id: 10, name: "Arcanine", hp: 200, max_hp: 200, atk: 200, spd: 140, types: ["Fire"] }),
      ],
    });

    const afterFaint = calculateTurn(session, { type: "attack", moveIndex: 0 }, () => 0.5);
    expect(afterFaint.status).toBe("AWAITING_SWITCH");
    expect(afterFaint.player_team[0].fainted).toBe(true);

    const afterSwitch = calculateTurn(afterFaint, { type: "switch", switchIndex: 1 }, () => 0.5);
    expect(afterSwitch.status).toBe("IN_PROGRESS");
    expect(afterSwitch.player_active_idx).toBe(1);
    // Mew took 0 damage because forced switch does not trigger a free opponent attack
    expect(afterSwitch.player_team[1].hp).toBe(150);
  });

  it("transitions to DEFEAT when last player Pokemon faints", () => {
    const session = makeSession({
      player_team: [
        makeMon({ id: 1, name: "LastMon", hp: 1, max_hp: 100, def: 10, spd: 50, types: ["Grass"] }),
      ],
      opponent_team: [
        makeMon({ id: 10, name: "Arcanine", hp: 200, max_hp: 200, atk: 200, spd: 140, types: ["Fire"] }),
      ],
    });

    const after = calculateTurn(session, { type: "attack", moveIndex: 0 }, () => 0.5);
    expect(after.status).toBe("DEFEAT");
    expect(after.rewards?.coins).toBe(0);
    expect(after.rewards?.xp).toBe(25);
  });

  it("transitions to DEFEAT when switching in a low-HP Pokemon that faints with no healthy Pokemon left", () => {
    const session = makeSession({
      player_team: [
        makeMon({ id: 1, name: "FaintedBench", hp: 0, max_hp: 100, fainted: true }),
        makeMon({ id: 2, name: "LowHpIncoming", hp: 1, max_hp: 100, def: 10, types: ["Grass"] }),
      ],
      player_active_idx: 0,
      opponent_team: [
        makeMon({ id: 10, name: "Arcanine", hp: 200, max_hp: 200, atk: 200, types: ["Fire"] }),
      ],
    });

    const after = calculateTurn(session, { type: "switch", switchIndex: 1 }, () => 0.5);
    expect(after.status).toBe("DEFEAT");
    expect(after.player_team[1].fainted).toBe(true);
  });

  it("ends the duel as DEFEAT after MAX_PVP_TURNS (60 turns)", () => {
    const session = makeSession({
      turn: MAX_PVP_TURNS,
      player_team: [
        makeMon({ id: 1, name: "TankA", hp: 5000, max_hp: 5000, atk: 10, def: 200 }),
      ],
      opponent_team: [
        makeMon({ id: 10, name: "TankB", hp: 5000, max_hp: 5000, atk: 10, def: 200 }),
      ],
    });

    const after = calculateTurn(session, { type: "attack", moveIndex: 0 }, () => 0.5);
    expect(after.turn).toBe(MAX_PVP_TURNS + 1);
    expect(after.status).toBe("DEFEAT");
    expect(after.rewards?.coins).toBe(0);
    expect(after.combat_log.some((line) => line.includes("Duel timed out"))).toBe(true);
  });
});

describe("escapeHtml notification safety", () => {
  it("escapes <b> and & in user-controlled nicknames", () => {
    expect(escapeHtml("<b>Ash & Misty</b>")).toBe("&lt;b&gt;Ash &amp; Misty&lt;/b&gt;");
  });
});

describe("battleStore escrow, caps, abandonment & idempotent settlement", () => {
  it("rejects escrow when bet exceeds player balance, settles once, and enforces daily win cap", async () => {
    const origDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    resetDevBattleStoreForTest();

    try {
      const userId = 777001;
      const tooHigh = await createBattleWithEscrow(userId, 5000, async () =>
        makeSession({ battle_id: "b_fail", user_id: userId, bet: 5000 })
      );
      expect(tooHigh.ok).toBe(false);
      if (!tooHigh.ok) {
        expect(tooHigh.status).toBe(400);
        expect(tooHigh.error).toBe("Not enough coins");
      }

      // 10 rewarded friendly wins pay FRIENDLY_DUEL_PAYOUT (100) each; 11th pays 0
      for (let i = 1; i <= DAILY_REWARDED_PVP_WIN_CAP + 1; i++) {
        const battleId = `b_cap_${i}`;
        const created = await createBattleWithEscrow(userId, 0, async () =>
          makeSession({ battle_id: battleId, user_id: userId, bet: 0 })
        );
        expect(created.ok).toBe(true);
        if (created.ok) {
          const wonState: PvpDuelSession = {
            ...created.battle,
            status: "VICTORY",
          };
          const settled = await settleBattleInTx(null, battleId, userId, wonState);
          expect(settled.settledNow).toBe(true);
          if (i <= DAILY_REWARDED_PVP_WIN_CAP) {
            expect(wonState.reward_capped).toBe(false);
            expect(wonState.rewards?.coins).toBe(FRIENDLY_DUEL_PAYOUT);
          } else {
            expect(wonState.reward_capped).toBe(true);
            expect(wonState.rewards?.coins).toBe(0);
          }
          // Second settle call is a no-op
          const dup = await settleBattleInTx(null, battleId, userId, wonState);
          expect(dup.settledNow).toBe(false);
        }
      }
    } finally {
      if (origDbUrl) process.env.DATABASE_URL = origDbUrl;
      vi.restoreAllMocks();
    }
  });

  it("settles expired (30+ min) abandoned battles as DEFEAT", async () => {
    const origDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    resetDevBattleStoreForTest();

    try {
      const userId = 777002;
      const created = await createBattleWithEscrow(userId, 500, async () =>
        makeSession({ battle_id: "b_expired", user_id: userId, bet: 500 })
      );
      expect(created.ok).toBe(true);
      // Age battle by 31 minutes
      setDevBattleUpdatedAtForTest("b_expired", Date.now() - 31 * 60 * 1000);

      const active = await getActiveBattleForUser(userId);
      expect(active).toBeNull();

      // New battle can now be created and previous loss was recorded
      const next = await createBattleWithEscrow(userId, 0, async () =>
        makeSession({ battle_id: "b_after_exp", user_id: userId, bet: 0 })
      );
      expect(next.ok).toBe(true);
      if (next.ok) {
        expect(next.resumed).toBe(false);
        expect(next.player?.pvp_losses).toBe(1);
        expect(next.player?.coins).toBe(1000);
      }
    } finally {
      if (origDbUrl) process.env.DATABASE_URL = origDbUrl;
      vi.restoreAllMocks();
    }
  });
});
