-- Enforce at most one active (unfinished) battle per user
CREATE UNIQUE INDEX IF NOT EXISTS uq_miniapp_active_battle
  ON miniapp_pvp_battles (user_id)
  WHERE status IN ('IN_PROGRESS', 'AWAITING_SWITCH');
