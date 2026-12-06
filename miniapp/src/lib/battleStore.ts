import { PoolClient } from "pg";
import { isDatabaseConfigured, queryDb, withTransaction } from "./db";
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
const THIRTY_MINUTES_MS = 30 * 60 * 1000;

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

export async function readPlayerSnapshot(
  userId: number,
  client?: PoolClient
): Promise<PlayerSnapshot | null> {
  if (shouldUseMemoryFallback()) {
    return getOrCreateDevPlayer(userId);
  }

  const sql = `SELECT coins, poke_gems, trainer_level, trainer_xp, battle_wins, battle_losses
               FROM users WHERE id = $1 LIMIT 1`;
  const rows = client
    ? (await client.query(sql, [userId])).rows
    : await queryDb(sql, [userId]);

  if (!rows || rows.length === 0) return null;
  const u = rows[0] as Record<string, unknown>;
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
          rec.row.status = "DEFEAT";
          rec.row.state.status = "DEFEAT";
          DEV_BATTLE_STORE.set(id, rec);
          continue;
        }
        return rec.row.state;
      }
    }
    return null;
  }

  // Expire battles older than 30 minutes
  await queryDb(
    `UPDATE miniapp_pvp_battles
     SET status = 'EXPIRED', updated_at = NOW()
     WHERE user_id = $1
       AND status IN ('IN_PROGRESS', 'AWAITING_SWITCH')
       AND updated_at < NOW() - INTERVAL '30 minutes'`,
    [userId]
  );

  const rows = await queryDb<{ state: PvpDuelSession }>(
    `SELECT state FROM miniapp_pvp_battles
     WHERE user_id = $1
       AND status IN ('IN_PROGRESS', 'AWAITING_SWITCH')
     ORDER BY updated_at DESC
     LIMIT 1`,
    [userId]
  );

  return rows.length > 0 ? rows[0].state : null;
}

export async function createBattleWithEscrow(
  userId: number,
  bet: number,
  buildSession: () => Promise<PvpDuelSession>
): Promise<
  | { ok: true; battle: PvpDuelSession; resumed: boolean; player: PlayerSnapshot | null }
  | { ok: false; status: number; error: string }
> {
  if (shouldUseMemoryFallback()) {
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
    const session = await buildSession();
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
  }

  return withTransaction(async (client) => {
    // Expire stale unfinished battles first
    await client.query(
      `UPDATE miniapp_pvp_battles
       SET status = 'EXPIRED', updated_at = NOW()
       WHERE user_id = $1
         AND status IN ('IN_PROGRESS', 'AWAITING_SWITCH')
         AND updated_at < NOW() - INTERVAL '30 minutes'`,
      [userId]
    );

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
        ok: true,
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
        return { ok: false, status: 400, error: "Not enough coins" };
      }
    }

    const session = await buildSession();
    await client.query(
      `INSERT INTO miniapp_pvp_battles (battle_id, user_id, state, status, settled, turn)
       VALUES ($1, $2, $3::jsonb, $4, FALSE, $5)`,
      [session.battle_id, userId, JSON.stringify(session), session.status, session.turn]
    );

    const player = await readPlayerSnapshot(userId, client);
    return { ok: true, battle: session, resumed: false, player };
  });
}

/**
 * Atomically settles a finished battle inside the current transaction.
 * Guarantees rewards are paid at most once even under concurrent requests.
 */
export async function settleBattleInTx(
  client: PoolClient | null,
  battleId: string,
  userId: number,
  finalState: PvpDuelSession
): Promise<{ settledNow: boolean; player: PlayerSnapshot | null }> {
  const isVictory = finalState.status === "VICTORY";
  const payoutCoins = isVictory
    ? finalState.bet > 0
      ? finalState.bet * 2
      : 250
    : 0;
  const addedXp = isVictory ? 150 : 25;

  if (!client && shouldUseMemoryFallback()) {
    const rec = DEV_BATTLE_STORE.get(battleId);
    if (!rec || rec.row.settled) {
      return { settledNow: false, player: getOrCreateDevPlayer(userId) };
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
