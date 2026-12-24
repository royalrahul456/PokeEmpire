"""Telegram-only trainer pass. Each page reads fresh trainer data."""
import asyncio
import logging
from datetime import datetime, timedelta, timezone

from aiogram import F, Router
from aiogram.exceptions import TelegramBadRequest, TelegramForbiddenError
from aiogram.filters import Command
from aiogram.types import (BufferedInputFile, CallbackQuery, InlineKeyboardButton,
                           InlineKeyboardMarkup, InputMediaPhoto, Message)
from sqlalchemy import distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from database.models import User, UserPokemon
from utils.streak import get_streak_data, get_streak_rank
from utils.trainer_cards import achievements, label, streak_card
from utils.trainer_level import get_xp_required_for_next_level, get_trainer_title
from utils.trainer_pass import MILESTONES, Progress, render

router = Router()
log = logging.getLogger(__name__)
PAGES = {"level": "⚡ Level", "streak": "🔥 Streak", "badges": "🏅 Badges"}


def keyboard(uid, page, private):
    buttons = [
        InlineKeyboardButton(text=title, callback_data=f"pass:{uid}:{key}",
                             style="primary" if key == page else None)
        for key, title in PAGES.items()
    ]
    actions = [InlineKeyboardButton(text="↻ Refresh", callback_data=f"pass:{uid}:{page}")]
    if page == "streak":
        actions.append(InlineKeyboardButton(text="🏆 Rankings", callback_data="lb_type_streak"))
    elif private:
        actions.append(InlineKeyboardButton(text="📖 Pokédex", callback_data="dm_dex_1"))
    rows = [buttons, actions]
    if private:
        rows.append([InlineKeyboardButton(text="‹ Trainer hub", callback_data="dm_home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def build_pass(user, db, page):
    today = datetime.now(timezone.utc).date()
    data = await get_streak_data(user.id, db=db)
    counts = (await db.execute(select(
        func.count(UserPokemon.id), func.count(distinct(UserPokemon.pokemon_id)),
        func.count(UserPokemon.id).filter(UserPokemon.is_shiny.is_(True)),
    ).where(UserPokemon.user_id == user.id))).one()
    level = user.trainer_level or 1
    secured = data.get("last_secured_date")
    p = Progress(level, user.trainer_xp or 0, get_xp_required_for_next_level(level),
                 *counts, data["current_streak"], data["best_streak"],
                 3 if secured == today.isoformat() else min(3, data["catches_today"]),
                 data.get("freezes_available", 0))
    name = user.profile_name or user.nickname or user.username or "Trainer"
    if page == "streak":
        caption = streak_card(name, p.streak, p.best, get_streak_rank(p.streak), p.today,
                              data.get("is_frozen", False), p.shields,
                              secured not in (today.isoformat(), (today-timedelta(days=1)).isoformat()))
    elif page == "badges":
        caption = achievements(name, p.count, MILESTONES)
    else:
        caption = (
            f"⚡ <b>{label(name)}</b>   ·   {label(get_trainer_title(level))}\n"
            f"Lv. {level}    <code>{p.xp:,} / {p.required:,} XP</code>\n\n"
            f"<blockquote>🎒 {p.count:,} Pokémon   ·   {p.unique:,} species   ·   ✨ {p.shiny:,} shiny\n"
            f"🔥 {p.streak} day streak   ·   🏅 {p.earned} of 8 badges</blockquote>\n"
            + (f"Catch <b>{3-p.today}</b> more today to secure your streak." if p.today < 3
               else "✓ Daily catches complete. Check /quests for your next goal.")
        )
    return p, caption


async def image_file(page, progress):
    try:
        data = await asyncio.to_thread(render, page, progress)
        return BufferedInputFile(data, filename=f"trainer-{page}.jpg")
    except Exception:
        log.exception("Trainer card rendering failed")
        return None


async def show_pass(message, user, db, page, *, edit=False):
    progress, caption = await build_pass(user, db, page)
    markup = keyboard(user.id, page, message.chat.type == "private")
    options = dict(caption=caption, parse_mode="HTML")
    if edit and message.text:
        if message.html_text != caption or message.reply_markup != markup:
            await message.edit_text(caption, parse_mode="HTML", reply_markup=markup)
        return
    image = await image_file(page, progress)
    if image:
        try:
            if edit:
                await message.edit_media(media=InputMediaPhoto(media=image, **options), reply_markup=markup)
            else:
                await message.answer_photo(photo=image, reply_markup=markup, **options)
            return
        except (TelegramBadRequest, TelegramForbiddenError):
            if edit:
                raise
    await message.answer(caption, reply_markup=markup, parse_mode="HTML")


@router.message(Command("pass", "trainer", ignore_mention=True))
async def command_pass(message: Message, db: AsyncSession):
    user = await db.get(User, message.from_user.id) if message.from_user else None
    if not user:
        await message.answer("Use /start to register your trainer first.")
        return
    await show_pass(message, user, db, "level")


@router.callback_query(F.data.startswith("pass:"))
async def change_page(callback: CallbackQuery, db: AsyncSession):
    parts = callback.data.split(":")
    if len(parts)!=3 or parts[2] not in PAGES or not isinstance(callback.message, Message):
        await callback.answer("Open a new card with /pass.")
        return
    if parts[1] != str(callback.from_user.id):
        await callback.answer("Use /pass to open your own trainer card.", show_alert=True)
        return
    await callback.answer()
    user = await db.get(User, callback.from_user.id)
    if user:
        try:
            await show_pass(callback.message, user, db, parts[2], edit=True)
        except TelegramBadRequest as exc:
            if "message is not modified" not in str(exc).lower():
                await callback.message.answer("Open a fresh trainer card with /pass.")


@router.callback_query(F.data == "open_trainer_pass")
async def open_pass(callback: CallbackQuery, db: AsyncSession):
    await callback.answer()
    if not isinstance(callback.message, Message) or callback.message.chat.type != "private":
        return
    user = await db.get(User, callback.from_user.id)
    if user:
        await show_pass(callback.message, user, db, "level")
