"""Personalized trainer ID for the Telegram profile."""
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps, UnidentifiedImageError
from utils.trainer_pass import MILESTONES, GOLD, WHITE, SOFT, font, star


@lru_cache(maxsize=1)
def profile_background():
    with Image.open(Path(__file__).resolve().parents[1] / "data" / "profile_dragon.png") as art:
        canvas = Image.new("RGB", (960, 678), "#040820")
        canvas.paste(ImageOps.fit(art.convert("RGB"), (960, 510), Image.Resampling.LANCZOS))
    d = ImageDraw.Draw(canvas, "RGBA")
    for y in range(352, 510):
        d.line((0, y, 959, y), (4, 8, 32, round(255 * (y - 352) / 157)))
    d.rounded_rectangle((26, 365, 934, 652), 23, "#07132bed", "#ffdc8099", 2)
    for x in (253, 480, 707):
        d.line((x, 388, x, 458), "#ffdc8077", 2)
        star(d, x, 423, 8, GOLD)
    for y in (478, 554):
        d.line((51, y, 909, y), "#90eedb55", 2)
    return canvas


def render_profile(p, name, title, rank, portrait=None, *, total_species=None, guild=None, favorite=None):
    canvas = profile_background().copy()
    d = ImageDraw.Draw(canvas, "RGBA")
    blue = "#73f6db"

    def write(x, y, value, size, color=WHITE, width=430, anchor="lm"):
        while size > 18 and d.textlength(value, font=font(size)) > width:
            size -= 1
        if d.textlength(value, font=font(size)) > width:
            while value and d.textlength(value + "…", font=font(size)) > width:
                value = value[:-1]
            value += "…"
        d.text((x, y), value, font=font(size), fill=color, anchor=anchor)

    star(d, 59, 47, 14, GOLD)
    write(82, 47, "PokéEmpire", 27, GOLD, 170)
    d.line((265, 35, 265, 59), "#ffffff66", 2)
    write(286, 48, "TRAINER ID", 22, blue)
    d.ellipse((46, 87, 162, 203), "#0b1942", GOLD, 4)
    d.ellipse((53, 94, 155, 196), "#1c437a", blue, 2)
    photo = None
    if portrait:
        try:
            with Image.open(BytesIO(portrait)) as src:
                photo = ImageOps.fit(src.convert("RGB"), (98, 98), Image.Resampling.LANCZOS)
        except (UnidentifiedImageError, OSError, ValueError):
            pass
    if photo:
        mask = Image.new("L", (392, 392))
        ImageDraw.Draw(mask).ellipse((0, 0, 391, 391), 255)
        canvas.paste(photo, (55, 96), mask.resize(photo.size, Image.Resampling.LANCZOS))
    else:
        initials = "".join(word[0] for word in name.split() if word[0].isascii() and word[0].isalnum())
        write(104, 145, initials[:2].upper() or "PE", 41, GOLD, 82, "mm")
    star(d, 149, 184, 15, GOLD)
    write(183, 123, name, 48, width=260)
    write(185, 172, title, 24, blue, 260)
    write(48, 225, f"Level {p.level:,}", 27, WHITE, 155)
    capped = p.level >= 100
    write(443, 225, "MAX LEVEL" if capped else f"{p.xp:,} / {p.required:,} XP", 23, SOFT, 235, "rm")
    ratio = 1 if capped else min(1, max(0, p.xp / max(1, p.required)))
    d.rounded_rectangle((48, 252, 443, 266), 7, "#233750")
    if ratio:
        end = 48 + max(14, round(395 * ratio))
        d.rounded_rectangle((48, 252, end, 266), 7, blue)
        star(d, end - 4, 259, 13, GOLD)
    write(48, 312, "Collection rank", 25, SOFT)
    write(443, 312, f"#{rank:,}", 32, GOLD, 190, "rm")
    stats = (("CAUGHT", f"{p.count:,}"), ("SHINY", f"{p.shiny:,}"),
             ("BADGES", f"{p.earned}/{len(MILESTONES)}"), ("DAY STREAK", f"{p.streak:,}"))
    for i, (key, value) in enumerate(stats):
        x = 140 + i * 227
        write(x, 405, value, 38, GOLD if i == 2 else WHITE, 196, "mm")
        write(x, 448, key, 21, blue, 196, "mm")

    write(54, 515, "Pokédex", 26, WHITE, 135)
    if total_species:
        completion = min(1, max(0, p.unique / total_species))
        write(205, 515, f"{p.unique:,} / {total_species:,}", 24, SOFT, 206)
        d.rounded_rectangle((430, 509, 787, 522), 6, "#263b55")
        if completion:
            end = 430 + max(2, round(357 * completion))
            d.rounded_rectangle((430, 509, end, 522), min(6, (end - 430) // 2), GOLD)
        write(906, 515, f"{completion:.1%}", 23, GOLD, 106, "rm")
    else:
        write(906, 515, f"{p.unique:,} species", 24, GOLD, 650, "rm")

    fields = ((54, "GUILD", guild or "Unaffiliated", 290),
              (367, "FAVORITE", favorite or "Not selected", 295),
              (692, "BEST STREAK", f"{p.best:,} day" + ("" if p.best == 1 else "s"), 215))
    for x, key, value, width in fields:
        write(x, 582, key, 20, blue, width)
        write(x, 618, " ".join(value.split())[:64], 26, WHITE, width)
    out = BytesIO()
    canvas.save(out, "JPEG", quality=92, subsampling=0)
    return out.getvalue()
