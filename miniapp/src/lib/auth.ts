import { NextRequest, NextResponse } from "next/server";
import {
  getTelegramBotToken,
  TelegramUserData,
  verifyTelegramInitData,
} from "./telegram";

export type AuthResult =
  | { ok: true; userId: number; user?: TelegramUserData; isMock: boolean }
  | { ok: false; response: NextResponse };

/**
 * Authenticates an incoming API request using the `x-telegram-init-data` header.
 * Mock fallback via `x-mock-user-id` is allowed ONLY when NODE_ENV !== "production".
 */
export function requireUser(req: NextRequest): AuthResult {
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
      return {
        ok: true,
        userId: Number(verified.user.id),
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
