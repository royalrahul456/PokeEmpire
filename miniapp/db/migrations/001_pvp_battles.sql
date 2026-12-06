-- Persistent Mini App PvP battle state (separate from the Python bot's `pvp_battles` table)
CREATE TABLE IF NOT EXISTS miniapp_pvp_battles (
  battle_id TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  state JSONB NOT NULL,
  status TEXT NOT NULL,
  settled BOOLEAN NOT NULL DEFAULT FALSE,
  turn INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_miniapp_pvp_battles_user_status
  ON miniapp_pvp_battles (user_id, status);
