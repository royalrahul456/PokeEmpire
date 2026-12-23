import { queryDb } from "./db";
import type { TelegramUserData } from "./telegram";

// Cache only the photo link supplied by a verified Mini App session.
// Guild and ranking pages only look up IDs they already have permission to show.
let ready: Promise<void> | undefined;

async function ensureCache() {
  ready ??= queryDb(`CREATE TABLE IF NOT EXISTS miniapp_trainer_photos (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    photo_url TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
  )`).then(() => undefined).catch(error => {
    ready = undefined;
    throw error;
  });
  await ready;
}

export function telegramPhoto(value?: string) {
  if (!value || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* An unavailable photo should leave the initial visible. */ }
  return undefined;
}

export async function syncTrainerPhoto(user: TelegramUserData) {
  const photo = telegramPhoto(user.photo_url);
  try {
    await ensureCache();
    if (photo) {
      await queryDb(
        `INSERT INTO miniapp_trainer_photos (user_id, photo_url, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '24 hours')
         ON CONFLICT (user_id) DO UPDATE
         SET photo_url = EXCLUDED.photo_url, expires_at = EXCLUDED.expires_at`,
        [user.id, photo]
      );
    } else {
      await queryDb("DELETE FROM miniapp_trainer_photos WHERE user_id = $1", [user.id]);
    }
    if (Math.random() < 0.01) {
      await queryDb("DELETE FROM miniapp_trainer_photos WHERE expires_at <= NOW()");
    }
  } catch {
    console.warn("Trainer photo cache unavailable");
  }
}

export async function trainerPhotos(ids: number[]) {
  const photos = new Map<number, string>();
  if (!ids.length) return photos;
  try {
    const rows = await queryDb<{ user_id: string | number; photo_url: string }>(
      `SELECT user_id, photo_url FROM miniapp_trainer_photos
       WHERE user_id = ANY($1::bigint[]) AND expires_at > NOW()`,
      [ids]
    );
    for (const row of rows) {
      const photo = telegramPhoto(row.photo_url);
      if (photo) photos.set(Number(row.user_id), photo);
    }
  } catch {
    // The optional cache may not exist yet on a fresh deployment.
  }
  return photos;
}
