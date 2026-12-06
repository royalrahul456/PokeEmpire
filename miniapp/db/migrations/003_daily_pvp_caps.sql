-- Track rewarded PvP wins per user per UTC day
CREATE TABLE IF NOT EXISTS miniapp_pvp_daily (
  user_id BIGINT NOT NULL,
  day DATE NOT NULL,
  rewarded_wins INT NOT NULL DEFAULT 0,
  coins_won BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
