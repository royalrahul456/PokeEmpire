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

export function getTelegramBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
  if (!token) {
    throw new Error(
      "Missing TELEGRAM_BOT_TOKEN environment variable. Set TELEGRAM_BOT_TOKEN in .env.local or your deployment environment."
    );
  }
  return token;
}

/**
 * Validates Telegram WebApp initData on the server side using HMAC-SHA256.
 * Adheres strictly to Telegram's official cryptographic authentication specification.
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
    if (!hash) {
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

    const calculatedHash = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    if (calculatedHash.toLowerCase() === hash.toLowerCase()) {
      const userRaw = params.get("user");
      let user: TelegramUserData | undefined;
      if (userRaw) {
        user = JSON.parse(userRaw) as TelegramUserData;
      }
      return { isValid: true, user };
    }

    return { isValid: false };
  } catch (err) {
    console.error("Error verifying Telegram initData:", err);
    return { isValid: false };
  }
}

export type BattleAuthResult =
  | { ok: true; userId: number; user?: TelegramUserData }
  | { ok: false; status: number; error: string };

/**
 * Authenticates a battle API request using the `x-telegram-init-data` header.
 * Allows mock fallback ONLY when NODE_ENV !== "production".
 */
export function authenticateBattleRequest(req: Request): BattleAuthResult {
  const initData = req.headers.get("x-telegram-init-data") || "";
  if (initData) {
    let token: string;
    try {
      token = getTelegramBotToken();
    } catch (err) {
      return {
        ok: false,
        status: 500,
        error: err instanceof Error ? err.message : "Bot token not configured",
      };
    }

    const res = verifyTelegramInitData(initData, token);
    if (res.isValid && res.user?.id) {
      return { ok: true, userId: Number(res.user.id), user: res.user };
    }
    return { ok: false, status: 401, error: "Invalid Telegram initData" };
  }

  if (process.env.NODE_ENV !== "production") {
    const mockHeader = req.headers.get("x-mock-user-id");
    const parsed = mockHeader ? Number(mockHeader) : 6593485710;
    const userId = Number.isFinite(parsed) && parsed > 0 ? parsed : 6593485710;
    return { ok: true, userId };
  }

  return {
    ok: false,
    status: 401,
    error: "Unauthorized: x-telegram-init-data header required",
  };
}

/**
 * Client-side helper for Telegram WebApp SDK.
 */
export function getTelegramWebApp(): TelegramWebAppInstance | null {
  if (typeof window !== "undefined") {
    const win = window as unknown as {
      Telegram?: { WebApp?: TelegramWebAppInstance };
    };
    if (win.Telegram?.WebApp) {
      return win.Telegram.WebApp;
    }
  }
  return null;
}

export function getTelegramInitDataHeader(): Record<string, string> {
  const tg = getTelegramWebApp();
  const headers: Record<string, string> = {};
  if (tg?.initData) {
    headers["x-telegram-init-data"] = tg.initData;
  }
  return headers;
}

export function triggerTelegramHaptic(
  type: "light" | "medium" | "heavy" | "rigid" | "soft" | "error" | "success" | "warning"
): void {
  const tg = getTelegramWebApp();
  if (tg?.HapticFeedback) {
    try {
      if (type === "error" || type === "success" || type === "warning") {
        tg.HapticFeedback.notificationOccurred(type);
      } else {
        tg.HapticFeedback.impactOccurred(type);
      }
    } catch {
      // Haptics not supported on device
    }
  }
}
