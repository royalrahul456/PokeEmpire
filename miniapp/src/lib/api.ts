import { getTelegramWebApp } from "./telegram";

export type AuthBlockReason = "banned" | "expired";

/**
 * Returns authentication headers for all Mini App API requests.
 */
export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const tg = getTelegramWebApp();
  if (tg?.initData) {
    headers["x-telegram-init-data"] = tg.initData;
  } else if (
    process.env.NODE_ENV !== "production" &&
    tg?.initDataUnsafe?.user?.id
  ) {
    headers["x-mock-user-id"] = String(tg.initDataUnsafe.user.id);
  }
  return headers;
}

function emitAuthBlock(reason: AuthBlockReason): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<AuthBlockReason>("pokeempire:auth-state", { detail: reason })
    );
  }
}

/**
 * Shared fetch wrapper that attaches Telegram authentication headers and detects
 * banned (403) or expired session (401) responses globally.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const merged = new Headers(init.headers);
  const authHeaders = getAuthHeaders();
  for (const [k, v] of Object.entries(authHeaders)) {
    if (!merged.has(k)) {
      merged.set(k, v);
    }
  }
  const res = await fetch(input, {
    ...init,
    headers: merged,
  });

  if (res.status === 403 || res.status === 401) {
    try {
      const cloned = res.clone();
      const data = (await cloned.json()) as { error?: string };
      const errMsg = (data?.error || "").toLowerCase();
      if (res.status === 403 && errMsg === "banned") {
        emitAuthBlock("banned");
      } else if (res.status === 401 && errMsg.includes("expired")) {
        emitAuthBlock("expired");
      }
    } catch {
      // ignore non-JSON error responses
    }
  }

  return res;
}
