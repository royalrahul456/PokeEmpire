# Hosting PokéEmpire Mini App

This guide explains how to host the PokéEmpire Telegram Mini App (`miniapp/`) on Vercel with PostgreSQL/Supabase and Telegram WebApp integration.

> **Important:** Vercel Hobby is strictly for **non-commercial** personal projects. For commercial use, upgrade to Vercel Pro or self-host on a VPS/Docker.

---

## 1. Required Environment Variables

Set these in your deployment provider (Vercel Project Settings → Environment Variables) and in `.env.local` for local development:

- `DATABASE_URL` — PostgreSQL / Supabase connection URL (recommended: Supabase Pooler in `ap-southeast-2`)
- `TELEGRAM_BOT_TOKEN` — Your Telegram Bot Token from `@BotFather` (required for `initData` HMAC-SHA256 verification and battle/shop notifications)
- `WEBAPP_URL` — The deployed HTTPS URL of your Mini App (e.g. `https://pokeempire-miniapp.vercel.app`), also configured on the Python bot

---

## 2. Deploy to Vercel (`syd1` Region)

`vercel.json` is pre-configured with `"regions": ["syd1"]` to colocate serverless functions with the `ap-southeast-2` PostgreSQL database.

1. Go to [vercel.com](https://vercel.com) and import your repository.
2. Set **Framework Preset** to `Next.js` and **Root Directory** to `miniapp`.
3. Add `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, and `WEBAPP_URL` in **Environment Variables**.
4. Click **Deploy**.
5. Apply `db/rls.sql` on your PostgreSQL database to enable Row Level Security on all public tables.

---

## 3. Configure Telegram Menu Button (`@BotFather`)

1. Open [@BotFather](https://t.me/BotFather) on Telegram and send `/mybots`.
2. Select your bot and tap **Bot Settings** → **Menu Button** → **Configure menu button**.
3. Send your deployed HTTPS `WEBAPP_URL` (e.g. `https://pokeempire-miniapp.vercel.app`).
4. Set the button title (e.g. `⚡ PokéEmpire App`).
5. Update `WEBAPP_URL` in your Python bot's `.env` and restart the bot.
