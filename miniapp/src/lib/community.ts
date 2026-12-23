import { queryDb } from "./db";

// Existing deployments can also provision these tables before starting the app.
let ready: Promise<void> | undefined;
export async function ensureCommunity() {
  ready ??= queryDb(`
    CREATE TABLE IF NOT EXISTS miniapp_style (
      user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      prefs jsonb NOT NULL
    );
    CREATE TABLE IF NOT EXISTS miniapp_guild_visits (
      guild_id bigint NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
      user_id bigint NOT NULL,
      day date NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
      PRIMARY KEY(user_id,day)
    );
    CREATE INDEX IF NOT EXISTS miniapp_guild_visits_by_guild ON miniapp_guild_visits(guild_id);
    CREATE TABLE IF NOT EXISTS miniapp_friends (
      sender bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      accepted boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK(sender <> recipient)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS miniapp_friend_pair ON miniapp_friends
      (LEAST(sender,recipient), GREATEST(sender,recipient));
    CREATE TABLE IF NOT EXISTS miniapp_guild_events (
      id bigserial PRIMARY KEY,
      guild_id bigint NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
      kind text NOT NULL,
      actor_id bigint REFERENCES users(id) ON DELETE SET NULL,
      message text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS miniapp_guild_recent ON miniapp_guild_events(guild_id,id DESC);
  `).then(()=>undefined).catch(error=>{ready=undefined;throw error;});
  return ready;
}
