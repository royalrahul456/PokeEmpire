-- IMPORTANT: Before applying this file in production, test that the Python bot
-- still reads and writes using the checklist in docs/RLS_TEST.md!
-- Enable Row Level Security on all public tables.
-- Direct server connections (postgres / service_role via DATABASE_URL) bypass RLS,
-- while unauthenticated Supabase anon/PostgREST access is blocked by default.
-- If your bot connects with a non-superuser role that does not bypass RLS,
-- uncomment/adapt the permissive policies below for that role (e.g., `bot_role`).

ALTER TABLE IF EXISTS public.active_mines_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.active_spawn ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.auction_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.auctions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.banned_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.bug_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.chat_message_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.global_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.group_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.guild_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.guilds ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.miniapp_pvp_battles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.miniapp_pvp_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.mystery_event_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.pokedex_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.pokemon ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.pokemon_form_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.pvp_battles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.redeem_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.redeem_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.trainer_quests ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.transaction_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.user_pokemon ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;

-- Permissive policies for service_role (and any custom bot role if non-bypassrls):
DO $$
DECLARE
  tbl TEXT;
  bot_role TEXT := 'service_role';
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'users', 'user_pokemon', 'guild_members', 'guilds', 'pokemon',
    'transaction_history', 'banned_users', 'miniapp_pvp_battles', 'miniapp_pvp_daily'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = bot_role) THEN
      EXECUTE format(
        'DROP POLICY IF EXISTS bot_full_access ON public.%I; CREATE POLICY bot_full_access ON public.%I FOR ALL TO %I USING (true) WITH CHECK (true);',
        tbl, tbl, bot_role
      );
    END IF;
  END LOOP;
END $$;
