import html
import random
from typing import Optional, Tuple, List, Dict, Any

from aiogram import Router, F
from aiogram.filters import Command
from aiogram.types import Message, CallbackQuery, InlineKeyboardMarkup
from aiogram.utils.keyboard import InlineKeyboardBuilder
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from database.models import User, Pokemon, UserPokemon, PokemonFormMedia
from keyboards.inline import create_styled_button
from utils.formatters import get_progress_bar, get_rarity_emoji
from utils.pokemon_cache import get_cached_pokemon_by_rarity, get_all_cached_pokemon
from utils.settings import get_custom_rarity_forms, send_safe_media
from utils.trainer_level import add_trainer_xp, log_transaction

router = Router()

LEG_PITY_MAX = 20
SHINY_PITY_MAX = 50

CAPSULE_TIERS: Dict[str, Dict[str, Any]] = {
    "bronze": {
        "name": "Bronze Capsule",
        "emoji": "🥉",
        "coins": 2500,
        "gems": None,
        "weights": {"Common": 60, "Rare": 28, "Epic": 10, "Legendary": 1.8, "Mythical": 0.2},
        "shiny_rate": 0.05,
        "form_rate": 0.00,
    },
    "gold": {
        "name": "Gold Capsule",
        "emoji": "🥇",
        "coins": 10000,
        "gems": 15,
        "weights": {"Rare": 55, "Epic": 32, "Legendary": 10, "Mythical": 3},
        "shiny_rate": 0.12,
        "form_rate": 0.05,
    },
    "master": {
        "name": "Master Capsule",
        "emoji": "🟣",
        "coins": 35000,
        "gems": 50,
        "weights": {"Epic": 55, "Legendary": 32, "Mythical": 13},
        "shiny_rate": 0.25,
        "form_rate": 0.15,
    },
}

DEFAULT_FORM_NAMES = {
    0: "",
    1: "AMV",
    2: "Dmax",
    3: "Gmax",
    4: "Z-Move",
    5: "Terastal",
}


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
        await db.flush()
    return user


def _build_capsule_menu(user: User) -> Tuple[str, InlineKeyboardMarkup]:
    leg_pity = getattr(user, "capsule_leg_pity", 0) or 0
    shiny_pity = getattr(user, "capsule_shiny_pity", 0) or 0
    gems = getattr(user, "poke_gems", 0) or 0

    leg_bar = get_progress_bar(leg_pity, LEG_PITY_MAX, length=10)
    shiny_bar = get_progress_bar(shiny_pity, SHINY_PITY_MAX, length=10)

    text = (
        "🎰 <b>POKÉEMPIRE CAPSULE MACHINE</b> 🎰\n"
        "◈ ────────────────────────── ◈\n"
        f"<blockquote>💰 <b>Wallet:</b> <code>{user.coins:,}</code> coins | 💎 <code>{gems:,}</code> PokeGems\n\n"
        "🎯 <b>Pity Progress:</b>\n"
        f"• 🌟 <b>Legendary+ Pity:</b> <code>[{leg_bar}] {leg_pity}/{LEG_PITY_MAX}</code>\n"
        f"• ✨ <b>Shiny/Form Pity:</b> <code>[{shiny_bar}] {shiny_pity}/{SHINY_PITY_MAX}</code>\n\n"
        "📦 <b>Capsule Tiers:</b>\n"
        "• 🥉 <b>Bronze</b> — <code>2,500</code> coins <i>(5% Shiny)</i>\n"
        "• 🥇 <b>Gold</b> — <code>10,000</code> coins / <code>15</code> 💎 <i>(12% Shiny • 5% Form)</i>\n"
        "• 🟣 <b>Master</b> — <code>35,000</code> coins / <code>50</code> 💎 <i>(25% Shiny • 15% Form)</i></blockquote>\n\n"
        "👇 <i>Select a capsule below to spin!</i>"
    )

    uid = user.id
    builder = InlineKeyboardBuilder()
    builder.row(
        create_styled_button(text="🥉 Bronze x1 (2.5k)", key="shop", callback_data=f"cap_pull_{uid}_bronze_coins_1"),
        create_styled_button(text="🥉 Bronze x5 (12.5k)", key="shop", callback_data=f"cap_pull_{uid}_bronze_coins_5"),
    )
    builder.row(
        create_styled_button(text="🥇 Gold x1 (10k)", key="games", callback_data=f"cap_pull_{uid}_gold_coins_1"),
        create_styled_button(text="🥇 Gold x1 (15💎)", key="games", callback_data=f"cap_pull_{uid}_gold_gems_1"),
    )
    builder.row(
        create_styled_button(text="🟣 Master x1 (35k)", key="rare", callback_data=f"cap_pull_{uid}_master_coins_1"),
        create_styled_button(text="🟣 Master x1 (50💎)", key="rare", callback_data=f"cap_pull_{uid}_master_gems_1"),
    )
    builder.row(
        create_styled_button(text="🔥 Master x5 (175k)", key="rare", callback_data=f"cap_pull_{uid}_master_coins_5"),
        create_styled_button(text="💎 Master x5 (250💎)", key="rare", callback_data=f"cap_pull_{uid}_master_gems_5"),
    )
    return text, builder.as_markup()


def _roll_rarity(weights: Dict[str, float], force_leg_plus: bool) -> str:
    if force_leg_plus:
        return random.choices(["Legendary", "Mythical"], weights=[78, 22], k=1)[0]
    rarities = list(weights.keys())
    probs = [weights[r] for r in rarities]
    return random.choices(rarities, weights=probs, k=1)[0]


async def _pick_pokemon_and_media(
    db: AsyncSession,
    tier_cfg: Dict[str, Any],
    force_leg_plus: bool,
    force_shiny_or_form: bool,
) -> Tuple[Pokemon, bool, int, Optional[str], Optional[str]]:
    rarity = _roll_rarity(tier_cfg["weights"], force_leg_plus)
    pool = get_cached_pokemon_by_rarity(rarity)
    if not pool:
        pool = get_all_cached_pokemon()
    pokemon = random.choice(pool)

    is_shiny = random.random() < tier_cfg["shiny_rate"]
    want_form = random.random() < tier_cfg["form_rate"]

    if force_shiny_or_form and not is_shiny and not want_form:
        is_shiny = True

    form_index = 0
    media_type = "photo"
    media_value = pokemon.image_url

    if want_form:
        form_res = await db.execute(
            select(PokemonFormMedia).where(
                PokemonFormMedia.pokemon_id == pokemon.id,
                PokemonFormMedia.form_index != 6,
                PokemonFormMedia.form_index > 0,
            )
        )
        available_forms = form_res.scalars().all()
        if available_forms:
            chosen = random.choice(available_forms)
            form_index = chosen.form_index
            from handlers.admin import parse_stored_media_value
            mtype, mval = parse_stored_media_value(chosen.media_value)
            if mval:
                media_type = mtype or "photo"
                media_value = mval

    if is_shiny and form_index == 0:
        s_res = await db.execute(
            select(PokemonFormMedia).where(
                PokemonFormMedia.pokemon_id == pokemon.id,
                PokemonFormMedia.form_index == 6,
            )
        )
        s_media = s_res.scalar_one_or_none()
        if s_media:
            from handlers.admin import parse_stored_media_value
            mtype, mval = parse_stored_media_value(s_media.media_value)
            if mval:
                media_type = mtype or "photo"
                media_value = mval

    return pokemon, is_shiny, form_index, media_type, media_value


@router.message(Command("capsule", "capsules", "gacha", ignore_mention=True))
async def cmd_capsule(message: Message, db: AsyncSession):
    if not message.from_user:
        return
    user = await _get_or_create_user(db, message.from_user)
    await db.commit()
    text, kb = _build_capsule_menu(user)
    await message.answer(text, reply_markup=kb, parse_mode="HTML")


@router.callback_query(F.data.startswith("cap_menu_"))
async def cb_capsule_menu(callback: CallbackQuery, db: AsyncSession):
    try:
        owner_id = int(callback.data.split("_")[2])
    except (IndexError, ValueError):
        await callback.answer("❌ Invalid menu.", show_alert=True)
        return

    if callback.from_user.id != owner_id:
        await callback.answer("❌ This is not your capsule menu! Type /capsule to open yours.", show_alert=True)
        return

    user = await _get_or_create_user(db, callback.from_user)
    text, kb = _build_capsule_menu(user)
    try:
        await callback.message.edit_text(text, reply_markup=kb, parse_mode="HTML")
    except Exception:
        await callback.message.answer(text, reply_markup=kb, parse_mode="HTML")
    await callback.answer()


@router.callback_query(F.data.startswith("cap_pull_"))
async def cb_capsule_pull(callback: CallbackQuery, db: AsyncSession):
    parts = callback.data.split("_")
    if len(parts) != 6:
        await callback.answer("❌ Invalid capsule request.", show_alert=True)
        return

    try:
        owner_id = int(parts[2])
        tier_key = parts[3]
        currency = parts[4]
        count = int(parts[5])
    except ValueError:
        await callback.answer("❌ Invalid capsule parameters.", show_alert=True)
        return

    if callback.from_user.id != owner_id:
        await callback.answer("❌ This is not your capsule menu! Type /capsule to open yours.", show_alert=True)
        return

    tier_cfg = CAPSULE_TIERS.get(tier_key)
    if not tier_cfg or count not in (1, 5):
        await callback.answer("❌ Unknown capsule tier.", show_alert=True)
        return

    user = await _get_or_create_user(db, callback.from_user)

    if currency == "gems":
        unit_cost = tier_cfg.get("gems")
        if not unit_cost:
            await callback.answer("❌ This tier only accepts Coins.", show_alert=True)
            return
        total_cost = unit_cost * count
        current_gems = getattr(user, "poke_gems", 0) or 0
        if current_gems < total_cost:
            await callback.answer(
                f"❌ Not enough PokeGems! Need {total_cost:,} 💎 (you have {current_gems:,} 💎).",
                show_alert=True,
            )
            return
        user.poke_gems = current_gems - total_cost
        cost_label = f"{total_cost:,} 💎 PokeGems"
    else:
        unit_cost = tier_cfg["coins"]
        total_cost = unit_cost * count
        if user.coins < total_cost:
            await callback.answer(
                f"❌ Not enough Coins! Need {total_cost:,} coins (you have {user.coins:,}).",
                show_alert=True,
            )
            return
        user.coins -= total_cost
        cost_label = f"{total_cost:,} coins"

    custom_forms = await get_custom_rarity_forms(db)
    form_names = dict(DEFAULT_FORM_NAMES)
    for f_idx, (r_name, _) in custom_forms.items():
        form_names[f_idx] = r_name

    leg_pity = getattr(user, "capsule_leg_pity", 0) or 0
    shiny_pity = getattr(user, "capsule_shiny_pity", 0) or 0

    pulls: List[Dict[str, Any]] = []
    for _ in range(count):
        force_leg = (leg_pity + 1) >= LEG_PITY_MAX
        force_shiny_form = (shiny_pity + 1) >= SHINY_PITY_MAX

        pokemon, is_shiny, form_index, mtype, mval = await _pick_pokemon_and_media(
            db, tier_cfg, force_leg, force_shiny_form
        )

        is_leg_plus = pokemon.rarity in ("Legendary", "Mythical")
        if is_leg_plus:
            leg_pity = 0
        else:
            leg_pity += 1

        if is_shiny or form_index > 0:
            shiny_pity = 0
        else:
            shiny_pity += 1

        serial_number = None
        if form_index > 0 or is_leg_plus or is_shiny:
            serial_number = f"#{pokemon.id:03d}-{random.randint(1000, 9999)}"

        db.add(
            UserPokemon(
                user_id=user.id,
                pokemon_id=pokemon.id,
                is_shiny=is_shiny,
                is_amv=(form_index == 1),
                form_index=form_index,
                serial_number=serial_number,
                level=1,
                xp=0,
            )
        )
        pulls.append({
            "pokemon": pokemon,
            "is_shiny": is_shiny,
            "form_index": form_index,
            "form_badge": form_names.get(form_index, f"Form {form_index}") if form_index > 0 else "",
            "serial_number": serial_number,
            "media_type": mtype,
            "media_value": mval,
            "pity_leg_triggered": force_leg,
            "pity_shiny_triggered": force_shiny_form,
        })

    user.capsule_leg_pity = leg_pity
    user.capsule_shiny_pity = shiny_pity

    await add_trainer_xp(user, 50 * count, db, callback.bot, callback.message.chat.id)
    await log_transaction(
        user.id,
        -total_cost if currency == "coins" else 0,
        "CAPSULE",
        f"Opened {count}x {tier_cfg['name']} ({cost_label})",
        db,
    )
    await db.commit()
    await callback.answer(f"🎰 Opening {count}x {tier_cfg['name']}...")

    nav_kb = InlineKeyboardBuilder()
    nav_kb.row(
        create_styled_button(
            text=f"{tier_cfg['emoji']} Pull Again x{count}",
            key="games",
            callback_data=f"cap_pull_{user.id}_{tier_key}_{currency}_{count}",
        ),
        create_styled_button(
            text="🎰 Capsule Menu",
            key="shop",
            callback_data=f"cap_menu_{user.id}",
        ),
    )

    if count == 1:
        p = pulls[0]
        poke = p["pokemon"]
        r_emoji = get_rarity_emoji(poke.rarity)
        shiny_tag = "✨ Shiny " if p["is_shiny"] else ""
        form_tag = f"[{p['form_badge']}] " if p["form_badge"] else ""
        serial_line = f"\n🎫 <b>Serial:</b> <code>{p['serial_number']}</code>" if p["serial_number"] else ""
        pity_notes = []
        if p["pity_leg_triggered"]:
            pity_notes.append("🌟 Legendary+ Pity Activated!")
        if p["pity_shiny_triggered"]:
            pity_notes.append("✨ Shiny/Form Pity Activated!")
        pity_banner = f"\n🎯 <i>{' • '.join(pity_notes)}</i>" if pity_notes else ""

        caption = (
            f"🎉 <b>CAPSULE UNBOXED — {tier_cfg['emoji']} {tier_cfg['name'].upper()}</b> 🎉\n"
            "◈ ────────────────────────── ◈\n"
            f"<blockquote>👤 <b>Trainer:</b> {html.escape(user.nickname or callback.from_user.first_name or 'Trainer')}\n"
            f"🐾 <b>Pulled:</b> {shiny_tag}{form_tag}<b>{poke.name.title()}</b> (<code>#{poke.id}</code>)\n"
            f"{r_emoji} <b>Rarity:</b> {r_emoji} {poke.rarity} • 🎦 <b>Gen {poke.generation}</b>"
            f"{serial_line}{pity_banner}\n\n"
            f"🎯 <b>Pity:</b> 🌟 <code>{leg_pity}/{LEG_PITY_MAX}</code> | ✨ <code>{shiny_pity}/{SHINY_PITY_MAX}</code></blockquote>\n"
            f"💸 <i>Spent {cost_label} • +50 EXP</i>"
        )
        await send_safe_media(
            bot=callback.bot,
            chat_id=callback.message.chat.id,
            media_type=p["media_type"] or "photo",
            media_value=p["media_value"],
            caption=caption,
            reply_markup=nav_kb.as_markup(),
            parse_mode="HTML",
            message_thread_id=getattr(callback.message, "message_thread_id", None),
        )
    else:
        lines = []
        for idx, p in enumerate(pulls, start=1):
            poke = p["pokemon"]
            r_emoji = get_rarity_emoji(poke.rarity)
            shiny_tag = "✨ " if p["is_shiny"] else ""
            form_tag = f"[{p['form_badge']}] " if p["form_badge"] else ""
            serial_tag = f" <code>{p['serial_number']}</code>" if p["serial_number"] else ""
            lines.append(
                f"{idx}. {r_emoji} {shiny_tag}{form_tag}<b>{poke.name.title()}</b> (<code>#{poke.id}</code>){serial_tag}"
            )

        summary = (
            f"🎉 <b>5x {tier_cfg['name'].upper()} UNBOXED!</b> 🎉\n"
            "◈ ────────────────────────── ◈\n"
            "<blockquote>"
            + "\n".join(lines)
            + "\n\n"
            f"🎯 <b>Pity:</b> 🌟 <code>{leg_pity}/{LEG_PITY_MAX}</code> | ✨ <code>{shiny_pity}/{SHINY_PITY_MAX}</code></blockquote>\n"
            f"💸 <i>Spent {cost_label} • +{50 * count} EXP</i>"
        )
        await callback.message.answer(summary, reply_markup=nav_kb.as_markup(), parse_mode="HTML")
