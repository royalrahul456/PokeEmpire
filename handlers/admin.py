from aiogram import Router, F, Bot
from aiogram.filters import Command
from aiogram.types import Message, CallbackQuery, InlineKeyboardButton
from aiogram.utils.keyboard import InlineKeyboardBuilder
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, delete, update
import config
import asyncio
import html
from database.models import GroupSetting, User, Pokemon, UserPokemon, ActiveSpawn, PokedexItem, BannedUser
from utils.formatters import get_progress_bar, get_rarity_emoji, escape_md
from utils.settings import send_safe_media

router = Router()

def parse_stored_media_value(media_value: str | None) -> tuple[str, str | None]:
    if not media_value:
        return "photo", None
    if ":" in media_value:
        media_type, clean_value = media_value.split(":", 1)
        if media_type in {"photo", "video", "animation"}:
            return media_type, clean_value
    if media_value.startswith("http"):
        return "photo", media_value
    return "video", media_value

async def get_single_form_media_value(db: AsyncSession, pokemon_id: int, form_index: int) -> str | None:
    if form_index <= 0:
        return None

    from database.models import PokemonFormMedia

    stmt = select(PokemonFormMedia.media_value).where(
        PokemonFormMedia.pokemon_id == pokemon_id,
        PokemonFormMedia.form_index == form_index,
    ).limit(1)
    res = await db.execute(stmt)
    return res.scalar_one_or_none()

from utils.settings import get_all_custom_rarities, get_custom_rarity_forms

async def is_user_admin(message: Message) -> bool:
    """Helper to check if the user is a bot administrator or a group administrator."""
    # Global bot admins bypass checks
    if message.from_user and message.from_user.id in config.ADMIN_IDS:
        return True

    # Private chat actions are allowed
    if message.chat.type == "private":
        return True

    # Check for Anonymous Group Admins / Linked channel postings
    if message.sender_chat and message.sender_chat.id == message.chat.id:
        return True
    if message.from_user and message.from_user.id in [1087788165, 777000]:
        return True

    # Check Telegram group administrator rights
    try:
        if not message.from_user:
            return False
        member = await message.bot.get_chat_member(chat_id=message.chat.id, user_id=message.from_user.id)
        return member.status in ["creator", "administrator"]
    except Exception:
        return False

@router.message(Command("setspawn", ignore_mention=True))
async def cmd_set_spawn(message: Message, db: AsyncSession):
    chat_id = message.chat.id

    # Enforce Bot Admin / Owner authorization
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Admins & Bot Owner can change spawn settings.")
        return

    # Check arguments
    parts = message.text.split()
    if len(parts) < 2 or not parts[1].isdigit():
        await message.answer("⚠️ Format: `/setspawn <number_of_messages>` (e.g. `/setspawn 75`)")
        return

    threshold = int(parts[1])
    if threshold < 30 or threshold > 300:
        await message.answer("⚠️ Threshold must be between 30 and 300 messages.")
        return

    # Query or create GroupSetting
    stmt = select(GroupSetting).where(GroupSetting.chat_id == chat_id)
    res = await db.execute(stmt)
    setting = res.scalar_one_or_none()

    if not setting:
        setting = GroupSetting(
            chat_id=chat_id,
            message_counter=0,
            spawn_threshold=threshold,
            enabled=True
        )
        db.add(setting)
    else:
        setting.spawn_threshold = threshold

    await db.commit()

    # Sync to group monitor cache
    from utils.group_monitor import group_settings_cache
    group_settings_cache[chat_id] = {
        "spawn_threshold": threshold,
        "enabled": setting.enabled
    }

    await message.answer(f"⚙️ **Configured!** Spawns will occur every **{threshold} messages** in this chat.")

@router.message(Command("toggle_spawns", ignore_mention=True))
@router.message(Command("toggle", ignore_mention=True))
async def cmd_toggle_spawns(message: Message, db: AsyncSession):
    if message.chat.type not in ["group", "supergroup"]:
        await message.answer("⚠️ Spawns only occur in group chats! Use this command in a group.")
        return

    chat_id = message.chat.id
    user_id = message.from_user.id if message.from_user else 0

    # Enforce Bot Admin or Group Admin authorization
    is_allowed = (user_id in config.ADMIN_IDS) or await is_user_admin(message)
    if not is_allowed:
        await message.answer("❌ Denied. Only Group Administrators & Bot Admins can toggle spawns.")
        return

    # Query or create GroupSetting
    stmt = select(GroupSetting).where(GroupSetting.chat_id == chat_id)
    res = await db.execute(stmt)
    setting = res.scalar_one_or_none()

    if not setting:
        setting = GroupSetting(
            chat_id=chat_id,
            message_counter=0,
            spawn_threshold=100,
            enabled=False  # Toggle turns off if creating new
        )
        db.add(setting)
    else:
        setting.enabled = not setting.enabled

    await db.commit()

    # Sync to group monitor cache
    from utils.group_monitor import group_settings_cache
    group_settings_cache[chat_id] = {
        "spawn_threshold": setting.spawn_threshold,
        "enabled": setting.enabled
    }

    if setting.enabled:
        await message.answer("🌲 **Spawns Enabled!** Wild Pokémon will now spawn in this group chat.")
    else:
        await message.answer("🚫 **Spawns Disabled.** Spawning has been turned off for this group chat.")

async def build_admin_roster_text(bot: Bot, db: AsyncSession) -> str:
    owner_ids = getattr(config, "OWNER_IDS", [6593485710])
    co_owner_ids = getattr(config, "CO_OWNER_IDS", [8444133687])
    dev_ids = getattr(config, "DEV_IDS", [8984041700])
    all_admin_ids = getattr(config, "ADMIN_IDS", [6593485710, 8444133687, 8984041700])
    uploader_ids = getattr(config, "UPLOADER_IDS", [6593485710, 8984041700])

    # Query database for matching registered bot admins & uploaders
    all_ids = list(set(owner_ids + co_owner_ids + dev_ids + all_admin_ids + uploader_ids))
    stmt = select(User).where(User.id.in_(all_ids))
    res = await db.execute(stmt)
    registered_users = res.scalars().all()
    registered_ids = {u.id: u for u in registered_users}

    owner_rows = []
    co_owner_rows = []
    dev_rows = []
    admin_rows = []
    uploader_rows = []

    async def get_user_row(uid: int, default_role: str) -> str:
        nickname = None
        username = None

        if uid in registered_ids:
            u = registered_ids[uid]
            nickname = u.nickname
            username = u.username
        else:
            if uid == 8984041700:
                nickname = "TheDarkKratos"
                username = "TheDarkKratos"
            else:
                try:
                    chat = await asyncio.wait_for(bot.get_chat(uid), timeout=2.0)
                    nickname = chat.first_name
                    username = chat.username
                except Exception:
                    pass

        if nickname:
            username_str = f" (@{escape_md(username)})" if username else ""
            return f"• **{escape_md(nickname)}**{username_str} `(ID: {uid})`"
        else:
            return f"• **{default_role}** `(ID: {uid})`"

    # Build Owner rows
    for oid in owner_ids:
        row = await get_user_row(oid, "Owner")
        owner_rows.append(row)

    # Build Co-Owner rows
    for coid in co_owner_ids:
        if coid not in owner_ids:
            row = await get_user_row(coid, "Co-Owner")
            co_owner_rows.append(row)

    # Build Developer rows
    for did in dev_ids:
        if did not in owner_ids and did not in co_owner_ids:
            row = await get_user_row(did, "Developer")
            dev_rows.append(row)

    # Build Admin rows (excluding owner, co-owner & dev)
    for aid in all_admin_ids:
        if aid not in owner_ids and aid not in co_owner_ids and aid not in dev_ids:
            row = await get_user_row(aid, "Admin")
            admin_rows.append(row)

    # Build Uploader rows (excluding owner, co-owner & dev)
    for up_id in uploader_ids:
        if up_id not in owner_ids and up_id not in co_owner_ids and up_id not in dev_ids:
            row = await get_user_row(up_id, "Uploader")
            uploader_rows.append(row)

    text = (
        f"👑 **BOT ROSTER** 👑\n"
        f"───────────────\n\n"
    )
    if owner_rows:
        owner_title = "👑 **OWNER**" if len(owner_rows) == 1 else "👑 **OWNERS**"
        text += f"{owner_title}\n" + "\n".join(owner_rows) + "\n\n"

    if co_owner_rows:
        co_owner_title = "👑 **CO-OWNER**" if len(co_owner_rows) == 1 else "👑 **CO-OWNERS**"
        text += f"{co_owner_title}\n" + "\n".join(co_owner_rows) + "\n\n"

    if dev_rows:
        dev_title = "💻 **DEVELOPER**" if len(dev_rows) == 1 else "💻 **DEVELOPERS**"
        text += f"{dev_title}\n" + "\n".join(dev_rows) + "\n\n"

    if admin_rows:
        admin_title = "🛡️ **ADMIN**" if len(admin_rows) == 1 else "🛡️ **ADMINS**"
        text += f"{admin_title}\n" + "\n".join(admin_rows) + "\n\n"

    if uploader_rows:
        uploader_title = "🎬 **UPLOADER**" if len(uploader_rows) == 1 else "🎬 **UPLOADERS**"
        text += f"{uploader_title}\n" + "\n".join(uploader_rows) + "\n\n"

    text += "───────────────"
    return text

@router.message(Command("adminlist", "admins", ignore_mention=True))
async def cmd_admin_list(message: Message, db: AsyncSession):
    if not config.ADMIN_IDS:
        await message.answer("ℹ️ **Bot Administrators**: None configured.")
        return

    text = await build_admin_roster_text(message.bot, db)
    await message.answer(text, parse_mode="Markdown")

@router.callback_query(F.data == "owner_adminlist")
async def cb_owner_adminlist(callback: CallbackQuery, db: AsyncSession):
    if callback.from_user.id not in config.ADMIN_IDS:
        await callback.answer("❌ Denied. Admin only.", show_alert=True)
        return

    text = await build_admin_roster_text(callback.bot, db)
    await callback.message.answer(text, parse_mode="Markdown")
    await callback.answer()

import time
spawnsettings_cooldown_cache = {}  # chat_id -> timestamp

@router.message(Command("spawnsetting", "spawnsettings", ignore_mention=True))
async def cmd_spawn_setting(message: Message, db: AsyncSession):
    if message.chat.type not in ["group", "supergroup"]:
        await message.answer("⚠️ Spawns only occur in group chats! Use this command in a group.")
        return

    chat_id = message.chat.id
    user_id = message.from_user.id
    is_owner_or_admin = (user_id in config.ADMIN_IDS) or await is_user_admin(message)

    # 1-Hour Cooldown for non-admins to prevent command spamming
    if not is_owner_or_admin:
        now = time.time()
        last_used = spawnsettings_cooldown_cache.get(chat_id, 0)
        cooldown_sec = 3600  # 1 hour
        if now - last_used < cooldown_sec:
            rem = int(cooldown_sec - (now - last_used))
            mins = rem // 60
            secs = rem % 60
            await message.answer(
                f"⏳ <b>Cooldown Active!</b>\n"
                f"<code>/spawnsettings</code> can only be checked once per hour in this group to prevent spam.\n\n"
                f"⏱️ Please try again in <b>{mins}m {secs}s</b>.",
                parse_mode="HTML"
            )
            return
        spawnsettings_cooldown_cache[chat_id] = now

    # Query database for GroupSetting
    stmt = select(GroupSetting).where(GroupSetting.chat_id == chat_id)
    res = await db.execute(stmt)
    setting = res.scalar_one_or_none()

    # If no setting exists yet, initialize it
    if not setting:
        import random
        setting = GroupSetting(
            chat_id=chat_id,
            message_counter=0,
            spawn_threshold=random.randint(50, 100),
            enabled=True
        )
        db.add(setting)
        await db.commit()

    # Sync cache if not already cached
    from utils.group_monitor import group_settings_cache, group_message_counters
    if chat_id not in group_settings_cache:
        group_settings_cache[chat_id] = {
            "spawn_threshold": setting.spawn_threshold,
            "enabled": setting.enabled
        }

    cached_setting = group_settings_cache[chat_id]
    current_count = group_message_counters.get(chat_id, 0)
    threshold = cached_setting["spawn_threshold"]
    enabled = cached_setting["enabled"]

    status_str = "🟢 **Enabled**" if enabled else "🔴 **Disabled**"
    remaining = max(0, threshold - current_count)

    # Generate progress bar
    bar = get_progress_bar(current_count, threshold, 10)

    # Format message
    text = (
        f"⚙️ **SPAWN SETTINGS** ⚙️\n"
        f"───────────────\n"
        f"📡 **Status**: {status_str}\n"
        f"⏱️ **Spawn Interval**: `Every {threshold} messages`\n\n"
        f"📊 **Activity Progress**:\n"
        f"`[{bar}]` `{current_count}/{threshold}`\n\n"
        f"✉️ **Next Spawn**: In **{remaining} messages**!"
    )

    if not enabled:
        text = (
            f"⚙️ **SPAWN SETTINGS** ⚙️\n"
            f"───────────────\n"
            f"📡 **Status**: {status_str}\n\n"
            f"🚫 Spawns are currently disabled in this group. Group admins can enable them using `/toggle_spawns`."
        )

    await message.answer(text, parse_mode="Markdown")

@router.message(Command("giftcoins", ignore_mention=True))
async def cmd_gift_coins(message: Message, db: AsyncSession):
    # Only bot owner/controller can use this
    if not config.ADMIN_IDS or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Owners/Controllers can use this command.")
        return

    # Parse arguments
    parts = message.text.split()
    target_user = None
    amount = 0

    # Check if this is a reply
    if message.reply_to_message:
        if len(parts) < 2 or not parts[1].isdigit():
            await message.answer("⚠️ Format: Reply to a user's message with `/giftcoins <amount>`")
            return
        amount = int(parts[1])
        target_tg_user = message.reply_to_message.from_user

        # Ensure target user exists in DB
        user_stmt = select(User).where(User.id == target_tg_user.id)
        user_res = await db.execute(user_stmt)
        target_user = user_res.scalar_one_or_none()
        if not target_user:
            target_user = User(
                id=target_tg_user.id,
                username=target_tg_user.username,
                nickname=target_tg_user.first_name
            )
            db.add(target_user)
            await db.flush()
    else:
        # Not a reply, parse: /giftcoins <@username/user_id> <amount>
        if len(parts) < 3:
            await message.answer("⚠️ Format: `/giftcoins <@username/user_id> <amount>` (or reply to their message with `/giftcoins <amount>`)")
            return

        target_str = parts[1]
        amount_str = parts[2]

        if not amount_str.isdigit():
            await message.answer("⚠️ Amount must be a number.")
            return
        amount = int(amount_str)

        if target_str.isdigit():
            # Target by User ID
            u_id = int(target_str)
            user_stmt = select(User).where(User.id == u_id)
            user_res = await db.execute(user_stmt)
            target_user = user_res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User ID {u_id} is not registered in the database.")
                return
        elif target_str.startswith("@"):
            # Target by Username
            username = target_str.replace("@", "").strip()
            user_stmt = select(User).where(User.username.ilike(username))
            user_res = await db.execute(user_stmt)
            target_user = user_res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    # Award coins
    target_user.coins += amount
    await db.commit()

    admin_name = message.from_user.first_name
    recipient_name = target_user.nickname or "Trainer"
    caption = (
        f"📣 <b>Coins Given!</b>\n"
        f"<blockquote>👤 Sender: <b>{escape_md(admin_name)}</b>\n"
        f"👤 Recipient: <b>{escape_md(recipient_name)}</b>\n"
        f"💰 Coins: <b>{amount} coins</b>\n"
        f"💰 New Balance: <b>💰 {target_user.coins} coins</b></blockquote>"
    )
    
    from aiogram.types import FSInputFile
    import os

    coin_photo = "https://raw.githubusercontent.com/royalrahul456/PokeEmpire/main/data/coin_gift.png"
    if os.path.exists("data/coin_gift.png"):
        coin_photo = FSInputFile("data/coin_gift.png")

    try:
        await message.answer_photo(photo=coin_photo, caption=caption, parse_mode="HTML")
    except Exception as e:
        print(f"Error sending gifted coins photo: {e}")
        await message.answer(caption, parse_mode="HTML")
        
    # Send private DM to recipient
    dm_text = (
        f"📣 <b>You received a Gift!</b>\n"
        f"<blockquote>👤 Sender: <b>{escape_md(admin_name)}</b>\n"
        f"💰 Coins: <b>{amount} coins</b></blockquote>"
    )
    try:
        await message.bot.send_message(chat_id=target_user.id, text=dm_text, parse_mode="HTML")
    except Exception:
        pass

@router.message(Command("deletecoins", "dltcoins", "removecoins", "takecoins", ignore_mention=True))
async def cmd_delete_coins(message: Message, db: AsyncSession):
    # Only bot owner can use this
    if not config.ADMIN_IDS or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only the Bot Owner can use this command.")
        return

    parts = message.text.split()
    target_user = None
    amount_str = None

    if message.reply_to_message:
        if len(parts) < 2:
            await message.answer("⚠️ Format: Reply to a user's message with `/deletecoins <amount>` (or `all`)")
            return
        amount_str = parts[1]
        target_tg_user = message.reply_to_message.from_user

        user_stmt = select(User).where(User.id == target_tg_user.id)
        user_res = await db.execute(user_stmt)
        target_user = user_res.scalar_one_or_none()
        if not target_user:
            await message.answer("❌ Target user is not registered in the database.")
            return
    else:
        if len(parts) < 3:
            await message.answer("⚠️ Format: `/deletecoins <@username/user_id> <amount>` (or reply with `/deletecoins <amount>`)")
            return
        
        arg1 = parts[1]
        arg2 = parts[2]

        # Determine which argument is target and which is amount
        if arg1.isdigit() or arg1.startswith("@"):
            target_str = arg1
            amount_str = arg2
        else:
            target_str = arg2
            amount_str = arg1

        if target_str.isdigit():
            u_id = int(target_str)
            user_stmt = select(User).where(User.id == u_id)
            user_res = await db.execute(user_stmt)
            target_user = user_res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User ID {u_id} is not registered in the database.")
                return
        elif target_str.startswith("@"):
            username = target_str.replace("@", "").strip()
            user_stmt = select(User).where(User.username.ilike(username))
            user_res = await db.execute(user_stmt)
            target_user = user_res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    # Deduct coins
    if amount_str.lower() in ["all", "full", "max"]:
        deleted_amount = target_user.coins
        target_user.coins = 0
    elif amount_str.isdigit():
        sub_amount = int(amount_str)
        deleted_amount = min(target_user.coins, sub_amount)
        target_user.coins = max(0, target_user.coins - sub_amount)
    else:
        await message.answer("⚠️ Amount must be a number or `all`.")
        return

    await db.commit()

    admin_name = message.from_user.first_name
    recipient_name = target_user.nickname or "Trainer"
    caption = (
        f"🗑️ <b>Coins Removed!</b>\n"
        f"───────────────\n"
        f"<blockquote>👤 Owner: <b>{escape_md(admin_name)}</b>\n"
        f"👤 Target: <b>{escape_md(recipient_name)}</b>\n"
        f"🔥 Removed: <b>-{deleted_amount:,} coins</b>\n"
        f"💳 New Balance: <b>💰 {target_user.coins:,} coins</b></blockquote>"
    )
    
    await message.answer(caption, parse_mode="HTML")


@router.message(Command("delpokemon", "dltpokemon", "removepokemon", "deletepokemon", "takepokemon", ignore_mention=True))
async def cmd_delete_pokemon(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else 0
    is_auth = (
        user_id in config.ADMIN_IDS
        or user_id in getattr(config, "CO_OWNER_IDS", [])
        or user_id in getattr(config, "OWNER_IDS", [])
    )
    if not is_auth:
        await message.answer("❌ Denied. Only Bot Admins & Bot Owners can delete Pokémon from users.")
        return

    parts = message.text.split()
    target_user = None
    poke_arg = None

    if message.reply_to_message:
        if len(parts) < 2:
            await message.answer(
                "⚠️ <b>Format (by reply):</b> <code>/delpokemon &lt;pokedex_id/name&gt;[.form_index]</code>\n"
                "<i>(e.g., <code>/delpokemon 6.1</code> or <code>/delpokemon #006-1234</code> or <code>/delpokemon all</code>)</i>",
                parse_mode="HTML"
            )
            return
        poke_arg = parts[1].strip()
        target_tg_user = message.reply_to_message.from_user
        if not target_tg_user:
            await message.answer("❌ Invalid target user.")
            return

        stmt = select(User).where(User.id == target_tg_user.id)
        res = await db.execute(stmt)
        target_user = res.scalar_one_or_none()
        if not target_user:
            await message.answer("❌ Target user is not registered in the database.")
            return
    else:
        if len(parts) < 3:
            await message.answer(
                "⚠️ <b>Format:</b> <code>/delpokemon &lt;@username/user_id&gt; &lt;pokedex_id/name&gt;[.form_index]</code>\n"
                "<i>(or reply to their message with <code>/delpokemon &lt;pokedex_id/name&gt;[.form_index]</code>)</i>",
                parse_mode="HTML"
            )
            return

        target_str = parts[1].strip()
        poke_arg = parts[2].strip()

        if target_str.isdigit():
            u_id = int(target_str)
            stmt = select(User).where(User.id == u_id)
            res = await db.execute(stmt)
            target_user = res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User ID {u_id} is not registered in the database.")
                return
        elif target_str.startswith("@"):
            username = target_str.replace("@", "").strip()
            stmt = select(User).where(func.lower(User.username) == username.lower())
            res = await db.execute(stmt)
            target_user = res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    # Case 1: Delete all
    if poke_arg.lower() == "all":
        count_stmt = select(func.count(UserPokemon.id)).where(UserPokemon.user_id == target_user.id)
        count_res = await db.execute(count_stmt)
        total_pokes = count_res.scalar() or 0

        del_stmt = delete(UserPokemon).where(UserPokemon.user_id == target_user.id)
        await db.execute(del_stmt)
        await db.commit()

        admin_name = message.from_user.first_name or "Admin"
        target_name = target_user.nickname or target_user.username or "Trainer"
        await message.answer(
            f"🗑️ <b>ALL POKÉMON REMOVED!</b>\n"
            f"───────────────\n"
            f"<blockquote>👮‍♂️ Admin: <b>{html.escape(admin_name)}</b>\n"
            f"👤 Target: <b>{html.escape(target_name)}</b> (<code>{target_user.id}</code>)\n"
            f"🔥 Deleted: <b>{total_pokes} Pokémon</b> from inventory</blockquote>",
            parse_mode="HTML"
        )
        return

    # Case 2: Delete by serial number
    if poke_arg.startswith("#") and len(poke_arg) > 4:
        stmt = select(UserPokemon).where(
            UserPokemon.user_id == target_user.id,
            func.lower(UserPokemon.serial_number) == poke_arg.lower()
        ).limit(1)
        res = await db.execute(stmt)
        user_poke = res.scalar_one_or_none()
        if not user_poke:
            await message.answer(f"❌ Could not find Pokémon with serial number <code>{poke_arg}</code> in their inventory.", parse_mode="HTML")
            return

        stmt_p = select(Pokemon).where(Pokemon.id == user_poke.pokemon_id)
        res_p = await db.execute(stmt_p)
        pokemon = res_p.scalar_one_or_none()

        await db.delete(user_poke)
        await db.commit()

        admin_name = message.from_user.first_name or "Admin"
        target_name = target_user.nickname or target_user.username or "Trainer"
        poke_name = pokemon.name.title() if pokemon else "Pokémon"
        await message.answer(
            f"🗑️ <b>POKÉMON REMOVED!</b>\n"
            f"───────────────\n"
            f"<blockquote>👮‍♂️ Admin: <b>{html.escape(admin_name)}</b>\n"
            f"👤 Target: <b>{html.escape(target_name)}</b> (<code>{target_user.id}</code>)\n"
            f"📛 Pokémon: <b>{poke_name}</b> (🎫 <code>{poke_arg}</code>)\n"
            f"🗑️ Status: <b>Removed from inventory</b></blockquote>",
            parse_mode="HTML"
        )
        return

    # Case 3: Delete by pokedex_id or name (with optional form_index)
    form_index = None
    poke_query = poke_arg
    if "." in poke_arg:
        pq, fq = poke_arg.split(".", 1)
        if fq.isdigit():
            form_index = int(fq)
        poke_query = pq

    if poke_query.isdigit():
        stmt_p = select(Pokemon).where(Pokemon.id == int(poke_query))
    else:
        stmt_p = select(Pokemon).where(func.lower(Pokemon.name) == poke_query.lower())
    res_p = await db.execute(stmt_p)
    pokemon = res_p.scalar_one_or_none()

    if not pokemon:
        await message.answer(f"❌ Pokémon '{poke_query}' not found in database.")
        return

    if form_index is not None:
        stmt_up = select(UserPokemon).where(
            UserPokemon.user_id == target_user.id,
            UserPokemon.pokemon_id == pokemon.id,
            UserPokemon.form_index == form_index
        ).order_by(UserPokemon.id.desc()).limit(1)
    else:
        stmt_up = select(UserPokemon).where(
            UserPokemon.user_id == target_user.id,
            UserPokemon.pokemon_id == pokemon.id
        ).order_by(UserPokemon.form_index.desc(), UserPokemon.id.desc()).limit(1)

    res_up = await db.execute(stmt_up)
    user_poke = res_up.scalar_one_or_none()

    if not user_poke:
        form_str = f" (Form {form_index})" if form_index is not None else ""
        await message.answer(f"❌ Trainer does not own any <b>{pokemon.name.title()}</b>{form_str} in their inventory.", parse_mode="HTML")
        return

    f_idx = user_poke.form_index
    serial = user_poke.serial_number
    shiny_tag = "✨ Shiny " if user_poke.is_shiny else ""

    await db.delete(user_poke)
    await db.commit()

    custom_forms = await get_custom_rarity_forms(db)
    form_names = {0: "", 1: "AMV ", 2: "Dmax ", 3: "Gmax ", 4: "Z-Move ", 5: "Terastal "}
    for c_idx, (r_name, _) in custom_forms.items():
        form_names[c_idx] = f"{r_name} "
    form_label = form_names.get(f_idx, f"Form {f_idx} ")
    r_emoji = get_rarity_emoji(pokemon.rarity)
    serial_str = f" (🎫 {serial})" if serial else ""

    admin_name = message.from_user.first_name or "Admin"
    target_name = target_user.nickname or target_user.username or "Trainer"

    await message.answer(
        f"🗑️ <b>POKÉMON REMOVED!</b>\n"
        f"───────────────\n"
        f"<blockquote>👮‍♂️ Admin: <b>{html.escape(admin_name)}</b>\n"
        f"👤 Target: <b>{html.escape(target_name)}</b> (<code>{target_user.id}</code>)\n"
        f"📛 Pokémon: {r_emoji} {shiny_tag}{form_label}<b>{pokemon.name.title()}</b>{serial_str}\n"
        f"🗑️ Status: <b>Removed from inventory</b></blockquote>",
        parse_mode="HTML"
    )


@router.message(Command("giftpokemon", ignore_mention=True))
async def cmd_gift_pokemon(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else 0
    is_auth = (
        user_id in config.ADMIN_IDS
        or user_id in getattr(config, "CO_OWNER_IDS", [])
        or user_id in getattr(config, "OWNER_IDS", [])
    )
    if not is_auth:
        await message.answer("❌ Denied. Only Bot Admins & Owners can use this command.")
        return

    # Parse arguments
    parts = message.text.split()

    target_user = None
    poke_query = None
    is_shiny = False

    # Check if this is a reply: /giftpokemon <pokemon_name_or_id> [shiny]
    if message.reply_to_message:
        if len(parts) < 2:
            await message.answer("⚠️ Format: Reply to a user's message with `/giftpokemon <pokemon_name/id> [shiny]`")
            return
        poke_query = parts[1].lower()
        extra_parts = [p.lower() for p in parts[2:]]
        if "shiny" in extra_parts or "s" in extra_parts:
            is_shiny = True

        target_tg_user = message.reply_to_message.from_user

        # Ensure target user exists in DB
        user_stmt = select(User).where(User.id == target_tg_user.id)
        user_res = await db.execute(user_stmt)
        target_user = user_res.scalar_one_or_none()
        if not target_user:
            target_user = User(
                id=target_tg_user.id,
                username=target_tg_user.username,
                nickname=target_tg_user.first_name
            )
            db.add(target_user)
            await db.flush()
    else:
        # Not a reply, parse: /giftpokemon <@username/user_id> <pokemon_name_or_id> [shiny]
        if len(parts) < 3:
            await message.answer("⚠️ Format: `/giftpokemon <@username/user_id> <pokemon_name/id> [shiny]` (or reply to their message)")
            return

        target_str = parts[1]
        poke_query = parts[2].lower()

        extra_parts = [p.lower() for p in parts[3:]]
        if "shiny" in extra_parts or "s" in extra_parts:
            is_shiny = True

        if target_str.isdigit():
            # Target by User ID
            u_id = int(target_str)
            user_stmt = select(User).where(User.id == u_id)
            user_res = await db.execute(user_stmt)
            target_user = user_res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User ID {u_id} is not registered in the database.")
                return
        elif target_str.startswith("@"):
            # Target by Username
            username = target_str.replace("@", "").strip()
            user_stmt = select(User).where(User.username.ilike(username))
            user_res = await db.execute(user_stmt)
            target_user = user_res.scalar_one_or_none()
            if not target_user:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    # Parse form index from decimal (e.g. 6.2)
    form_index = 0
    if "." in poke_query:
        pq, fq = poke_query.split(".", 1)
        if fq.isdigit():
            form_index = int(fq)
        poke_query = pq

    # Resolve Pokémon species
    if poke_query.isdigit():
        poke_stmt = select(Pokemon).where(Pokemon.id == int(poke_query))
    else:
        poke_stmt = select(Pokemon).where(Pokemon.name.ilike(poke_query))

    poke_res = await db.execute(poke_stmt)
    pokemon = poke_res.scalar_one_or_none()

    if not pokemon:
        await message.answer(f"❌ Pokémon '{poke_query}' not found in database.")
        return

    # Validate that custom form media is configured for form_index > 0
    if form_index > 0:
        from database.models import PokemonFormMedia
        media_stmt = select(PokemonFormMedia).where(
            PokemonFormMedia.pokemon_id == pokemon.id,
            PokemonFormMedia.form_index == form_index
        )
        media_res = await db.execute(media_stmt)
        if media_res.scalar_one_or_none() is None:
            await message.answer(f"❌ Form {form_index} is not configured for {pokemon.name.title()} yet!\nUse `/setpokemedia {pokemon.id}.{form_index}` first in private DM.")
            return

    # Roll stats/IVs (stored in DB but hidden from message)
    import random
    iv_hp = random.randint(0, 31)
    iv_atk = random.randint(0, 31)
    iv_def = random.randint(0, 31)
    iv_spd = random.randint(0, 31)

    # Generate unique serial number if form index > 0
    serial_number = None
    if form_index > 0:
        serial_number = f"#{pokemon.id:03d}-{random.randint(1000, 9999)}"

    # Insert UserPokemon
    new_poke = UserPokemon(
        user_id=target_user.id,
        pokemon_id=pokemon.id,
        is_shiny=is_shiny,
        is_amv=(form_index == 1),
        form_index=form_index,
        serial_number=serial_number,
        level=1,
        xp=0,
        iv_hp=iv_hp,
        iv_atk=iv_atk,
        iv_def=iv_def,
        iv_spd=iv_spd
    )
    db.add(new_poke)
    await db.commit()

    # Form indicators
    custom_forms = await get_custom_rarity_forms(db)
    form_names = {
        0: "",
        1: "AMV ",
        2: "Dmax ",
        3: "Gmax ",
        4: "Z-Move ",
        5: "Terastal "
    }
    for f_idx, (r_name, r_emoji) in custom_forms.items():
        form_names[f_idx] = f"{r_name} "
    form_badge = form_names.get(form_index, f"Form {form_index} ")
    shiny_badge = "✨ Shiny " if is_shiny else ""
    serial_str = f"\n🎫 **Serial Number**: `{serial_number}`" if serial_number else ""
    r_emoji = get_rarity_emoji(pokemon.rarity)
    admin_name = message.from_user.first_name

    # Resolve media of the gifted Pokémon
    media_value = pokemon.image_url
    media_type = "photo"
    
    resolved_form = form_index
    if is_shiny and form_index == 0:
        form_media = await get_single_form_media_value(db, pokemon.id, 6)
        if form_media:
            resolved_form = 6

    if resolved_form > 0:
        form_media = await get_single_form_media_value(db, pokemon.id, resolved_form)
        if form_media:
            media_type, media_value = parse_stored_media_value(form_media)
    else:
        if pokemon.video_url:
            media_type = "video"
            media_value = pokemon.video_url

    admin_name = message.from_user.first_name
    recipient_name = target_user.nickname or "Trainer"
    shiny_badge = "✨ Shiny " if is_shiny else ""
    form_badge = form_names.get(form_index, f"Form {form_index} ")
    r_emoji = get_rarity_emoji(pokemon.rarity)
    serial_str = f" (🎫 {serial_number})" if serial_number else ""
    pokemon_display = f"{r_emoji} {shiny_badge}{form_badge}<b>{pokemon.name.title()}</b>{serial_str}"

    caption = (
        f"📣 <b>Pokémon Given!</b>\n"
        f"<blockquote>👤 Sender: <b>{escape_md(admin_name)}</b>\n"
        f"👤 Recipient: <b>{escape_md(recipient_name)}</b>\n"
        f"💝 Pokémon: {pokemon_display}</blockquote>"
    )

    await send_safe_media(
        bot=message.bot,
        chat_id=message.chat.id,
        media_type=media_type,
        media_value=media_value,
        caption=caption,
        parse_mode="HTML",
        message_to_reply=message
    )

    # Send private DM to recipient
    dm_text = (
        f"📣 <b>You received a Gift!</b>\n"
        f"<blockquote>👤 Sender: <b>{escape_md(admin_name)}</b>\n"
        f"💝 Pokémon: {pokemon_display}</blockquote>"
    )
    try:
        await message.bot.send_message(chat_id=target_user.id, text=dm_text, parse_mode="HTML")
    except Exception:
        pass

def update_env_admin_ids(new_ids):
    import os
    import re
    env_path = ".env"
    if not os.path.exists(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as f:
        content = f.read()

    ids_str = ",".join(map(str, new_ids))
    if re.search(r"^ADMIN_IDS=.*", content, flags=re.MULTILINE):
        new_content = re.sub(r"^ADMIN_IDS=.*", f"ADMIN_IDS={ids_str}", content, flags=re.MULTILINE)
    else:
        new_content = content.rstrip() + f"\nADMIN_IDS={ids_str}\n"

    with open(env_path, "w", encoding="utf-8") as f:
        f.write(new_content)

def update_env_uploader_ids(new_ids):
    import os
    import re
    env_path = ".env"
    if not os.path.exists(env_path):
        return
    with open(env_path, "r", encoding="utf-8") as f:
        content = f.read()

    ids_str = ",".join(map(str, new_ids))
    if re.search(r"^UPLOADER_IDS=.*", content, flags=re.MULTILINE):
        new_content = re.sub(r"^UPLOADER_IDS=.*", f"UPLOADER_IDS={ids_str}", content, flags=re.MULTILINE)
    else:
        new_content = content.rstrip() + f"\nUPLOADER_IDS={ids_str}\n"

    with open(env_path, "w", encoding="utf-8") as f:
        f.write(new_content)

async def save_dynamic_settings(db: AsyncSession):
    from database.models import GlobalSetting
    from sqlalchemy import select
    
    # Save admins
    admins_str = ",".join(map(str, config.ADMIN_IDS))
    stmt = select(GlobalSetting).where(GlobalSetting.key == "dynamic_admin_ids")
    res = await db.execute(stmt)
    setting = res.scalar_one_or_none()
    if setting:
        setting.value = admins_str
    else:
        db.add(GlobalSetting(key="dynamic_admin_ids", value=admins_str))
        
    # Save uploaders
    uploaders_str = ",".join(map(str, config.UPLOADER_IDS))
    stmt = select(GlobalSetting).where(GlobalSetting.key == "dynamic_uploader_ids")
    res = await db.execute(stmt)
    setting = res.scalar_one_or_none()
    if setting:
        setting.value = uploaders_str
    else:
        db.add(GlobalSetting(key="dynamic_uploader_ids", value=uploaders_str))
        
    await db.commit()

@router.message(Command("makeadmin", ignore_mention=True))
async def cmd_make_admin(message: Message, db: AsyncSession):
    # Only bot owner can use this (first admin ID in config.ADMIN_IDS)
    if not config.ADMIN_IDS or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only the Bot Owner can configure administrators.")
        return

    parts = message.text.split()
    target_id = None
    target_name = None

    if message.reply_to_message:
        target_tg_user = message.reply_to_message.from_user
        target_id = target_tg_user.id
        target_name = target_tg_user.first_name
    else:
        if len(parts) < 2:
            await message.answer("⚠️ Format: `/makeadmin <@username/user_id>` (or reply to a user's message with `/makeadmin`)")
            return
        target_str = parts[1]
        if target_str.isdigit():
            target_id = int(target_str)
            # Try to find in db
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if u:
                target_name = u.nickname
            else:
                try:
                    chat = await message.bot.get_chat(target_id)
                    target_name = chat.first_name
                except Exception:
                    target_name = f"User {target_id}"
        elif target_str.startswith("@"):
            username = target_str.replace("@", "").strip()
            stmt = select(User).where(User.username.ilike(username))
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if not u:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
            target_id = u.id
            target_name = u.nickname
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    # Check if already admin
    if target_id in config.ADMIN_IDS:
        await message.answer(f"ℹ️ **{escape_md(target_name)}** is already a Bot Administrator.")
        return

    # Add to in-memory list
    config.ADMIN_IDS.append(target_id)

    # Save to .env and database
    update_env_admin_ids(config.ADMIN_IDS)
    await save_dynamic_settings(db)

    text = (
        f"👑 **ADMINISTRATOR ADDED** 👑\n"
        f"───────────────\n"
        f"User **{escape_md(target_name)}** `(ID: {target_id})` has been appointed as a Bot Administrator!\n"
        f"───────────────"
    )
    await message.answer(text, parse_mode="Markdown")

@router.message(Command("removeadmin", ignore_mention=True))
async def cmd_remove_admin(message: Message, db: AsyncSession):
    # Only bot owner can use this (first admin ID in config.ADMIN_IDS)
    if not config.ADMIN_IDS or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only the Bot Owner can configure administrators.")
        return

    parts = message.text.split()
    target_id = None
    target_name = None

    if message.reply_to_message:
        target_tg_user = message.reply_to_message.from_user
        target_id = target_tg_user.id
        target_name = target_tg_user.first_name
    else:
        if len(parts) < 2:
            await message.answer("⚠️ Format: `/removeadmin <@username/user_id>` (or reply to a user's message with `/removeadmin`)")
            return
        target_str = parts[1]
        if target_str.isdigit():
            target_id = int(target_str)
            # Try to find in db
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if u:
                target_name = u.nickname
            else:
                try:
                    chat = await message.bot.get_chat(target_id)
                    target_name = chat.first_name
                except Exception:
                    target_name = f"User {target_id}"
        elif target_str.startswith("@"):
            username = target_str.replace("@", "").strip()
            stmt = select(User).where(User.username.ilike(username))
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if not u:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
            target_id = u.id
            target_name = u.nickname
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    # Check if target is a core owner/co-owner/developer
    owner_ids = getattr(config, "OWNER_IDS", [6593485710])
    co_owner_ids = getattr(config, "CO_OWNER_IDS", [8444133687])
    dev_ids = getattr(config, "DEV_IDS", [8984041700])
    if target_id in owner_ids or target_id in co_owner_ids or target_id in dev_ids:
        await message.answer("❌ Denied. You cannot remove a Bot Owner, Co-Owner, or Developer from the administrator list!")
        return

    # Check if not admin
    if target_id not in config.ADMIN_IDS:
        await message.answer(f"⚠️ **{escape_md(target_name)}** is not a Bot Administrator.")
        return

    # Remove from in-memory list
    config.ADMIN_IDS.remove(target_id)

    # Save to .env and database
    update_env_admin_ids(config.ADMIN_IDS)
    await save_dynamic_settings(db)

    text = (
        f"🛡️ **ADMINISTRATOR REMOVED** 🛡️\n"
        f"───────────────\n"
        f"User **{escape_md(target_name)}** `(ID: {target_id})` has been removed from the Bot Administrator list.\n"
        f"───────────────"
    )
    await message.answer(text, parse_mode="Markdown")


@router.message(Command("makeuploader", ignore_mention=True))
async def cmd_make_uploader(message: Message, db: AsyncSession):
    # Only bot owner can use this
    if not config.ADMIN_IDS or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only the Bot Owner can appoint Uploaders.")
        return

    parts = message.text.split()
    target_id = None
    target_name = None

    if message.reply_to_message:
        target_tg_user = message.reply_to_message.from_user
        target_id = target_tg_user.id
        target_name = target_tg_user.first_name
    else:
        if len(parts) < 2:
            await message.answer("⚠️ Format: `/makeuploader <@username/user_id>` (or reply to a user's message with `/makeuploader`)")
            return
        target_str = parts[1]
        if target_str.isdigit():
            target_id = int(target_str)
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if u:
                target_name = u.nickname
            else:
                try:
                    chat = await message.bot.get_chat(target_id)
                    target_name = chat.first_name
                except Exception:
                    target_name = f"User {target_id}"
        elif target_str.startswith("@"):
            username = target_str.replace("@", "").strip()
            stmt = select(User).where(User.username.ilike(username))
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if not u:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
            target_id = u.id
            target_name = u.nickname
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    # Check if already uploader or admin
    if target_id in config.UPLOADER_IDS:
        await message.answer(f"ℹ️ **{escape_md(target_name)}** is already an Uploader.")
        return
    if target_id in config.ADMIN_IDS:
        await message.answer(f"ℹ️ **{escape_md(target_name)}** is already an Admin — they already have full access.")
        return

    # Add to in-memory list
    config.UPLOADER_IDS.append(target_id)

    # Save to .env and database
    update_env_uploader_ids(config.UPLOADER_IDS)
    await save_dynamic_settings(db)

    announcement = (
        f"🎬 **UPLOADER ADDED** 🎬\n"
        f"───────────────\n"
        f"User **{escape_md(target_name)}** `(ID: {target_id})` has been appointed as an Uploader!\n"
        f"───────────────"
    )
    await message.answer(announcement, parse_mode="Markdown")

    # DM the new uploader with their command guide
    dm_text = (
        f"🎬 <b>Welcome, Uploader!</b>\n"
        f"─────────────────────\n\n"
        f"You have been granted <b>Uploader</b> access to <b>PokeEmpire Bot</b>.\n\n"
        f"As an Uploader, you can add and manage Pokémon media (AMV, Art, Dmax, Gmax, Z-Move, Terastal).\n\n"
        f"<b>📋 Your Commands:</b>\n\n"
        f"<b>/setpokemedia &lt;pokemon_name/id&gt;</b>\n"
        f"  Shows a menu to pick which form to update.\n\n"
        f"<b>/setpokemedia &lt;pokemon_id&gt;.&lt;form_index&gt;</b>\n"
        f"  Directly start updating a specific form.\n"
        f"  Then send the photo/video/GIF.\n\n"
        f"<b>📐 Form Index Guide:</b>\n"
        f"  • <code>6.0</code> — Standard Photo\n"
        f"  • <code>6.1</code> — AMV / Art 🎬\n"
        f"  • <code>6.2</code> — Dynamax (Dmax) ⚡\n"
        f"  • <code>6.3</code> — Gigantamax (Gmax) 💥\n"
        f"  • <code>6.4</code> — Z-Move 🌀\n"
        f"  • <code>6.5</code> — Terastal 🔮\n\n"
        f"<b>📌 Examples:</b>\n"
        f"  <code>/setpokemedia charizard</code> → choose form\n"
        f"  <code>/setpokemedia 6.1</code> → update AMV directly\n"
        f"  <code>/setpokemedia 6.2</code> → update Dmax directly\n\n"
        f"<b>/medialist</b>\n"
        f"  View all currently configured Pokémon media IDs.\n\n"
        f"─────────────────────\n"
        f"⚠️ All uploads are announced to the updates channel automatically."
    )
    try:
        await message.bot.send_message(chat_id=target_id, text=dm_text, parse_mode="HTML")
    except Exception:
        await message.answer(f"⚠️ Couldn't DM **{escape_md(target_name)}** — they may not have started the bot yet.", parse_mode="Markdown")


@router.message(Command("removeuploader", ignore_mention=True))
async def cmd_remove_uploader(message: Message, db: AsyncSession):
    # Only bot owner can use this
    if not config.ADMIN_IDS or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only the Bot Owner can remove Uploaders.")
        return

    parts = message.text.split()
    target_id = None
    target_name = None

    if message.reply_to_message:
        target_tg_user = message.reply_to_message.from_user
        target_id = target_tg_user.id
        target_name = target_tg_user.first_name
    else:
        if len(parts) < 2:
            await message.answer("⚠️ Format: `/removeuploader <@username/user_id>` (or reply to a user's message with `/removeuploader`)")
            return
        target_str = parts[1]
        if target_str.isdigit():
            target_id = int(target_str)
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if u:
                target_name = u.nickname
            else:
                try:
                    chat = await message.bot.get_chat(target_id)
                    target_name = chat.first_name
                except Exception:
                    target_name = f"User {target_id}"
        elif target_str.startswith("@"):
            username = target_str.replace("@", "").strip()
            stmt = select(User).where(User.username.ilike(username))
            res = await db.execute(stmt)
            u = res.scalar_one_or_none()
            if not u:
                await message.answer(f"❌ User with username @{username} not found in database.")
                return
            target_id = u.id
            target_name = u.nickname
        else:
            await message.answer("⚠️ Target must be a user ID or @username.")
            return

    if target_id not in config.UPLOADER_IDS:
        await message.answer(f"⚠️ **{escape_md(target_name)}** is not in the Uploader list.")
        return

    config.UPLOADER_IDS.remove(target_id)
    update_env_uploader_ids(config.UPLOADER_IDS)
    await save_dynamic_settings(db)

    text = (
        f"🎬 **UPLOADER REMOVED** 🎬\n"
        f"───────────────\n"
        f"User **{escape_md(target_name)}** `(ID: {target_id})` has been removed from the Uploader list.\n"
        f"───────────────"
    )
    await message.answer(text, parse_mode="Markdown")
    try:
        await message.bot.send_message(
            chat_id=target_id,
            text=(
                f"⚠️ <b>Uploader Access Revoked</b>\n\n"
                f"Your Uploader permissions for <b>PokeEmpire Bot</b> have been removed.\n"
                f"You can no longer use <code>/setpokemedia</code>."
            ),
            parse_mode="HTML"
        )
    except Exception:
        pass


@router.message(Command("spawn", ignore_mention=True))
async def cmd_spawn(message: Message, db: AsyncSession):
    # Ensure command is run in a group chat
    if message.chat.type not in ["group", "supergroup"]:
        await message.answer("⚠️ Wild Pokémon only spawn in group chats! Use `/spawn` inside a group chat.")
        return

    # Enforce Bot Admin / Owner authorization
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Admins & Bot Owner can trigger a manual spawn.")
        return

    parts = message.text.split()
    specified_rarity = None
    if len(parts) >= 2:
        user_id = message.from_user.id if message.from_user else None
        if not user_id or user_id not in config.ADMIN_IDS:
            await message.answer("❌ Denied. Only Bot Owners/Administrators can specify a rarity for manual spawns.")
            return

        rarity_input = parts[1].strip()
        
        # Load dynamic custom rarities from DB
        custom_rarities = await get_all_custom_rarities(db)

        valid_rarities = {"Common", "Uncommon", "Medium", "Rare", "Epic", "Legendary", "Mythical"}
        valid_rarities.update(custom_rarities.keys())

        matching_rarity = None
        for r in valid_rarities:
            if r.lower() == rarity_input.lower():
                matching_rarity = r
                break

        if matching_rarity:
            specified_rarity = matching_rarity
        else:
            await message.answer(f"⚠️ Invalid rarity. Choose from: {', '.join(valid_rarities)}")
            return

    # Trigger a wild encounter spawn in this chat
    from services.spawn_service import SpawnService

    try:
        thread_id = getattr(message, "message_thread_id", None)
        success = await SpawnService.trigger_spawn(db, message.chat.id, message.bot, rarity=specified_rarity, message_thread_id=thread_id)
        if not success:
            await message.answer("❌ Failed to spawn Pokémon. Ensure the bot has permission to send media/messages in this chat.")
    except Exception as err:
        print(f"[MANUAL SPAWN EXCEPTION] chat={message.chat.id} error={err}")
        await message.answer(f"❌ Error executing spawn: `{err}`")

@router.message(Command("spawnchance", ignore_mention=True))
async def cmd_spawn_chance(message: Message):
    user_id = message.from_user.id if message.from_user else 0
    is_owner = bool(user_id and (user_id in config.OWNER_IDS or user_id in getattr(config, "CO_OWNER_IDS", [])))

    parts = message.text.split()
    from utils.settings import load_spawn_settings, save_spawn_settings
    settings = load_spawn_settings()

    if len(parts) < 2:
        # Show current settings
        probs = settings.get("group_rarity_probabilities", {})
        text = (
            "⚙️ <b>GROUP SPAWN CHANCES</b> ⚙️\n"
            "───────────────\n"
            "📈 <b>Current Rarity Probabilities</b>:\n"
            f"• ⚪️ Common: <b>{probs.get('Common', 70)}%</b>\n"
            f"• 🔵 Rare: <b>{probs.get('Rare', 20)}%</b>\n"
            f"• 🟣 Epic: <b>{probs.get('Epic', 7)}%</b>\n"
            f"• 🟡 Legendary: <b>{probs.get('Legendary', 2)}%</b>\n"
            f"• 🔮 Mythical: <b>{probs.get('Mythical', 1)}%</b>\n"
            "───────────────\n"
            "💡 <b>Commands to Configure (Bot Owner)</b>:\n"
            "👉 <code>/spawnchance default</code> — Reset to standard rates\n"
            "👉 <code>/spawnchance &lt;common&gt; &lt;rare&gt; &lt;epic&gt; &lt;legendary&gt; &lt;mythical&gt;</code> — Set custom weights (e.g. <code>/spawnchance 50 30 15 4 1</code>)"
        )
        await message.answer(text, parse_mode="HTML")
        return

    if not is_owner:
        await message.answer("❌ Denied. Only the bot owner can modify global spawn chances.")
        return

    arg = parts[1].lower()
    if arg == "default":
        settings["group_rarity_probabilities"] = {
            "Common": 70,
            "Rare": 20,
            "Epic": 7,
            "Legendary": 2,
            "Mythical": 1
        }
        await save_spawn_settings(settings)
        await message.answer("✅ <b>Reset group spawn chances to default rates (70% Common, 20% Rare, 7% Epic, 2% Legendary, 1% Mythical).</b>", parse_mode="HTML")
    else:
        # Check for 5 integer weights
        if len(parts) < 6:
            await message.answer("⚠️ Format: <code>/spawnchance &lt;common&gt; &lt;rare&gt; &lt;epic&gt; &lt;legendary&gt; &lt;mythical&gt;</code> (e.g. <code>/spawnchance 50 30 15 4 1</code>)", parse_mode="HTML")
            return

        try:
            weights = [int(p) for p in parts[1:6]]
            if any(w < 0 for w in weights) or sum(weights) == 0:
                raise ValueError()
        except ValueError:
            await message.answer("❌ Error: All weights must be non-negative integers, and the total sum must be greater than zero.")
            return

        settings["group_rarity_probabilities"] = {
            "Common": weights[0],
            "Rare": weights[1],
            "Epic": weights[2],
            "Legendary": weights[3],
            "Mythical": weights[4]
        }
        await save_spawn_settings(settings)
        await message.answer(
            f"✅ <b>Updated Group Spawn Chances!</b>\n\n"
            f"• Common: <b>{weights[0]}%</b>\n"
            f"• Rare: <b>{weights[1]}%</b>\n"
            f"• Epic: <b>{weights[2]}%</b>\n"
            f"• Legendary: <b>{weights[3]}%</b>\n"
            f"• Mythical: <b>{weights[4]}%</b>",
        )


# In-memory dictionary to track active pokemon media updates
# Key: user_id, Value: (pokemon_id, form_index)
active_poke_media_updates = {}

@router.message(Command("setpokemedia", ignore_mention=True))
async def cmd_set_poke_media(message: Message, db: AsyncSession):
    if message.chat.type != "private":
        await message.answer("⚠️ This command can only be used in private DMs.")
        return

    # Allow both owner/admins and uploaders
    user_id = message.from_user.id
    is_authorized = user_id in config.ADMIN_IDS or user_id in config.UPLOADER_IDS
    if not is_authorized:
        await message.answer("❌ Denied. Only Bot Admins or Uploaders can configure Pokémon media.")
        return

    parts = message.text.split()
    if len(parts) < 2:
        await message.answer("⚠️ Format: `/setpokemedia <pokemon_name/id>.<form_index>`")
        return

    query = parts[1].lower()

    # Direct assignment: /setpokemedia <id>.<form> <file_id>
    if len(parts) >= 3:
        target_str = parts[1].lower()
        form_index = 1
        if "." in target_str:
            pq, fq = target_str.split(".", 1)
            if fq.isdigit():
                form_index = int(fq)
            target_str = pq

        # Resolve Pokemon
        if target_str.isdigit():
            stmt = select(Pokemon).where(Pokemon.id == int(target_str))
        else:
            stmt = select(Pokemon).where(Pokemon.name.ilike(target_str))
        res = await db.execute(stmt)
        pokemon = res.scalar_one_or_none()
        if not pokemon:
            await message.answer(f"❌ Pokémon '{target_str}' not found.")
            return

        file_id = parts[2]
        media_prefix = "video:" if file_id.startswith("BAA") else "photo:"
        db_media_value = f"{media_prefix}{file_id}"

        # Save
        if form_index == 0:
            pokemon.image_url = file_id
        else:
            from database.models import PokemonFormMedia
            media_stmt = select(PokemonFormMedia).where(
                PokemonFormMedia.pokemon_id == pokemon.id,
                PokemonFormMedia.form_index == form_index
            )
            media_res = await db.execute(media_stmt)
            form_media = media_res.scalar_one_or_none()
            if form_media:
                form_media.media_value = db_media_value
            else:
                db.add(PokemonFormMedia(pokemon_id=pokemon.id, form_index=form_index, media_value=db_media_value))

            # Backwards compatibility
            if form_index == 1:
                pokemon.video_url = file_id
            elif form_index == 2:
                pokemon.dmax_url = file_id
            elif form_index == 3:
                pokemon.gmax_url = file_id
            elif form_index == 4:
                pokemon.zmove_url = file_id
            elif form_index == 5:
                pokemon.terastal_url = file_id

        await db.commit()

        # Post to updates channel if form_index > 0
        by_user = f"@{message.from_user.username}" if message.from_user.username else message.from_user.first_name
        if form_index > 0:
            await post_media_update_to_channel(message.bot, pokemon, form_index, db_media_value, by_user, db)

        await message.answer(
            f"✅ <b>MEDIA UPDATED SUCCESS</b>\n"
            f"───────────────\n"
            f"<blockquote>👾 Pokémon: <b>{pokemon.name.title()}</b>\n"
            f"🎭 Form: <b>Form {form_index}</b>\n"
            f"💾 Saved: <code>{db_media_value}</code>\n"
            f"📢 Announcement sent to {config.UPDATES_CHANNEL}!</blockquote>",
            parse_mode="HTML"
        )
        return

    # parse form_index if they provided e.g. /setpokemedia 6.2 without file_id
    form_index = 1
    target_str = query
    if "." in query:
        pq, fq = query.split(".", 1)
        if fq.isdigit():
            form_index = int(fq)
        target_str = pq

    # Resolve Pokemon for inline options
    if target_str.isdigit():
        stmt = select(Pokemon).where(Pokemon.id == int(target_str))
    else:
        stmt = select(Pokemon).where(Pokemon.name.ilike(target_str))
    res = await db.execute(stmt)
    pokemon = res.scalar_one_or_none()
    if not pokemon:
        await message.answer(f"❌ Pokémon '{target_str}' not found.")
        return

    # If they typed the dot index directly (e.g. /setpokemedia 6.2)
    if "." in parts[1]:
        active_poke_media_updates[message.from_user.id] = (pokemon.id, form_index)
        custom_forms = await get_custom_rarity_forms(db)
        form_names = {
            0: "Standard Photo",
            1: "AMV / Art",
            2: "Dynamax (Dmax)",
            3: "Gigantamax (Gmax)",
            4: "Z-Move",
            5: "Terastal"
        }
        for f_idx, (r_name, r_emoji) in custom_forms.items():
            form_names[f_idx] = f"{r_emoji} {r_name} Form"
            
        name = form_names.get(form_index, f"Form {form_index}")
        await message.answer(
            f"📥 <b>Ready to update {name} media for {pokemon.name.title()}!</b>\n\n"
            f"Please send the photo, video, or animation (GIF) now.",
            parse_mode="HTML"
        )
        return

    # Show inline choices
    builder = InlineKeyboardBuilder()
    builder.button(text="📸 Standard Photo (6.0)", callback_data=f"setpm_0_{pokemon.id}_{message.from_user.id}")
    builder.button(text="🎥 AMV / Art (6.1)", callback_data=f"setpm_1_{pokemon.id}_{message.from_user.id}")
    builder.button(text="⚡ Dynamax Dmax (6.2)", callback_data=f"setpm_2_{pokemon.id}_{message.from_user.id}")
    builder.button(text="💥 Gigantamax Gmax (6.3)", callback_data=f"setpm_3_{pokemon.id}_{message.from_user.id}")
    builder.button(text="🌀 Z-Move (6.4)", callback_data=f"setpm_4_{pokemon.id}_{message.from_user.id}")
    builder.button(text="🔮 Terastal (6.5)", callback_data=f"setpm_5_{pokemon.id}_{message.from_user.id}")
    
    custom_forms = await get_custom_rarity_forms(db)
    for f_idx, (r_name, r_emoji) in custom_forms.items():
        builder.button(text=f"{r_emoji} {r_name} Form (6.{f_idx})", callback_data=f"setpm_{f_idx}_{pokemon.id}_{message.from_user.id}")
        
    builder.adjust(2)

    await message.answer(
        f"⚙️ <b>Configure Media for {pokemon.name.title()} (#{pokemon.id:03d})</b>\n\n"
        f"Choose which media field you would like to set:",
        reply_markup=builder.as_markup(),
        parse_mode="HTML"
    )


@router.callback_query(F.data.startswith("setpm_"))
async def cb_set_poke_media_choice(callback: CallbackQuery, db: AsyncSession):
    parts = callback.data.split("_")
    form_index = int(parts[1])
    pokemon_id = int(parts[2])
    owner_id = int(parts[3])

    if callback.from_user.id != owner_id:
        await callback.answer("❌ Denied.", show_alert=True)
        return

    active_poke_media_updates[owner_id] = (pokemon_id, form_index)

    custom_forms = await get_custom_rarity_forms(db)
    form_names = {
        0: "Standard Photo",
        1: "AMV / Art",
        2: "Dynamax (Dmax)",
        3: "Gigantamax (Gmax)",
        4: "Z-Move",
        5: "Terastal"
    }
    for f_idx, (r_name, r_emoji) in custom_forms.items():
        form_names[f_idx] = f"{r_emoji} {r_name} Form"
        
    name = form_names.get(form_index, f"Form {form_index}")

    await callback.message.edit_text(
        f"📥 <b>Ready to update {name} media!</b>\n\n"
        f"Please send the photo, video, or animation (GIF) now.",
        parse_mode="HTML"
    )
    await callback.answer()


@router.message(F.chat.type == "private", lambda msg: msg.from_user.id in config.ADMIN_IDS or msg.from_user.id in config.UPLOADER_IDS, lambda msg: msg.from_user.id in active_poke_media_updates)
async def on_poke_media_received(message: Message, db: AsyncSession):
    user_id = message.from_user.id
    update_info = active_poke_media_updates.pop(user_id, None)
    if not update_info:
        return

    pokemon_id, form_index = update_info

    media_prefix = "video:"
    media_value = None

    if message.photo:
        media_prefix = "photo:"
        media_value = message.photo[-1].file_id
    elif message.video:
        media_prefix = "video:"
        media_value = message.video.file_id
    elif message.animation:
        media_prefix = "animation:"
        media_value = message.animation.file_id
    elif message.document:
        mime = message.document.mime_type or ""
        media_prefix = "photo:" if mime.startswith("image/") else "video:"
        media_value = message.document.file_id

    if not media_value:
        await message.answer("❌ No valid media detected. Operation cancelled. Please use the command again.")
        return

    stmt = select(Pokemon).where(Pokemon.id == pokemon_id)
    res = await db.execute(stmt)
    pokemon = res.scalar_one_or_none()

    if not pokemon:
        await message.answer("❌ Pokémon no longer exists in database.")
        return

    db_media_value = f"{media_prefix}{media_value}"

    if form_index == 0:
        pokemon.image_url = media_value
    else:
        from database.models import PokemonFormMedia
        media_stmt = select(PokemonFormMedia).where(
            PokemonFormMedia.pokemon_id == pokemon_id,
            PokemonFormMedia.form_index == form_index
        )
        media_res = await db.execute(media_stmt)
        form_media = media_res.scalar_one_or_none()

        if form_media:
            form_media.media_value = db_media_value
        else:
            db.add(PokemonFormMedia(pokemon_id=pokemon_id, form_index=form_index, media_value=db_media_value))

        if form_index == 1:
            pokemon.video_url = media_value
        elif form_index == 2:
            pokemon.dmax_url = media_value
        elif form_index == 3:
            pokemon.gmax_url = media_value
        elif form_index == 4:
            pokemon.zmove_url = media_value
        elif form_index == 5:
            pokemon.terastal_url = media_value

    await db.commit()

    if form_index > 0:
        await save_art_preview(message, db, pokemon_id, form_index, db_media_value)

    by_user = f"@{message.from_user.username}" if message.from_user.username else message.from_user.first_name
    if form_index > 0:
        await post_media_update_to_channel(message.bot, pokemon, form_index, db_media_value, by_user, db)

    await message.answer(
        f"✅ <b>MEDIA UPDATED SUCCESS</b>\n"
        f"───────────────\n"
        f"<blockquote>👾 Pokémon: <b>{pokemon.name.title()}</b>\n"
        f"🎭 Form: <b>Form {form_index}</b>\n"
        f"💾 Saved: <code>{db_media_value}</code>\n"
        f"📢 Announcement sent to {config.UPDATES_CHANNEL}!</blockquote>",
        parse_mode="HTML"
    )


async def save_art_preview(message: Message, db: AsyncSession, pokemon_id: int, form_index: int, media_value: str):
    """Keep a bounded copy of the uploaded photo or Telegram-generated video poster."""
    import logging
    from sqlalchemy.dialects.postgresql import insert
    from database.models import PokemonArtPreview

    poster = not media_value.startswith("photo:")
    source = message.video or message.animation or message.document
    if poster:
        source = getattr(source, "thumbnail", None)
    elif message.photo:
        source = message.photo[-1]
    limit = 4 * 1024 * 1024
    if not source or not source.file_size or source.file_size > limit:
        return
    try:
        stream = await asyncio.wait_for(message.bot.download(source), timeout=12)
        if stream is None:
            return
        with stream:
            stream.seek(0)
            image = stream.read(limit + 1)
        if not image or len(image) > limit:
            return
        values = dict(media_value=media_value, image=image, is_poster=poster)
        # The original upload is already committed. A cache miss must not undo it.
        stmt = insert(PokemonArtPreview).values(pokemon_id=pokemon_id, form_index=form_index, **values)
        async with db.begin_nested():
            await db.execute(stmt.on_conflict_do_update(
                index_elements=["pokemon_id", "form_index"], set_=values
            ))
        await db.commit()
    except Exception as exc:
        logging.getLogger(__name__).warning("Art preview unavailable for %s.%s (%s)",
                                            pokemon_id, form_index, type(exc).__name__)


async def get_media_list_text(db: AsyncSession) -> str:
    from utils.settings import get_custom_cover

    covers = ["start", "xo", "profile", "pokedex"]
    cover_lines = []
    for c in covers:
        media_type, media_value = get_custom_cover(c)
        if media_type and media_value:
            cover_lines.append(f"• <b>{c.upper()} Cover:</b> ({media_type}) <code>{media_value}</code>")
        else:
            cover_lines.append(f"• <b>{c.upper()} Cover:</b> <i>Not set (using default)</i>")

    from database.models import PokemonFormMedia
    stmt = select(PokemonFormMedia, Pokemon).join(Pokemon).order_by(Pokemon.id, PokemonFormMedia.form_index)
    res = await db.execute(stmt)
    records = res.all()

    poke_media = {}
    for pfm, p in records:
        if p not in poke_media:
            poke_media[p] = []
        poke_media[p].append(pfm)

    custom_forms = await get_custom_rarity_forms(db)
    form_names = {
        1: "AMV/Art",
        2: "Dmax",
        3: "Gmax",
        4: "Z-Move",
        5: "Terastal"
    }
    for f_idx, (r_name, r_emoji) in custom_forms.items():
        form_names[f_idx] = r_name

    poke_lines = []
    for p, pfms in poke_media.items():
        details = []
        for pfm in pfms:
            fname = form_names.get(pfm.form_index, f"Form {pfm.form_index}")
            details.append(f"{fname} (.{pfm.form_index}): <code>{pfm.media_value}</code>")

        if details:
            details_str = "\n  - ".join(details)
            poke_lines.append(f"• <b>#{p.id:03d} {p.name.title()}</b>:\n  - {details_str}")

    response = (
        "📋 <b>PokeEmpire Configured Media IDs</b>\n"
        "───────────────────\n\n"
        "<b>🖼️ CUSTOM COVERS</b>\n"
        + "\n".join(cover_lines) + "\n\n"
        "<b>🎨 CUSTOM POKÉMON MEDIA</b>\n"
    )
    if poke_lines:
        response += "\n".join(poke_lines)
    else:
        response += "<i>No custom Pokémon media (photos/AMVs) set yet.</i>"

    return response


@router.message(Command("medialist", ignore_mention=True))
async def cmd_media_list(message: Message, db: AsyncSession):
    if not config.ADMIN_IDS or (message.from_user.id not in config.ADMIN_IDS and message.from_user.id not in config.UPLOADER_IDS):
        await message.answer("❌ Denied. Only Admins or Uploaders can view configured media IDs.")
        return

    text = await get_media_list_text(db)
    await message.answer(text, parse_mode="HTML")


@router.callback_query(F.data == "owner_medialist")
async def cb_owner_medialist(callback: CallbackQuery, db: AsyncSession):
    if callback.from_user.id not in config.ADMIN_IDS and callback.from_user.id not in config.UPLOADER_IDS:
        await callback.answer("❌ Denied. Admin/Uploader only.", show_alert=True)
        return

    text = await get_media_list_text(db)
    await callback.message.answer(text, parse_mode="HTML")
    await callback.answer()


@router.message(Command("emojiid", ignore_mention=True))
async def cmd_emoji_id(message: Message):
    if not config.ADMIN_IDS or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Owner only.")
        return

    if not message.reply_to_message:
        await message.answer("⚠️ Reply to a message containing a custom/premium emoji to get its ID.")
        return

    entities = message.reply_to_message.entities or message.reply_to_message.caption_entities
    if not entities:
        await message.answer("❌ No custom/premium emojis detected in that message.")
        return

    found = False
    for ent in entities:
        if ent.type == "custom_emoji":
            await message.answer(
                f"✨ <b>Custom Emoji Detected!</b>\n\n"
                f"• ID: <code>{ent.custom_emoji_id}</code>\n"
                f"• HTML Tag: <code>&lt;tg-emoji emoji-id=\"{ent.custom_emoji_id}\"&gt;😀&lt;/tg-emoji&gt;</code>",
                parse_mode="HTML"
            )
            found = True
            break

    if not found:
        await message.answer("❌ No Telegram Premium/Custom emojis detected in that message.")


async def post_media_update_to_channel(bot: Bot, pokemon: Pokemon, form_index: int, media_value: str, by_user: str, db: AsyncSession):
    from datetime import datetime, timezone, timedelta

    custom_forms = await get_custom_rarity_forms(db)
    form_names = {
        0: "Standard",
        1: "AMV",
        2: "Dmax",
        3: "Gmax",
        4: "Z-Move",
        5: "Terastal"
    }
    for f_idx, (r_name, r_emoji) in custom_forms.items():
        form_names[f_idx] = r_name
        
    form_name = form_names.get(form_index, f"Form {form_index}")

    rarity_label = form_name
    if form_index == 1:
        if media_value.startswith("photo:"):
            rarity_label = "Art"
        else:
            rarity_label = "AMV"

    media_id = media_value
    media_type = "video"
    if media_value.startswith("video:"):
        media_id = media_value.replace("video:", "")
        media_type = "video"
    elif media_value.startswith("photo:"):
        media_id = media_value.replace("photo:", "")
        media_type = "photo"
    elif media_value.startswith("animation:"):
        media_id = media_value.replace("animation:", "")
        media_type = "animation"
    else:
        if media_value.startswith("http"):
            media_type = "photo"
        else:
            media_type = "video"

    is_img = "✅" if media_type == "photo" else "❌"
    is_vid = "✅" if media_type in ["video", "animation"] else "❌"

    utc_now = datetime.now(timezone.utc)
    ist_time = utc_now + timedelta(hours=5, minutes=30)
    time_str = ist_time.strftime("%d %b %Y, %I:%M %p IST")

    caption = (
        f"✨ <b>NEW POKÉMON MEDIA ADDED!</b>\n\n"
        f"<blockquote>🆔 <b>ID</b>: #{pokemon.id:03d}.{form_index}\n"
        f"📛 <b>Name</b>: {pokemon.name.title()}\n"
        f"📺 <b>Generation</b>: Gen {pokemon.generation}\n"
        f"💎 <b>Rarity</b>: {rarity_label}\n"
        f"🖼️ <b>Image</b>: {is_img}\n"
        f"🎥 <b>Video</b>: {is_vid}\n"
        f"👤 <b>By</b>: {by_user}\n"
        f"⌛ <b>Time</b>: {time_str}</blockquote>"
    )

    try:
        if media_type == "video":
            await bot.send_video(chat_id=config.UPDATES_CHANNEL, video=media_id, caption=caption, parse_mode="HTML")
        elif media_type == "animation":
            await bot.send_animation(chat_id=config.UPDATES_CHANNEL, animation=media_id, caption=caption, parse_mode="HTML")
        else:
            await bot.send_photo(chat_id=config.UPDATES_CHANNEL, photo=media_id, caption=caption, parse_mode="HTML")
    except Exception as e:
        print(f"⚠️ Failed to post update to channel {config.UPDATES_CHANNEL}: {e}")

    try:
        if media_type == "video":
            await bot.send_video(chat_id=config.DATABASE_CHANNEL, video=media_id, caption=caption, parse_mode="HTML")
        elif media_type == "animation":
            await bot.send_animation(chat_id=config.DATABASE_CHANNEL, animation=media_id, caption=caption, parse_mode="HTML")
        else:
            await bot.send_photo(chat_id=config.DATABASE_CHANNEL, photo=media_id, caption=caption, parse_mode="HTML")
    except Exception as e:
        print(f"⚠️ Failed to post update to database channel {config.DATABASE_CHANNEL}: {e}")

@router.message(Command("banword", ignore_mention=True))
async def cmd_ban_word(message: Message):
    if message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only bot administrators can ban words.")
        return

    parts = message.text.split()
    if len(parts) < 2:
        await message.answer("⚠️ Format: `/banword <word>`")
        return

    word = parts[1].strip()
    from utils.ban_words import add_ban_word
    added = add_ban_word(word)

    if added:
        await message.answer(f"✅ Banned word '<b>{html.escape(word)}</b>' has been added to the filter list.", parse_mode="HTML")
    else:
        await message.answer(f"⚠️ Word '<b>{html.escape(word)}</b>' is already banned.", parse_mode="HTML")

@router.message(Command("removebanword", ignore_mention=True))
async def cmd_remove_ban_word(message: Message):
    if message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only bot administrators can manage banned words.")
        return

    parts = message.text.split()
    if len(parts) < 2:
        await message.answer("⚠️ Format: `/removebanword <word>`")
        return

    word = parts[1].strip()
    from utils.ban_words import remove_ban_word
    removed = remove_ban_word(word)

    if removed:
        await message.answer(f"✅ Banned word '<b>{html.escape(word)}</b>' has been removed from the filter list.", parse_mode="HTML")
    else:
        await message.answer(f"⚠️ Word '<b>{html.escape(word)}</b>' was not found in the banned list.", parse_mode="HTML")

@router.message(Command("banwords", ignore_mention=True))
async def cmd_ban_words(message: Message):
    if message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only bot administrators can check banned words.")
        return

    from utils.ban_words import load_ban_words
    words = load_ban_words()
    if not words:
        await message.answer("📋 No words are currently banned.")
        return

    word_list = "\n".join([f"• <code>{html.escape(w)}</code>" for w in words])
    await message.answer(
        f"📋 <b>BANNED WORDS LIST</b>\n"
        f"───────────────\n"
        f"{word_list}\n"
        f"───────────────",
        parse_mode="HTML"
    )

async def send_or_edit_panel(event: Message | CallbackQuery, db: AsyncSession, owner_name: str):
    from sqlalchemy import func
    
    u_count = await db.execute(select(func.count(User.id)))
    total_users = u_count.scalar() or 0

    c_count = await db.execute(select(func.count(UserPokemon.id)))
    total_catches = c_count.scalar() or 0

    s_count = await db.execute(select(func.count(ActiveSpawn.chat_id)))
    active_spawns = s_count.scalar() or 0

    coins_sum = await db.execute(select(func.sum(User.coins)))
    total_coins = coins_sum.scalar() or 0

    shiny_count = await db.execute(select(func.count(UserPokemon.id)).where(UserPokemon.is_shiny == True))
    total_shinies = shiny_count.scalar() or 0

    text = (
        f"👑 <b>EXECUTIVE OWNER PANEL</b> 👑\n"
        f"💎 <i>System Analytics & Control Center</i>\n"
        f"───────────────\n"
        f"👤 Creator: <b>{html.escape(owner_name)}</b>\n\n"
        f"<blockquote>📊 <b>EMPIRE METRICS</b>\n"
        f"• 👥 Trainers: <code>{total_users:,}</code>\n"
        f"• ⚡ Catches: <code>{total_catches:,}</code> (✨ <code>{total_shinies:,}</code>)\n"
        f"• 💰 Economy: <code>{total_coins:,} coins</code>\n"
        f"• 🌳 Spawns: <code>{active_spawns:,} active</code></blockquote>\n\n"
        f"<blockquote>⚡ <b>EXECUTIVE SHORTCUTS</b>\n"
        f"• <code>/spawn [rarity]</code> | <code>/spawnchance</code>\n"
        f"• <code>/giftcoins</code> | <code>/deletecoins</code> | <code>/balance</code>\n"
        f"• <code>/giftpokemon</code> | <code>/gen</code> | <code>/addadmin</code></blockquote>\n"
        f"───────────────"
    )

    builder = InlineKeyboardBuilder()
    builder.row(
        InlineKeyboardButton(text="👥 Browse Players", callback_data="panel_players_1"),
        InlineKeyboardButton(text="🏆 Wealth Ranks", callback_data="panel_wealth_1")
    )
    builder.row(
        InlineKeyboardButton(text="⚡ Trigger Spawn", callback_data="panel_spawn_prompt"),
        InlineKeyboardButton(text="🎫 Redeem Codes", callback_data="panel_gen_prompt")
    )
    builder.row(
        InlineKeyboardButton(text="👑 Manage Admins", callback_data="owner_adminlist"),
        InlineKeyboardButton(text="📋 Custom Media", callback_data="owner_medialist")
    )
    builder.row(InlineKeyboardButton(text="🔙 Back to Hub Menu", callback_data="dm_home"))

    if isinstance(event, Message):
        await event.answer(text, reply_markup=builder.as_markup(), parse_mode="HTML")
    else:
        try:
            await event.message.edit_caption(caption=text, reply_markup=builder.as_markup(), parse_mode="HTML")
        except Exception:
            try:
                await event.message.edit_text(text, reply_markup=builder.as_markup(), parse_mode="HTML")
            except Exception:
                try:
                    await event.message.answer(text, reply_markup=builder.as_markup(), parse_mode="HTML")
                except Exception:
                    pass
        await event.answer()

@router.message(Command("panel", "p", "ownerpanel", "adminpanel", "control", "admin", ignore_mention=True))
async def cmd_owner_panel(message: Message, db: AsyncSession):
    try:
        owner_name = message.from_user.first_name if message.from_user else "Creator"
        await send_or_edit_panel(message, db, owner_name)
    except Exception as e:
        print(f"Error in cmd_owner_panel: {e}")

@router.callback_query(F.data == "owner_panel")
async def cb_owner_panel(callback: CallbackQuery, db: AsyncSession):
    owner_name = callback.from_user.first_name if callback.from_user else "Creator"
    await send_or_edit_panel(callback, db, owner_name)

@router.callback_query(F.data.startswith("panel_players_"))
async def cb_panel_players(callback: CallbackQuery, db: AsyncSession):
    page = int(callback.data.replace("panel_players_", ""))
    per_page = 5

    count_res = await db.execute(select(func.count(User.id)))
    total_users = count_res.scalar() or 0
    max_pages = max(1, (total_users + per_page - 1) // per_page)
    page = max(1, min(page, max_pages))

    offset = (page - 1) * per_page
    stmt = select(User).order_by(User.id).offset(offset).limit(per_page)
    res = await db.execute(stmt)
    users = res.scalars().all()

    lines = [f"👥 <b>ALL TRAINERS DIRECTORY (Page {page}/{max_pages})</b>\n───────────────────────────────"]
    
    for u in users:
        u_name = html.escape(u.nickname or u.username or "Trainer")
        u_handle = f" (@{html.escape(u.username)})" if u.username else ""
        
        c_stmt = select(func.count(UserPokemon.id)).where(UserPokemon.user_id == u.id)
        c_res = await db.execute(c_stmt)
        u_catches = c_res.scalar() or 0

        lines.append(
            f"• 👤 <b>{u_name}</b>{u_handle}\n"
            f"  └ 🆔 <code>{u.id}</code> | 💰 <code>{u.coins:,}</code> coins | 🎒 <code>{u_catches:,}</code> caught"
        )

    lines.append("───────────────────────────────")
    text = "\n\n".join(lines)

    builder = InlineKeyboardBuilder()
    nav_btns = []
    if page > 1:
        nav_btns.append(InlineKeyboardButton(text="◀️ Prev", callback_data=f"panel_players_{page-1}"))
    if page < max_pages:
        nav_btns.append(InlineKeyboardButton(text="Next ➡️", callback_data=f"panel_players_{page+1}"))
    if nav_btns:
        builder.row(*nav_btns)
    builder.row(InlineKeyboardButton(text="🔙 Back to Executive Panel", callback_data="owner_panel"))

    try:
        await callback.message.edit_caption(caption=text, reply_markup=builder.as_markup(), parse_mode="HTML")
    except Exception:
        try:
            await callback.message.edit_text(text, reply_markup=builder.as_markup(), parse_mode="HTML")
        except Exception:
            try:
                await callback.message.answer(text, reply_markup=builder.as_markup(), parse_mode="HTML")
            except Exception:
                pass
    await callback.answer()

@router.callback_query(F.data.startswith("panel_wealth_"))
async def cb_panel_wealth(callback: CallbackQuery, db: AsyncSession):
    page = int(callback.data.replace("panel_wealth_", ""))
    per_page = 5

    count_res = await db.execute(select(func.count(User.id)))
    total_users = count_res.scalar() or 0
    max_pages = max(1, (total_users + per_page - 1) // per_page)
    page = max(1, min(page, max_pages))

    offset = (page - 1) * per_page
    stmt = select(User).order_by(User.coins.desc()).offset(offset).limit(per_page)
    res = await db.execute(stmt)
    users = res.scalars().all()

    lines = [f"🏆 <b>WEALTHY TRAINERS RANKINGS (Page {page}/{max_pages})</b>\n───────────────────────────────"]
    
    medals = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"]
    for idx, u in enumerate(users):
        rank_idx = offset + idx
        medal = medals[rank_idx] if rank_idx < len(medals) else f"{rank_idx+1}."
        u_name = html.escape(u.nickname or u.username or "Trainer")
        lines.append(f"{medal} 👤 <b>{u_name}</b> (<code>{u.id}</code>)\n   └ 💰 Balance: <b>{u.coins:,} coins</b>")

    lines.append("───────────────────────────────")
    text = "\n\n".join(lines)

    builder = InlineKeyboardBuilder()
    nav_btns = []
    if page > 1:
        nav_btns.append(InlineKeyboardButton(text="◀️ Prev", callback_data=f"panel_wealth_{page-1}"))
    if page < max_pages:
        nav_btns.append(InlineKeyboardButton(text="Next ➡️", callback_data=f"panel_wealth_{page+1}"))
    if nav_btns:
        builder.row(*nav_btns)
    builder.row(InlineKeyboardButton(text="🔙 Back to Executive Panel", callback_data="owner_panel"))

    try:
        await callback.message.edit_caption(caption=text, reply_markup=builder.as_markup(), parse_mode="HTML")
    except Exception:
        try:
            await callback.message.edit_text(text, reply_markup=builder.as_markup(), parse_mode="HTML")
        except Exception:
            try:
                await callback.message.answer(text, reply_markup=builder.as_markup(), parse_mode="HTML")
            except Exception:
                pass
    await callback.answer()

@router.callback_query(F.data == "panel_spawn_prompt")
async def cb_panel_spawn_prompt(callback: CallbackQuery):
    await callback.answer("👉 Use /spawn or /spawn <rarity> in any group chat to trigger a wild encounter!", show_alert=True)

@router.callback_query(F.data == "panel_gen_prompt")
async def cb_panel_gen_prompt(callback: CallbackQuery):
    await callback.answer("👉 Use /gen <code_name> <usage_limit> <coins|pokemon_id> <value> to generate a redeem code!", show_alert=True)

@router.message(Command("addform", "newform", "addrarity", "newrarity", ignore_mention=True))
async def cmd_add_form(message: Message, db: AsyncSession):
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Owner/Administrators can configure new forms.")
        return

    parts = message.text.split()
    if len(parts) < 3:
        await message.answer(
            "⚠️ <b>Usage:</b>\n"
            "<code>/addform &lt;FormName&gt; &lt;Emoji&gt;</code>\n\n"
            "Format requirements:\n"
            "• FormName: <b>TitleCase Alphanumeric only</b> (e.g. <code>Divine</code>, <code>Galar</code>, <code>Shiny</code>)\n"
            "• Emoji: A valid emoji symbol (e.g. 🔱, ❄️, ✨)",
            parse_mode="HTML"
        )
        return

    rarity_name = parts[1].strip()
    rarity_emoji = parts[2].strip()

    if not rarity_name.isalnum():
        await message.answer("❌ Invalid format! The FormName must be alphanumeric only.")
        return

    rarity_name = rarity_name[0].upper() + rarity_name[1:]

    from database.models import GlobalSetting
    import json

    stmt = select(GlobalSetting).where(GlobalSetting.key == "custom_rarities")
    res = await db.execute(stmt)
    setting = res.scalar_one_or_none()

    custom_rarities = {}
    if setting and setting.value:
        try:
            custom_rarities = json.loads(setting.value)
        except Exception:
            pass

    custom_rarities[rarity_name] = rarity_emoji
    val_str = json.dumps(custom_rarities)

    if setting:
        setting.value = val_str
    else:
        setting = GlobalSetting(key="custom_rarities", value=val_str)
        db.add(setting)
    
    await db.commit()

    from utils.settings import global_settings_cache
    global_settings_cache["custom_rarities"] = val_str

    for uploader_id in config.UPLOADER_IDS:
        try:
            await message.bot.send_message(
                chat_id=uploader_id,
                text=(
                    f"🔔 <b>New Pokémon Form Created!</b>\n"
                    f"A new custom Pokémon form is now active:\n"
                    f"• 🎭 <b>Form</b>: {rarity_name}\n"
                    f"• 🎭 <b>Emoji</b>: {rarity_emoji}\n\n"
                    f"You can now upload media for this form."
                ),
                parse_mode="HTML"
            )
        except Exception:
            pass

    await message.answer(
        f"✅ <b>FORM ADDED SUCCESSFULLY</b>\n"
        f"───────────────\n"
        f"• 🎭 Form: <b>{rarity_name}</b>\n"
        f"• 🎭 Emoji: {rarity_emoji}\n\n"
        f"Uploader list has been notified.",
        parse_mode="HTML"
    )

active_pokemon_additions = {}

@router.message(Command("cancel", ignore_mention=True))
async def cmd_cancel_addition(message: Message):
    if not message.from_user:
        return
    user_id = message.from_user.id
    if user_id in active_pokemon_additions:
        active_pokemon_additions.pop(user_id, None)
        await message.answer("❌ Pokémon registration cancelled.")
    else:
        await message.answer("❌ No active registration flow to cancel.")

@router.message(F.chat.type == "private", F.from_user.id.in_(config.ADMIN_IDS), lambda msg: msg.from_user and msg.from_user.id in active_pokemon_additions)
async def process_pokemon_addition(message: Message, db: AsyncSession):
    user_id = message.from_user.id
    data = active_pokemon_additions[user_id]
    step = data.get("step")

    if step == "id":
        text = message.text.strip() if message.text else ""
        if not text.isdigit():
            await message.answer("❌ Invalid ID! Please reply with a valid integer ID (or type `/cancel`):")
            return
        poke_id = int(text)
        
        from database.models import Pokemon
        stmt = select(Pokemon).where(Pokemon.id == poke_id)
        res = await db.execute(stmt)
        if res.scalar_one_or_none():
            await message.answer(f"❌ A Pokémon with ID {poke_id} already exists! Please send a different ID (or type `/cancel`):")
            return
        
        data["id"] = poke_id
        data["step"] = "name"
        await message.answer(
            "📥 <b>[2/5] Register New Pokémon</b>\n"
            "Please reply with the <b>Pokémon Name</b> (lowercase, e.g. <code>chikorita</code>):",
            parse_mode="HTML"
        )

    elif step == "name":
        text = message.text.strip().lower() if message.text else ""
        import re
        if not text or not re.match(r'^[a-zA-Z0-9_\-\(\)]+$', text):
            await message.answer("❌ Invalid Name! Please reply with a valid name (or type `/cancel`):")
            return
        
        from database.models import Pokemon
        stmt = select(Pokemon).where(Pokemon.name == text)
        res = await db.execute(stmt)
        if res.scalar_one_or_none():
            await message.answer(f"❌ A Pokémon named '{text}' already exists! Please send a different name (or type `/cancel`):")
            return

        data["name"] = text
        data["step"] = "rarity"
        
        custom_rarities = await get_all_custom_rarities(db)
        valid_rarities = ["Common", "Uncommon", "Medium", "Rare", "Epic", "Legendary", "Mythical", "Limited", "Limited Edition"]
        valid_rarities.extend(custom_rarities.keys())

        await message.answer(
            f"📥 <b>[3/5] Register New Pokémon</b>\n"
            f"Please reply with the <b>Rarity</b> (e.g. <code>{', '.join(valid_rarities[:5])}</code>, or custom one):",
            parse_mode="HTML"
        )

    elif step == "rarity":
        text = message.text.strip() if message.text else ""
        
        custom_rarities = await get_all_custom_rarities(db)
        valid_rarities = {"Common", "Uncommon", "Medium", "Rare", "Epic", "Legendary", "Mythical", "Limited", "Limited Edition"}
        valid_rarities.update(custom_rarities.keys())

        matching_rarity = None
        for r in valid_rarities:
            if r.lower() == text.lower():
                matching_rarity = r
                break

        if not matching_rarity:
            await message.answer(f"❌ Invalid rarity! Choose from: {', '.join(valid_rarities)} (or type `/cancel`):")
            return

        data["rarity"] = matching_rarity
        data["step"] = "generation"
        await message.answer(
            "📥 <b>[4/5] Register New Pokémon</b>\n"
            "Please reply with the <b>Generation</b> index (1 to 9):",
            parse_mode="HTML"
        )

    elif step == "generation":
        text = message.text.strip() if message.text else ""
        if not text.isdigit() or not (1 <= int(text) <= 9):
            await message.answer("❌ Invalid Generation! Please reply with an integer between 1 and 9 (or type `/cancel`):")
            return
        
        data["generation"] = int(text)
        data["step"] = "pic"
        await message.answer(
            "📥 <b>[5/5] Register New Pokémon</b>\n"
            "📸 <b>Please send/upload the Pokémon picture!</b> (Attach a photo, image, or video file):",
            parse_mode="HTML"
        )

    elif step == "pic":
        file_id = None
        video_url = None
        
        if message.photo:
            file_id = message.photo[-1].file_id
        elif message.document and message.document.mime_type and message.document.mime_type.startswith("image/"):
            file_id = message.document.file_id
        elif message.video:
            video_url = message.video.file_id
            file_id = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/1.png"
        elif message.animation:
            video_url = message.animation.file_id
            file_id = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/1.png"
        else:
            await message.answer("❌ Please upload/send an actual photo, video, or document file (or type `/cancel`):")
            return

        pokemon_id = data["id"]
        name = data["name"]
        rarity = data["rarity"]
        generation = data["generation"]
        image_url = file_id

        active_pokemon_additions.pop(user_id, None)

        from database.models import Pokemon
        pokemon = Pokemon(
            id=pokemon_id,
            name=name,
            rarity=rarity,
            generation=generation,
            image_url=image_url,
            video_url=video_url
        )
        db.add(pokemon)
        await db.commit()

        r_emoji = get_rarity_emoji(rarity)
        caption = (
            f"✨ <b>NEW POKÉMON REGISTERED!</b>\n\n"
            f"<blockquote>🆔 <b>ID</b>: #{pokemon_id:03d}\n"
            f"📛 <b>Name</b>: {name.title()}\n"
            f"📺 <b>Generation</b>: Gen {generation}\n"
            f"💎 <b>Rarity</b>: {r_emoji} {rarity}\n"
            f"👤 <b>Added By</b>: {message.from_user.first_name if message.from_user else 'Creator'}</blockquote>"
        )

        try:
            if video_url:
                await message.bot.send_video(chat_id=config.DATABASE_CHANNEL, video=video_url, caption=caption, parse_mode="HTML")
            else:
                await message.bot.send_photo(chat_id=config.DATABASE_CHANNEL, photo=image_url, caption=caption, parse_mode="HTML")
        except Exception as channel_err:
            print(f"⚠️ Failed to post new pokemon announcement to DATABASE_CHANNEL: {channel_err}")

        try:
            if video_url:
                await message.bot.send_video(chat_id=config.UPDATES_CHANNEL, video=video_url, caption=caption, parse_mode="HTML")
            else:
                await message.bot.send_photo(chat_id=config.UPDATES_CHANNEL, photo=image_url, caption=caption, parse_mode="HTML")
        except Exception as channel_err:
            print(f"⚠️ Failed to post new pokemon announcement to UPDATES_CHANNEL: {channel_err}")

        await message.answer(
            f"✅ <b>POKÉMON ADDED SUCCESSFULLY</b>\n"
            f"───────────────\n"
            f"• 👾 Pokémon: <b>{name.title()}</b> (ID: #{pokemon_id})\n"
            f"• 💎 Rarity: {r_emoji} <b>{rarity}</b>\n\n"
            f"Registered and announced to database channel.",
            parse_mode="HTML"
        )


@router.message(Command("addpokemon", "newpokemon", ignore_mention=True))
async def cmd_add_pokemon(message: Message, db: AsyncSession):
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Owner/Administrators can register new Pokémon.")
        return

    parts = message.text.split()
    if len(parts) >= 6:
        try:
            pokemon_id = int(parts[1])
            name = parts[2].strip().lower()
            rarity_input = parts[3].strip()
            generation = int(parts[4])
            image_url = parts[5].strip()
            video_url = parts[6].strip() if len(parts) >= 7 else None
        except ValueError:
            await message.answer("❌ Validation error: Check that ID and Generation are integers.")
            return

        import re
        if not re.match(r'^[a-zA-Z0-9_\-\(\)]+$', name):
            await message.answer("❌ Invalid Name format! Allowed characters are letters, numbers, hyphens -, underscores _, and parentheses ().")
            return

        custom_rarities = await get_all_custom_rarities(db)
        valid_rarities = {"Common", "Uncommon", "Medium", "Rare", "Epic", "Legendary", "Mythical", "Limited", "Limited Edition"}
        valid_rarities.update(custom_rarities.keys())

        matching_rarity = None
        for r in valid_rarities:
            if r.lower() == rarity_input.lower():
                matching_rarity = r
                break

        if not matching_rarity:
            await message.answer(f"❌ Invalid rarity '{rarity_input}'. Choose from: {', '.join(valid_rarities)}")
            return

        from database.models import Pokemon

        stmt = select(Pokemon).where((Pokemon.id == pokemon_id) | (Pokemon.name == name))
        res = await db.execute(stmt)
        if res.scalar_one_or_none():
            await message.answer(f"❌ A Pokémon with ID {pokemon_id} or Name '{name}' already exists.")
            return

        pokemon = Pokemon(
            id=pokemon_id,
            name=name,
            rarity=matching_rarity,
            generation=generation,
            image_url=image_url,
            video_url=video_url
        )
        db.add(pokemon)
        await db.commit()

        r_emoji = get_rarity_emoji(matching_rarity)
        caption = (
            f"✨ <b>NEW POKÉMON REGISTERED!</b>\n\n"
            f"<blockquote>🆔 <b>ID</b>: #{pokemon_id:03d}\n"
            f"📛 <b>Name</b>: {name.title()}\n"
            f"📺 <b>Generation</b>: Gen {generation}\n"
            f"💎 <b>Rarity</b>: {r_emoji} {matching_rarity}\n"
            f"👤 <b>Added By</b>: {message.from_user.first_name if message.from_user else 'Creator'}</blockquote>"
        )

        try:
            if video_url:
                await message.bot.send_video(chat_id=config.DATABASE_CHANNEL, video=video_url, caption=caption, parse_mode="HTML")
            else:
                await message.bot.send_photo(chat_id=config.DATABASE_CHANNEL, photo=image_url, caption=caption, parse_mode="HTML")
        except Exception as channel_err:
            print(f"⚠️ Failed to post new pokemon announcement to DATABASE_CHANNEL: {channel_err}")

        try:
            if video_url:
                await message.bot.send_video(chat_id=config.UPDATES_CHANNEL, video=video_url, caption=caption, parse_mode="HTML")
            else:
                await message.bot.send_photo(chat_id=config.UPDATES_CHANNEL, photo=image_url, caption=caption, parse_mode="HTML")
        except Exception as channel_err:
            print(f"⚠️ Failed to post new pokemon announcement to UPDATES_CHANNEL: {channel_err}")

        await message.answer(
            f"✅ <b>POKÉMON ADDED SUCCESSFULLY</b>\n"
            f"───────────────\n"
            f"• 👾 Pokémon: <b>{name.title()}</b> (ID: #{pokemon_id})\n"
            f"• 💎 Rarity: {r_emoji} <b>{matching_rarity}</b>\n\n"
            f"Registered and announced to database channel.",
            parse_mode="HTML"
        )
    else:
        if message.chat.type != "private":
            await message.answer("⚠️ Interactive Pokémon registration is only supported in private DM with the bot. Please start the flow there!")
            return

        active_pokemon_additions[message.from_user.id] = {"step": "id"}
        await message.answer(
            "📥 <b>[1/5] Register New Pokémon</b>\n"
            "Please reply with the <b>Pokémon ID</b> (e.g. <code>152</code>):",
            parse_mode="HTML"
        )


@router.message(Command("syncdatabase", "syncdb", ignore_mention=True))
async def cmd_sync_database(message: Message, db: AsyncSession):
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Owner/Administrators can trigger database synchronization.")
        return

    progress_msg = await message.answer("⏳ <b>Database sync started...</b>\nFetching records...", parse_mode="HTML")

    from database.models import Pokemon, PokemonFormMedia
    
    stmt = select(Pokemon).order_by(Pokemon.id)
    res = await db.execute(stmt)
    pokemon_list = res.scalars().all()

    sent_count = 0
    total_count = len(pokemon_list)

    for p in pokemon_list:
        r_emoji = get_rarity_emoji(p.rarity)
        caption = (
            f"✨ <b>NEW POKÉMON REGISTERED!</b>\n\n"
            f"<blockquote>🆔 <b>ID</b>: #{p.id:03d}\n"
            f"📛 <b>Name</b>: {p.name.title()}\n"
            f"📺 <b>Generation</b>: Gen {p.generation}\n"
            f"💎 <b>Rarity</b>: {r_emoji} {p.rarity}\n"
            f"👤 <b>Added By</b>: Database Sync</blockquote>"
        )
        try:
            if p.video_url and not p.video_url.startswith("photo:"):
                clean_vid = p.video_url.replace("video:", "")
                await message.bot.send_video(chat_id=config.DATABASE_CHANNEL, video=clean_vid, caption=caption, parse_mode="HTML")
            else:
                clean_img = p.image_url.replace("photo:", "")
                await message.bot.send_photo(chat_id=config.DATABASE_CHANNEL, photo=clean_img, caption=caption, parse_mode="HTML")
            
            sent_count += 1
            if sent_count % 10 == 0:
                await progress_msg.edit_text(f"⏳ <b>Database sync...</b>\nSent {sent_count}/{total_count} Pokémon entries.", parse_mode="HTML")
            
            await asyncio.sleep(0.5)
        except Exception as e:
            print(f"⚠️ Sync failed for Pokémon #{p.id}: {e}")

    stmt = select(PokemonFormMedia, Pokemon).join(Pokemon).order_by(Pokemon.id, PokemonFormMedia.form_index)
    res = await db.execute(stmt)
    media_records = res.all()

    media_sent = 0
    for pfm, p in media_records:
        media_id = pfm.media_value
        media_type = "video"
        if pfm.media_value.startswith("video:"):
            media_id = pfm.media_value.replace("video:", "")
            media_type = "video"
        elif pfm.media_value.startswith("photo:"):
            media_id = pfm.media_value.replace("photo:", "")
            media_type = "photo"
        elif pfm.media_value.startswith("animation:"):
            media_id = pfm.media_value.replace("animation:", "")
            media_type = "animation"
        else:
            if pfm.media_value.startswith("http"):
                media_type = "photo"

        is_img = "✅" if media_type == "photo" else "❌"
        is_vid = "✅" if media_type in ["video", "animation"] else "❌"

        custom_forms = await get_custom_rarity_forms(db)
        form_names = {1: "AMV/Art", 2: "Dmax", 3: "Gmax", 4: "Z-Move", 5: "Terastal"}
        for f_idx, (r_name, r_emoji) in custom_forms.items():
            form_names[f_idx] = r_name
        rarity_label = form_names.get(pfm.form_index, f"Form {pfm.form_index}")
        if pfm.form_index == 1 and pfm.media_value.startswith("photo:"):
            rarity_label = "Art"

        caption = (
            f"✨ <b>NEW POKÉMON MEDIA ADDED!</b>\n\n"
            f"<blockquote>🆔 <b>ID</b>: #{p.id:03d}.{pfm.form_index}\n"
            f"📛 <b>Name</b>: {p.name.title()}\n"
            f"📺 <b>Generation</b>: Gen {p.generation}\n"
            f"💎 <b>Rarity</b>: {rarity_label}\n"
            f"🖼️ <b>Image</b>: {is_img}\n"
            f"🎥 <b>Video</b>: {is_vid}\n"
            f"👤 <b>By</b>: Database Sync</blockquote>"
        )
        try:
            if media_type == "video":
                await message.bot.send_video(chat_id=config.DATABASE_CHANNEL, video=media_id, caption=caption, parse_mode="HTML")
            elif media_type == "animation":
                await message.bot.send_animation(chat_id=config.DATABASE_CHANNEL, animation=media_id, caption=caption, parse_mode="HTML")
            else:
                await message.bot.send_photo(chat_id=config.DATABASE_CHANNEL, photo=media_id, caption=caption, parse_mode="HTML")
            
            media_sent += 1
            await asyncio.sleep(0.5)
        except Exception as e:
            print(f"⚠️ Sync failed for media #{p.id}.{pfm.form_index}: {e}")

    await progress_msg.edit_text(
        f"✅ <b>DATABASE SYNC COMPLETE</b>\n"
        f"───────────────\n"
        f"• 👾 Pokémon entries sent: <b>{sent_count}</b>\n"
        f"• 🎨 Custom form media sent: <b>{media_sent}</b>\n\n"
        f"All database items synchronized successfully.",
        parse_mode="HTML"
    )

@router.message(Command("grps", ignore_mention=True))
async def cmd_grps(message: Message, db: AsyncSession):
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Owners can use this command.")
        return

    stmt = select(GroupSetting.chat_id)
    res = await db.execute(stmt)
    chat_ids = res.scalars().all()

    if not chat_ids:
        await message.answer("📭 The bot is not currently in any groups.")
        return

    progress_msg = await message.answer(
        f"⏳ Fetching info for <b>{len(chat_ids)}</b> groups...", parse_mode="HTML"
    )

    lines = []
    active = 0
    for chat_id in chat_ids:
        try:
            chat = await message.bot.get_chat(chat_id)
            name = html.escape(chat.title or "Unnamed Group")
            link = None
            if chat.username:
                link = f"https://t.me/{chat.username}"
            elif chat.invite_link:
                link = chat.invite_link
            else:
                try:
                    link_obj = await message.bot.create_chat_invite_link(chat_id)
                    link = link_obj.invite_link
                except Exception:
                    link = None

            if link:
                lines.append(f"• <a href=\"{link}\">{name}</a>")
            else:
                lines.append(f"• {name} (<code>{chat_id}</code>)")
            active += 1
        except Exception:
            lines.append(f"• ❌ <code>{chat_id}</code> (inaccessible)")

    text = (
        f"🌐 <b>Bot Groups List</b>\n"
        f"───────────────\n"
        f"<blockquote>👥 Total Groups: <b>{active}/{len(chat_ids)}</b></blockquote>\n\n"
        + "\n".join(lines)
    )

    if len(text) > 4000:
        await progress_msg.delete()
        chunk = f"🌐 <b>Bot Groups ({active} groups)</b>\n───────────────\n"
        for line in lines:
            if len(chunk) + len(line) + 1 > 4000:
                await message.answer(chunk, parse_mode="HTML", disable_web_page_preview=True)
                chunk = ""
            chunk += line + "\n"
        if chunk:
            await message.answer(chunk, parse_mode="HTML", disable_web_page_preview=True)
    else:
        await progress_msg.edit_text(text, parse_mode="HTML", disable_web_page_preview=True)

_spam_state: dict = {}

@router.message(Command("spam", ignore_mention=True))
async def cmd_spam_start(message: Message, db: AsyncSession):
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("Denied. Only Bot Owners can use this command.")
        return

    parts = message.text.split(maxsplit=2)

    # Option A: Direct command `/spam <count> [text]` OR replying to a message with `/spam <count>`
    if len(parts) > 1 and parts[1].isdigit():
        count = int(parts[1])
        if not (1 <= count <= 500):
            await message.answer("⚠️ Count must be between 1 and 500.")
            return

        chat_id = message.chat.id
        msg_text = None
        reply_to_copy = None

        if len(parts) > 2:
            msg_text = parts[2]
        elif message.reply_to_message:
            reply_to_copy = message.reply_to_message
        else:
            await message.answer(
                "⚠️ <b>Provide message or reply:</b>\n"
                "• <code>/spam &lt;count&gt; &lt;your_message&gt;</code>\n"
                "• Reply to any message/media with <code>/spam &lt;count&gt;</code>\n"
                "<i>(Count up to 500)</i>",
                parse_mode="HTML"
            )
            return

        status_msg = await message.answer(f"🚀 Sending <b>{count}</b> messages...", parse_mode="HTML")
        sent = 0
        failed = 0
        for i in range(count):
            try:
                if reply_to_copy:
                    await message.bot.copy_message(
                        chat_id=chat_id,
                        from_chat_id=message.chat.id,
                        message_id=reply_to_copy.message_id
                    )
                else:
                    await message.bot.send_message(chat_id=chat_id, text=msg_text)
                sent += 1
                await asyncio.sleep(0.3)
            except Exception as e:
                failed += 1
                print(f"Spam send failed [{i+1}/{count}]: {e}")

        try:
            await status_msg.edit_text(
                f"<b>Spam Complete!</b>\n"
                f"<blockquote>Sent: <b>{sent}</b>\n"
                f"Failed: <b>{failed}</b></blockquote>",
                parse_mode="HTML"
            )
        except Exception:
            await message.answer(
                f"<b>Spam Complete!</b>\n"
                f"<blockquote>Sent: <b>{sent}</b>\n"
                f"Failed: <b>{failed}</b></blockquote>",
                parse_mode="HTML"
            )
        return

    # Option B: Interactive Spam Wizard
    stmt = select(GroupSetting.chat_id)
    res = await db.execute(stmt)
    chat_ids = res.scalars().all()

    if not chat_ids:
        await message.answer("The bot is not in any registered groups.")
        return

    builder = InlineKeyboardBuilder()
    fetched = []
    for chat_id in chat_ids:
        try:
            chat = await message.bot.get_chat(chat_id)
            name = (chat.title or "Unnamed")[:30]
            fetched.append((chat_id, name))
        except Exception:
            pass

    for chat_id, name in fetched:
        builder.button(text=f"[GRP] {name}", callback_data=f"spam_grp_{chat_id}")
    builder.adjust(1)
    builder.row(InlineKeyboardButton(text="Cancel", callback_data="spam_cancel"))

    _spam_state[message.from_user.id] = {"step": "choose_group"}
    await message.answer(
        "<b>Spam Wizard</b>\n"
        "Step 1: Choose the group to spam:\n\n"
        "<i>Or directly use: <code>/spam &lt;1-500&gt; &lt;text&gt;</code></i>",
        reply_markup=builder.as_markup(),
        parse_mode="HTML"
    )


@router.callback_query(F.data.startswith("spam_grp_"))
async def cb_spam_group_chosen(callback: CallbackQuery):
    user_id = callback.from_user.id
    if user_id not in config.ADMIN_IDS:
        await callback.answer("Not authorized.", show_alert=True)
        return

    chat_id = int(callback.data.replace("spam_grp_", ""))
    _spam_state[user_id] = {"step": "enter_msg", "chat_id": chat_id}

    try:
        chat = await callback.bot.get_chat(chat_id)
        group_name = html.escape(chat.title or "the group")
    except Exception:
        group_name = f"<code>{chat_id}</code>"

    await callback.message.edit_text(
        f"<b>Spam Wizard</b>\n"
        f"Group: <b>{group_name}</b>\n\n"
        f"Step 2: Send me the message to spam:",
        parse_mode="HTML"
    )
    await callback.answer()


@router.callback_query(F.data == "spam_cancel")
async def cb_spam_cancel(callback: CallbackQuery):
    user_id = callback.from_user.id
    _spam_state.pop(user_id, None)
    await callback.message.edit_text("Spam wizard cancelled.")
    await callback.answer()


def is_in_spam_state(msg: Message) -> bool:
    return bool(msg.from_user and msg.from_user.id in config.ADMIN_IDS and msg.from_user.id in _spam_state)


@router.message(F.text & ~F.text.startswith("/"), is_in_spam_state)
async def handle_spam_wizard_text(message: Message):
    user_id = message.from_user.id
    if not user_id or user_id not in config.ADMIN_IDS:
        return
    state = _spam_state.get(user_id)
    if not state:
        return
    step = state.get("step")
    if step == "enter_msg":
        _spam_state[user_id]["msg_text"] = message.text
        _spam_state[user_id]["step"] = "enter_count"
        await message.answer(
            "<b>Spam Wizard</b>\n"
            "Message saved!\n\n"
            "Step 3: How many times to send it? (1 to 500):",
            parse_mode="HTML"
        )

    elif step == "enter_count":
        count_str = message.text.strip()
        if not count_str.isdigit() or not (1 <= int(count_str) <= 500):
            await message.answer("Please enter a valid number between 1 and 500.")
            return

        count = int(count_str)
        chat_id = state["chat_id"]
        msg_text = state.get("msg_text", "")
        _spam_state.pop(user_id, None)

        try:
            group = await message.bot.get_chat(chat_id)
            group_name = html.escape(group.title or "the group")
        except Exception:
            group_name = f"<code>{chat_id}</code>"

        status_msg = await message.answer(
            f"Sending <b>{count}</b> messages to <b>{group_name}</b>...",
            parse_mode="HTML"
        )

        sent = 0
        failed = 0
        for i in range(count):
            try:
                await message.bot.send_message(chat_id=chat_id, text=msg_text)
                sent += 1
                await asyncio.sleep(0.3)
            except Exception as e:
                failed += 1
                print(f"Spam send failed [{i+1}/{count}]: {e}")

        await status_msg.edit_text(
            f"<b>Spam Complete!</b>\n"
            f"<blockquote>Group: <b>{group_name}</b>\n"
            f"Sent: <b>{sent}</b>\n"
            f"Failed: <b>{failed}</b></blockquote>",
            parse_mode="HTML"
        )


@router.message(Command("toggleemojis", ignore_mention=True))
@router.message(Command("togglepremiumemojis", ignore_mention=True))
async def cmd_toggle_emojis(message: Message, db: AsyncSession):
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Creator & Admins can toggle premium emojis.")
        return

    from utils.emoji_patch import is_premium_emojis_enabled, set_premium_emojis_status
    current = is_premium_emojis_enabled()
    new_status = not current
    set_premium_emojis_status(new_status)

    from database.models import GlobalSetting
    stmt = select(GlobalSetting).where(GlobalSetting.key == "premium_emojis_enabled")
    res = await db.execute(stmt)
    setting = res.scalar_one_or_none()
    val_str = "true" if new_status else "false"
    if setting:
        setting.value = val_str
    else:
        db.add(GlobalSetting(key="premium_emojis_enabled", value=val_str))
    await db.commit()

    status_str = "Enabled 🟢 (Custom Telegram Premium Emojis)" if new_status else "Disabled 🔴 (Standard Clean Unicode Emojis)"
    await message.answer(
        f"✨ <b>Premium Emoji Mode</b> is now <b>{status_str}</b>.\n\n"
        f"<i>Saved in database! Setting will remain unchanged across all future bot restarts & updates.</i>",
        parse_mode="HTML"
    )


# ─────────────────────────────────────────────────────────────────────────────
# /broadcast — Broadcast message to all groups & channels (Admin/Owner)
# ─────────────────────────────────────────────────────────────────────────────

@router.message(Command("broadcast", "bcast", "gcast", ignore_mention=True))
async def cmd_broadcast(message: Message, db: AsyncSession):
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Creators & Admins can use /broadcast.")
        return

    # Determine broadcast source: reply message OR direct text
    broadcast_mode = None
    target_msg_id = None
    from_chat_id = None
    reply_markup = None
    broadcast_text = None

    if message.reply_to_message:
        broadcast_mode = "copy"
        from_chat_id = message.chat.id
        target_msg_id = message.reply_to_message.message_id
        reply_markup = message.reply_to_message.reply_markup
    else:
        parts = message.text.split(maxsplit=1)
        if len(parts) > 1 and parts[1].strip():
            broadcast_mode = "text"
            broadcast_text = parts[1].strip()
        else:
            await message.answer(
                "📢 <b>BROADCAST COMMAND USAGE</b>\n"
                "◈ ────────────────── ◈\n"
                "Broadcast announcements to all groups & channels.\n\n"
                "<b>Option 1: Reply Mode (Text, Media, Sticker, GIF, Video, Photo)</b>\n"
                "• Reply to any message with <code>/broadcast</code>\n\n"
                "<b>Option 2: Direct Text Mode</b>\n"
                "• Type: <code>/broadcast Your message here</code>\n"
                "◈ ────────────────── ◈",
                parse_mode="HTML"
            )
            return

    # Fetch all registered groups & channels from database
    stmt = select(GroupSetting.chat_id)
    res = await db.execute(stmt)
    raw_chat_ids = res.scalars().all()
    chat_ids = list(dict.fromkeys(raw_chat_ids))

    if not chat_ids:
        await message.answer("❌ No registered groups or channels found in the database.")
        return

    from aiogram.exceptions import TelegramRetryAfter

    total = len(chat_ids)
    start_time = time.time()
    success_count = 0
    failed_count = 0

    status_msg = await message.answer(
        f"🚀 <b>Starting Broadcast...</b>\n"
        f"◈ ────────────────── ◈\n"
        f"📊 <b>Total Target Chats:</b> <code>{total}</code>\n"
        f"⏳ <i>Sending messages...</i>",
        parse_mode="HTML"
    )

    last_edit_time = time.time()

    for idx, chat_id in enumerate(chat_ids, 1):
        try:
            if broadcast_mode == "copy":
                await message.bot.copy_message(
                    chat_id=chat_id,
                    from_chat_id=from_chat_id,
                    message_id=target_msg_id,
                    reply_markup=reply_markup
                )
            else:
                await message.bot.send_message(
                    chat_id=chat_id,
                    text=broadcast_text,
                    parse_mode="HTML"
                )
            success_count += 1
        except TelegramRetryAfter as e:
            await asyncio.sleep(e.retry_after + 0.1)
            try:
                if broadcast_mode == "copy":
                    await message.bot.copy_message(
                        chat_id=chat_id,
                        from_chat_id=from_chat_id,
                        message_id=target_msg_id,
                        reply_markup=reply_markup
                    )
                else:
                    await message.bot.send_message(
                        chat_id=chat_id,
                        text=broadcast_text,
                        parse_mode="HTML"
                    )
                success_count += 1
            except Exception:
                failed_count += 1
        except Exception:
            failed_count += 1

        await asyncio.sleep(0.05)

        now = time.time()
        if (now - last_edit_time > 3.0 or idx == total) and idx < total:
            last_edit_time = now
            try:
                await status_msg.edit_text(
                    f"🚀 <b>Broadcasting in Progress...</b>\n"
                    f"◈ ────────────────── ◈\n"
                    f"📊 <b>Progress:</b> <code>{idx}/{total}</code> (<b>{int(idx/total*100)}%</b>)\n"
                    f"✅ <b>Sent:</b> <code>{success_count}</code> | ❌ <b>Failed:</b> <code>{failed_count}</code>",
                    parse_mode="HTML"
                )
            except Exception:
                pass

    elapsed = time.time() - start_time
    report_text = (
        f"📢 <b>BROADCAST REPORT</b> 📢\n"
        f"◈ ────────────────── ◈\n"
        f"✅ <b>Delivered Successfully:</b> <code>{success_count}</code>\n"
        f"❌ <b>Failed / Inaccessible:</b> <code>{failed_count}</code>\n"
        f"📊 <b>Total Target Chats:</b> <code>{total}</code>\n"
        f"⏱️ <b>Time Elapsed:</b> <code>{elapsed:.1f}s</code>\n"
        f"◈ ────────────────── ◈"
    )

    try:
        await status_msg.edit_text(report_text, parse_mode="HTML")
    except Exception:
        await message.answer(report_text, parse_mode="HTML")

@router.message(Command("fine", ignore_mention=True))
async def cmd_fine(message: Message, db: AsyncSession):
    """Issues a fine penalty deducting 20% of the target user's current coins (Bot Administrators only)."""
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ Denied. Only Bot Administrators can issue fines.")
        return

    admin_name = html.escape(message.from_user.first_name or "Bot Admin")
    target_user_obj = None
    reason = "Rule violation / Misconduct"
    target_id = None
    target_name = "Trainer"

    # Case 1: Reply to a message
    if message.reply_to_message and message.reply_to_message.from_user:
        replied = message.reply_to_message.from_user
        if replied.is_bot:
            await message.answer("❌ You cannot fine a bot!")
            return
        if replied.id == message.from_user.id and message.from_user.id not in config.OWNER_IDS:
            await message.answer("❌ You cannot fine yourself!")
            return
        
        parts = message.text.split(maxsplit=1)
        if len(parts) > 1 and parts[1].strip():
            reason = html.escape(parts[1].strip())
            
        stmt = select(User).where(User.id == replied.id)
        res = await db.execute(stmt)
        target_user_obj = res.scalar_one_or_none()
        target_id = replied.id
        target_name = html.escape(replied.first_name or "Trainer")

    # Case 2: Mention or ID in text
    else:
        parts = message.text.split()
        if len(parts) < 2:
            await message.answer(
                "⚠️ <b>Fine Command Format:</b>\n"
                "• Reply to a user's message with: <code>/fine [reason]</code>\n"
                "• Or type: <code>/fine @username [reason]</code>\n"
                "• Or type: <code>/fine &lt;user_id&gt; [reason]</code>\n\n"
                "<i>Fines deduct 20% of the target's current coin balance.</i>",
                parse_mode="HTML"
            )
            return

        target_arg = parts[1].strip()
        reason_parts = parts[2:]
        if reason_parts:
            reason = html.escape(" ".join(reason_parts))

        if target_arg.isdigit():
            target_id = int(target_arg)
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            target_name = html.escape(target_user_obj.nickname or "Trainer") if target_user_obj else f"User {target_id}"
        else:
            clean_uname = target_arg.lstrip("@").lower()
            stmt = select(User).where(func.lower(User.username) == clean_uname)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            if target_user_obj:
                target_id = target_user_obj.id
                target_name = html.escape(target_user_obj.nickname or target_user_obj.username or "Trainer")
            else:
                await message.answer(f"❌ Could not find trainer <code>@{clean_uname}</code> in database.")
                return

    if not target_user_obj:
        await message.answer("❌ This user has no registered account or data in PokeEmpire.")
        return

    if target_user_obj.coins <= 0:
        await message.answer(f"⚠️ <b>{target_name}</b> currently has <b>0 coins</b>. No fine could be collected.", parse_mode="HTML")
        return

    # Calculate 20% fine
    fine_amount = max(1, int(target_user_obj.coins * 0.20))
    target_user_obj.coins = max(0, target_user_obj.coins - fine_amount)

    try:
        from utils.trainer_level import log_transaction
        await log_transaction(target_id, -fine_amount, "FINE", f"Fined 20% by {admin_name}. Reason: {reason}", db)
    except Exception:
        pass

    await db.commit()

    fine_card = (
        f"🚨 <b>OFFICIAL TRAINER FINE ISSUED</b> 🚨\n"
        f"◈ ────────────────────────── ◈\n"
        f"👮‍♂️ <b>Issued by:</b> <b>{admin_name}</b>\n"
        f"👤 <b>Target:</b> <b>{target_name}</b> (<code>{target_id}</code>)\n"
        f"💸 <b>Penalty Rate:</b> <code>20% of Coin Balance</code>\n"
        f"💰 <b>Amount Fined:</b> <code>-{fine_amount:,} coins</code>\n"
        f"💳 <b>Remaining Balance:</b> <code>{target_user_obj.coins:,} coins</code>\n"
        f"📝 <b>Reason:</b> <i>{reason}</i>\n"
        f"◈ ────────────────────────── ◈\n"
        f"<i>Please follow community rules and sportsmanship!</i>"
    )
    await message.answer(fine_card, parse_mode="HTML")


@router.message(Command("setdexname", ignore_mention=True))
async def cmd_set_dex_name(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else 0
    is_auth = (
        user_id in config.ADMIN_IDS
        or user_id in getattr(config, "CO_OWNER_IDS", [])
        or user_id in getattr(config, "OWNER_IDS", [])
    )
    if not is_auth:
        await message.answer("❌ Denied. Only Bot Admins & Owners can change Pokédex names.")
        return

    target_user_obj = None
    target_id = None
    target_name = None
    new_dex_name = None

    # Case 1: Reply to a message
    if message.reply_to_message and message.reply_to_message.from_user:
        replied = message.reply_to_message.from_user
        if replied.is_bot:
            await message.answer("❌ You cannot set Pokédex name for a bot!")
            return

        parts = message.text.split(maxsplit=1)
        if len(parts) < 2 or not parts[1].strip():
            await message.answer("⚠️ <b>Usage (by reply):</b> <code>/setdexname &lt;new_pokedex_name&gt;</code>", parse_mode="HTML")
            return

        new_dex_name = parts[1].strip()
        target_id = replied.id
        stmt = select(User).where(User.id == target_id)
        res = await db.execute(stmt)
        target_user_obj = res.scalar_one_or_none()
        target_name = html.escape(target_user_obj.pokedex_name or target_user_obj.nickname or replied.first_name or "Trainer") if target_user_obj else html.escape(replied.first_name or "Trainer")

    # Case 2: Mention or ID in text
    else:
        parts = message.text.split(maxsplit=2)
        if len(parts) < 3:
            await message.answer(
                "⚠️ <b>Set Pokédex Name Usage:</b>\n"
                "• Reply to a user's message with: <code>/setdexname &lt;new_pokedex_name&gt;</code>\n"
                "• Or type: <code>/setdexname &lt;user_id/@username&gt; &lt;new_pokedex_name&gt;</code>\n"
                "<i>(Maximum 50 characters)</i>",
                parse_mode="HTML"
            )
            return

        target_arg = parts[1].strip()
        new_dex_name = parts[2].strip()

        if target_arg.isdigit():
            target_id = int(target_arg)
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            target_name = html.escape(target_user_obj.pokedex_name or target_user_obj.nickname or "Trainer") if target_user_obj else f"User {target_id}"
        else:
            clean_uname = target_arg.lstrip("@").lower()
            stmt = select(User).where(func.lower(User.username) == clean_uname)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            if target_user_obj:
                target_id = target_user_obj.id
                target_name = html.escape(target_user_obj.pokedex_name or target_user_obj.nickname or target_user_obj.username or "Trainer")
            else:
                await message.answer(f"❌ Could not find trainer <code>@{clean_uname}</code> in database.", parse_mode="HTML")
                return

    if not target_user_obj:
        await message.answer("❌ This user has no registered account or data in PokeEmpire.")
        return

    if len(new_dex_name) > 50:
        await message.answer("⚠️ Pokédex name cannot exceed 50 characters.")
        return

    old_dex_name = target_user_obj.pokedex_name or target_user_obj.nickname or "Default"
    target_user_obj.pokedex_name = new_dex_name
    await db.commit()

    admin_name = html.escape(message.from_user.first_name or "Admin") if message.from_user else "Admin"
    await message.answer(
        f"📖 <b>POKÉDEX NAME UPDATED</b> 📖\n"
        f"◈ ────────────────────────── ◈\n"
        f"👤 <b>Trainer:</b> <b>{target_name}</b> (<code>{target_id}</code>)\n"
        f"🏷 <b>Previous Name:</b> <code>{html.escape(old_dex_name)}</code>\n"
        f"✨ <b>New Pokédex Name:</b> <b>{html.escape(new_dex_name)}</b>\n"
        f"👮‍♂️ <b>Updated by Admin:</b> <b>{admin_name}</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"<i>The new Pokédex title will now appear in their /pokedex!</i>",
        parse_mode="HTML"
    )


@router.message(Command("resetdexname", ignore_mention=True))
async def cmd_reset_dex_name(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else 0
    is_auth = (
        user_id in config.ADMIN_IDS
        or user_id in getattr(config, "CO_OWNER_IDS", [])
        or user_id in getattr(config, "OWNER_IDS", [])
    )
    if not is_auth:
        await message.answer("❌ Denied. Only Bot Admins & Owners can reset Pokédex names.")
        return

    target_user_obj = None
    target_id = None
    target_name = None

    # Case 1: Reply to a message
    if message.reply_to_message and message.reply_to_message.from_user:
        replied = message.reply_to_message.from_user
        if replied.is_bot:
            await message.answer("❌ Bots do not have a Pokédex!")
            return

        target_id = replied.id
        stmt = select(User).where(User.id == target_id)
        res = await db.execute(stmt)
        target_user_obj = res.scalar_one_or_none()
        target_name = html.escape(target_user_obj.pokedex_name or target_user_obj.nickname or replied.first_name or "Trainer") if target_user_obj else html.escape(replied.first_name or "Trainer")

    # Case 2: Mention or ID in text
    else:
        parts = message.text.split()
        if len(parts) < 2:
            await message.answer(
                "⚠️ <b>Reset Pokédex Name Usage:</b>\n"
                "• Reply to a user's message with: <code>/resetdexname</code>\n"
                "• Or type: <code>/resetdexname &lt;user_id/@username&gt;</code>",
                parse_mode="HTML"
            )
            return

        target_arg = parts[1].strip()

        if target_arg.isdigit():
            target_id = int(target_arg)
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            target_name = html.escape(target_user_obj.pokedex_name or target_user_obj.nickname or "Trainer") if target_user_obj else f"User {target_id}"
        else:
            clean_uname = target_arg.lstrip("@").lower()
            stmt = select(User).where(func.lower(User.username) == clean_uname)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            if target_user_obj:
                target_id = target_user_obj.id
                target_name = html.escape(target_user_obj.pokedex_name or target_user_obj.nickname or target_user_obj.username or "Trainer")
            else:
                await message.answer(f"❌ Could not find trainer <code>@{clean_uname}</code> in database.", parse_mode="HTML")
                return

    if not target_user_obj:
        await message.answer("❌ This user has no registered account or data in PokeEmpire.")
        return

    target_user_obj.pokedex_name = None
    await db.commit()

    admin_name = html.escape(message.from_user.first_name or "Admin") if message.from_user else "Admin"
    await message.answer(
        f"🔄 <b>POKÉDEX NAME RESET</b> 🔄\n"
        f"◈ ────────────────────────── ◈\n"
        f"👤 <b>Trainer:</b> <b>{target_name}</b> (<code>{target_id}</code>)\n"
        f"✨ <b>Pokédex Name:</b> <i>Reset to default (nickname / Telegram first name)</i>\n"
        f"👮‍♂️ <b>Reset by Admin:</b> <b>{admin_name}</b>\n"
        f"◈ ────────────────────────── ◈",
        parse_mode="HTML"
    )


@router.message(Command("setprofilename", "setprofile", "setname", ignore_mention=True))
async def cmd_set_profile_name(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else 0
    is_auth = (
        user_id in config.ADMIN_IDS
        or user_id in getattr(config, "CO_OWNER_IDS", [])
        or user_id in getattr(config, "OWNER_IDS", [])
    )
    if not is_auth:
        # Regular players can change their OWN profile name
        parts = message.text.split(maxsplit=1)
        if len(parts) < 2 or not parts[1].strip():
            await message.answer(
                "✏️ <b>Set Your In-Game Display Name:</b>\n"
                "• Usage: <code>/setname &lt;new_name&gt;</code>\n"
                "<i>(Aliases: /setprofile | Maximum 30 characters)</i>\n\n"
                "• To restore your Telegram display name: <code>/resetname</code>\n"
                "• To sync your Telegram username/name: <code>/sync</code>",
                parse_mode="HTML"
            )
            return

        new_profile_name = parts[1].strip()
        if len(new_profile_name) > 30:
            await message.answer("⚠️ In-game name cannot exceed 30 characters.")
            return

        for prohibited in ["http://", "https://", "t.me/", ".com", ".me", ".org", "@"]:
            if prohibited in new_profile_name.lower():
                await message.answer("⚠️ In-game name cannot contain links, URLs, or @mentions.")
                return

        u_stmt = select(User).where(User.id == user_id)
        u_res = await db.execute(u_stmt)
        my_user = u_res.scalar_one_or_none()
        if not my_user:
            my_user = User(
                id=user_id,
                username=message.from_user.username,
                nickname=message.from_user.first_name or "Trainer",
                coins=500
            )
            db.add(my_user)

        old_profile_name = my_user.profile_name or my_user.nickname or "Trainer"
        my_user.profile_name = new_profile_name
        await db.commit()

        await message.answer(
            f"✨ <b>IN-GAME NAME UPDATED</b> ✨\n"
            f"◈ ────────────────────────── ◈\n"
            f"🏷 <b>Previous Name:</b> <code>{html.escape(old_profile_name)}</code>\n"
            f"👤 <b>New Display Name:</b> <b>{html.escape(new_profile_name)}</b>\n"
            f"◈ ────────────────────────── ◈\n"
            f"<i>Your new name will now appear on your /profile, Pokedex, and cards!</i>\n"
            f"<i>Type <code>/resetname</code> anytime to restore your Telegram display name.</i>",
            parse_mode="HTML"
        )
        return

    target_user_obj = None
    target_id = None
    target_name = None
    new_profile_name = None

    # Case 1: Reply to a message
    if message.reply_to_message and message.reply_to_message.from_user:
        replied = message.reply_to_message.from_user
        if replied.is_bot:
            await message.answer("❌ You cannot set profile name for a bot!")
            return

        parts = message.text.split(maxsplit=1)
        if len(parts) < 2 or not parts[1].strip():
            await message.answer("⚠️ <b>Usage (by reply):</b> <code>/setprofilename &lt;new_profile_name&gt;</code>", parse_mode="HTML")
            return

        new_profile_name = parts[1].strip()
        target_id = replied.id
        stmt = select(User).where(User.id == target_id)
        res = await db.execute(stmt)
        target_user_obj = res.scalar_one_or_none()
        target_name = html.escape(target_user_obj.profile_name or target_user_obj.nickname or replied.first_name or "Trainer") if target_user_obj else html.escape(replied.first_name or "Trainer")

    # Case 2: Mention or ID in text
    else:
        parts = message.text.split(maxsplit=2)
        if len(parts) < 3:
            await message.answer(
                "⚠️ <b>Set Profile Name Usage:</b>\n"
                "• Reply to a user's message with: <code>/setprofilename &lt;new_profile_name&gt;</code>\n"
                "• Or type: <code>/setprofilename &lt;user_id/@username&gt; &lt;new_profile_name&gt;</code>\n"
                "<i>(Aliases: /setprofile, /setname | Maximum 50 characters)</i>",
                parse_mode="HTML"
            )
            return

        target_arg = parts[1].strip()
        new_profile_name = parts[2].strip()

        if target_arg.isdigit():
            target_id = int(target_arg)
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            target_name = html.escape(target_user_obj.profile_name or target_user_obj.nickname or "Trainer") if target_user_obj else f"User {target_id}"
        else:
            clean_uname = target_arg.lstrip("@").lower()
            stmt = select(User).where(func.lower(User.username) == clean_uname)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            if target_user_obj:
                target_id = target_user_obj.id
                target_name = html.escape(target_user_obj.profile_name or target_user_obj.nickname or target_user_obj.username or "Trainer")
            else:
                await message.answer(f"❌ Could not find trainer <code>@{clean_uname}</code> in database.", parse_mode="HTML")
                return

    if not target_user_obj:
        await message.answer("❌ This user has no registered account or data in PokeEmpire.")
        return

    if len(new_profile_name) > 50:
        await message.answer("⚠️ Profile name cannot exceed 50 characters.")
        return

    old_profile_name = target_user_obj.profile_name or target_user_obj.nickname or "Default"
    target_user_obj.profile_name = new_profile_name
    await db.commit()

    admin_name = html.escape(message.from_user.first_name or "Admin") if message.from_user else "Admin"
    await message.answer(
        f"🏆 <b>PROFILE NAME UPDATED</b> 🏆\n"
        f"◈ ────────────────────────── ◈\n"
        f"👤 <b>Trainer:</b> <b>{target_name}</b> (<code>{target_id}</code>)\n"
        f"🏷 <b>Previous Name:</b> <code>{html.escape(old_profile_name)}</code>\n"
        f"✨ <b>New Profile Name:</b> <b>{html.escape(new_profile_name)}</b>\n"
        f"👮‍♂️ <b>Updated by Admin:</b> <b>{admin_name}</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"<i>The new trainer name will now appear in their /profile and rank cards!</i>",
        parse_mode="HTML"
    )


@router.message(Command("resetprofilename", "resetprofile", "resetname", ignore_mention=True))
async def cmd_reset_profile_name(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else 0
    is_auth = (
        user_id in config.ADMIN_IDS
        or user_id in getattr(config, "CO_OWNER_IDS", [])
        or user_id in getattr(config, "OWNER_IDS", [])
    )
    if not is_auth:
        u_stmt = select(User).where(User.id == user_id)
        u_res = await db.execute(u_stmt)
        my_user = u_res.scalar_one_or_none()
        if not my_user:
            await message.answer("❌ Trainer record not found. Type /start to register.")
            return

        if not my_user.profile_name:
            current_disp = my_user.nickname or message.from_user.first_name or "Trainer"
            await message.answer(
                f"ℹ️ You do not have a custom profile name set.\n"
                f"Your display name is already using your Telegram name: <b>{html.escape(current_disp)}</b>\n"
                f"<i>(Use <code>/sync</code> if you recently updated your Telegram name)</i>",
                parse_mode="HTML"
            )
            return

        my_user.profile_name = None
        await db.commit()

        default_name = my_user.nickname or message.from_user.first_name or "Trainer"
        await message.answer(
            f"🔄 <b>PROFILE NAME RESTORED</b> 🔄\n"
            f"◈ ────────────────────────── ◈\n"
            f"✅ <i>Your display name has been restored to your Telegram name:</i>\n"
            f"👤 <b>Display Name:</b> <b>{html.escape(default_name)}</b>\n"
            f"◈ ────────────────────────── ◈\n"
            f"<i>Type <code>/sync</code> to ensure your latest Telegram name is fresh!</i>",
            parse_mode="HTML"
        )
        return

    target_user_obj = None
    target_id = None
    target_name = None

    # Case 1: Reply to a message
    if message.reply_to_message and message.reply_to_message.from_user:
        replied = message.reply_to_message.from_user
        if replied.is_bot:
            await message.answer("❌ Bots do not have a profile!")
            return

        target_id = replied.id
        stmt = select(User).where(User.id == target_id)
        res = await db.execute(stmt)
        target_user_obj = res.scalar_one_or_none()
        target_name = html.escape(target_user_obj.profile_name or target_user_obj.nickname or replied.first_name or "Trainer") if target_user_obj else html.escape(replied.first_name or "Trainer")

    # Case 2: Mention or ID in text
    else:
        parts = message.text.split()
        if len(parts) < 2:
            await message.answer(
                "⚠️ <b>Reset Profile Name Usage:</b>\n"
                "• Reply to a user's message with: <code>/resetprofilename</code>\n"
                "• Or type: <code>/resetprofilename &lt;user_id/@username&gt;</code>\n"
                "<i>(Aliases: /resetprofile, /resetname)</i>",
                parse_mode="HTML"
            )
            return

        target_arg = parts[1].strip()

        if target_arg.isdigit():
            target_id = int(target_arg)
            stmt = select(User).where(User.id == target_id)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            target_name = html.escape(target_user_obj.profile_name or target_user_obj.nickname or "Trainer") if target_user_obj else f"User {target_id}"
        else:
            clean_uname = target_arg.lstrip("@").lower()
            stmt = select(User).where(func.lower(User.username) == clean_uname)
            res = await db.execute(stmt)
            target_user_obj = res.scalar_one_or_none()
            if target_user_obj:
                target_id = target_user_obj.id
                target_name = html.escape(target_user_obj.profile_name or target_user_obj.nickname or target_user_obj.username or "Trainer")
            else:
                await message.answer(f"❌ Could not find trainer <code>@{clean_uname}</code> in database.", parse_mode="HTML")
                return

    if not target_user_obj:
        await message.answer("❌ This user has no registered account or data in PokeEmpire.")
        return

    target_user_obj.profile_name = None
    await db.commit()

    admin_name = html.escape(message.from_user.first_name or "Admin") if message.from_user else "Admin"
    await message.answer(
        f"🔄 <b>PROFILE NAME RESET</b> 🔄\n"
        f"◈ ────────────────────────── ◈\n"
        f"👤 <b>Trainer:</b> <b>{target_name}</b> (<code>{target_id}</code>)\n"
        f"✨ <b>Profile Name:</b> <i>Reset to default (nickname / Telegram first name)</i>\n"
        f"👮‍♂️ <b>Reset by Admin:</b> <b>{admin_name}</b>\n"
        f"◈ ────────────────────────── ◈",
        parse_mode="HTML"
    )


@router.message(Command("setpokename", "editpokename", "renpokename", "renamepokemon", "changepokename", ignore_mention=True))
async def cmd_set_pokemon_name(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else 0
    is_auth = (
        user_id in config.ADMIN_IDS
        or user_id in getattr(config, "CO_OWNER_IDS", [])
        or user_id in getattr(config, "OWNER_IDS", [])
    )
    if not is_auth:
        await message.answer("❌ Denied. Only Bot Admins & Owners can rename Pokémon in the database.")
        return

    raw_text = message.text or ""
    parts = raw_text.split()
    if len(parts) < 3:
        await message.answer(
            "⚠️ <b>Set Pokémon Name Usage:</b>\n"
            "• <code>/setpokename &lt;id|current_name&gt; &lt;new_name&gt;</code>\n\n"
            "<b>Examples:</b>\n"
            "• <code>/setpokename 1 bulbasaur_prime</code>\n"
            "• <code>/setpokename bulbasaur charizard_x</code>\n\n"
            "<i>(Aliases: /editpokename, /renamepokemon)</i>",
            parse_mode="HTML"
        )
        return

    target_arg = parts[1].strip()
    new_name = parts[2].strip().lower()

    import re
    if not re.match(r'^[a-zA-Z0-9_\-\(\)]+$', new_name):
        await message.answer("❌ Invalid Name format! Allowed characters are letters, numbers, hyphens (-), underscores (_), and parentheses ().")
        return

    from database.models import Pokemon

    if target_arg.isdigit():
        poke_id = int(target_arg)
        stmt = select(Pokemon).where(Pokemon.id == poke_id)
    else:
        clean_target = target_arg.lower()
        stmt = select(Pokemon).where(func.lower(Pokemon.name) == clean_target)

    res = await db.execute(stmt)
    pokemon = res.scalar_one_or_none()

    if not pokemon:
        await message.answer(f"❌ Could not find Pokémon <code>{html.escape(target_arg)}</code> in the database.", parse_mode="HTML")
        return

    # Check if another Pokemon already has this new name
    dup_stmt = select(Pokemon).where(func.lower(Pokemon.name) == new_name, Pokemon.id != pokemon.id)
    dup_res = await db.execute(dup_stmt)
    existing_dup = dup_res.scalar_one_or_none()
    if existing_dup:
        await message.answer(
            f"❌ Cannot rename: Another Pokémon already has the name <code>{html.escape(new_name)}</code> (ID #{existing_dup.id:03d}: {existing_dup.name.title()}).",
            parse_mode="HTML"
        )
        return

    old_name = pokemon.name
    pokemon.name = new_name
    await db.commit()

    from utils.pokemon_cache import refresh_single_pokemon_cache
    refresh_single_pokemon_cache(pokemon)

    from utils.formatters import get_rarity_emoji
    r_emoji = get_rarity_emoji(pokemon.rarity or "Common")
    admin_name = html.escape(message.from_user.first_name or "Admin") if message.from_user else "Admin"

    card = (
        f"✨ <b>POKÉMON NAME UPDATED</b> ✨\n"
        f"◈ ────────────────────────── ◈\n"
        f"🆔 <b>Pokémon ID:</b> #{pokemon.id:03d}\n"
        f"💎 <b>Rarity:</b> {r_emoji} <b>{pokemon.rarity}</b>\n"
        f"🏷 <b>Previous Name:</b> <code>{html.escape(old_name.title())}</code> (<code>{old_name}</code>)\n"
        f"📛 <b>New Name:</b> <b>{html.escape(new_name.title())}</b> (<code>{new_name}</code>)\n"
        f"👮‍♂️ <b>Updated by Admin:</b> <b>{admin_name}</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"<i>The new Pokémon name is now live across the database, spawns, Pokédex, and inventories!</i>"
    )
    await message.answer(card, parse_mode="HTML")

# ======================================================
#  POKEDEX VAULT SYSTEM -- Owner-only commands
# ======================================================

import json

def _make_pdx_serial(item_id: int) -> str:
    return f"PDX-{item_id:04d}"


@router.message(Command("removepokedex", ignore_mention=True))
async def cmd_remove_pokedex(message: Message, db: AsyncSession):
    """Owner-only: /removepokedex <user_id> -- strips the Pokedex (including all caught Pokemon) and stores it in the vault with a unique ID."""
    if not message.from_user or message.from_user.id not in config.OWNER_IDS:
        await message.answer("<b>Access Denied.</b> Only the Bot Owner can use this command.", parse_mode="HTML")
        return

    parts = message.text.split()
    if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
        await message.answer(
            "<b>Usage:</b> <code>/removepokedex &lt;user_id&gt;</code>\n"
            "<i>Example: /removepokedex 8617551695</i>",
            parse_mode="HTML"
        )
        return

    target_id = int(parts[1])
    stmt = select(User).where(User.id == target_id)
    res = await db.execute(stmt)
    target = res.scalar_one_or_none()

    if not target:
        await message.answer(f"User <code>{target_id}</code> not found in database.", parse_mode="HTML")
        return

    # Fetch all Pokemon currently in this user's Pokedex/collection
    poke_stmt = select(UserPokemon).where(UserPokemon.user_id == target_id)
    poke_res = await db.execute(poke_stmt)
    user_pokes = poke_res.scalars().all()

    # Determine Pokedex name (custom name or default based on their nickname/username)
    pokedex_title = target.pokedex_name or f"{target.nickname or target.username or 'Trainer'}'s Pokédex"

    if len(user_pokes) == 0 and not target.pokedex_name:
        await message.answer(
            f"ℹ️ User <code>{target_id}</code> (<b>{html.escape(target.nickname or 'Trainer')}</b>) "
            f"has 0 Pokémon in their Pokédex.",
            parse_mode="HTML"
        )
        return

    # Serialize all Pokemon records into JSON
    serialized_pokes = []
    for p in user_pokes:
        serialized_pokes.append({
            "pokemon_id": p.pokemon_id,
            "nickname": p.nickname,
            "is_shiny": bool(p.is_shiny),
            "is_amv": bool(p.is_amv),
            "form_index": p.form_index or 0,
            "serial_number": p.serial_number,
            "level": p.level or 1,
            "xp": p.xp or 0,
            "iv_hp": p.iv_hp or 0,
            "iv_atk": p.iv_atk or 0,
            "iv_def": p.iv_def or 0,
            "iv_spd": p.iv_spd or 0,
        })

    # Delete the Pokemon collection from the user and clear pokedex_name
    await db.execute(delete(UserPokemon).where(UserPokemon.user_id == target_id))
    target.pokedex_name = None

    # Store Pokédex in the vault
    vault_item = PokedexItem(
        serial_id="PDX-TEMP",
        pokedex_name=pokedex_title,
        pokemon_count=len(serialized_pokes),
        pokemon_json=json.dumps(serialized_pokes),
        removed_from_user_id=target_id,
    )
    db.add(vault_item)
    await db.flush()
    vault_item.serial_id = _make_pdx_serial(vault_item.id)
    await db.commit()

    await message.answer(
        f"🗑️ <b>POKÉDEX REMOVED &amp; VAULTED</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"👤 <b>Trainer:</b> <code>{target_id}</code> — <b>{html.escape(target.nickname or 'Trainer')}</b>\n"
        f"📖 <b>Pokédex Name:</b> <b>{html.escape(pokedex_title)}</b>\n"
        f"🐾 <b>Pokémon Stored:</b> <code>{len(serialized_pokes):,}</code> Pokémon\n"
        f"🏷 <b>Vault Serial:</b> <code>{vault_item.serial_id}</code>\n"
        f"◈ ────────────────────────── ◈\n"
        f"<i>All Pokémon have been securely transferred to the vault. Use <code>/givepokedex &lt;new_user_id&gt; {vault_item.serial_id}</code> to assign it.</i>",
        parse_mode="HTML"
    )


@router.message(Command("givepokedex", ignore_mention=True))
async def cmd_give_pokedex(message: Message, db: AsyncSession):
    """Owner-only: /givepokedex <user_id> <PDX-XXXX or name> -- transfers a vaulted Pokedex (with all Pokemon) or grants a fresh one. Merges if user already has a Pokedex."""
    if not message.from_user or message.from_user.id not in config.OWNER_IDS:
        await message.answer("<b>Access Denied.</b> Only the Bot Owner can use this command.", parse_mode="HTML")
        return

    parts = message.text.split(maxsplit=2)
    if len(parts) < 3:
        await message.answer(
            "⚠️ <b>Usage:</b> <code>/givepokedex &lt;user_id&gt; &lt;PDX-XXXX or name&gt;</code>\n\n"
            "<b>Examples:</b>\n"
            "• <code>/givepokedex 123456789 PDX-0001</code> — Transfer vaulted Pokédex &amp; all its Pokémon\n"
            "• <code>/givepokedex 123456789 PokeKing Dex</code> — Assign a custom Pokédex name\n"
            "<i>If the recipient already has a Pokédex, they will be merged together into one!</i>",
            parse_mode="HTML"
        )
        return

    raw_user_id = parts[1]
    if not raw_user_id.lstrip("-").isdigit():
        await message.answer("❌ Invalid user_id — must be a numeric Telegram ID.", parse_mode="HTML")
        return

    target_id = int(raw_user_id)
    arg = parts[2].strip()

    # Find or auto-create target user
    u_stmt = select(User).where(User.id == target_id)
    u_res = await db.execute(u_stmt)
    target = u_res.scalar_one_or_none()
    if not target:
        target = User(id=target_id, username=None, nickname="Trainer", coins=500)
        db.add(target)
        await db.flush()

    vault_item = None
    transferred_count = 0
    new_dex_name = arg

    # Check if this is a vault item serial
    if arg.upper().startswith("PDX-"):
        v_stmt = select(PokedexItem).where(PokedexItem.serial_id == arg.upper())
        v_res = await db.execute(v_stmt)
        vault_item = v_res.scalar_one_or_none()
        if not vault_item:
            await message.answer(
                f"❌ Vault item <code>{html.escape(arg)}</code> not found.\n"
                f"Use <code>/pokedexvault</code> to see all available items.",
                parse_mode="HTML"
            )
            return
        if vault_item.given_to_user_id:
            await message.answer(
                f"❌ Vault item <code>{vault_item.serial_id}</code> was already assigned to user <code>{vault_item.given_to_user_id}</code>.",
                parse_mode="HTML"
            )
            return

        new_dex_name = vault_item.pokedex_name

        # Restore and transfer all Pokemon from vault JSON to target user
        if vault_item.pokemon_json:
            try:
                poke_list = json.loads(vault_item.pokemon_json)
                for pdata in poke_list:
                    new_up = UserPokemon(
                        user_id=target_id,
                        pokemon_id=pdata["pokemon_id"],
                        nickname=pdata.get("nickname"),
                        is_shiny=pdata.get("is_shiny", False),
                        is_amv=pdata.get("is_amv", False),
                        form_index=pdata.get("form_index", 0),
                        serial_number=pdata.get("serial_number"),
                        level=pdata.get("level", 1),
                        xp=pdata.get("xp", 0),
                        iv_hp=pdata.get("iv_hp", 0),
                        iv_atk=pdata.get("iv_atk", 0),
                        iv_def=pdata.get("iv_def", 0),
                        iv_spd=pdata.get("iv_spd", 0),
                    )
                    db.add(new_up)
                transferred_count = len(poke_list)
            except Exception as json_err:
                print(f"Error restoring Pokemon from vault item: {json_err}")

    # Merge Pokedex Names
    action_note = "assigned"
    if target.pokedex_name:
        merged = f"{target.pokedex_name} & {new_dex_name}"
        old_name = target.pokedex_name
        target.pokedex_name = merged
        action_note = f"merged with existing (<b>{html.escape(old_name)}</b>)"
    else:
        target.pokedex_name = new_dex_name

    # Mark vault item as given
    if vault_item:
        from datetime import datetime
        vault_item.given_to_user_id = target_id
        vault_item.given_at = datetime.utcnow()

    await db.commit()

    # Count total Pokemon target now owns
    count_stmt = select(func.count(UserPokemon.id)).where(UserPokemon.user_id == target_id)
    count_res = await db.execute(count_stmt)
    total_now = count_res.scalar() or 0

    vault_info = f"\n🏷 <b>Vault Serial:</b> <code>{vault_item.serial_id}</code>" if vault_item else ""
    await message.answer(
        f"📖 <b>POKÉDEX GRANTED &amp; MERGED</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"👤 <b>Recipient:</b> <code>{target_id}</code> — <b>{html.escape(target.nickname or 'Trainer')}</b>\n"
        f"📖 <b>Active Pokédex:</b> <b>{html.escape(target.pokedex_name)}</b>\n"
        f"🐾 <b>Pokémon Added:</b> <code>+{transferred_count:,}</code> (Total Collection: <code>{total_now:,}</code>)\n"
        f"🔀 <b>Status:</b> {action_note}{vault_info}\n"
        f"◈ ────────────────────────── ◈",
        parse_mode="HTML"
    )


@router.message(Command("pokedexvault", ignore_mention=True))
async def cmd_pokedex_vault(message: Message, db: AsyncSession):
    """Owner-only: /pokedexvault -- lists all Pokedex items in the vault (not yet assigned)."""
    if not message.from_user or message.from_user.id not in config.OWNER_IDS:
        await message.answer("<b>Access Denied.</b> Only the Bot Owner can view the vault.", parse_mode="HTML")
        return

    stmt = select(PokedexItem).where(PokedexItem.given_to_user_id == None).order_by(PokedexItem.id.desc())
    res = await db.execute(stmt)
    items = res.scalars().all()

    if not items:
        await message.answer(
            "📦 <b>POKÉDEX VAULT</b>\n"
            "◈ ────────────────────────── ◈\n"
            "<i>No Pokédex items currently in the vault.</i>",
            parse_mode="HTML"
        )
        return

    lines = []
    for item in items:
        from_str = f"<code>{item.removed_from_user_id}</code>" if item.removed_from_user_id else "Owner"
        count_str = f"{item.pokemon_count:,} Pokémon" if item.pokemon_count else "0 Pokémon"
        lines.append(
            f"🏷 <code>{item.serial_id}</code> — <b>{html.escape(item.pokedex_name)}</b>\n"
            f"   └ 🐾 <b>{count_str}</b> | Source: {from_str}"
        )

    vault_text = (
        f"📦 <b>POKÉDEX VAULT ({len(items)} available)</b>\n"
        f"◈ ────────────────────────── ◈\n"
        + "\n\n".join(lines) +
        f"\n◈ ────────────────────────── ◈\n"
        f"<i>Use <code>/givepokedex &lt;user_id&gt; &lt;PDX-XXXX&gt;</code> to transfer an item.</i>"
    )
    if len(vault_text) > 4000:
        vault_text = vault_text[:4000] + "\n...<i>(truncated)</i>"
    await message.answer(vault_text, parse_mode="HTML")


# ======================================================
#  USER BAN SYSTEM -- Owner-only commands
# ======================================================

@router.message(Command("banuser", ignore_mention=True))
async def cmd_ban_user(message: Message, db: AsyncSession):
    """Owner-only: /banuser <user_id> [reason] -- permanently bans from using the bot."""
    if not message.from_user or message.from_user.id not in config.OWNER_IDS:
        await message.answer("<b>Access Denied.</b> Only the Bot Owner can ban users.", parse_mode="HTML")
        return

    parts = message.text.split(maxsplit=2)
    if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
        await message.answer(
            "<b>Usage:</b> <code>/banuser &lt;user_id&gt; [reason]</code>\n"
            "<i>Example: /banuser 123456789 Cheating</i>",
            parse_mode="HTML"
        )
        return

    target_id = int(parts[1])
    reason = parts[2].strip() if len(parts) == 3 else "No reason provided"

    if target_id in config.OWNER_IDS:
        await message.answer("❌ You cannot ban a Bot Owner.", parse_mode="HTML")
        return

    existing_stmt = select(BannedUser).where(BannedUser.user_id == target_id)
    existing_res = await db.execute(existing_stmt)
    existing = existing_res.scalar_one_or_none()
    if existing:
        await message.answer(
            f"ℹ️ User <code>{target_id}</code> is already banned.\n"
            f"Reason: <i>{html.escape(existing.reason or 'None')}</i>",
            parse_mode="HTML"
        )
        return

    u_stmt = select(User).where(User.id == target_id)
    u_res = await db.execute(u_stmt)
    target_user = u_res.scalar_one_or_none()
    display_name = html.escape(target_user.nickname or target_user.username or "Unknown") if target_user else "Unknown"
    username_str = f"@{target_user.username}" if (target_user and target_user.username) else f"ID {target_id}"

    ban_record = BannedUser(
        user_id=target_id,
        username=target_user.username if target_user else None,
        reason=reason,
        banned_by=message.from_user.id,
    )
    db.add(ban_record)
    await db.commit()

    from utils.ban_check import add_ban
    add_ban(target_id)

    await message.answer(
        f"🔨 <b>USER BANNED</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"👤 <b>User:</b> {html.escape(username_str)} — <b>{display_name}</b>\n"
        f"🆔 <b>ID:</b> <code>{target_id}</code>\n"
        f"📋 <b>Reason:</b> <i>{html.escape(reason)}</i>\n"
        f"◈ ────────────────────────── ◈\n"
        f"<i>This user can no longer use any bot commands.</i>",
        parse_mode="HTML"
    )


@router.message(Command("unbanuser", ignore_mention=True))
async def cmd_unban_user(message: Message, db: AsyncSession):
    """Owner-only: /unbanuser <user_id> -- lifts a bot ban."""
    if not message.from_user or message.from_user.id not in config.OWNER_IDS:
        await message.answer("<b>Access Denied.</b> Only the Bot Owner can unban users.", parse_mode="HTML")
        return

    parts = message.text.split()
    if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
        await message.answer("<b>Usage:</b> <code>/unbanuser &lt;user_id&gt;</code>", parse_mode="HTML")
        return

    target_id = int(parts[1])
    stmt = select(BannedUser).where(BannedUser.user_id == target_id)
    res = await db.execute(stmt)
    record = res.scalar_one_or_none()

    if not record:
        from utils.temp_ban import is_temp_banned, remove_temp_ban
        is_tb, _, _ = is_temp_banned(target_id)
        if is_tb:
            remove_temp_ban(target_id)
            await message.answer(
                f"✅ <b>TEMP BAN LIFTED</b>\n"
                f"◈ ────────────────────────── ◈\n"
                f"🆔 <b>User ID:</b> <code>{target_id}</code>\n"
                f"<i>The temporary ban on this user has been removed.</i>",
                parse_mode="HTML"
            )
            return
        await message.answer(f"ℹ️ User <code>{target_id}</code> is not currently banned.", parse_mode="HTML")
        return

    await db.execute(delete(BannedUser).where(BannedUser.user_id == target_id))
    await db.commit()

    from utils.ban_check import remove_ban
    remove_ban(target_id)

    await message.answer(
        f"✅ <b>USER UNBANNED</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"🆔 <b>User ID:</b> <code>{target_id}</code>\n"
        f"<i>This user can now use the bot again.</i>",
        parse_mode="HTML"
    )


@router.message(Command("bannedlist", ignore_mention=True))
async def cmd_banned_list(message: Message, db: AsyncSession):
    """Owner-only: /bannedlist -- shows all users banned from the bot."""
    if not message.from_user or message.from_user.id not in config.OWNER_IDS:
        await message.answer("<b>Access Denied.</b> Only the Bot Owner can view the ban list.", parse_mode="HTML")
        return

    stmt = select(BannedUser).order_by(BannedUser.banned_at.desc())
    res = await db.execute(stmt)
    records = res.scalars().all()

    if not records:
        await message.answer(
            "✅ <b>BANNED USERS LIST</b>\n"
            "◈ ────────────────────────── ◈\n"
            "<i>No users are currently banned.</i>",
            parse_mode="HTML"
        )
        return

    lines = []
    for r in records:
        uname = f"@{r.username}" if r.username else f"ID {r.user_id}"
        lines.append(f"• <code>{r.user_id}</code> ({html.escape(uname)}) — <i>{html.escape(r.reason or 'No reason')}</i>")

    text = (
        f"🔨 <b>BANNED USERS ({len(records)} total)</b>\n"
        f"◈ ────────────────────────── ◈\n"
        + "\n".join(lines) +
        f"\n◈ ────────────────────────── ◈\n"
        f"<i>Use <code>/unbanuser &lt;user_id&gt;</code> to lift a ban.</i>"
    )
    if len(text) > 4000:
        text = text[:4000] + "\n...<i>(truncated)</i>"
    await message.answer(text, parse_mode="HTML")


# ======================================================
#  TEMPORARY BOT BAN COMMANDS (Owner / Admin)
# ======================================================

@router.message(Command("tempban", ignore_mention=True))
async def cmd_tempban(message: Message, db: AsyncSession):
    """Owner/Admin: /tempban <user_id> [minutes] [reason] -- temporarily bans a user from using the bot."""
    caller_id = message.from_user.id if message.from_user else 0
    is_admin = bool(
        caller_id in getattr(config, "OWNER_IDS", [])
        or caller_id in getattr(config, "CO_OWNER_IDS", [])
        or (getattr(config, "ADMIN_IDS", None) and caller_id in config.ADMIN_IDS)
    )
    if not is_admin:
        await message.answer("❌ <b>Access Denied.</b> Only Bot Admins & Owners can issue temporary bans.", parse_mode="HTML")
        return

    parts = (message.text or "").split(maxsplit=3)
    if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
        await message.answer(
            "<b>Usage:</b> <code>/tempban &lt;user_id&gt; [minutes] [reason]</code>\n"
            "<i>Example: /tempban 123456789 30 Spamming in group</i>",
            parse_mode="HTML"
        )
        return

    target_id = int(parts[1])
    if target_id in getattr(config, "OWNER_IDS", []):
        await message.answer("❌ You cannot ban a Bot Owner.", parse_mode="HTML")
        return

    minutes = 30
    reason = "Temporarily banned by admin"
    if len(parts) >= 3:
        if parts[2].isdigit():
            minutes = max(1, int(parts[2]))
            if len(parts) == 4:
                reason = parts[3].strip()
        else:
            reason = " ".join(parts[2:]).strip()

    duration_secs = minutes * 60
    from utils.temp_ban import apply_temp_ban, format_duration
    rec = apply_temp_ban(
        user_id=target_id,
        duration_seconds=duration_secs,
        reason=reason,
        chat_id=message.chat.id,
        chat_title=message.chat.title or "Admin Action"
    )

    dur_str = format_duration(duration_secs)
    await message.answer(
        f"⏳ <b>USER TEMPORARILY BANNED</b>\n"
        f"◈ ────────────────────────── ◈\n"
        f"🆔 <b>Target ID:</b> <code>{target_id}</code>\n"
        f"⏱️ <b>Duration:</b> <b>{dur_str}</b> ({minutes} minutes)\n"
        f"📋 <b>Reason:</b> <i>{html.escape(reason)}</i>\n"
        f"◈ ────────────────────────── ◈\n"
        f"<i>This user cannot use any bot commands until the timer expires. Use <code>/untempban {target_id}</code> to lift early.</i>",
        parse_mode="HTML"
    )


@router.message(Command("untempban", "unban_temp", ignore_mention=True))
async def cmd_untempban(message: Message):
    """Owner/Admin: /untempban <user_id> -- lifts a temporary bot ban."""
    caller_id = message.from_user.id if message.from_user else 0
    is_admin = bool(
        caller_id in getattr(config, "OWNER_IDS", [])
        or caller_id in getattr(config, "CO_OWNER_IDS", [])
        or (getattr(config, "ADMIN_IDS", None) and caller_id in config.ADMIN_IDS)
    )
    if not is_admin:
        await message.answer("❌ <b>Access Denied.</b> Only Bot Admins & Owners can lift temporary bans.", parse_mode="HTML")
        return

    parts = (message.text or "").split()
    if len(parts) < 2 or not parts[1].lstrip("-").isdigit():
        await message.answer("<b>Usage:</b> <code>/untempban &lt;user_id&gt;</code>", parse_mode="HTML")
        return

    target_id = int(parts[1])
    from utils.temp_ban import remove_temp_ban
    removed = remove_temp_ban(target_id)
    if removed:
        await message.answer(
            f"✅ <b>TEMP BAN LIFTED</b>\n"
            f"◈ ────────────────────────── ◈\n"
            f"🆔 <b>User ID:</b> <code>{target_id}</code>\n"
            f"◈ ────────────────────────── ◈\n"
            f"<i>The temporary ban has been removed. User can now use the bot.</i>",
            parse_mode="HTML"
        )
    else:
        await message.answer(f"ℹ️ User <code>{target_id}</code> does not have an active temporary ban.", parse_mode="HTML")


@router.message(Command("tempbans", "tempbanned", "tempbanlist", ignore_mention=True))
async def cmd_tempbans_list(message: Message):
    """Owner/Admin: /tempbans -- view all users currently on a temporary ban."""
    caller_id = message.from_user.id if message.from_user else 0
    is_admin = bool(
        caller_id in getattr(config, "OWNER_IDS", [])
        or caller_id in getattr(config, "CO_OWNER_IDS", [])
        or (getattr(config, "ADMIN_IDS", None) and caller_id in config.ADMIN_IDS)
    )
    if not is_admin:
        await message.answer("❌ <b>Access Denied.</b> Only Bot Admins & Owners can view the temporary ban list.", parse_mode="HTML")
        return

    from utils.temp_ban import get_all_temp_bans, format_duration
    active = get_all_temp_bans()
    if not active:
        await message.answer(
            "✅ <b>ACTIVE TEMPORARY BANS</b>\n"
            f"◈ ────────────────────────── ◈\n"
            f"<i>No users are currently temporarily banned.</i>",
            parse_mode="HTML"
        )
        return

    lines = []
    for r in active:
        uid = r["user_id"]
        uname = f"@{r['username']}" if r.get("username") else f"ID {uid}"
        rem_str = format_duration(r.get("remaining_seconds", 0))
        reason = r.get("reason", "Spamming")
        lines.append(f"• <code>{uid}</code> ({html.escape(uname)}) — ⏱️ <b>{rem_str} left</b>\n  └ <i>{html.escape(reason)}</i>")

    text = (
        f"⏳ <b>ACTIVE TEMPORARY BANS ({len(active)} total)</b>\n"
        f"◈ ────────────────────────── ◈\n"
        + "\n".join(lines) +
        f"\n◈ ────────────────────────── ◈\n"
        f"<i>Use <code>/untempban &lt;user_id&gt;</code> to lift any ban early.</i>"
    )
    if len(text) > 4000:
        text = text[:4000] + "\n...<i>(truncated)</i>"
    await message.answer(text, parse_mode="HTML")


# ======================================================
#  EVENT CALENDAR MANAGEMENT -- Admin / Owner commands
# ======================================================

from utils.settings import set_events_calendar_text, reset_events_calendar_text, get_events_calendar_text

@router.message(Command("setevents", "updateevents", "editevents", ignore_mention=True))
async def cmd_set_events(message: Message, db: AsyncSession):
    """Admin/Owner: /setevents <text> or reply to any message with /setevents to update the /events calendar."""
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ <b>Access Denied.</b> Only Bot Admins & Owner can update the event calendar.", parse_mode="HTML")
        return

    new_text = None

    # Option 1: Reply to another message to copy its exact formatting / HTML
    if message.reply_to_message:
        replied = message.reply_to_message
        new_text = getattr(replied, "html_text", None) or replied.text or replied.caption
    
    # Option 2: Text provided directly after /setevents
    if not new_text:
        raw_html = getattr(message, "html_text", None) or message.text or ""
        parts = raw_html.split(maxsplit=1)
        if len(parts) > 1 and parts[1].strip():
            new_text = parts[1].strip()

    if not new_text or not new_text.strip():
        current_preview = get_events_calendar_text()
        if len(current_preview) > 300:
            current_preview = current_preview[:300] + "...\n<i>(truncated)</i>"
        
        await message.answer(
            "⚠️ <b>How to Update the /events Calendar</b>\n"
            "◈ ────────────────────────── ◈\n"
            "<b>Method 1 (Recommended):</b>\n"
            "Format your announcement message in Telegram (with bold, emojis, links, quotes), then <b>reply to it</b> with <code>/setevents</code>.\n\n"
            "<b>Method 2:</b>\n"
            "Type: <code>/setevents &lt;your message text&gt;</code>\n\n"
            "<b>Current Active Preview:</b>\n"
            f"<blockquote>{current_preview}</blockquote>\n"
            "<i>To reset to default, use <code>/resetevents</code>.</i>",
            parse_mode="HTML"
        )
        return

    # Save to database and in-memory cache
    await set_events_calendar_text(new_text, db)

    await message.answer(
        "✅ <b>EVENT CALENDAR UPDATED!</b>\n"
        "◈ ────────────────────────── ◈\n"
        "<i>The /events calendar has been saved and is now live across the bot!</i>\n\n"
        "<b>New Live Content:</b>\n\n"
        + new_text,
        parse_mode="HTML"
    )


@router.message(Command("resetevents", ignore_mention=True))
async def cmd_reset_events(message: Message, db: AsyncSession):
    """Admin/Owner: /resetevents -- resets the /events calendar back to default template."""
    if not message.from_user or message.from_user.id not in config.ADMIN_IDS:
        await message.answer("❌ <b>Access Denied.</b> Only Bot Admins & Owner can reset the event calendar.", parse_mode="HTML")
        return

    await reset_events_calendar_text(db)

    await message.answer(
        "🔄 <b>EVENT CALENDAR RESET</b>\n"
        "◈ ────────────────────────── ◈\n"
        "<i>The /events calendar has been reset to the default template.</i>\n\n"
        + get_events_calendar_text(),
        parse_mode="HTML"
    )


# ── MAINTENANCE MODE MANAGEMENT ──────────────────────────────────────────────
from aiogram.types import InlineKeyboardMarkup
from utils.maintenance import (
    is_maintenance_mode,
    is_maintenance_exempt,
    get_maintenance_info,
    set_maintenance_mode,
)

def build_maintenance_card() -> tuple[str, InlineKeyboardMarkup]:
    info = get_maintenance_info()
    is_on = info.get("enabled", False)
    reason = info.get("reason")
    started_at = info.get("started_at")
    enabled_by = info.get("enabled_by")

    status_badge = "🔴 <b>MAINTENANCE MODE (ACTIVE)</b>" if is_on else "🟢 <b>NORMAL OPERATION (LIVE)</b>"
    
    details = []
    if is_on:
        if reason:
            details.append(f"📋 <b>Reason:</b> <code>{html.escape(reason)}</code>")
        if started_at:
            from datetime import datetime
            dt = datetime.fromtimestamp(started_at).strftime("%Y-%m-%d %H:%M:%S")
            details.append(f"⏱️ <b>Active Since:</b> <code>{dt}</code>")
        if enabled_by:
            details.append(f"👤 <b>Activated By:</b> <code>{enabled_by}</code>")
    else:
        details.append("✨ All trainers can freely access PokéEmpire commands and games.")

    details_str = "\n".join(details)
    
    owner_str = ", ".join(str(x) for x in config.OWNER_IDS)
    co_owner_str = ", ".join(str(x) for x in config.CO_OWNER_IDS)
    dev_str = ", ".join(str(x) for x in config.DEV_IDS)

    text = (
        "🚧 <b>POKÉEMPIRE MAINTENANCE CONTROLLER</b> 🚧\n"
        "◈ ───────────────────────────────── ◈\n"
        f"<b>Current Status:</b> {status_badge}\n\n"
        f"<blockquote>{details_str}\n\n"
        f"👑 <b>Exempt Roles (Can still use bot):</b>\n"
        f"• <b>Owner:</b> <code>{owner_str}</code>\n"
        f"• <b>Co-Owners:</b> <code>{co_owner_str}</code>\n"
        f"• <b>Developers:</b> <code>{dev_str}</code></blockquote>\n"
        "◈ ───────────────────────────────── ◈\n"
        "<i>Use the controls below or use <code>/maintenance on [reason]</code> / <code>/maintenance off</code>.</i>"
    )

    builder = InlineKeyboardBuilder()
    if is_on:
        builder.row(InlineKeyboardButton(text="🟢 Turn Maintenance OFF", callback_data="maint_toggle_off"))
    else:
        builder.row(InlineKeyboardButton(text="🔴 Turn Maintenance ON", callback_data="maint_toggle_on"))
    
    builder.row(
        InlineKeyboardButton(text="🔄 Refresh Status", callback_data="maint_refresh"),
        InlineKeyboardButton(text="❌ Close", callback_data="maint_close")
    )
    return text, builder.as_markup()


@router.message(Command("maintenance", "maint", ignore_mention=True))
async def cmd_maintenance(message: Message, db: AsyncSession):
    user_id = message.from_user.id if message.from_user else None
    if not is_maintenance_exempt(user_id):
        await message.answer(
            "⛔ <b>Access Denied</b>\n"
            "◈ ────────────────── ◈\n"
            "<i>Only the Bot Owner, Co-Owner, and Developers can access maintenance controls.</i>",
            parse_mode="HTML"
        )
        return

    args = (message.text or "").strip().split(maxsplit=2)
    subcmd = args[1].lower() if len(args) > 1 else None

    if subcmd in ["on", "enable", "start", "1", "true"]:
        reason = args[2] if len(args) > 2 else "Routine system update & optimization"
        await set_maintenance_mode(enabled=True, reason=reason, enabled_by=user_id, db=db)
        text, markup = build_maintenance_card()
        await message.answer(
            f"✅ <b>Maintenance mode enabled successfully!</b>\n\n{text}",
            reply_markup=markup,
            parse_mode="HTML"
        )
        return
    elif subcmd in ["off", "disable", "stop", "0", "false"]:
        await set_maintenance_mode(enabled=False, db=db)
        text, markup = build_maintenance_card()
        await message.answer(
            f"✅ <b>Maintenance mode disabled successfully!</b>\n\n{text}",
            reply_markup=markup,
            parse_mode="HTML"
        )
        return

    text, markup = build_maintenance_card()
    await message.answer(text, reply_markup=markup, parse_mode="HTML")


@router.callback_query(F.data == "maint_toggle_on")
async def cb_maintenance_on(callback: CallbackQuery, db: AsyncSession):
    user_id = callback.from_user.id if callback.from_user else None
    if not is_maintenance_exempt(user_id):
        await callback.answer("⛔ Access denied. Only Owner, Co-Owner & Developers can use this.", show_alert=True)
        return
    await set_maintenance_mode(enabled=True, reason="System maintenance & database upgrade", enabled_by=user_id, db=db)
    text, markup = build_maintenance_card()
    try:
        await callback.message.edit_text(text, reply_markup=markup, parse_mode="HTML")
    except Exception:
        pass
    await callback.answer("🔴 Maintenance mode is now ON! Non-exempt users will be blocked.", show_alert=True)


@router.callback_query(F.data == "maint_toggle_off")
async def cb_maintenance_off(callback: CallbackQuery, db: AsyncSession):
    user_id = callback.from_user.id if callback.from_user else None
    if not is_maintenance_exempt(user_id):
        await callback.answer("⛔ Access denied. Only Owner, Co-Owner & Developers can use this.", show_alert=True)
        return
    await set_maintenance_mode(enabled=False, db=db)
    text, markup = build_maintenance_card()
    try:
        await callback.message.edit_text(text, reply_markup=markup, parse_mode="HTML")
    except Exception:
        pass
    await callback.answer("🟢 Maintenance mode is now OFF! Bot is live for all users.", show_alert=True)


@router.callback_query(F.data == "maint_refresh")
async def cb_maintenance_refresh(callback: CallbackQuery):
    user_id = callback.from_user.id if callback.from_user else None
    if not is_maintenance_exempt(user_id):
        await callback.answer("⛔ Access denied.", show_alert=True)
        return
    text, markup = build_maintenance_card()
    try:
        await callback.message.edit_text(text, reply_markup=markup, parse_mode="HTML")
    except Exception:
        pass
    await callback.answer("🔄 Status refreshed!")


@router.callback_query(F.data == "maint_close")
async def cb_maintenance_close(callback: CallbackQuery):
    try:
        await callback.message.delete()
    except Exception:
        pass
    await callback.answer()
