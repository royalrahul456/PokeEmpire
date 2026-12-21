import time
import logging
from typing import Callable, Dict, Any, Awaitable, Tuple
from aiogram import BaseMiddleware
from aiogram.types import TelegramObject, Message, CallbackQuery, InlineKeyboardMarkup
from sqlalchemy import select
import config
from database.database import SessionLocal
from database.models import User

logger = logging.getLogger(__name__)

OFFICIAL_GROUP_URL = "https://t.me/pokeempireunion"
OFFICIAL_CHANNEL_URL = "https://t.me/pokeempireupdates"

# In-memory cache to prevent hitting Telegram API limits on every message
# user_id -> ((in_group: bool, in_channel: bool), timestamp: float)
membership_cache: Dict[int, Tuple[Tuple[bool, bool], float]] = {}

# In-memory cache for DM /start status: user_id -> bool
dm_started_cache: Dict[int, bool] = {}


async def _is_chat_member(bot, chat_target, user_id: int) -> bool:
    """Checks if user_id is an active member of chat_target. Fails open on API config errors."""
    try:
        member = await bot.get_chat_member(chat_id=chat_target, user_id=user_id)
        return member.status not in ("left", "kicked")
    except Exception as e:
        logger.warning(f"Membership check error for user={user_id} in chat={chat_target}: {e}")
        return True


async def check_membership_details(
    bot,
    user_id: int,
    force_refresh: bool = False,
    current_chat_id: int = None
) -> Tuple[bool, bool]:
    """
    Returns (in_official_group, in_updates_channel) with in-memory caching.
    """
    if user_id in config.ADMIN_IDS:
        return True, True

    now = time.time()
    if not force_refresh and user_id in membership_cache:
        (in_group, in_channel), cached_time = membership_cache[user_id]
        if current_chat_id and config.is_official_group(chat_id=current_chat_id):
            in_group = True
        all_ok = in_group and in_channel
        cache_duration = 300 if all_ok else 10
        if now - cached_time < cache_duration:
            return in_group, in_channel

    group_target = getattr(config, "MAIN_GROUP_ID", None) or "@pokeempireunion"
    channel_target = getattr(config, "UPDATES_CHANNEL", None) or "@pokeempireupdates"

    if current_chat_id and config.is_official_group(chat_id=current_chat_id):
        in_group = True
    else:
        in_group = await _is_chat_member(bot, group_target, user_id)

    in_channel = await _is_chat_member(bot, channel_target, user_id)

    membership_cache[user_id] = ((in_group, in_channel), now)
    return in_group, in_channel


async def check_membership(bot, user_id: int, force_refresh: bool = False) -> bool:
    """Checks if a user is a member of BOTH the official group and updates channel."""
    in_group, in_channel = await check_membership_details(bot, user_id, force_refresh=force_refresh)
    return in_group and in_channel


async def has_dm_started(user_id: int) -> bool:
    """Checks whether the user (new or old) has started the bot in private DM."""
    if user_id in config.ADMIN_IDS:
        return True
    cached = dm_started_cache.get(user_id)
    if cached is True:
        return True

    try:
        async with SessionLocal() as db:
            res = await db.execute(select(User.dm_started).where(User.id == user_id))
            val = res.scalar_one_or_none()
            started = bool(val)
            dm_started_cache[user_id] = started
            return started
    except Exception as e:
        logger.warning(f"Error checking dm_started for user={user_id}: {e}")
        return True


async def mark_dm_started(user_id: int, username: str = None, nickname: str = None):
    """Marks a user as having started the bot in private DM."""
    if dm_started_cache.get(user_id) is True:
        return
    dm_started_cache[user_id] = True
    try:
        async with SessionLocal() as db:
            res = await db.execute(select(User).where(User.id == user_id))
            user_obj = res.scalar_one_or_none()
            if user_obj:
                if not user_obj.dm_started:
                    user_obj.dm_started = True
                    await db.commit()
            else:
                user_obj = User(
                    id=user_id,
                    username=username,
                    nickname=nickname or "Trainer",
                    coins=500,
                    dm_started=True,
                )
                db.add(user_obj)
                await db.commit()
    except Exception as e:
        logger.warning(f"Error marking dm_started for user={user_id}: {e}")


def get_join_keyboard(include_dm_start: bool = True, include_verify: bool = True) -> InlineKeyboardMarkup:
    """Generates inline keyboard with Official Group, Updates Channel, DM Start, and Verify buttons."""
    from keyboards.inline import create_styled_button

    rows = [
        [
            create_styled_button(text="👥 Join Official Group", key="support", url=OFFICIAL_GROUP_URL),
            create_styled_button(text="📢 Join Updates Channel", key="updates", url=OFFICIAL_CHANNEL_URL),
        ]
    ]
    if include_dm_start:
        main_uname = getattr(config, "MAIN_BOT_USERNAME", "@pokeempirebot").lstrip("@")
        rows.append([
            create_styled_button(text="🤖 Start Bot in DM", key="start", url=f"https://t.me/{main_uname}?start=start")
        ])
    if include_verify:
        rows.append([
            create_styled_button(text="🔄 Verify Membership", key="refresh", callback_data="verify_membership")
        ])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def build_restriction_message(in_group: bool, in_channel: bool, dm_ok: bool) -> str:
    """Builds a clean HTML article-style restriction notice."""
    grp_icon = "✅" if in_group else "❌"
    chn_icon = "✅" if in_channel else "❌"
    dm_icon = "✅" if dm_ok else "❌"

    return (
        "🔒 <b>ACCESS RESTRICTED — ACTION REQUIRED</b> 🔒\n"
        "◈ ────────────────────────── ◈\n"
        "<blockquote>To use <b>PokéEmpire</b> commands, please complete the steps below:\n\n"
        f"{grp_icon} <b>Official Group:</b> <a href='{OFFICIAL_GROUP_URL}'>PokeEmpire Union</a>\n"
        f"{chn_icon} <b>Updates Channel:</b> <a href='{OFFICIAL_CHANNEL_URL}'>PokeEmpire Updates</a>\n"
        f"{dm_icon} <b>Start Bot in DM:</b> Send <code>/start</code> to the bot in private chat</blockquote>\n\n"
        "👇 <i>Complete the missing steps above, then tap Verify or retry your command!</i>"
    )


class MembershipMiddleware(BaseMiddleware):
    """
    Middleware that enforces:
    1. Membership in the official group (https://t.me/pokeempireunion)
    2. Membership in the updates channel (https://t.me/pokeempireupdates)
    3. Having started the bot in private DM (for both new and existing players)
    """
    def __init__(self, check_bot=None):
        self.check_bot = check_bot

    async def __call__(
        self,
        handler: Callable[[TelegramObject, Dict[str, Any]], Awaitable[Any]],
        event: TelegramObject,
        data: Dict[str, Any]
    ) -> Any:
        bot = self.check_bot or data.get("bot") or getattr(event, "bot", None)
        user = None
        chat = None
        is_callback = isinstance(event, CallbackQuery)
        is_message = isinstance(event, Message)

        if is_message:
            user = event.from_user
            chat = event.chat
        elif is_callback:
            user = event.from_user
            chat = event.message.chat if event.message else None

        if not user or user.is_bot:
            return await handler(event, data)

        # Bypass for admins/owners/devs
        if user.id in config.ADMIN_IDS:
            return await handler(event, data)

        is_private = bool(chat and chat.type == "private")

        # If user is interacting in private DM, mark dm_started immediately
        if is_private:
            await mark_dm_started(
                user.id,
                username=getattr(user, "username", None),
                nickname=getattr(user, "first_name", None),
            )
            if is_callback and event.data == "verify_membership":
                return await handler(event, data)

        if is_callback and event.data == "verify_membership":
            return await handler(event, data)

        # Determine whether this update is a command or callback that should be gated
        should_check = False
        if is_private:
            should_check = True
        else:
            if is_message:
                raw_t = (event.text or event.caption or "").strip()
                if raw_t.startswith("/"):
                    cmd_token = raw_t[1:].split(maxsplit=1)[0]
                    cmd_name, at_sep, mention = cmd_token.partition("@")
                    cmd_name = cmd_name.lower()

                    # Ignore commands explicitly addressed to another bot (e.g. /help@OtherBot)
                    if at_sep:
                        allowed_bots = {
                            getattr(config, "MAIN_BOT_USERNAME", "@pokeempirebot").lstrip("@").lower(),
                            getattr(config, "GAMES_BOT_USERNAME", "@PokeXArenaBot").lstrip("@").lower(),
                        }
                        if mention.lower() not in allowed_bots:
                            return await handler(event, data)

                    # On Games Bot in groups, skip Main-Bot-owned RPG commands unless explicitly mentioned
                    if self.check_bot is not None:
                        rpg_cmds = {
                            "balance", "bal", "coins", "wallet",
                            "streak", "streaks", "daily",
                            "streaklb", "slb", "streakslb", "streaksleaderboard",
                        }
                        games_uname = getattr(config, "GAMES_BOT_USERNAME", "@PokeXArenaBot").lstrip("@").lower()
                        if cmd_name in rpg_cmds and mention.lower() != games_uname:
                            return await handler(event, data)

                    should_check = True
            elif is_callback:
                should_check = True

        if not should_check:
            return await handler(event, data)

        current_chat_id = chat.id if chat else None
        in_group, in_channel = await check_membership_details(
            bot, user.id, force_refresh=False, current_chat_id=current_chat_id
        )
        dm_ok = True if is_private else await has_dm_started(user.id)

        if in_group and in_channel and dm_ok:
            return await handler(event, data)

        msg_text = build_restriction_message(in_group, in_channel, dm_ok)
        kb = get_join_keyboard(include_dm_start=not dm_ok, include_verify=True)

        if is_callback:
            missing = []
            if not in_group:
                missing.append("Official Group")
            if not in_channel:
                missing.append("Updates Channel")
            if not dm_ok:
                missing.append("Start Bot in DM")
            await event.answer(
                f"🔒 Please complete: {', '.join(missing)}",
                show_alert=True
            )
            if is_private and event.message:
                try:
                    await event.message.edit_text(
                        msg_text,
                        parse_mode="HTML",
                        reply_markup=kb,
                        disable_web_page_preview=True,
                    )
                except Exception:
                    pass
            return

        # Message reply
        try:
            await event.reply(
                msg_text,
                parse_mode="HTML",
                reply_markup=kb,
                disable_web_page_preview=True,
            )
        except Exception:
            try:
                await event.answer(
                    msg_text,
                    parse_mode="HTML",
                    reply_markup=kb,
                    disable_web_page_preview=True,
                )
            except Exception:
                pass
        return
