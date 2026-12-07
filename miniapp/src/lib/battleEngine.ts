import {
  BattleTurnEvent,
  BotMove,
  BotQuest,
  PokemonItem,
  PvpDuelSession,
  ShopItem,
} from "@/types";

export const ALLOWED_BETS = [0, 500, 1000, 5000] as const;
export const DAILY_REWARDED_PVP_WIN_CAP = 10;
export const FRIENDLY_DUEL_PAYOUT = 100;
export const MAX_PVP_TURNS = 60;

/**
 * Full 18-type Pokemon effectiveness chart.
 * Missing entries default to 1.0 (neutral).
 */
export const TYPE_CHART: Record<string, Record<string, number>> = {
  Normal: { Rock: 0.5, Ghost: 0, Steel: 0.5 },
  Fire: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 2, Bug: 2, Rock: 0.5, Dragon: 0.5, Steel: 2 },
  Water: { Fire: 2, Water: 0.5, Grass: 0.5, Ground: 2, Rock: 2, Dragon: 0.5 },
  Electric: { Water: 2, Electric: 0.5, Grass: 0.5, Ground: 0, Flying: 2, Dragon: 0.5 },
  Grass: { Fire: 0.5, Water: 2, Grass: 0.5, Poison: 0.5, Ground: 2, Flying: 0.5, Bug: 0.5, Rock: 2, Dragon: 0.5, Steel: 0.5 },
  Ice: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 0.5, Ground: 2, Flying: 2, Dragon: 2, Steel: 0.5 },
  Fighting: { Normal: 2, Ice: 2, Poison: 0.5, Flying: 0.5, Psychic: 0.5, Bug: 0.5, Rock: 2, Ghost: 0, Dark: 2, Steel: 2, Fairy: 0.5 },
  Poison: { Grass: 2, Poison: 0.5, Ground: 0.5, Rock: 0.5, Ghost: 0.5, Steel: 0, Fairy: 2 },
  Ground: { Fire: 2, Electric: 2, Grass: 0.5, Poison: 2, Flying: 0, Bug: 0.5, Rock: 2, Steel: 2 },
  Flying: { Electric: 0.5, Grass: 2, Fighting: 2, Bug: 2, Rock: 0.5, Steel: 0.5 },
  Psychic: { Fighting: 2, Poison: 2, Psychic: 0.5, Dark: 0, Steel: 0.5 },
  Bug: { Fire: 0.5, Grass: 2, Fighting: 0.5, Poison: 0.5, Flying: 0.5, Psychic: 2, Ghost: 0.5, Dark: 2, Steel: 0.5, Fairy: 0.5 },
  Rock: { Fire: 2, Ice: 2, Fighting: 0.5, Ground: 0.5, Flying: 2, Bug: 2, Steel: 0.5 },
  Ghost: { Normal: 0, Psychic: 2, Ghost: 2, Dark: 0.5 },
  Dragon: { Dragon: 2, Steel: 0.5, Fairy: 0 },
  Dark: { Fighting: 0.5, Psychic: 2, Ghost: 2, Dark: 0.5, Fairy: 0.5 },
  Steel: { Fire: 0.5, Water: 0.5, Electric: 0.5, Ice: 2, Rock: 2, Steel: 0.5, Fairy: 2 },
  Fairy: { Fire: 0.5, Fighting: 2, Poison: 0.5, Dragon: 2, Dark: 2, Steel: 0.5 },
};

export function getTypeEffectiveness(moveType: string, defenderTypes: string[]): number {
  const chart = TYPE_CHART[moveType];
  if (!chart) return 1;
  let multiplier = 1;
  for (const defType of defenderTypes) {
    if (chart[defType] !== undefined) {
      multiplier *= chart[defType];
    }
  }
  return multiplier;
}

const MOVE_POOL_BY_TYPE: Record<string, [BotMove, BotMove]> = {
  Fire: [
    { name: "Flamethrower", power: 90, accuracy: 1.0, type: "Fire" },
    { name: "Fire Blast", power: 110, accuracy: 0.85, type: "Fire" },
  ],
  Water: [
    { name: "Surf", power: 90, accuracy: 1.0, type: "Water" },
    { name: "Hydro Pump", power: 110, accuracy: 0.85, type: "Water" },
  ],
  Grass: [
    { name: "Energy Ball", power: 90, accuracy: 1.0, type: "Grass" },
    { name: "Solar Beam", power: 120, accuracy: 0.9, type: "Grass" },
  ],
  Electric: [
    { name: "Thunderbolt", power: 90, accuracy: 1.0, type: "Electric" },
    { name: "Thunder", power: 110, accuracy: 0.7, type: "Electric" },
  ],
  Ice: [
    { name: "Ice Beam", power: 90, accuracy: 1.0, type: "Ice" },
    { name: "Blizzard", power: 110, accuracy: 0.7, type: "Ice" },
  ],
  Fighting: [
    { name: "Close Combat", power: 110, accuracy: 0.95, type: "Fighting" },
    { name: "Aura Sphere", power: 80, accuracy: 1.0, type: "Fighting" },
  ],
  Poison: [
    { name: "Sludge Bomb", power: 90, accuracy: 1.0, type: "Poison" },
    { name: "Sludge Wave", power: 95, accuracy: 1.0, type: "Poison" },
  ],
  Ground: [
    { name: "Earthquake", power: 100, accuracy: 1.0, type: "Ground" },
    { name: "Earth Power", power: 90, accuracy: 1.0, type: "Ground" },
  ],
  Flying: [
    { name: "Air Slash", power: 75, accuracy: 0.95, type: "Flying" },
    { name: "Hurricane", power: 110, accuracy: 0.7, type: "Flying" },
  ],
  Psychic: [
    { name: "Psychic", power: 90, accuracy: 1.0, type: "Psychic" },
    { name: "Psyshock", power: 80, accuracy: 1.0, type: "Psychic" },
  ],
  Bug: [
    { name: "Bug Buzz", power: 90, accuracy: 1.0, type: "Bug" },
    { name: "X-Scissor", power: 80, accuracy: 1.0, type: "Bug" },
  ],
  Rock: [
    { name: "Rock Slide", power: 75, accuracy: 0.9, type: "Rock" },
    { name: "Stone Edge", power: 100, accuracy: 0.8, type: "Rock" },
  ],
  Ghost: [
    { name: "Shadow Ball", power: 80, accuracy: 1.0, type: "Ghost" },
    { name: "Shadow Claw", power: 70, accuracy: 1.0, type: "Ghost" },
  ],
  Dragon: [
    { name: "Dragon Claw", power: 80, accuracy: 1.0, type: "Dragon" },
    { name: "Draco Meteor", power: 120, accuracy: 0.9, type: "Dragon" },
  ],
  Dark: [
    { name: "Dark Pulse", power: 80, accuracy: 1.0, type: "Dark" },
    { name: "Crunch", power: 80, accuracy: 1.0, type: "Dark" },
  ],
  Steel: [
    { name: "Flash Cannon", power: 80, accuracy: 1.0, type: "Steel" },
    { name: "Iron Head", power: 80, accuracy: 1.0, type: "Steel" },
  ],
  Fairy: [
    { name: "Moonblast", power: 95, accuracy: 1.0, type: "Fairy" },
    { name: "Dazzling Gleam", power: 80, accuracy: 1.0, type: "Fairy" },
  ],
  Normal: [
    { name: "Body Slam", power: 85, accuracy: 1.0, type: "Normal" },
    { name: "Hyper Beam", power: 140, accuracy: 0.9, type: "Normal" },
  ],
};

const COVERAGE_BY_PRIMARY_TYPE: Record<string, BotMove> = {
  Fire: { name: "Solar Beam", power: 100, accuracy: 0.95, type: "Grass" },
  Water: { name: "Ice Beam", power: 90, accuracy: 1.0, type: "Ice" },
  Grass: { name: "Earth Power", power: 90, accuracy: 1.0, type: "Ground" },
  Electric: { name: "Signal Beam", power: 75, accuracy: 1.0, type: "Bug" },
  Ice: { name: "Freeze-Dry", power: 70, accuracy: 1.0, type: "Ice" },
  Fighting: { name: "Stone Edge", power: 100, accuracy: 0.85, type: "Rock" },
  Poison: { name: "Dark Pulse", power: 80, accuracy: 1.0, type: "Dark" },
  Ground: { name: "Rock Slide", power: 75, accuracy: 0.9, type: "Rock" },
  Flying: { name: "Heat Wave", power: 95, accuracy: 0.9, type: "Fire" },
  Psychic: { name: "Shadow Ball", power: 80, accuracy: 1.0, type: "Ghost" },
  Bug: { name: "Air Slash", power: 75, accuracy: 0.95, type: "Flying" },
  Rock: { name: "Earthquake", power: 100, accuracy: 1.0, type: "Ground" },
  Ghost: { name: "Dazzling Gleam", power: 80, accuracy: 1.0, type: "Fairy" },
  Dragon: { name: "Flamethrower", power: 90, accuracy: 1.0, type: "Fire" },
  Dark: { name: "Iron Head", power: 80, accuracy: 1.0, type: "Steel" },
  Steel: { name: "Thunderbolt", power: 90, accuracy: 1.0, type: "Electric" },
  Fairy: { name: "Mystical Fire", power: 75, accuracy: 1.0, type: "Fire" },
  Normal: { name: "Shadow Ball", power: 80, accuracy: 1.0, type: "Ghost" },
};

const UTILITY_QUICK_ATTACK: BotMove = {
  name: "Quick Attack",
  power: 45,
  accuracy: 1.0,
  type: "Normal",
  priority: 1,
};

/**
 * Selects 4 moves from a Pokemon's types: 2 STAB, 1 coverage, 1 priority/utility.
 */
export function getPokemonMovesByTypes(types: string[]): BotMove[] {
  const cleanTypes = types.length > 0 ? types : ["Normal"];
  const primary = cleanTypes[0];
  const secondary = cleanTypes[1];

  const primaryPool = MOVE_POOL_BY_TYPE[primary] ?? MOVE_POOL_BY_TYPE.Normal;
  const stabMoves: BotMove[] = secondary && MOVE_POOL_BY_TYPE[secondary]
    ? [{ ...primaryPool[0] }, { ...MOVE_POOL_BY_TYPE[secondary][0] }]
    : [{ ...primaryPool[0] }, { ...primaryPool[1] }];

  const coverage = { ...(COVERAGE_BY_PRIMARY_TYPE[primary] ?? COVERAGE_BY_PRIMARY_TYPE.Normal) };
  const utility = { ...UTILITY_QUICK_ATTACK };

  return [...stabMoves, coverage, utility];
}

export interface DamageResult {
  missed: boolean;
  damage: number;
  isCrit: boolean;
  effectiveness: number;
  stab: boolean;
}

/**
 * Pure PvP damage calculation with accuracy, STAB, type effectiveness, crit, and injectable RNG.
 */
export function calculatePvpDamage(
  attacker: PokemonItem,
  defender: PokemonItem,
  move: BotMove,
  rng: () => number = Math.random
): DamageResult {
  const accuracy = move.accuracy ?? 1.0;
  if (rng() > accuracy) {
    return { missed: true, damage: 0, isCrit: false, effectiveness: 1, stab: false };
  }

  const moveType = move.type || "Normal";
  const effectiveness = getTypeEffectiveness(moveType, defender.types || ["Normal"]);
  if (effectiveness === 0) {
    return { missed: false, damage: 0, isCrit: false, effectiveness: 0, stab: false };
  }

  const level = attacker.level || 15;
  const power = move.power || 70;
  const atk = attacker.atk || 50;
  const def = Math.max(1, defender.def || 50);

  const stab = (attacker.types || []).includes(moveType);
  const stabMultiplier = stab ? 1.5 : 1.0;
  const isCrit = rng() < 0.08;
  const critMultiplier = isCrit ? 1.5 : 1.0;

  const baseDmg = (((2 * level) / 5 + 2) * power * (atk / def)) / 50 + 2;
  const randomFactor = 0.85 + rng() * 0.15;
  const damage = Math.max(
    1,
    Math.floor(baseDmg * stabMultiplier * effectiveness * critMultiplier * randomFactor)
  );

  return { missed: false, damage, isCrit, effectiveness, stab };
}

export type BattleTurnAction =
  | { type: "attack"; moveIndex: number }
  | { type: "switch"; switchIndex: number }
  | { type: "forfeit" };

function cloneSession(state: PvpDuelSession): PvpDuelSession {
  return {
    ...state,
    player_team: state.player_team.map((m) => ({
      ...m,
      types: [...m.types],
      moves: m.moves ? m.moves.map((mv) => ({ ...mv })) : undefined,
    })),
    opponent_team: state.opponent_team.map((m) => ({
      ...m,
      types: [...m.types],
      moves: m.moves ? m.moves.map((mv) => ({ ...mv })) : undefined,
    })),
    combat_log: [...state.combat_log],
    last_events: [],
    rewards: state.rewards ? { ...state.rewards } : undefined,
  };
}

function executeStrike(
  attacker: PokemonItem,
  defender: PokemonItem,
  move: BotMove,
  actor: "player" | "opponent",
  attackerIdx: number,
  targetIdx: number,
  rng: () => number,
  events: BattleTurnEvent[],
  combatLog: string[]
): void {
  const targetSide: "player" | "opponent" = actor === "player" ? "opponent" : "player";
  const moveType = move.type || "Normal";
  const hpBefore = Math.max(0, defender.hp);
  const maxHp = defender.max_hp;
  const res = calculatePvpDamage(attacker, defender, move, rng);

  if (res.missed) {
    const msg = `💨 ${attacker.name}'s ${move.name} missed!`;
    combatLog.push(msg);
    events.push({
      actor,
      kind: "miss",
      message: msg,
      target: targetSide,
      target_idx: targetIdx,
      attacker_idx: attackerIdx,
      hp_before: hpBefore,
      hp_after: hpBefore,
      max_hp: maxHp,
      move_name: move.name,
      move_type: moveType,
    });
    return;
  }

  if (res.effectiveness === 0) {
    const msg = `🚫 It doesn't affect ${defender.name}...`;
    combatLog.push(msg);
    events.push({
      actor,
      kind: "effective",
      message: msg,
      effectiveness: 0,
      target: targetSide,
      target_idx: targetIdx,
      attacker_idx: attackerIdx,
      hp_before: hpBefore,
      hp_after: hpBefore,
      max_hp: maxHp,
      move_name: move.name,
      move_type: moveType,
    });
    return;
  }

  const hpAfter = Math.max(0, hpBefore - res.damage);
  defender.hp = hpAfter;

  const prefix = actor === "player" ? "⚔️ Your" : "💥 Rival";
  const attackMsg = `${prefix} ${attacker.name} used ${move.name} for ${res.damage} dmg!`;
  combatLog.push(attackMsg);
  events.push({
    actor,
    kind: "attack",
    message: attackMsg,
    damage: res.damage,
    effectiveness: res.effectiveness,
    target: targetSide,
    target_idx: targetIdx,
    attacker_idx: attackerIdx,
    hp_before: hpBefore,
    hp_after: hpAfter,
    max_hp: maxHp,
    move_name: move.name,
    move_type: moveType,
  });

  if (res.isCrit) {
    const critMsg = "🎯 A critical hit!";
    combatLog.push(critMsg);
    events.push({
      actor,
      kind: "crit",
      message: critMsg,
      damage: res.damage,
      target: targetSide,
      target_idx: targetIdx,
      attacker_idx: attackerIdx,
      hp_before: hpAfter,
      hp_after: hpAfter,
      max_hp: maxHp,
      move_name: move.name,
      move_type: moveType,
    });
  }

  if (res.effectiveness >= 2) {
    const effMsg = "🔥 It's super effective!";
    combatLog.push(effMsg);
    events.push({
      actor,
      kind: "effective",
      message: effMsg,
      effectiveness: res.effectiveness,
      target: targetSide,
      target_idx: targetIdx,
      attacker_idx: attackerIdx,
      hp_before: hpAfter,
      hp_after: hpAfter,
      max_hp: maxHp,
      move_name: move.name,
      move_type: moveType,
    });
  } else if (res.effectiveness < 1) {
    const effMsg = "🛡️ It's not very effective...";
    combatLog.push(effMsg);
    events.push({
      actor,
      kind: "effective",
      message: effMsg,
      effectiveness: res.effectiveness,
      target: targetSide,
      target_idx: targetIdx,
      attacker_idx: attackerIdx,
      hp_before: hpAfter,
      hp_after: hpAfter,
      max_hp: maxHp,
      move_name: move.name,
      move_type: moveType,
    });
  }

  if (defender.hp <= 0) {
    defender.fainted = true;
    const faintMsg = `💀 ${defender.name} fainted!`;
    combatLog.push(faintMsg);
    events.push({
      actor,
      kind: "faint",
      message: faintMsg,
      target: targetSide,
      target_idx: targetIdx,
      attacker_idx: attackerIdx,
      hp_before: hpAfter,
      hp_after: 0,
      max_hp: maxHp,
      move_name: move.name,
      move_type: moveType,
    });
  }
}

/**
 * Shared faint-resolution step run after every attack or switch.
 */
export function resolveFaints(
  session: PvpDuelSession,
  events: BattleTurnEvent[]
): PvpDuelSession {
  const oppActive = session.opponent_team[session.opponent_active_idx];
  if (oppActive && oppActive.hp <= 0) {
    oppActive.fainted = true;
    const nextOppIdx = session.opponent_team.findIndex((m) => !m.fainted && m.hp > 0);
    if (nextOppIdx !== -1) {
      session.opponent_active_idx = nextOppIdx;
      const incoming = session.opponent_team[nextOppIdx];
      const msg = `🔄 ${session.opponent_name} sent out ${incoming.name}!`;
      session.combat_log.push(msg);
      events.push({
        actor: "opponent",
        kind: "switch",
        message: msg,
        target: "opponent",
        target_idx: nextOppIdx,
        incoming_idx: nextOppIdx,
        hp_before: incoming.hp,
        hp_after: incoming.hp,
        max_hp: incoming.max_hp,
      });
    } else {
      session.status = "VICTORY";
      const payoutCoins = session.bet > 0 ? session.bet * 2 : FRIENDLY_DUEL_PAYOUT;
      session.rewards = { coins: payoutCoins, xp: 150 };
      const msg = `🏆 Victory! ${session.opponent_name} is out of Pokémon!`;
      session.combat_log.push(msg);
      events.push({ actor: "system", kind: "info", message: msg });
      return session;
    }
  }

  const playerActive = session.player_team[session.player_active_idx];
  if (playerActive && playerActive.hp <= 0) {
    playerActive.fainted = true;
    const hasAlive = session.player_team.some((m) => !m.fainted && m.hp > 0);
    if (hasAlive) {
      session.status = "AWAITING_SWITCH";
      const msg = `⚠️ ${playerActive.name} fainted! Choose your next Pokémon.`;
      session.combat_log.push(msg);
      events.push({ actor: "system", kind: "info", message: msg });
    } else {
      session.status = "DEFEAT";
      session.rewards = { coins: 0, xp: 25 };
      const msg = `💥 All your Pokémon fainted! You lost the duel.`;
      session.combat_log.push(msg);
      events.push({ actor: "system", kind: "info", message: msg });
    }
  }

  return session;
}

function chooseOpponentMove(opp: PokemonItem, playerMon: PokemonItem, rng: () => number): BotMove {
  const moves = opp.moves && opp.moves.length > 0 ? opp.moves : getPokemonMovesByTypes(opp.types);
  let best = moves[0];
  let bestScore = -1;
  for (const mv of moves) {
    const eff = getTypeEffectiveness(mv.type || "Normal", playerMon.types || ["Normal"]);
    const stab = (opp.types || []).includes(mv.type || "Normal") ? 1.5 : 1;
    const score = mv.power * eff * stab * (mv.accuracy ?? 1);
    if (score > bestScore) {
      bestScore = score;
      best = mv;
    }
  }
  return rng() < 0.75 ? best : moves[Math.floor(rng() * moves.length)];
}

/**
 * Pure turn engine for Ghost/PvP duels.
 */
export function calculateTurn(
  state: PvpDuelSession,
  action: BattleTurnAction,
  rng: () => number = Math.random
): PvpDuelSession {
  const next = cloneSession(state);
  const events: BattleTurnEvent[] = [];

  if (next.status === "VICTORY" || next.status === "DEFEAT") {
    return next;
  }

  if (action.type === "forfeit") {
    next.status = "DEFEAT";
    next.rewards = { coins: 0, xp: 25 };
    const msg = "🏳️ You forfeited the duel.";
    next.combat_log.push(msg);
    events.push({ actor: "system", kind: "info", message: msg });
    next.last_events = events;
    return next;
  }

  if (next.status === "AWAITING_SWITCH") {
    if (action.type !== "switch") {
      throw new Error("Must switch to an active Pokémon before attacking.");
    }
    const target = next.player_team[action.switchIndex];
    if (!target || target.fainted || target.hp <= 0 || action.switchIndex === next.player_active_idx) {
      throw new Error("Invalid Pokémon switch target.");
    }
    next.player_active_idx = action.switchIndex;
    next.status = "IN_PROGRESS";
    const msg = `🔄 Go! ${target.name}!`;
    next.combat_log.push(msg);
    events.push({
      actor: "player",
      kind: "switch",
      message: msg,
      target: "player",
      target_idx: action.switchIndex,
      incoming_idx: action.switchIndex,
      hp_before: target.hp,
      hp_after: target.hp,
      max_hp: target.max_hp,
    });
    next.turn += 1;
    next.last_events = events;
    return next;
  }

  // status === "IN_PROGRESS"
  if (action.type === "switch") {
    const target = next.player_team[action.switchIndex];
    if (!target || target.fainted || target.hp <= 0 || action.switchIndex === next.player_active_idx) {
      throw new Error("Invalid Pokémon switch target.");
    }
    next.player_active_idx = action.switchIndex;
    const switchMsg = `🔄 You switched to ${target.name}!`;
    next.combat_log.push(switchMsg);
    events.push({
      actor: "player",
      kind: "switch",
      message: switchMsg,
      target: "player",
      target_idx: action.switchIndex,
      incoming_idx: action.switchIndex,
      hp_before: target.hp,
      hp_after: target.hp,
      max_hp: target.max_hp,
    });

    const oppActive = next.opponent_team[next.opponent_active_idx];
    if (oppActive && !oppActive.fainted && oppActive.hp > 0) {
      const oppMove = chooseOpponentMove(oppActive, target, rng);
      executeStrike(
        oppActive,
        target,
        oppMove,
        "opponent",
        next.opponent_active_idx,
        action.switchIndex,
        rng,
        events,
        next.combat_log
      );
    }

    resolveFaints(next, events);
    next.turn += 1;
    if (
      next.turn > MAX_PVP_TURNS &&
      (next.status === "IN_PROGRESS" || next.status === "AWAITING_SWITCH")
    ) {
      next.status = "DEFEAT";
      next.rewards = { coins: 0, xp: 25 };
      const timeoutMsg = "⏱️ Duel timed out";
      next.combat_log.push(timeoutMsg);
      events.push({ actor: "system", kind: "info", message: timeoutMsg });
    }
    next.last_events = events;
    return next;
  }

  // action.type === "attack"
  const playerActive = next.player_team[next.player_active_idx];
  const oppActive = next.opponent_team[next.opponent_active_idx];
  const playerMoves =
    playerActive.moves && playerActive.moves.length > 0
      ? playerActive.moves
      : getPokemonMovesByTypes(playerActive.types);
  const playerMove = playerMoves[action.moveIndex] ?? playerMoves[0];
  const oppMove = chooseOpponentMove(oppActive, playerActive, rng);

  const playerPriority = playerMove.priority ?? 0;
  const oppPriority = oppMove.priority ?? 0;

  let playerFirst: boolean;
  if (playerPriority !== oppPriority) {
    playerFirst = playerPriority > oppPriority;
  } else if (playerActive.spd !== oppActive.spd) {
    playerFirst = playerActive.spd > oppActive.spd;
  } else {
    playerFirst = rng() < 0.5;
  }

  if (playerFirst) {
    executeStrike(
      playerActive,
      oppActive,
      playerMove,
      "player",
      next.player_active_idx,
      next.opponent_active_idx,
      rng,
      events,
      next.combat_log
    );
    if (oppActive.hp > 0) {
      executeStrike(
        oppActive,
        playerActive,
        oppMove,
        "opponent",
        next.opponent_active_idx,
        next.player_active_idx,
        rng,
        events,
        next.combat_log
      );
    }
  } else {
    executeStrike(
      oppActive,
      playerActive,
      oppMove,
      "opponent",
      next.opponent_active_idx,
      next.player_active_idx,
      rng,
      events,
      next.combat_log
    );
    if (playerActive.hp > 0) {
      executeStrike(
        playerActive,
        oppActive,
        playerMove,
        "player",
        next.player_active_idx,
        next.opponent_active_idx,
        rng,
        events,
        next.combat_log
      );
    }
  }

  resolveFaints(next, events);
  next.turn += 1;
  if (
    next.turn > MAX_PVP_TURNS &&
    (next.status === "IN_PROGRESS" || next.status === "AWAITING_SWITCH")
  ) {
    next.status = "DEFEAT";
    next.rewards = { coins: 0, xp: 25 };
    const timeoutMsg = "⏱️ Duel timed out";
    next.combat_log.push(timeoutMsg);
    events.push({ actor: "system", kind: "info", message: timeoutMsg });
  }
  next.last_events = events;
  return next;
}

/**
 * Real Bot Mystery Boxes & Upgrades from handlers/shop.py
 */
export const MYSTERY_BOXES: ShopItem[] = [
  { id: "buy_box_Common", name: "Common Box", price: 6000, category: "box", description: "Contains a random Common Pokémon.", icon: "📦" },
  { id: "buy_box_Rare", name: "Rare Box", price: 7000, category: "box", description: "Contains a random Rare Pokémon.", icon: "🎁" },
  { id: "buy_box_Epic", name: "Epic Box", price: 8000, category: "box", description: "Contains a random Epic Pokémon.", icon: "🔮" },
  { id: "buy_box_Legendary", name: "Legendary Box", price: 10000, category: "box", description: "Contains a random Legendary Pokémon.", icon: "⭐" },
  { id: "buy_box_Mythical", name: "Mythical Box", price: 14000, category: "box", description: "Contains a random Mythical Pokémon.", icon: "👑" },
  { id: "buy_charm", name: "Shiny Charm", price: 3000, category: "upgrade", description: "Permanently gives +1% shiny upgrade chance!", icon: "✨" },
];

/**
 * Real Bot Quests from handlers/quests.py
 */
export const BOT_QUESTS: BotQuest[] = [
  {
    id: "daily_catch",
    name: "Catch 3 Wild Pokémon",
    description: "Catch wild Pokémon using /catch or mini-app claim",
    type: "daily",
    target_amount: 3,
    current_amount: 2,
    completed: false,
    reward_coins: 400,
    reward_xp: 60,
  },
  {
    id: "daily_work",
    name: "Complete 2 /work shifts",
    description: "Earn coins by working in the bot",
    type: "daily",
    target_amount: 2,
    current_amount: 1,
    completed: false,
    reward_coins: 300,
    reward_xp: 45,
  },
  {
    id: "weekly_pvp",
    name: "Win 5 Arena Battles",
    description: "Defeat trainers in the PvP Arena",
    type: "weekly",
    target_amount: 5,
    current_amount: 3,
    completed: false,
    reward_coins: 2000,
    reward_xp: 250,
  },
];

export const CUSTOM_POKEMON_ARTS = [
  { id: "charizard_dark", name: "Shadow Charizard", price_gems: 15, image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/6.png", tag: "Animated" },
  { id: "mewtwo_armored", name: "Armored Mewtwo", price_gems: 25, image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/150.png", tag: "Legendary" },
  { id: "rayquaza_shiny", name: "Emerald Rayquaza", price_gems: 30, image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/384.png", tag: "Shiny" },
  { id: "gengar_gmax", name: "Phantom Gengar", price_gems: 18, image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/94.png", tag: "Special" },
  { id: "lucario_aura", name: "Aura Master Lucario", price_gems: 20, image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/448.png", tag: "Aura" },
  { id: "greninja_ash", name: "Ash-Greninja", price_gems: 22, image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/658.png", tag: "Bond" },
];
