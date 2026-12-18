import random
import traceback
from aiogram import Router, F
from aiogram.filters import Command
from aiogram.types import Message, CallbackQuery, InlineKeyboardMarkup
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, func
import config
from database.models import User, Pokemon, UserPokemon, ActiveSpawn
from utils.formatters import get_progress_bar, get_rarity_emoji, escape_md
from aiogram.utils.keyboard import InlineKeyboardBuilder

router = Router()

@router.message(Command("catch", ignore_mention=True))
async def cmd_catch(message: Message, db: AsyncSession):
    chat_id = message.chat.id
    user = message.from_user
    if not user:
        await message.answer("⚠️ Anonymous channel posts cannot catch Pokémon. Please catch as a personal user account.")
        return

    user_id = user.id
    username = user.username
    nickname = user.first_name

    # Check command parameter
    parts = (message.text or "").split(maxsplit=1)
    if len(parts) < 2:
        await message.answer("⚠️ Format: <code>/catch &lt;pokemon_name&gt;</code>", parse_mode="HTML")
        return

    guess = parts[1].strip().lower()

    # 1. Fetch active spawn
    spawn_stmt = select(ActiveSpawn).where(ActiveSpawn.chat_id == chat_id)
    spawn_res = await db.execute(spawn_stmt)
    spawn = spawn_res.scalar_one_or_none()

    if not spawn:
        if message.chat.type == "private":
            await message.answer("⚠️ Wild Pokémon only spawn in group chats during active conversations.", parse_mode="Markdown")
        else:
            await message.answer("⚠️ There are no active wild Pokémon here! Keep chatting to spawn one.")
        return

    # 2. Fetch Pokémon details from instant in-memory cache
    from utils.pokemon_cache import get_cached_pokemon_by_id
    pokemon = get_cached_pokemon_by_id(spawn.pokemon_id)
    if not pokemon:
        poke_stmt = select(Pokemon).where(Pokemon.id == spawn.pokemon_id)
        poke_res = await db.execute(poke_stmt)
        pokemon = poke_res.scalar_one()
    pokemon_name = pokemon.name  # Save as plain string before any try/rollback
    pokemon_id = pokemon.id
    pokemon_rarity = pokemon.rarity

    # 3. Check guess correctness with flexible normalization
    actual_name = pokemon.name.lower()
    # Accept base name for form variants by stripping known suffixes from the END only
    # e.g. "basculegion-male" → "basculegion", "mr-mime-galarian" → "mr-mime"
    FORM_SUFFIXES = {"male", "female", "galarian", "alolan", "hisuian", "paldean",
                     "galar", "alola", "hisui", "paldea", "mega", "gmax", "primal",
                     "origin", "sky", "land", "incarnate", "therian", "black", "white",
                     "attack", "defense", "speed", "sunshine", "rainy", "snowy",
                     "heat", "wash", "frost", "fan", "mow", "altered", "overcast",
                     "sandy", "trash", "plant", "east", "west", "north", "south"}
    base_name = actual_name
    if "-" in actual_name:
        parts = actual_name.rsplit("-", 1)
        if parts[-1] in FORM_SUFFIXES:
            base_name = parts[0]

    def _norm(s: str) -> str:
        return s.lower().replace("-", "").replace(".", "").replace("'", "").replace(":", "").replace(" ", "").strip()

    is_correct = (
        guess == actual_name or 
        guess == base_name or 
        _norm(guess) == _norm(actual_name) or 
        _norm(guess) == _norm(base_name)
    )

    if not is_correct:
        await message.answer("❌ That name is incorrect! Take another look and try again.")
        return

    # 4. Check user registration & union membership for new players
    user_stmt = select(User).where(User.id == user_id)
    user_res = await db.execute(user_stmt)
    user = user_res.scalar_one_or_none()

    if not user:
        # Check union group membership
        target_chat = getattr(config, "MAIN_GROUP_ID", None) or getattr(config, "SUPPORT_GROUP", "@PokeEmpire")
        group_url = getattr(config, "SUPPORT_GROUP_URL", "https://t.me/PokeEmpire")
        
        # If inside the official group, they are already a member!
        if chat_id == target_chat or config.is_official_group(chat_id, getattr(message.chat, "username", None)):
            is_member = True
        else:
            try:
                member = await message.bot.get_chat_member(chat_id=target_chat, user_id=user_id)
                is_member = member.status in ["creator", "administrator", "member", "restricted"]
            except Exception:
                # If Telegram API cannot verify member due to privacy/permissions, allow seamless registration
                is_member = True

        if not is_member:
            from keyboards.inline import create_styled_button
            kb = InlineKeyboardMarkup(inline_keyboard=[
                [create_styled_button(text="🌲 Join Official PokéEmpire Group", key="support", url=group_url)]
            ])
            await message.answer(
                "❌ <b>Catch Denied! First-Time Player Registration Required</b> 🌲\n\n"
                "To start your PokéEmpire journey and catch your very first Pokémon, "
                "you must first join our official Group Chat!\n\n"
                "👉 Join below, then try catching again!",
                reply_markup=kb,
                parse_mode="HTML"
            )
            return

    try:
        # Atomically delete active spawn (prevents double-catch without redundant select)
        del_res = await db.execute(delete(ActiveSpawn).where(ActiveSpawn.chat_id == chat_id))
        if getattr(del_res, "rowcount", 1) == 0:
            await message.answer("⚠️ Too slow! Someone else caught this Pokémon already.")
            return

        # Check and register user in DB if they don't exist yet
        if not user:
            user = User(
                id=user_id,
                username=username,
                nickname=nickname
            )
            db.add(user)
            await db.flush()

        user_nickname = user.nickname or nickname

        # Create capture entry with random IVs
        iv_hp = random.randint(0, 31)
        iv_atk = random.randint(0, 31)
        iv_def = random.randint(0, 31)
        iv_spd = random.randint(0, 31)
        iv_total = iv_hp + iv_atk + iv_def + iv_spd
        iv_pct = int((iv_total / 124) * 100)

        # Award coins on catch
        coins_won = random.randint(80, 130)
        user.coins += coins_won
        user_coins = user.coins

        # Shiny Charm roll (1 in 100 chance to upgrade)
        is_shiny = spawn.is_shiny
        shiny_upgraded = False
        if not is_shiny and user.has_shiny_charm:
            if random.randint(1, 100) == 1:
                is_shiny = True
                shiny_upgraded = True

        capture = UserPokemon(
            user_id=user_id,
            pokemon_id=pokemon.id,
            is_shiny=is_shiny,
            level=1,
            xp=0,
            iv_hp=iv_hp,
            iv_atk=iv_atk,
            iv_def=iv_def,
            iv_spd=iv_spd
        )
        db.add(capture)

        # Count total captures to check achievement milestone
        catches_stmt = select(func.count(UserPokemon.id)).where(UserPokemon.user_id == user_id)
        catches_res = await db.execute(catches_stmt)
        total_catches = (catches_res.scalar() or 0) + 1
        
        ACHIEVEMENT_MILESTONES = {
            100: "🥉 First Blood",
            200: "🥈 Getting Started",
            350: "🥇 Collector",
            500: "💎 Elite Collector",
            1000: "🏆 Centurion",
            5000: "🌟 Legend",
            10000: "👑 Grand Master",
            25000: "🔮 Mythic Snatchers"
        }
        
        achievement_unlocked_msg = None
        if total_catches in ACHIEVEMENT_MILESTONES:
            import html
            milestone_title = ACHIEVEMENT_MILESTONES[total_catches]
            achievement_unlocked_msg = (
                f"🏆 <b>ACHIEVEMENT UNLOCKED!</b> 🏆\n"
                f"───────────────\n"
                f"🎉 Congratulations to <b>{html.escape(user_nickname)}</b> for unlocking <b>{milestone_title}</b> by completing <b>{total_catches}</b> catches!"
            )

        # Increment daily catch streak (atomic per user)
        from utils.streak import increment_streak_catch
        streak_res = await increment_streak_catch(user_id, db)
        secured, current_count, streak_days = streak_res[0], streak_res[1], streak_res[2]
        was_defrosted = getattr(streak_res, "was_defrosted", False)
        was_frozen_saved = getattr(streak_res, "was_frozen_saved", False)

        # Hook EXP leveling, transaction history, and quest progress in a single batched commit
        from utils.trainer_level import add_trainer_xp, log_transaction
        from handlers.quests import update_quest_progress

        await add_trainer_xp(user, 100, db, message.bot, message.chat.id)
        await log_transaction(user_id, coins_won, "CATCH", f"Caught {pokemon.name.title()}", db)
        await update_quest_progress(user_id, "daily_catch", 1, db)
        await update_quest_progress(user_id, "weekly_catch", 1, db)
        await db.commit()

        # 1. Non-blocking emoji reaction
        async def _safe_react():
            try:
                from aiogram.types import ReactionTypeEmoji
                await message.react(reaction=[ReactionTypeEmoji(emoji="🎉")])
            except Exception:
                pass
        import asyncio
        asyncio.create_task(_safe_react())

        # 2. Calculate time taken
        import datetime
        time_taken = 1
        if spawn.spawned_at:
            spawn_time = spawn.spawned_at
            if spawn_time.tzinfo is not None:
                spawn_time = spawn_time.replace(tzinfo=None)
            now_time = datetime.datetime.utcnow()
            time_taken = max(1, int((now_time - spawn_time).total_seconds()))

        # 3. Format unified rich catch card (Article format with blockquote)
        import html
        shiny_badge = "✨ Shiny " if is_shiny else ""
        poke_display = pokemon.name.title()
        r_emoji = get_rarity_emoji(pokemon.rarity)
        
        shiny_upgrade_text = ""
        if shiny_upgraded:
            shiny_upgrade_text = "\n🍀 ✨ <b>Shiny Charm Activated!</b> catch upgraded to <b>Shiny</b>! ✨"

        fires = "🔥" * min(max(1, streak_days), 5)
        streak_line = f"{fires} {streak_days}-Day Streak"
        if was_defrosted:
            streak_line += " (❄️ Defrosted!)"
        elif was_frozen_saved:
            streak_line += " (❄️ 1-Day Freeze Active)"

        if was_defrosted and secured:
            freeze_note = "\n❄️ <i>Your streak was preserved by 1-Day Freeze and is now active!</i>"
            achievement_unlocked_msg = (achievement_unlocked_msg or "") + freeze_note

        achievement_section = f"\n\n{achievement_unlocked_msg}" if achievement_unlocked_msg else ""

        catch_card = (
            f"💥 🌟 <b>{html.escape(user_nickname)}</b> caught!{shiny_upgrade_text}\n\n"
            f"<blockquote>⛔ <b>NAME:</b> {shiny_badge}<b>{poke_display}</b>\n"
            f"🎦 <b>ANIME:</b> Gen {pokemon.generation}\n"
            f"{r_emoji} <b>RARITY:</b> {r_emoji} {pokemon.rarity}\n"
            f"⏱️ <b>TIME:</b> {time_taken}s\n"
            f"💰 <b>REWARD:</b> +{coins_won} coins | ⚡ +100 EXP (Bal: <code>{user_coins:,}</code>)\n"
            f"🔥 <b>STREAK:</b> {streak_line}</blockquote>"
            f"{achievement_section}"
        )
        
        from keyboards.inline import create_styled_button
        kb_builder = InlineKeyboardBuilder()
        kb_builder.add(create_styled_button(text="📖 View Pokedex", key="pokedex", callback_data=f"pd_page_{user_id}_1_All"))
        
        await message.answer(catch_card, reply_markup=kb_builder.as_markup(), parse_mode="HTML")

    except Exception as e:
        # Rollback broken transaction before any further DB operations
        await db.rollback()
        # Log full error to Render logs for diagnosis
        # Use pre-saved pokemon_name (not pokemon.name) to avoid MissingGreenlet error after rollback
        print(f"[CATCH ERROR] user={user_id} chat={chat_id} pokemon={pokemon_name} error_type={type(e).__name__}: {e}")
        traceback.print_exc()
        await message.answer(
            "❌ <b>Catch failed!</b> A database error occurred.\n"
            "Please try again. If this keeps happening, contact the bot owner.",
            parse_mode="HTML"
        )

@router.callback_query(F.data == "spawn_hint")
async def cb_spawn_hint(callback: CallbackQuery, db: AsyncSession):
    user_id = callback.from_user.id
    chat_id = callback.message.chat.id

    # 1. Fetch active spawn for this chat
    spawn_stmt = select(ActiveSpawn).where(ActiveSpawn.chat_id == chat_id)
    spawn_res = await db.execute(spawn_stmt)
    spawn = spawn_res.scalar_one_or_none()

    if not spawn:
        await callback.answer("⚠️ There is no active wild Pokémon to get a hint for!", show_alert=True)
        return

    # 2. Fetch Pokémon details
    poke_stmt = select(Pokemon).where(Pokemon.id == spawn.pokemon_id)
    poke_res = await db.execute(poke_stmt)
    pokemon = poke_res.scalar_one()
    pokemon_name = pokemon.name.title()

    # 3. Check if user is owner
    is_owner = bool(config.ADMIN_IDS and user_id == config.ADMIN_IDS[0])

    if is_owner:
        # Owner gets it for free!
        await callback.answer(f"💡 [ADMIN HINT] The Pokémon is: {pokemon_name}", show_alert=True)
        return

    # 4. If not owner, check user's coins balance
    user_stmt = select(User).where(User.id == user_id)
    user_res = await db.execute(user_stmt)
    user = user_res.scalar_one_or_none()

    # If user is not registered in database yet (e.g. brand new user)
    if not user:
        await callback.answer("❌ You must register first by typing /start or catching a Pokémon!", show_alert=True)
        return

    if user.coins < 2000:
        await callback.answer(f"❌ You need 2,000 coins to buy a hint! You currently have {user.coins} coins.", show_alert=True)
        return

    # 5. Deduct coins and reveal hint
    try:
        user.coins -= 2000
        await db.commit()
        await callback.answer(f"💡 Hint purchased for 2,000 coins!\nThe Pokémon is: {pokemon_name}", show_alert=True)
    except Exception as e:
        await db.rollback()
        print(f"[HINT ERROR] user={user_id} error={e}")
        await callback.answer("❌ An error occurred while purchasing the hint. Please try again.", show_alert=True)


from datetime import datetime, timedelta
import html
from utils.settings import send_safe_media

@router.message(Command("claim", "cl", ignore_mention=True))
async def cmd_claim(message: Message, db: AsyncSession):
    user_id = message.from_user.id
    nickname = message.from_user.first_name

    # Check claim cooldown using utils/claim.py
    from utils.claim import check_claim_cooldown, update_claim_cooldown
    remaining_cooldown = check_claim_cooldown(user_id)
    if remaining_cooldown > 0:
        hours = remaining_cooldown // 3600
        minutes = (remaining_cooldown % 3600) // 60
        seconds = remaining_cooldown % 60
        time_str = f"{hours}h {minutes}m {seconds}s"
        await message.answer(
            f"⏳ <b>DAILY CLAIM COOLDOWN</b>\n"
            f"<blockquote>Too early! You can claim your next free Pokémon in <b>{time_str}</b>.</blockquote>",
            parse_mode="HTML"
        )
        return

    # Get all Pokémon list from database
    stmt = select(Pokemon)
    res = await db.execute(stmt)
    pokemon_list = res.scalars().all()

    if not pokemon_list:
        await message.answer("❌ <b>Error:</b> No Pokémon found in database to claim.", parse_mode="HTML")
        return

    selected_pokemon = random.choice(pokemon_list)
    is_shiny = random.randint(1, 100) == 1

    iv_hp = random.randint(0, 31)
    iv_atk = random.randint(0, 31)
    iv_def = random.randint(0, 31)
    iv_spd = random.randint(0, 31)

    stmt_user = select(User).where(User.id == user_id)
    res_user = await db.execute(stmt_user)
    user = res_user.scalar_one_or_none()

    if not user:
        user = User(id=user_id, username=message.from_user.username, nickname=nickname)
        db.add(user)
        await db.flush()

    capture = UserPokemon(
        user_id=user_id,
        pokemon_id=selected_pokemon.id,
        is_shiny=is_shiny,
        level=1,
        xp=0,
        iv_hp=iv_hp,
        iv_atk=iv_atk,
        iv_def=iv_def,
        iv_spd=iv_spd
    )
    db.add(capture)
    update_claim_cooldown(user_id)
    await db.commit()

    shiny_prefix = "✨ Shiny " if is_shiny else ""
    r_emoji = get_rarity_emoji(selected_pokemon.rarity)

    text = (
        f"🎁 <b>POKÉMON CLAIMED</b> 🎁\n"
        f"───────────────\n"
        f"<blockquote>👤 Trainer: <b>{html.escape(user.nickname or 'Trainer')}</b>\n"
        f"👾 Pokémon: <b>{shiny_prefix}{selected_pokemon.name.title()}</b>\n"
        f"{r_emoji} Rarity: <b>{r_emoji} {selected_pokemon.rarity}</b></blockquote>"
    )

    from database.models import PokemonFormMedia
    from handlers.profile import parse_stored_media_value

    media_value = None
    media_type = "photo"

    if is_shiny:
        s_media_stmt = select(PokemonFormMedia.media_value).where(
            PokemonFormMedia.pokemon_id == selected_pokemon.id,
            PokemonFormMedia.form_index == 6
        )
        s_media_res = await db.execute(s_media_stmt)
        s_media = s_media_res.scalar_one_or_none()
        if s_media:
            media_type, media_value = parse_stored_media_value(s_media)

    # For .0 (base form), check form 0 media or base image_url (do not show other form arts)
    if not media_value:
        form0_stmt = select(PokemonFormMedia.media_value).where(
            PokemonFormMedia.pokemon_id == selected_pokemon.id,
            PokemonFormMedia.form_index == 0
        )
        form0_res = await db.execute(form0_stmt)
        form0_media = form0_res.scalar_one_or_none()
        if form0_media:
            media_type, media_value = parse_stored_media_value(form0_media)

    if not media_value and selected_pokemon.image_url:
        media_type, media_value = parse_stored_media_value(selected_pokemon.image_url)

    from keyboards.inline import create_styled_button
    claim_kb = InlineKeyboardBuilder()
    claim_kb.row(
        create_styled_button(text="📖 View Pokédex", key="pokedex", callback_data=f"pd_page_{user_id}_1_All", style="success"),
        create_styled_button(text="👤 My Profile", key="profile", callback_data=f"profile_view_{user_id}", style="primary")
    )

    await send_safe_media(
        bot=message.bot,
        chat_id=message.chat.id,
        media_type=media_type,
        media_value=media_value,
        caption=text,
        reply_markup=claim_kb.as_markup(),
        parse_mode="HTML",
        message_to_reply=message
    )

@router.message(Command("daily", ignore_mention=True))
async def cmd_daily(message: Message, db: AsyncSession):
    user_id = message.from_user.id
    nickname = message.from_user.first_name

    stmt = select(User).where(User.id == user_id)
    res = await db.execute(stmt)
    user = res.scalar_one_or_none()

    if not user:
        user = User(id=user_id, username=message.from_user.username, nickname=nickname)
        db.add(user)
        await db.flush()

    now = datetime.utcnow()
    if user.last_daily_at:
        cooldown = timedelta(hours=24)
        elapsed = now - user.last_daily_at
        if elapsed < cooldown:
            remaining = cooldown - elapsed
            hours, remainder = divmod(remaining.seconds, 3600)
            minutes, seconds = divmod(remainder, 60)
            time_str = f"{hours}h {minutes}m {seconds}s"
            await message.answer(
                f"⏳ <b>DAILY REWARD COOLDOWN</b>\n"
                f"<blockquote>Too early! You can claim your next daily reward in <b>{time_str}</b>.</blockquote>",
                parse_mode="HTML"
            )
            return

    reward = random.randint(250, 550)
    user.coins += reward
    user.last_daily_at = now
    try:
        from utils.trainer_level import log_transaction
        await log_transaction(user_id, reward, "DAILY_REWARD", "Claimed daily coins", db)
    except Exception:
        pass
    await db.commit()

    text = (
        f"📅 <b>DAILY REWARD SUCCESS</b>\n"
        f"───────────────\n"
        f"<blockquote>👤 Trainer: <b>{html.escape(user.nickname or 'Trainer')}</b>\n"
        f"💰 Earned: <b>+{reward:,} coins</b>\n"
        f"💳 Balance: <b>{user.coins:,} coins</b></blockquote>"
    )
    await message.answer(text, parse_mode="HTML")


