import html
from datetime import datetime
from typing import Dict, List, Tuple, Optional

from aiogram import Router, F
from aiogram.filters import Command
from aiogram.types import Message, CallbackQuery, InlineKeyboardMarkup, LinkPreviewOptions
from aiogram.utils.keyboard import InlineKeyboardBuilder
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

import config
from database.models import User, Pokemon, UserPokemon, PokemonFormMedia
from keyboards.inline import create_styled_button
from utils.formatters import get_rarity_emoji
from utils.settings import get_custom_rarity_forms, send_safe_media, get_card_preview_url

router = Router()

# Key -> (Display Badge, Unlock Description)
TITLE_CATALOG: List[Tuple[str, str, str]] = [
    ("god_of_creation", "⚡ God Of Creation", "Exclusive to the Bot Owner"),
    ("rookie", "🌱 Rookie Trainer", "Default starter title"),
    ("streak_master", "🔥 Streak Master", "Reach a 7-day catch streak"),
    ("tycoon", "💰 Empire Tycoon", "Hold 100,000+ coins"),
    ("shiny_hunter", "✨ Shiny Hunter", "Own 10+ Shiny Pokémon"),
    ("mythic_collector", "🐉 Mythic Collector", "Own 5+ Legendary/Mythical Pokémon"),
    ("vip_legend", "👑 VIP Legend", "Active VIP membership"),
    ("centurion", "🏆 Centurion", "Own 1,000+ Pokémon"),
]

TITLE_LABELS: Dict[str, str] = {k: label for k, label, _ in TITLE_CATALOG}

DEFAULT_FORM_NAMES = {
    0: "",
    1: "AMV",
    2: "Dmax",
    3: "Gmax",
    4: "Z-Move",
    5: "Terastal",
}


def get_user_title_badge(user: Optional[User]) -> str:
    """Returns formatted equipped title badge; Owners default directly to God Of Creation."""
    if not user:
        return "🌱 Rookie Trainer"
    is_owner = user.id in getattr(config, "OWNER_IDS", [])
    key = getattr(user, "equipped_title", None)
    if not key:
        key = "god_of_creation" if is_owner else "rookie"
    if key == "god_of_creation" and not is_owner:
        key = "rookie"
    return TITLE_LABELS.get(key, "🌱 Rookie Trainer")


async def _get_or_create_user(db: AsyncSession, tg_user) -> User:
    res = await db.execute(select(User).where(User.id == tg_user.id))
    user = res.scalar_one_or_none()
    if not user:
        user = User(
            id=tg_user.id,
            username=tg_user.username,
            nickname=tg_user.first_name or "Trainer",
            coins=500,
        )
        db.add(user)
        await db.commit()
    return user


async def _get_unlocked_title_keys(db: AsyncSession, user: User) -> set:
    unlocked = {"rookie"}
    if user.id in getattr(config, "OWNER_IDS", []):
        unlocked.add("god_of_creation")

    if (getattr(user, "best_streak", 0) or 0) >= 7 or (getattr(user, "current_streak", 0) or 0) >= 7:
        unlocked.add("streak_master")

    if (user.coins or 0) >= 100_000:
        unlocked.add("tycoon")

    is_vip = bool(getattr(user, "is_vip", False))
    vip_exp = getattr(user, "vip_expiry", None)
    if is_vip and (vip_exp is None or vip_exp > datetime.utcnow()):
        unlocked.add("vip_legend")

    total_res = await db.execute(select(func.count(UserPokemon.id)).where(UserPokemon.user_id == user.id))
    total_owned = total_res.scalar() or 0
    if total_owned >= 1000:
        unlocked.add("centurion")

    shiny_res = await db.execute(
        select(func.count(UserPokemon.id)).where(UserPokemon.user_id == user.id, UserPokemon.is_shiny == True)
    )
    if (shiny_res.scalar() or 0) >= 10:
        unlocked.add("shiny_hunter")

    mythic_res = await db.execute(
        select(func.count(UserPokemon.id))
        .join(Pokemon, UserPokemon.pokemon_id == Pokemon.id)
        .where(UserPokemon.user_id == user.id, Pokemon.rarity.in_(["Legendary", "Mythical"]))
    )
    if (mythic_res.scalar() or 0) >= 5:
        unlocked.add("mythic_collector")

    return unlocked


def _build_titles_view(user: User, unlocked: set) -> Tuple[str, InlineKeyboardMarkup]:
    is_owner = user.id in getattr(config, "OWNER_IDS", [])
    equipped = getattr(user, "equipped_title", None) or ("god_of_creation" if is_owner else "rookie")
    if equipped not in unlocked:
        equipped = "god_of_creation" if is_owner else "rookie"

    display_name = html.escape(user.profile_name or user.nickname or "Trainer")
    equipped_label = TITLE_LABELS.get(equipped, "🌱 Rookie Trainer")

    lines = []
    for key, label, desc in TITLE_CATALOG:
        if key in unlocked:
            tag = " <i>(Equipped)</i>" if key == equipped else ""
            lines.append(f"✅ <b>{label}</b>{tag} — <i>{desc}</i>")
        else:
            lines.append(f"🔒 <b>{label}</b> — <i>{desc}</i>")

    text = (
        "🎭 <b>TRAINER TITLES</b> 🎭\n"
        "◈ ────────────────────────── ◈\n"
        f"<blockquote>👤 <b>Trainer:</b> <b>{display_name}</b>\n"
        f"🏷️ <b>Active Title:</b> <code>[{equipped_label}]</code>\n\n"
        + "\n".join(lines)
        + "</blockquote>\n\n"
        "👇 <i>Tap an unlocked title below to equip it:</i>"
    )

    builder = InlineKeyboardBuilder()
    row_btns = []
    for key, label, _ in TITLE_CATALOG:
        if key not in unlocked:
            continue
        btn_text = f"{label} ✓" if key == equipped else label
        row_btns.append(
            create_styled_button(
                text=btn_text,
                key="profile",
                callback_data=f"title_eq_{user.id}_{key}",
            )
        )
        if len(row_btns) == 2:
            builder.row(*row_btns)
            row_btns = []
    if row_btns:
        builder.row(*row_btns)

    return text, builder.as_markup()


@router.message(Command("titles", "title", ignore_mention=True))
async def cmd_titles(message: Message, db: AsyncSession):
    if not message.from_user:
        return
    user = await _get_or_create_user(db, message.from_user)
    unlocked = await _get_unlocked_title_keys(db, user)
    text, kb = _build_titles_view(user, unlocked)
    await message.answer(text, reply_markup=kb, parse_mode="HTML")


@router.callback_query(F.data.startswith("title_eq_"))
async def cb_equip_title(callback: CallbackQuery, db: AsyncSession):
    parts = callback.data.split("_", 3)
    if len(parts) != 4:
        await callback.answer("❌ Invalid title action.", show_alert=True)
        return

    try:
        owner_id = int(parts[2])
    except ValueError:
        await callback.answer("❌ Invalid user.", show_alert=True)
        return

    title_key = parts[3]
    if callback.from_user.id != owner_id:
        await callback.answer("❌ This is not your menu! Type /titles to manage yours.", show_alert=True)
        return

    user = await _get_or_create_user(db, callback.from_user)
    unlocked = await _get_unlocked_title_keys(db, user)
    if title_key not in unlocked or title_key not in TITLE_LABELS:
        await callback.answer("🔒 You haven't unlocked this title yet!", show_alert=True)
        return

    user.equipped_title = title_key
    await db.commit()

    text, kb = _build_titles_view(user, unlocked)
    try:
        await callback.message.edit_text(text, reply_markup=kb, parse_mode="HTML")
    except Exception:
        pass
    await callback.answer(f"✅ Equipped [{TITLE_LABELS[title_key]}]!")


@router.message(Command("flex", "showcase", ignore_mention=True))
async def cmd_flex(message: Message, db: AsyncSession):
    if not message.from_user:
        return

    parts = (message.text or "").split(maxsplit=1)
    if len(parts) < 2:
        await message.answer(
            "⚠️ Format: <code>/flex &lt;pokedex_id_or_name&gt;[.form_index]</code>\n"
            "<i>Example:</i> <code>/flex 384</code> or <code>/flex 6.1</code>",
            parse_mode="HTML",
        )
        return

    raw_arg = parts[1].strip()
    form_filter: Optional[int] = None
    poke_query = raw_arg

    if "." in raw_arg:
        p_part, f_part = raw_arg.split(".", 1)
        if f_part.isdigit():
            form_filter = int(f_part)
            poke_query = p_part.strip()

    if poke_query.isdigit():
        poke_res = await db.execute(select(Pokemon).where(Pokemon.id == int(poke_query)))
    else:
        poke_res = await db.execute(select(Pokemon).where(Pokemon.name.ilike(poke_query)))
    pokemon = poke_res.scalar_one_or_none()

    if not pokemon:
        await message.answer(f"❌ Pokémon <code>{html.escape(raw_arg)}</code> not found.", parse_mode="HTML")
        return

    user = await _get_or_create_user(db, message.from_user)

    up_stmt = select(UserPokemon).where(
        UserPokemon.user_id == user.id,
        UserPokemon.pokemon_id == pokemon.id,
    )
    if form_filter is not None:
        up_stmt = up_stmt.where(UserPokemon.form_index == form_filter)

    up_stmt = up_stmt.order_by(
        UserPokemon.is_shiny.desc(),
        UserPokemon.form_index.desc(),
        UserPokemon.level.desc(),
        UserPokemon.id.asc(),
    )
    up_res = await db.execute(up_stmt)
    owned_list = up_res.scalars().all()

    if not owned_list:
        await message.answer(
            f"❌ You don't own <b>{pokemon.name.title()}</b>"
            + (f" (Form {form_filter})" if form_filter is not None else "")
            + " yet!",
            parse_mode="HTML",
        )
        return

    best_copy = owned_list[0]
    copies_count = len(owned_list)
    f_idx = best_copy.form_index or 0

    custom_forms = await get_custom_rarity_forms(db)
    form_names = dict(DEFAULT_FORM_NAMES)
    for idx_k, (r_name, _) in custom_forms.items():
        form_names[idx_k] = r_name

    form_badge = f"[{form_names.get(f_idx, f'Form {f_idx}')}] " if f_idx > 0 else ""
    shiny_badge = "✨ Shiny " if best_copy.is_shiny else ""

    media_type = "photo"
    media_value = pokemon.image_url

    if f_idx > 0:
        fm_res = await db.execute(
            select(PokemonFormMedia).where(
                PokemonFormMedia.pokemon_id == pokemon.id,
                PokemonFormMedia.form_index == f_idx,
            )
        )
        fm = fm_res.scalar_one_or_none()
        if fm:
            from handlers.admin import parse_stored_media_value
            mtype, mval = parse_stored_media_value(fm.media_value)
            if mval:
                media_type = mtype or "photo"
                media_value = mval
    elif best_copy.is_shiny:
        sm_res = await db.execute(
            select(PokemonFormMedia).where(
                PokemonFormMedia.pokemon_id == pokemon.id,
                PokemonFormMedia.form_index == 6,
            )
        )
        sm = sm_res.scalar_one_or_none()
        if sm:
            from handlers.admin import parse_stored_media_value
            mtype, mval = parse_stored_media_value(sm.media_value)
            if mval:
                media_type = mtype or "photo"
                media_value = mval

    title_badge = get_user_title_badge(user)
    owner_name = html.escape(user.profile_name or user.nickname or message.from_user.first_name or "Trainer")
    r_emoji = get_rarity_emoji(pokemon.rarity)
    id_str = f"#{pokemon.id}.{f_idx}" if f_idx > 0 else f"#{pokemon.id}"
    serial_line = f"\n🎫 <b>Serial:</b> <code>{best_copy.serial_number}</code>" if best_copy.serial_number else ""

    card_text = (
        "✨ <b>POKÉMON SHOWCASE</b> ✨\n"
        "◈ ────────────────────────── ◈\n"
        f"<blockquote>👤 <b>Trainer:</b> <b>{owner_name}</b>\n"
        f"🏷️ <b>Title:</b> <code>[{title_badge}]</code>\n\n"
        f"🐉 <b>Pokémon:</b> {shiny_badge}{form_badge}<b>{pokemon.name.title()}</b> (<code>{id_str}</code>)\n"
        f"{r_emoji} <b>Rarity:</b> {r_emoji} {pokemon.rarity}\n"
        f"🎦 <b>Generation:</b> Gen {pokemon.generation}\n"
        f"📦 <b>Owned Copies:</b> <code>×{copies_count}</code>"
        f"{serial_line}</blockquote>"
    )

    kb = InlineKeyboardBuilder()
    kb.row(
        create_styled_button(
            text="📖 View Pokédex",
            key="pokedex",
            callback_data=f"pd_page_{user.id}_1_All",
        )
    )

    preview_url = get_card_preview_url(pokemon.id, f_idx) if media_type in ("video", "animation") else None
    if preview_url:
        try:
            await message.answer(
                f'<a href="{preview_url}">&#8203;</a>' + card_text,
                reply_markup=kb.as_markup(),
                parse_mode="HTML",
                link_preview_options=LinkPreviewOptions(
                    url=preview_url,
                    prefer_large_media=True,
                    show_above_text=True,
                ),
            )
            return
        except Exception:
            pass

    await send_safe_media(
        bot=message.bot,
        chat_id=message.chat.id,
        media_type=media_type,
        media_value=media_value,
        caption=card_text,
        reply_markup=kb.as_markup(),
        parse_mode="HTML",
        message_to_reply=message,
        message_thread_id=getattr(message, "message_thread_id", None),
    )
