import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { BattleTurnAction, calculateTurn } from "@/lib/battleEngine";
import { runLockedBattleAction } from "@/lib/battleStore";
import { escapeHtml } from "@/lib/text";
import { sendTelegramMessage } from "@/lib/notify";

export const dynamic = "force-dynamic";

interface ActionBody {
  battle_id?: string;
  action_type?: "attack" | "switch" | "forfeit";
  move_index?: number;
  switch_idx?: number;
  turn?: number;
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as ActionBody;
    const { battle_id, action_type, move_index, switch_idx, turn } = body;

    if (!battle_id || !action_type) {
      return NextResponse.json(
        { error: "battle_id and action_type are required" },
        { status: 400 }
      );
    }

    let action: BattleTurnAction;
    if (action_type === "attack") {
      action = { type: "attack", moveIndex: Number(move_index ?? 0) };
    } else if (action_type === "switch") {
      action = { type: "switch", switchIndex: Number(switch_idx ?? -1) };
    } else if (action_type === "forfeit") {
      action = { type: "forfeit" };
    } else {
      return NextResponse.json({ error: "Invalid action_type" }, { status: 400 });
    }

    const result = await runLockedBattleAction(
      battle_id,
      auth.userId,
      turn !== undefined ? Number(turn) : undefined,
      (current) => calculateTurn(current, action)
    );

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, battle: result.battle },
        { status: result.status }
      );
    }

    if (result.battle.status === "VICTORY" || result.battle.status === "DEFEAT") {
      const won = result.battle.status === "VICTORY";
      const rewards = result.battle.rewards;
      const safeOpponent = escapeHtml(result.battle.opponent_name);
      const summary = won
        ? `🏆 <b>PvP Victory!</b> vs ${safeOpponent}\n+${rewards?.coins ?? 0} Coins · +${rewards?.xp ?? 0} XP`
        : `💀 <b>PvP Defeat</b> vs ${safeOpponent}\nBetter luck next duel!`;
      void sendTelegramMessage(auth.userId, summary);
    }

    return NextResponse.json({
      battle: result.battle,
      player: result.player,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Battle action failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
