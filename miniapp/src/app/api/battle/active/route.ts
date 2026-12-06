import { NextRequest, NextResponse } from "next/server";
import { authenticateBattleRequest } from "@/lib/telegram";
import { getActiveBattleForUser, readPlayerSnapshot } from "@/lib/battleStore";

export async function GET(req: NextRequest) {
  const auth = authenticateBattleRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const [battle, player] = await Promise.all([
      getActiveBattleForUser(auth.userId),
      readPlayerSnapshot(auth.userId).catch(() => null),
    ]);
    return NextResponse.json({ battle, player });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load active battle";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
