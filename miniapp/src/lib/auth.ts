import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, queryDb } from "./db";
import {
  getTelegramBotToken,
  TelegramUserData,
  verifyTelegramInitData,
} from "./telegram";

export type AuthResult =
  | { ok: true; userId: number; user?: TelegramUserData; isMock: boolean }
  | { ok: false; response: NextResponse };

const BAN_CACHE_TTL_MS = 60 * 1000;
const banCache = new Map<number, { banned: boolean; expiresAt: number }>();

export function clearBanCache(): void {
  banCache.clear();
}

export async function isUserBanned(userId: number): Promise<boolean> {
  const now = Date.now();
  const cached = banCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached.banned;
  }

  if (!isDatabaseConfigured()) {
    return false;
  }

  try {
    const rows = await queryDb<{ user_id: number | string }>(
      `SELECT user_id FROM banned_users WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    const banned = rows.length > 0;
    banCache.set(userId, { banned, expiresAt: now + BAN_CACHE_TTL_MS });
    return banned;
  } catch {
    // Do not lock out users on transient DB read errors during ban check
    return false;
  }
}

/**
 * Authenticates an incoming API request using the `x-telegram-init-data` header
 * and enforces the `banned_users` check (cached 60s).
 * Mock fallback via `x-mock-user-id` is allowed ONLY when NODE_ENV !== "production".
 */
export async function requireUser(req: NextRequest): Promise<AuthResult> {
  const initData = req.headers.get("x-telegram-init-data");

  if (initData) {
    let botToken: string;
    try {
      botToken = getTelegramBotToken();
    } catch {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Server authentication is not configured" },
          { status: 500 }
        ),
      };
    }

    const verified = verifyTelegramInitData(initData, botToken);
    if (verified.isValid && verified.user?.id) {
      const userId = Number(verified.user.id);
      if (await isUserBanned(userId)) {
        return {
          ok: false,
          response: NextResponse.json({ error: "banned" }, { status: 403 }),
        };
      }
      return {
        ok: true,
        userId,
        user: verified.user,
        isMock: false,
      };
    }

    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid or expired Telegram initData" },
        { status: 401 }
      ),
    };
  }

  if (process.env.NODE_ENV !== "production") {
    const mockHeader = req.headers.get("x-mock-user-id");
    const parsed = mockHeader ? Number(mockHeader) : NaN;
    if (Number.isInteger(parsed) && parsed > 0) {
      if (await isUserBanned(parsed)) {
        return {
          ok: false,
          response: NextResponse.json({ error: "banned" }, { status: 403 }),
        };
      }
      return { ok: true, userId: parsed, isMock: true };
    }
  }

  return {
    ok: false,
    response: NextResponse.json(
      { error: "Unauthorized: Telegram initData required" },
      { status: 401 }
    ),
  };
}
