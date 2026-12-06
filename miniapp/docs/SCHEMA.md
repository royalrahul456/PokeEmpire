# PokéEmpire PostgreSQL Database Schema

> **Timezone Convention:** All `timestamp without time zone` columns shared with the Python bot (`users.last_daily_at`, `users.last_spin_at`, `users.vip_expiry`, `transaction_history.created_at`, `guilds.created_at`, `guild_members.joined_at`) store **naive UTC timestamps** (`datetime.utcnow()` in Python). The Mini App writes and compares these columns using `(NOW() AT TIME ZONE 'UTC')` so bot and Mini App cooldowns/expiries are always in the exact same timezone.

Introspected directly from `information_schema.columns` and `pg_indexes` on the live PostgreSQL (`public` schema), cross-referenced with the Python bot (`database/models.py`, `handlers/*.py`, `utils/*.py`).

## Shared Tables (Bot + Mini App)

All balance and progression mutations in the Mini App use atomic SQL `UPDATE ... SET col = col + $x ... RETURNING` inside transactions so concurrent bot and Mini App operations never overwrite each other.

### `users`
- **Primary Key:** `id` (`bigint`, Telegram user ID)
- **Columns:**
  - `username` (`character varying`, nullable)
  - `nickname` (`character varying`, nullable)
  - `coins` (`integer NOT NULL`)
  - `poke_gems` (`integer DEFAULT 0`)
  - `trainer_level` (`integer NOT NULL`)
  - `trainer_xp` (`integer NOT NULL`) — Bot formula for next level XP: `max(100, trainer_level * 200)` (`utils/trainer_level.py`)
  - `current_streak` (`integer NOT NULL`)
  - `best_streak` (`integer NOT NULL`)
  - `last_daily_at` (`timestamp without time zone`, nullable) — 24h daily reward cooldown
  - `last_spin_at` (`timestamp without time zone`, nullable) — 24h spin/claim cooldown
  - `has_shiny_charm` (`boolean NOT NULL`)
  - `is_vip` (`boolean DEFAULT false`)
  - `vip_tier` (`character varying`, nullable)
  - `vip_expiry` (`timestamp without time zone`, nullable)
  - `last_vip_daily` (`timestamp without time zone`, nullable)
  - `vip_daily_streak` (`integer DEFAULT 0`)
  - `last_vip_claim` (`timestamp without time zone`, nullable)
  - `trophies` (`integer DEFAULT 1000`)
  - `battle_wins` (`integer DEFAULT 0`)
  - `battle_losses` (`integer DEFAULT 0`)
  - `catches_today` (`integer NOT NULL`), `last_catch_date` (`character varying`), `last_secured_date` (`character varying`)
  - `pokedex_name` (`character varying`), `profile_name` (`character varying`)
  - `last_mines_date`, `daily_mines_count`, `last_darts_date`, `daily_darts_count`, `last_dice_date`, `daily_dice_count`, `last_goal_date`, `daily_goal_count`
  - `created_at` (`timestamp without time zone NOT NULL`)
- **Note:** `users` does **not** have an `avatar_url` column in PostgreSQL.

### `pokemon`
- **Primary Key:** `id` (`integer`)
- **Unique:** `name` (`character varying NOT NULL`)
- **Columns:** `id`, `name`, `rarity` (`character varying NOT NULL`), `generation` (`integer NOT NULL`), `image_url` (`character varying NOT NULL`), `video_url`, `dmax_url`, `gmax_url`, `zmove_url`, `terastal_url`

### `pokemon_form_media`
- **Primary Key:** `(pokemon_id, form_index)`
- **Columns:** `pokemon_id` (`integer`), `form_index` (`integer`), `media_value` (`character varying NOT NULL`)

### `user_pokemon`
- **Primary Key:** `id` (`bigint`)
- **Indexes:** `user_id`, `pokemon_id`, `(user_id, pokemon_id)`, `(user_id, is_shiny)`, `(user_id, form_index)`
- **Columns:**
  - `user_id` (`bigint NOT NULL`)
  - `pokemon_id` (`integer NOT NULL`)
  - `nickname` (`character varying`, nullable)
  - `is_shiny` (`boolean NOT NULL DEFAULT false`)
  - `is_amv` (`boolean NOT NULL DEFAULT false`)
  - `form_index` (`integer NOT NULL DEFAULT 0`)
  - `serial_number` (`character varying`, nullable)
  - `level` (`integer NOT NULL`)
  - `xp` (`integer NOT NULL`)
  - `iv_hp`, `iv_atk`, `iv_def`, `iv_spd` (`integer NOT NULL`)
  - `caught_at` (`timestamp without time zone NOT NULL`)

### `guilds`
- **Primary Key:** `id` (`bigint`)
- **Unique:** `name` (`guilds_name_key`), `tag` (`guilds_tag_key`)
- **Columns:** `id`, `name` (`varchar NOT NULL`), `tag` (`varchar NOT NULL`), `owner_id` (`bigint NOT NULL`), `treasury` (`integer NOT NULL`), `level` (`integer NOT NULL`), `created_at` (`timestamp without time zone NOT NULL`), `flag` (`varchar DEFAULT '🛡️'`), `flag_locked` (`boolean DEFAULT false`)

### `guild_members`
- **Primary Key:** `id` (`bigint`)
- **Unique:** `user_id` (`guild_members_user_id_key`) — enforces 1 guild per user
- **Columns:** `id`, `guild_id` (`bigint NOT NULL`), `user_id` (`bigint NOT NULL`), `role` (`varchar NOT NULL`), `joined_at` (`timestamp without time zone NOT NULL`)

### `trainer_quests`
- **Primary Key:** `id` (`integer`)
- **Index:** `user_id`
- **Columns:** `id`, `user_id` (`bigint NOT NULL`), `quest_key` (`varchar NOT NULL`), `progress` (`integer NOT NULL`), `target` (`integer NOT NULL`), `is_claimed` (`boolean NOT NULL`), `period` (`varchar NOT NULL`), `created_at` (`timestamp without time zone NOT NULL`)
- **Bot Quest Keys (`handlers/quests.py`):** `daily_catch`, `daily_chat`, `daily_game`, `weekly_catch`, `weekly_auction`

### `transaction_history`
- **Primary Key:** `id` (`integer`)
- **Columns:** `id`, `user_id` (`bigint NOT NULL`), `amount` (`bigint NOT NULL`), `category` (`varchar NOT NULL`), `description` (`varchar NOT NULL`), `created_at` (`timestamp without time zone NOT NULL`)

## Mini App-Only Tables

### `miniapp_pvp_battles`
- **Primary Key:** `battle_id` (`text NOT NULL`)
- **Indexes:** `(user_id, status)`, unique partial index `uq_miniapp_active_battle` on `(user_id)` where `status IN ('IN_PROGRESS', 'AWAITING_SWITCH')`
- **Columns:** `battle_id`, `user_id` (`bigint NOT NULL`), `state` (`jsonb NOT NULL`), `status` (`text NOT NULL`), `settled` (`boolean NOT NULL DEFAULT false`), `turn` (`integer NOT NULL DEFAULT 1`), `created_at` (`timestamptz DEFAULT now()`), `updated_at` (`timestamptz DEFAULT now()`)

### `miniapp_pvp_daily`
- **Primary Key:** `(user_id, day)` (`bigint`, `date` in UTC)
- **Columns:** `user_id`, `day`, `rewarded_wins` (`integer NOT NULL DEFAULT 0`), `coins_won` (`bigint NOT NULL DEFAULT 0`)

## Other Bot Tables
`active_mines_games`, `active_spawn`, `auctions`, `auction_bids`, `banned_users`, `bug_reports`, `chat_message_stats`, `global_settings`, `group_settings`, `mystery_event_state`, `pokedex_items`, `pvp_battles`, `redeem_claims`, `redeem_codes`.
