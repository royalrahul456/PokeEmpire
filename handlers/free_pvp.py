"""Launch the independent free trainer arena."""
import secrets

from aiogram import Router
from aiogram.filters import Command
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, Message

router = Router()


@router.message(Command("pvp", ignore_mention=True))
async def open_free_arena(message: Message):
    bot = await message.bot.me()
    group = message.chat.type in ("group", "supergroup")
    start = "pvp_" + secrets.token_urlsafe(12) if group else "pvp"
    link = f"https://t.me/{bot.username}?startapp={start}"
    text = (
        "Free PvP · 20 seconds per turn\n"
        + ("Two trainers can tap this invitation and join the same room."
           if group else "Tap below to find another trainer. Use /pvp in a group to play a friend.")
    )
    keyboard = InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="⚔️ Open free PvP", url=link)
    ]])
    await message.answer(text, reply_markup=keyboard)
