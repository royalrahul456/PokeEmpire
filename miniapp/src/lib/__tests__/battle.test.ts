import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { requireUser, clearBanCache } from "../auth";
import * as db from "../db";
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

  it("populates rich event fields: hp_before - hp_after === damage, faint hp_after === 0, switch incoming_idx", () => {
    const session = makeSession({
      player_team: [
        makeMon({ id: 1, name: "Charizard", hp: 200, max_hp: 200, atk: 200, spd: 140, types: ["Fire"] }),
        makeMon({ id: 2, name: "Mew", hp: 150, max_hp: 150, spd: 110, types: ["Psychic"] }),
      ],
      opponent_team: [
        makeMon({ id: 10, name: "Bulbasaur", hp: 10, max_hp: 100, def: 20, spd: 50, types: ["Grass"] }),
        makeMon({ id: 11, name: "Squirtle", hp: 120, max_hp: 120, def: 60, spd: 60, types: ["Water"] }),
      ],
    });

    const afterHit = calculateTurn(session, { type: "attack", moveIndex: 0 }, () => 0.5);
    const events = afterHit.last_events ?? [];
    const hitEvent = events.find((e) => e.kind === "attack");
    expect(hitEvent).toBeDefined();
    expect(hitEvent!.hp_before! - hitEvent!.hp_after!).toBe(Math.min(hitEvent!.hp_before!, hitEvent!.damage!));
    expect(hitEvent!.move_name).toBeDefined();
    expect(hitEvent!.move_type).toBeDefined();

    const faintEvent = events.find((e) => e.kind === "faint");
    expect(faintEvent).toBeDefined();
    expect(faintEvent!.hp_after).toBe(0);

    const oppSwitchEvent = events.find((e) => e.kind === "switch");
    expect(oppSwitchEvent).toBeDefined();
    expect(oppSwitchEvent!.incoming_idx).toBe(1);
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

  it("returns only the player's own stake on capped win with bet 500 and 0 with bet 0", async () => {
    const origDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    resetDevBattleStoreForTest();

    try {
      const userId = 777003;
      // Exhaust 10 daily rewarded wins
      for (let i = 1; i <= DAILY_REWARDED_PVP_WIN_CAP; i++) {
        const bId = `b_exhaust_${i}`;
        await createBattleWithEscrow(userId, 0, async () =>
          makeSession({ battle_id: bId, user_id: userId, bet: 0 })
        );
        await settleBattleInTx(null, bId, userId, {
          ...makeSession({ battle_id: bId, user_id: userId, bet: 0 }),
          status: "VICTORY",
        });
      }

      // 11th win with bet=0 pays 0
      const zeroBet = await createBattleWithEscrow(userId, 0, async () =>
        makeSession({ battle_id: "b_cap_zero", user_id: userId, bet: 0 })
      );
      expect(zeroBet.ok).toBe(true);
      if (zeroBet.ok) {
        const coinsBeforeZero = zeroBet.player?.coins ?? 0;
        const wonZero: PvpDuelSession = { ...zeroBet.battle, status: "VICTORY" };
        const settledZero = await settleBattleInTx(null, "b_cap_zero", userId, wonZero);
        expect(wonZero.reward_capped).toBe(true);
        expect(wonZero.rewards?.coins).toBe(0);
        expect(settledZero.player?.coins).toBe(coinsBeforeZero);
      }

      // 12th win with bet=500 escrows 500 and returns exactly 500 (net 0 change)
      const wagered = await createBattleWithEscrow(userId, 500, async () =>
        makeSession({ battle_id: "b_cap_500", user_id: userId, bet: 500 })
      );
      expect(wagered.ok).toBe(true);
      if (wagered.ok) {
        const coinsAfterEscrow = wagered.player?.coins ?? 0;
        const won500: PvpDuelSession = { ...wagered.battle, status: "VICTORY" };
        const settled500 = await settleBattleInTx(null, "b_cap_500", userId, won500);
        expect(won500.reward_capped).toBe(true);
        expect(won500.rewards?.coins).toBe(500);
        expect(won500.rewards?.xp).toBe(0);
        expect(settled500.player?.coins).toBe(coinsAfterEscrow + 500);
      }
    } finally {
      if (origDbUrl) process.env.DATABASE_URL = origDbUrl;
      vi.restoreAllMocks();
    }
  });

  it("handles 20 parallel matchmake calls with 1 new battle, 19 resumed, and 1 escrow", async () => {
    const origDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    resetDevBattleStoreForTest();

    try {
      const userId = 777004;
      let counter = 0;
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          createBattleWithEscrow(userId, 500, async () => {
            counter += 1;
            return makeSession({
              battle_id: `b_parallel_${counter}`,
              user_id: userId,
              bet: 500,
            });
          })
        )
      );

      expect(results.every((r) => r.ok)).toBe(true);
      const okResults = results.filter((r) => r.ok);
      const uniqueIds = new Set(okResults.map((r) => r.battle.battle_id));
      expect(uniqueIds.size).toBe(1);
      expect(okResults.filter((r) => !r.resumed).length).toBe(1);
      expect(okResults.filter((r) => r.resumed).length).toBe(19);
      expect(okResults[0].player?.coins).toBe(1000);
    } finally {
      if (origDbUrl) process.env.DATABASE_URL = origDbUrl;
      vi.restoreAllMocks();
    }
  });
});

describe("requireUser banned_users enforcement", () => {
  it("returns 403 { error: 'banned' } for banned users", async () => {
    clearBanCache();
    vi.spyOn(db, "isDatabaseConfigured").mockReturnValue(true);
    vi.spyOn(db, "queryDb").mockResolvedValue([{ user_id: 888999 }]);

    const req = new NextRequest("http://localhost:3000/api/player", {
      headers: { "x-mock-user-id": "888999" },
    });
    const auth = await requireUser(req);
    expect(auth.ok).toBe(false);
    if (!auth.ok) {
      expect(auth.response.status).toBe(403);
      const body = (await auth.response.json()) as { error: string };
      expect(body.error).toBe("banned");
    }

    vi.restoreAllMocks();
    clearBanCache();
  });
});
