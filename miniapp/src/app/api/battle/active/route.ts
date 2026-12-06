import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getActiveBattleForUser, readPlayerSnapshot } from "@/lib/battleStore";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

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
