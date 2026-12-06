const INVISIBLE_CHARS_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u3164\u115F\u1160\uFFA0\u180E\u034F\u061C\u17B4\u17B5\u2800]/g;

/**
 * Strips zero-width, Hangul filler, and invisible formatting characters and trims whitespace.
 */
export function cleanName(name?: string | null): string {
  if (!name) return "";
  return name.replace(INVISIBLE_CHARS_RE, "").replace(/\s+/g, " ").trim();
}

/**
 * Resolves a safe display name: cleaned nickname -> @username -> "Trainer".
 */
export function displayName(
  nickname?: string | null,
  username?: string | null
): string {
  const cleanNick = cleanName(nickname);
  if (cleanNick) return cleanNick;
  const cleanUser = cleanName(username).replace(/^@+/, "");
  if (cleanUser) return `@${cleanUser}`;
  return "Trainer";
}

/**
 * Returns the first Unicode codepoint uppercased, safe for multi-byte / emoji characters.
 */
export function initial(name?: string | null): string {
  const cleaned = cleanName(name).replace(/^@+/, "");
  const chars = Array.from(cleaned);
  return chars.length > 0 ? chars[0].toUpperCase() : "T";
}

/**
 * Safely formats an ISO date string or Date-like value for display.
 */
export function formatDate(value?: string | Date | null): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Escapes HTML special characters for Telegram Bot API parse_mode="HTML".
 */
export function escapeHtml(value?: string | number | null): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
