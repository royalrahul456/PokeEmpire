import { describe, expect, it, vi } from "vitest";
import {
  calculatePvpDamage,
  calculateTurn,
  getPokemonMovesByTypes,
  getTypeEffectiveness,
} from "../battleEngine";
import { createBattleWithEscrow, settleBattleInTx } from "../battleStore";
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
});

describe("battleStore escrow & idempotent settlement", () => {
  it("rejects escrow when bet exceeds player balance and settles victory at most once", async () => {
    const origDbUrl = process.env.DATABASE_URL;
    const origSupaUrl = process.env.SUPABASE_DB_URL;
    delete process.env.DATABASE_URL;
    delete process.env.SUPABASE_DB_URL;

    try {
      const userId = 777001;
      // Dev fallback starts with 1500 coins; betting 5000 must fail
      const tooHigh = await createBattleWithEscrow(userId, 5000, async () =>
        makeSession({ battle_id: "b_fail", user_id: userId, bet: 5000 })
      );
      expect(tooHigh.ok).toBe(false);
      if (!tooHigh.ok) {
        expect(tooHigh.status).toBe(400);
        expect(tooHigh.error).toBe("Not enough coins");
      }

      // Valid bet of 500 escrows down to 1000
      const created = await createBattleWithEscrow(userId, 500, async () =>
        makeSession({ battle_id: "b_win", user_id: userId, bet: 500 })
      );
      expect(created.ok).toBe(true);
      if (created.ok) {
        expect(created.player?.coins).toBe(1000);

        const wonState: PvpDuelSession = {
          ...created.battle,
          status: "VICTORY",
          rewards: { coins: 1000, xp: 150 },
        };

        const firstSettle = await settleBattleInTx(null, "b_win", userId, wonState);
        expect(firstSettle.settledNow).toBe(true);
        expect(firstSettle.player?.coins).toBe(2000);

        // Second settlement call must be a no-op
        const secondSettle = await settleBattleInTx(null, "b_win", userId, wonState);
        expect(secondSettle.settledNow).toBe(false);
        expect(secondSettle.player?.coins).toBe(2000);
      }
    } finally {
      if (origDbUrl) process.env.DATABASE_URL = origDbUrl;
      if (origSupaUrl) process.env.SUPABASE_DB_URL = origSupaUrl;
      vi.restoreAllMocks();
    }
  });
});
