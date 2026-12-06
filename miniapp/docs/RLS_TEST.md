# RLS Verification Checklist (`db/rls.sql`)

Before applying `db/rls.sql` in production, verify that the Python bot's database role can still read and write all shared tables.

1. **Check the bot's PostgreSQL role and `rolbypassrls` status:**
   ```sql
   SELECT current_user, rolsuper, rolbypassrls
   FROM pg_roles
   WHERE rolname = current_user;
   ```
   - If `rolsuper = true` or `rolbypassrls = true` (typical for `postgres` or `service_role`), the bot bypasses RLS automatically.
   - If `rolbypassrls = false`, ensure `db/rls.sql` includes permissive `FOR ALL TO <bot_role> USING (true) WITH CHECK (true)` policies for that role before enabling RLS.

2. **Test `SELECT` and `UPDATE` as the bot's role in a rolled-back transaction:**
   ```sql
   BEGIN;
   -- 1. users
   SELECT id, coins, poke_gems FROM users LIMIT 1;
   UPDATE users SET coins = coins WHERE id = (SELECT id FROM users LIMIT 1);

   -- 2. user_pokemon
   SELECT id, user_id, pokemon_id FROM user_pokemon LIMIT 1;
   UPDATE user_pokemon SET xp = xp WHERE id = (SELECT id FROM user_pokemon LIMIT 1);

   -- 3. guild_members
   SELECT id, guild_id, user_id FROM guild_members LIMIT 1;
   UPDATE guild_members SET role = role WHERE id = (SELECT id FROM guild_members LIMIT 1);
   ROLLBACK;
   ```

3. **Verify PostgREST / `anon` role is blocked:**
   ```sql
   SET LOCAL ROLE anon;
   SELECT count(*) FROM users; -- Should return 0 rows or permission denied
   RESET ROLE;
   ```
