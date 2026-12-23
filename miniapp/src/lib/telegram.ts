import crypto from "crypto";

export interface TelegramUserData {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

export interface TelegramWebAppInstance {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramUserData;
  };
  colorScheme?: "light" | "dark";
  isVersionAtLeast?: (version:string)=>boolean;
  isFullscreen?: boolean;
  requestFullscreen?: ()=>void;
  exitFullscreen?: ()=>void;
  expand: () => void;
  ready: () => void;
  setHeaderColor: (color: string) => void;
  setBackgroundColor: (color: string) => void;
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
  openTelegramLink?: (url: string) => void;
  onEvent?: (event: string, cb: () => void) => void;
  offEvent?: (event: string, cb: () => void) => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  HapticFeedback?: {
    notificationOccurred: (type: "error" | "success" | "warning") => void;
    impactOccurred: (type: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  };
}

const INIT_DATA_MAX_AGE_SECONDS = 24 * 60 * 60; // 24 hours

export function getTelegramBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error(
      "Missing TELEGRAM_BOT_TOKEN environment variable. Set TELEGRAM_BOT_TOKEN in .env.local or your deployment environment."
    );
  }
  return token;
}

/**
 * Validates Telegram WebApp initData on the server side using HMAC-SHA256,
 * constant-time hash comparison, and a 24-hour auth_date freshness check.
 */
export function verifyTelegramInitData(
  initData: string,
  botToken: string
): { isValid: boolean; user?: TelegramUserData } {
  if (!initData || !botToken) {
    return { isValid: false };
  }

  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash || !/^[0-9a-fA-F]{64}$/.test(hash)) {
      return { isValid: false };
    }

    const authDateRaw = params.get("auth_date");
    const authDate = authDateRaw ? Number(authDateRaw) : NaN;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !Number.isFinite(authDate) ||
      authDate <= 0 ||
      nowSec - authDate > INIT_DATA_MAX_AGE_SECONDS ||
      authDate > nowSec + 300
    ) {
      return { isValid: false };
    }

    params.delete("hash");

    const entries: string[] = [];
    params.forEach((val, key) => {
      entries.push(`${key}=${val}`);
    });
    entries.sort();
    const dataCheckString = entries.join("\n");

    const secretKey = crypto
      .createHmac("sha256", "WebAppData")
      .update(botToken)
      .digest();

    const calculatedHex = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    const expectedBuf = Buffer.from(calculatedHex, "hex");
    const receivedBuf = Buffer.from(hash.toLowerCase(), "hex");
    if (
      expectedBuf.length !== receivedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      return { isValid: false };
    }

    const userRaw = params.get("user");
    let user: TelegramUserData | undefined;
    if (userRaw) {
      user = JSON.parse(userRaw) as TelegramUserData;
    }
    return { isValid: true, user };
  } catch (err) {
    console.error("Error verifying Telegram initData:", err);
    return { isValid: false };
  }
}

export type BattleAuthResult =
  | { ok: true; userId: number; isMock: boolean }
  | { ok: false; status: number; error: string };

/**
 * Legacy alias kept for battle tests/callers — enforces initData in production,
 * and allows x-mock-user-id only when NODE_ENV !== "production".
 */
export function authenticateBattleRequest(req: Request): BattleAuthResult {
  const initData = req.headers.get("x-telegram-init-data");
  if (initData) {
    try {
      const botToken = getTelegramBotToken();
      const verified = verifyTelegramInitData(initData, botToken);
      if (verified.isValid && verified.user?.id) {
        return { ok: true, userId: Number(verified.user.id), isMock: false };
      }
      return { ok: false, status: 401, error: "Invalid Telegram initData" };
    } catch {
      return { ok: false, status: 500, error: "Server auth configuration missing" };
    }
  }

  if (process.env.NODE_ENV !== "production") {
    const mockHeader = req.headers.get("x-mock-user-id");
    const parsed = mockHeader ? Number(mockHeader) : NaN;
    if (Number.isInteger(parsed) && parsed > 0) {
      return { ok: true, userId: parsed, isMock: true };
    }
  }

  return { ok: false, status: 401, error: "Telegram initData required" };
}

export function getTelegramWebApp(): TelegramWebAppInstance | null {
  if (typeof window !== "undefined") {
    const w = window as unknown as {
      Telegram?: { WebApp?: TelegramWebAppInstance };
    };
    if (w.Telegram?.WebApp) {
      return w.Telegram.WebApp;
    }
  }
  return null;
}

export function triggerTelegramHaptic(
  type: "success" | "error" | "warning" | "light" | "medium" | "heavy"
) {
  const tg = getTelegramWebApp();
  try { if(localStorage.getItem("pe_haptics")==="off") return; } catch { /* storage restricted */ }
  if (tg?.HapticFeedback && (!tg.isVersionAtLeast || tg.isVersionAtLeast("6.1"))) {
    if (type === "success" || type === "error" || type === "warning") {
      tg.HapticFeedback.notificationOccurred(type);
    } else {
      tg.HapticFeedback.impactOccurred(type);
    }
  }
}
