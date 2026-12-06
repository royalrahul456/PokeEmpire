import { PoolClient } from "pg";
import { recordTransaction } from "./audit";
import {
  DAILY_REWARDED_PVP_WIN_CAP,
  FRIENDLY_DUEL_PAYOUT,
} from "./battleEngine";
import { isDatabaseConfigured, withTransaction } from "./db";
import { getNextLevelXp } from "./stats";
import { PlayerSnapshot, PvpDuelSession } from "@/types";

export type { PlayerSnapshot };

export interface StoredBattleRow {
  battle_id: string;
  user_id: number;
  state: PvpDuelSession;
  status: string;
  settled: boolean;
  turn: number;
}

interface DevMemoryRecord {
  row: StoredBattleRow;
  updatedAt: number;
}

const DEV_BATTLE_STORE = new Map<string, DevMemoryRecord>();
const DEV_USER_BALANCES = new Map<number, PlayerSnapshot>();
const DEV_DAILY_WINS = new Map<string, number>();
const DEV_USER_LOCKS = new Map<number, Promise<void>>();
const INFLIGHT_MATCHMAKE = new Map<
  number,
  Promise<
    | { ok: true; battle: PvpDuelSession; resumed: boolean; player: PlayerSnapshot | null }
    | { ok: false; status: number; error: string }
  >
>();
const THIRTY_MINUTES_MS = 30 * 60 * 1000;

async function withDevUserLock<T>(userId: number, fn: () => Promise<T>): Promise<T> {
  const prev = DEV_USER_LOCKS.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((res) => {
    release = res;
  });
  DEV_USER_LOCKS.set(userId, prev.then(() => gate));
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

export function applyTrainerLevelUp(
  currentLevel: number,
  currentXp: number,
  addedXp: number
): { level: number; xp: number; next_level_xp: number } {
  let level = Math.max(1, currentLevel);
  let xp = Math.max(0, currentXp) + Math.max(0, addedXp);
  while (xp >= getNextLevelXp(level) && level < 100) {
    xp -= getNextLevelXp(level);
    level += 1;
  }
  return { level, xp, next_level_xp: getNextLevelXp(level) };
}

function shouldUseMemoryFallback(): boolean {
  return !isDatabaseConfigured() && process.env.NODE_ENV !== "production";
}

function getOrCreateDevPlayer(userId: number): PlayerSnapshot {
  let snap = DEV_USER_BALANCES.get(userId);
  if (!snap) {
    snap = {
      coins: 1500,
      gems: 30,
      level: 5,
      xp: 220,
      next_level_xp: 500,
      pvp_wins: 0,
      pvp_losses: 0,
    };
    DEV_USER_BALANCES.set(userId, snap);
  }
  return { ...snap };
}

function getUtcDayKey(userId: number): string {
  const day = new Date().toISOString().slice(0, 10);
  return `${userId}:${day}`;
}

export function setDevBattleUpdatedAtForTest(
  battleId: string,
  updatedAtMs: number
): void {
  const rec = DEV_BATTLE_STORE.get(battleId);
  if (rec) {
    rec.updatedAt = updatedAtMs;
    DEV_BATTLE_STORE.set(battleId, rec);
  }
}

export function resetDevBattleStoreForTest(): void {
  DEV_BATTLE_STORE.clear();
  DEV_USER_BALANCES.clear();
  DEV_DAILY_WINS.clear();
}

export async function readPlayerSnapshot(
  userId: number,
  client?: PoolClient
): Promise<PlayerSnapshot | null> {
  if (shouldUseMemoryFallback()) {
    return getOrCreateDevPlayer(userId);
  }

  const sql = `SELECT coins, poke_gems, trainer_level, trainer_xp, battle_wins, battle_losses
               FROM users WHERE id = $1 LIMIT 1`;
  if (client) {
    const res = await client.query(sql, [userId]);
    if (res.rows.length === 0) return null;
    const u = res.rows[0] as Record<string, unknown>;
    const level = Number(u.trainer_level || 1);
    return {
      coins: Number(u.coins || 0),
      gems: Number(u.poke_gems || 0),
      level,
      xp: Number(u.trainer_xp || 0),
      next_level_xp: getNextLevelXp(level),
      pvp_wins: Number(u.battle_wins ?? 0),
      pvp_losses: Number(u.battle_losses ?? 0),
    };
  }

  return withTransaction(async (tx) => readPlayerSnapshot(userId, tx));
}

async function expireStaleBattlesInTx(
  client: PoolClient,
  userId: number
): Promise<void> {
  const staleRes = await client.query<{ battle_id: string; state: PvpDuelSession }>(
    `SELECT battle_id, state
     FROM miniapp_pvp_battles
     WHERE user_id = $1
       AND status IN ('IN_PROGRESS', 'AWAITING_SWITCH')
       AND settled = FALSE
       AND updated_at < NOW() - INTERVAL '30 minutes'
     FOR UPDATE`,
    [userId]
  );

  for (const row of staleRes.rows) {
    const expiredState: PvpDuelSession = {
      ...row.state,
      status: "DEFEAT",
      rewards: { coins: 0, xp: 25 },
      combat_log: [
        ...(row.state.combat_log || []),
        "⏱️ Duel expired after 30 minutes of inactivity (counted as forfeit).",
      ],
    };
    await settleBattleInTx(client, row.battle_id, userId, expiredState);
  }
}

export async function getActiveBattleForUser(
  userId: number
): Promise<PvpDuelSession | null> {
  if (shouldUseMemoryFallback()) {
    const now = Date.now();
    for (const [id, rec] of DEV_BATTLE_STORE.entries()) {
      if (
        rec.row.user_id === userId &&
        (rec.row.status === "IN_PROGRESS" || rec.row.status === "AWAITING_SWITCH")
      ) {
        if (now - rec.updatedAt > THIRTY_MINUTES_MS) {
          const expiredState: PvpDuelSession = {
            ...rec.row.state,
            status: "DEFEAT",
            rewards: { coins: 0, xp: 25 },
            combat_log: [
              ...(rec.row.state.combat_log || []),
              "⏱️ Duel expired after 30 minutes of inactivity (counted as forfeit).",
            ],
          };
          await settleBattleInTx(null, id, userId, expiredState);
          continue;
        }
        return rec.row.state;
      }
    }
    return null;
  }

  return withTransaction(async (client) => {
    await expireStaleBattlesInTx(client, userId);

    const rows = await client.query<{ state: PvpDuelSession }>(
      `SELECT state FROM miniapp_pvp_battles
       WHERE user_id = $1
         AND status IN ('IN_PROGRESS', 'AWAITING_SWITCH')
       ORDER BY updated_at DESC
       LIMIT 1`,
      [userId]
    );

    return rows.rows.length > 0 ? rows.rows[0].state : null;
  });
}

export class BattleStoreError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const RETRYABLE_PG_CODES = new Set(["40001", "40P01", "55P03"]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function createBattleWithEscrow(
  userId: number,
  bet: number,
  buildSession: (client: PoolClient | null) => Promise<PvpDuelSession>
): Promise<
  | { ok: true; battle: PvpDuelSession; resumed: boolean; player: PlayerSnapshot | null }
  | { ok: false; status: number; error: string }
> {
  if (shouldUseMemoryFallback()) {
    return withDevUserLock(userId, async () => {
      const existing = await getActiveBattleForUser(userId);
      if (existing) {
        return {
          ok: true,
          battle: existing,
          resumed: true,
          player: getOrCreateDevPlayer(userId),
        };
      }
      const player = getOrCreateDevPlayer(userId);
      if (bet > 0) {
        if (player.coins < bet) {
          return { ok: false, status: 400, error: "Not enough coins" };
        }
        player.coins -= bet;
        DEV_USER_BALANCES.set(userId, player);
      }
      const session = await buildSession(null);
      DEV_BATTLE_STORE.set(session.battle_id, {
        row: {
          battle_id: session.battle_id,
          user_id: userId,
          state: session,
          status: session.status,
          settled: false,
          turn: session.turn,
        },
        updatedAt: Date.now(),
      });
      return { ok: true, battle: session, resumed: false, player };
    });
  }

  // Coalesce concurrent matchmake calls for the same user on this instance:
  // the first call creates (or resumes) the battle; concurrent callers receive
  // resumed: true with the same battle & player snapshot without exhausting the pool.
  const inflight = INFLIGHT_MATCHMAKE.get(userId);
  if (inflight) {
    const res = await inflight;
    if (res.ok) {
      return { ...res, resumed: true };
    }
    return res;
  }

  const work = (async (): Promise<
    | { ok: true; battle: PvpDuelSession; resumed: boolean; player: PlayerSnapshot | null }
    | { ok: false; status: number; error: string }
  > => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await withTransaction(async (client) => {
          // Serialize concurrent matchmake requests across instances for the same user
          const userLock = await client.query<{ id: number }>(
            `SELECT id FROM users WHERE id = $1 FOR UPDATE`,
            [userId]
          );
          if (userLock.rows.length === 0) {
            return { ok: false as const, status: 404, error: "User not found" };
          }

          await expireStaleBattlesInTx(client, userId);

          const existingRes = await client.query<{ state: PvpDuelSession }>(
            `SELECT state FROM miniapp_pvp_battles
             WHERE user_id = $1
               AND status IN ('IN_PROGRESS', 'AWAITING_SWITCH')
             ORDER BY updated_at DESC
             LIMIT 1
             FOR UPDATE`,
            [userId]
          );

          if (existingRes.rows.length > 0) {
            const player = await readPlayerSnapshot(userId, client);
            return {
              ok: true as const,
              battle: existingRes.rows[0].state,
              resumed: true,
              player,
            };
          }

          if (bet > 0) {
            const escrowRes = await client.query<{ coins: number }>(
              `UPDATE users
               SET coins = coins - $1
               WHERE id = $2 AND coins >= $1
               RETURNING coins`,
              [bet, userId]
            );
            if (escrowRes.rows.length === 0) {
              return { ok: false as const, status: 400, error: "Not enough coins" };
            }
            await recordTransaction(
              client,
              userId,
              -bet,
              "PVP_BET",
              `Ghost Duel Wager (${bet.toLocaleString()} coins)`
            );
          }

          const session = await buildSession(client);
          await client.query(
            `INSERT INTO miniapp_pvp_battles (battle_id, user_id, state, status, settled, turn)
             VALUES ($1, $2, $3::jsonb, $4, FALSE, $5)`,
            [session.battle_id, userId, JSON.stringify(session), session.status, session.turn]
          );

          const player = await readPlayerSnapshot(userId, client);
          return { ok: true as const, battle: session, resumed: false, player };
        });
      } catch (err: unknown) {
        if (err instanceof BattleStoreError) {
          return { ok: false, status: err.status, error: err.message };
        }
        const pgCode = (err as { code?: string } | null)?.code;
        if (pgCode === "23505") {
          const [active, player] = await Promise.all([
            getActiveBattleForUser(userId),
            readPlayerSnapshot(userId).catch(() => null),
          ]);
          if (active) {
            return { ok: true, battle: active, resumed: true, player };
          }
          if (attempt < 2) {
            await sleep(25 + Math.floor(Math.random() * 60));
            continue;
          }
          return { ok: false, status: 503, error: "Server busy, please retry" };
        }
        if (pgCode && RETRYABLE_PG_CODES.has(pgCode) && attempt < 2) {
          await sleep(25 + Math.floor(Math.random() * 60));
          continue;
        }
        if (pgCode && RETRYABLE_PG_CODES.has(pgCode)) {
          return { ok: false, status: 503, error: "Server busy, please retry" };
        }
        throw err;
      }
    }

    return { ok: false, status: 503, error: "Server busy, please retry" };
  })();

  INFLIGHT_MATCHMAKE.set(userId, work);
  try {
    return await work;
  } finally {
    INFLIGHT_MATCHMAKE.delete(userId);
  }
}

/**
 * Atomically settles a finished battle inside the current transaction.
 * Enforces daily rewarded win caps and guarantees rewards are paid at most once.
 */
export async function settleBattleInTx(
  client: PoolClient | null,
  battleId: string,
  userId: number,
  finalState: PvpDuelSession
): Promise<{ settledNow: boolean; player: PlayerSnapshot | null }> {
  const isVictory = finalState.status === "VICTORY";
  let payoutCoins = isVictory
    ? finalState.bet > 0
      ? finalState.bet * 2
      : FRIENDLY_DUEL_PAYOUT
    : 0;
  let addedXp = isVictory ? 150 : 25;

  if (!client && shouldUseMemoryFallback()) {
    const rec = DEV_BATTLE_STORE.get(battleId);
    if (!rec || rec.row.settled) {
      return { settledNow: false, player: getOrCreateDevPlayer(userId) };
    }

    if (isVictory) {
      const key = getUtcDayKey(userId);
      const winsToday = DEV_DAILY_WINS.get(key) ?? 0;
      if (winsToday >= DAILY_REWARDED_PVP_WIN_CAP) {
        // Return player's own stake if bet > 0; withhold opponent half & XP bonus
        payoutCoins = finalState.bet > 0 ? finalState.bet : 0;
        addedXp = 0;
        finalState.reward_capped = true;
        finalState.rewards = { coins: payoutCoins, xp: 0 };
      } else {
        DEV_DAILY_WINS.set(key, winsToday + 1);
        finalState.reward_capped = false;
        finalState.rewards = { coins: payoutCoins, xp: addedXp };
      }
    }

    rec.row.settled = true;
    rec.row.status = finalState.status;
    rec.row.state = finalState;
    rec.row.turn = finalState.turn;
    rec.updatedAt = Date.now();
    DEV_BATTLE_STORE.set(battleId, rec);

    const player = getOrCreateDevPlayer(userId);
    const lvl = applyTrainerLevelUp(player.level, player.xp, addedXp);
    player.coins += payoutCoins;
    player.level = lvl.level;
    player.xp = lvl.xp;
    player.next_level_xp = lvl.next_level_xp;
    if (isVictory) player.pvp_wins += 1;
    else player.pvp_losses += 1;
    DEV_USER_BALANCES.set(userId, player);
    return { settledNow: true, player };
  }

  if (!client) {
    throw new Error("Transaction client required for database settlement");
  }

  if (isVictory) {
    await client.query(
      `INSERT INTO miniapp_pvp_daily (user_id, day, rewarded_wins, coins_won)
       VALUES ($1, (NOW() AT TIME ZONE 'UTC')::date, 0, 0)
       ON CONFLICT (user_id, day) DO NOTHING`,
      [userId]
    );
    const dailyRes = await client.query<{ rewarded_wins: number }>(
      `SELECT rewarded_wins
       FROM miniapp_pvp_daily
       WHERE user_id = $1 AND day = (NOW() AT TIME ZONE 'UTC')::date
       FOR UPDATE`,
      [userId]
    );
    const rewardedWins = Number(dailyRes.rows[0]?.rewarded_wins ?? 0);
    if (rewardedWins >= DAILY_REWARDED_PVP_WIN_CAP) {
      // Return player's own stake if bet > 0; withhold opponent half & XP bonus
      payoutCoins = finalState.bet > 0 ? finalState.bet : 0;
      addedXp = 0;
      finalState.reward_capped = true;
      finalState.rewards = { coins: payoutCoins, xp: 0 };
    } else {
      finalState.reward_capped = false;
      finalState.rewards = { coins: payoutCoins, xp: addedXp };
    }
  }

  const settleRes = await client.query<{ battle_id: string }>(
    `UPDATE miniapp_pvp_battles
     SET state = $1::jsonb,
         status = $2,
         settled = TRUE,
         turn = $3,
         updated_at = NOW()
     WHERE battle_id = $4 AND settled = FALSE
     RETURNING battle_id`,
    [JSON.stringify(finalState), finalState.status, finalState.turn, battleId]
  );

  if (settleRes.rows.length === 0) {
    const player = await readPlayerSnapshot(userId, client);
    return { settledNow: false, player };
  }

  if (isVictory && !finalState.reward_capped) {
    await client.query(
      `UPDATE miniapp_pvp_daily
       SET rewarded_wins = rewarded_wins + 1,
           coins_won = coins_won + $1
       WHERE user_id = $2 AND day = (NOW() AT TIME ZONE 'UTC')::date`,
      [payoutCoins, userId]
    );
  }

  const userRes = await client.query<{ trainer_level: number; trainer_xp: number }>(
    `SELECT trainer_level, trainer_xp FROM users WHERE id = $1 FOR UPDATE`,
    [userId]
  );

  if (userRes.rows.length > 0) {
    const curLevel = Number(userRes.rows[0].trainer_level || 1);
    const curXp = Number(userRes.rows[0].trainer_xp || 0);
    const lvl = applyTrainerLevelUp(curLevel, curXp, addedXp);

    if (isVictory) {
      await client.query(
        `UPDATE users
         SET coins = coins + $1,
             trainer_level = $2,
             trainer_xp = $3,
             battle_wins = COALESCE(battle_wins, 0) + 1
         WHERE id = $4`,
        [payoutCoins, lvl.level, lvl.xp, userId]
      );
      if (payoutCoins > 0) {
        await recordTransaction(
          client,
          userId,
          payoutCoins,
          "PVP_WIN",
          `Won Ghost Duel Pot (${payoutCoins.toLocaleString()} coins)`
        );
      }
    } else {
      await client.query(
        `UPDATE users
         SET trainer_level = $1,
             trainer_xp = $2,
             battle_losses = COALESCE(battle_losses, 0) + 1
         WHERE id = $3`,
        [lvl.level, lvl.xp, userId]
      );
    }
  }

  const player = await readPlayerSnapshot(userId, client);
  return { settledNow: true, player };
}

export async function runLockedBattleAction(
  battleId: string,
  userId: number,
  expectedTurn: number | undefined,
  applyTurn: (current: PvpDuelSession) => PvpDuelSession
): Promise<
  | { ok: true; battle: PvpDuelSession; player: PlayerSnapshot | null }
  | { ok: false; status: number; error: string; battle?: PvpDuelSession }
> {
  if (shouldUseMemoryFallback()) {
    const rec = DEV_BATTLE_STORE.get(battleId);
    if (!rec) {
      return { ok: false, status: 404, error: "Battle session not found or expired" };
    }
    if (rec.row.user_id !== userId) {
      return { ok: false, status: 403, error: "Forbidden: not your battle" };
    }
    if (rec.row.status !== "IN_PROGRESS" && rec.row.status !== "AWAITING_SWITCH") {
      return {
        ok: false,
        status: 409,
        error: "Battle already finished",
        battle: rec.row.state,
      };
    }
    if (expectedTurn !== undefined && rec.row.turn !== expectedTurn) {
      return {
        ok: false,
        status: 409,
        error: "Stale turn number",
        battle: rec.row.state,
      };
    }

    const nextState = applyTurn(rec.row.state);
    if (nextState.status === "VICTORY" || nextState.status === "DEFEAT") {
      const { player } = await settleBattleInTx(null, battleId, userId, nextState);
      return { ok: true, battle: nextState, player };
    }

    rec.row.state = nextState;
    rec.row.status = nextState.status;
    rec.row.turn = nextState.turn;
    rec.updatedAt = Date.now();
    DEV_BATTLE_STORE.set(battleId, rec);
    return { ok: true, battle: nextState, player: getOrCreateDevPlayer(userId) };
  }

  return withTransaction(async (client) => {
    const res = await client.query<StoredBattleRow>(
      `SELECT battle_id, user_id, state, status, settled, turn
       FROM miniapp_pvp_battles
       WHERE battle_id = $1
       FOR UPDATE`,
      [battleId]
    );

    if (res.rows.length === 0) {
      return { ok: false, status: 404, error: "Battle session not found or expired" };
    }

    const row = res.rows[0];
    if (Number(row.user_id) !== userId) {
      return { ok: false, status: 403, error: "Forbidden: not your battle" };
    }

    if (row.status !== "IN_PROGRESS" && row.status !== "AWAITING_SWITCH") {
      return {
        ok: false,
        status: 409,
        error: "Battle already finished",
        battle: row.state,
      };
    }

    if (expectedTurn !== undefined && Number(row.turn) !== expectedTurn) {
      return {
        ok: false,
        status: 409,
        error: "Stale turn number",
        battle: row.state,
      };
    }

    const nextState = applyTurn(row.state);
    if (nextState.status === "VICTORY" || nextState.status === "DEFEAT") {
      const { player } = await settleBattleInTx(client, battleId, userId, nextState);
      return { ok: true, battle: nextState, player };
    }

    await client.query(
      `UPDATE miniapp_pvp_battles
       SET state = $1::jsonb,
           status = $2,
           turn = $3,
           updated_at = NOW()
       WHERE battle_id = $4`,
      [JSON.stringify(nextState), nextState.status, nextState.turn, battleId]
    );

    const player = await readPlayerSnapshot(userId, client);
    return { ok: true, battle: nextState, player };
  });
}
