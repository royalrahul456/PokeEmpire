import { getTelegramWebApp } from "./telegram";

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

/**
 * Shared fetch wrapper that automatically attaches Telegram authentication headers.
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
  return fetch(input, {
    ...init,
    headers: merged,
  });
}
