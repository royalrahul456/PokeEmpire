import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createBattleWithEscrow } from "../battleStore";
import { getDbPool, queryDb } from "../db";
import { PvpDuelSession } from "@/types";

const TEST_USER_ID = 9998887772;
const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

function makeTestSession(battleId: string): PvpDuelSession {
  return {
    battle_id: battleId,
    user_id: TEST_USER_ID,
    opponent_name: "Test Ghost",
    opponent_avatar: "/profile-avatar.png",
    mode: "ghost",
    bet: 500,
    format_type: 3,
    player_team: [],
    opponent_team: [],
    player_active_idx: 0,
    opponent_active_idx: 0,
    turn: 1,
    status: "IN_PROGRESS",
    combat_log: [],
  };
}

describe.skipIf(!hasTestDb)("battleStore real DB concurrency", () => {
  const origDbUrl = process.env.DATABASE_URL;

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    await queryDb(
      `INSERT INTO users (
         id, username, nickname, coins, poke_gems, trainer_level, trainer_xp,
         current_streak, best_streak, has_shiny_charm, catches_today, created_at
       )
       VALUES ($1, 'vitest_concurrency_user', 'Vitest Concurrency', 50000, 0, 1, 0, 0, 0, FALSE, 0, (NOW() AT TIME ZONE 'UTC'))
       ON CONFLICT (id) DO UPDATE SET coins = 50000`,
      [TEST_USER_ID]
    );
  });

  beforeEach(async () => {
    await queryDb(`DELETE FROM miniapp_pvp_battles WHERE user_id = $1`, [TEST_USER_ID]);
    await queryDb(`DELETE FROM transaction_history WHERE user_id = $1`, [TEST_USER_ID]);
    await queryDb(`UPDATE users SET coins = 50000 WHERE id = $1`, [TEST_USER_ID]);
  });

  afterAll(async () => {
    await queryDb(`DELETE FROM miniapp_pvp_battles WHERE user_id = $1`, [TEST_USER_ID]).catch(() => {});
    await queryDb(`DELETE FROM transaction_history WHERE user_id = $1`, [TEST_USER_ID]).catch(() => {});
    await queryDb(`DELETE FROM users WHERE id = $1`, [TEST_USER_ID]).catch(() => {});
    await getDbPool().end().catch(() => {});
    if (origDbUrl) {
      process.env.DATABASE_URL = origDbUrl;
    } else {
      delete process.env.DATABASE_URL;
    }
  });

  it("handles 20 parallel matchmake calls with 1 battle and 1 escrow row", async () => {
    let seq = 0;
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        createBattleWithEscrow(TEST_USER_ID, 500, async () => {
          seq += 1;
          return makeTestSession(`db_test_20_${Date.now()}_${seq}`);
        })
      )
    );

    expect(results.every((r) => r.ok)).toBe(true);
    const ok = results.filter((r) => r.ok);
    expect(new Set(ok.map((r) => r.battle.battle_id)).size).toBe(1);
    expect(ok.filter((r) => !r.resumed).length).toBe(1);
    expect(ok.filter((r) => r.resumed).length).toBe(19);

    const txRows = await queryDb<{ cnt: string }>(
      `SELECT COUNT(*) as cnt FROM transaction_history WHERE user_id = $1 AND category = 'PVP_BET'`,
      [TEST_USER_ID]
    );
    expect(Number(txRows[0].cnt)).toBe(1);
  }, 20000);

  it("handles 60 parallel matchmake calls with 1 battle and 1 escrow row", async () => {
    let seq = 0;
    const results = await Promise.all(
      Array.from({ length: 60 }, () =>
        createBattleWithEscrow(TEST_USER_ID, 500, async () => {
          seq += 1;
          return makeTestSession(`db_test_60_${Date.now()}_${seq}`);
        })
      )
    );

    expect(results.every((r) => r.ok)).toBe(true);
    const ok = results.filter((r) => r.ok);
    expect(new Set(ok.map((r) => r.battle.battle_id)).size).toBe(1);
    expect(ok.filter((r) => !r.resumed).length).toBe(1);
    expect(ok.filter((r) => r.resumed).length).toBe(59);

    const txRows = await queryDb<{ cnt: string }>(
      `SELECT COUNT(*) as cnt FROM transaction_history WHERE user_id = $1 AND category = 'PVP_BET'`,
      [TEST_USER_ID]
    );
    expect(Number(txRows[0].cnt)).toBe(1);
  }, 25000);
});
