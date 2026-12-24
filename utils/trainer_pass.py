"""Offline, data-driven Telegram pass artwork. No network or disk writes."""
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from math import cos, sin, pi
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

MILESTONES = (
    ("🥉 First Blood", 100), ("🥈 Getting Started", 200),
    ("🥇 Collector", 350), ("💎 Elite Collector", 500),
    ("🏆 Centurion", 1000), ("🌟 Legend", 5000),
    ("👑 Grand Master", 10000), ("🔮 Mythic Snatchers", 25000),
)


@dataclass(frozen=True)
class Progress:
    level: int
    xp: int
    required: int
    count: int
    unique: int
    shiny: int
    streak: int
    best: int
    today: int
    shields: int

    @property
    def earned(self):
        return sum(self.count >= goal for _, goal in MILESTONES)


@lru_cache(maxsize=24)
def font(size):
    for family in ("DejaVuSans-Bold.ttf", "arialbd.ttf", "LiberationSans-Bold.ttf"):
        try:
            return ImageFont.truetype(family, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


GOLD = "#ffdc80"
WHITE = "#f5f9ff"
SOFT = "#b9d4f3"
W, H = 960, 510
PALETTES = {
    "level": ((25, 98, 211), "#63e5ff", "TRAINER PASS"),
    "streak": ((234, 84, 25), "#ff9b65", "CATCH STREAK"),
    "badges": ((88, 58, 184), "#d4acff", "BADGE CASE"),
}


def polygon(x, y, radius, sides, start=-pi / 2):
    return [(x + radius * cos(start + 2*pi*i/sides),
             y + radius * sin(start + 2*pi*i/sides)) for i in range(sides)]


def star(d, x, y, radius, color, points=4):
    coords = []
    for i in range(points * 2):
        a = pi*i/points - pi/2
        r = radius if i % 2 == 0 else radius * .39
        coords.append((x + cos(a)*r, y + sin(a)*r))
    d.polygon(coords, fill=color)


@lru_cache(maxsize=3)
def backdrop(page):
    band = {"level": 0, "streak": 1, "badges": 2}[page]
    path = Path(__file__).resolve().parents[1] / "data" / "trainer_pass_atlas.png"
    canvas = Image.new("RGB", (W, H), "#070d21")
    with Image.open(path) as atlas:
        height = atlas.height // 3
        art = atlas.crop((0, band * height + 1, atlas.width, (band + 1) * height - 1))
        canvas.paste(art.convert("RGB").resize((W, 480), Image.Resampling.LANCZOS))
    d = ImageDraw.Draw(canvas, "RGBA")
    for y in range(340, 480):
        d.line((0, y, W, y), (7, 13, 33, round(255 * (y - 340) / 139)))
    tint = PALETTES[page][1]
    d.rounded_rectangle((24, 369, 936, 488), 26, "#10192be6", tint + "60", 2)
    d.rounded_rectangle((26, 371, 934, 486), 24, tint + "0c")
    return canvas


def meter(d, ratio, page):
    start, accent, _ = PALETTES[page]
    segments = 3 if page == "streak" else 1
    width = (432 - 12 * (segments - 1)) // segments
    for i in range(segments):
        x = 48 + (width + 12) * i
        d.rounded_rectangle((x, 251, x + width, 269), 9, "#293756")
        fill = round(width * min(1, max(0, ratio * segments - i)))
        if fill:
            end = x + max(16, fill)
            d.rounded_rectangle((x, 251, end, 269), 9, start)
            d.rounded_rectangle((x + 3, 253, end - 3, 265), 6, accent)
            d.line((x + 7, 254, end - 7, 254), "#ffffff99", 2)
            d.ellipse((end - 14, 255, end - 5, 264), WHITE)


def medal(d, x, index, earned):
    y = 410
    color = ("#ffac78", "#daeaff", GOLD, "#62e8ff", "#60efbc",
             "#b999ff", "#ff8bb9", "#fff5a1")[index] if earned else "#7485a2"
    sides = (6, 8, 5, 4, 6, 8, 5, 4)[index]
    d.polygon(polygon(x, y, 31, sides), color)
    d.polygon(polygon(x, y, 27, sides), "#111b35")
    if earned:
        d.polygon(polygon(x, y, 24, sides), color + "44")
        star(d, x, y, 18, color, 4 + index % 4)
        star(d, x, y, 8, WHITE)
    else:
        d.arc((x-7, y-12, x+7, y+4), 180, 360, color, 3)
        d.rounded_rectangle((x-10, y-4, x+10, y+10), 3, color)
        d.ellipse((x-2, y, x+2, y+5), "#111b35")


def render(page, p):
    canvas = backdrop(page).copy()
    d = ImageDraw.Draw(canvas, "RGBA")
    _, accent, title = PALETTES[page]

    def text(x, y, value, size, color=WHITE, anchor="lm", limit=432):
        while size > 12 and d.textlength(value, font=font(size)) > limit:
            size -= 1
        d.text((x, y), value, font=font(size), fill=color, anchor=anchor)

    star(d, 60, 53, 15, GOLD)
    text(84, 53, "PokéEmpire", 28, GOLD, limit=177)
    d.line((276, 41, 276, 65), "#ffffff55", 2)
    text(296, 54, title, 21, accent)
    if page == "level":
        headline = f"Level {p.level:,}"
        metric = f"{p.xp:,} / {p.required:,} XP"
        note = f"{max(0,p.required-p.xp):,} XP to level {p.level+1:,}"
        ratio = p.xp / max(1, p.required)
        stats = [("COLLECTION", p.count), ("SPECIES", p.unique), ("SHINY", p.shiny)]
    elif page == "streak":
        headline = f"{p.streak:,} day" + ("s" if p.streak != 1 else "")
        metric = f"{p.today} / 3 catches today"
        note = "Daily goal complete!" if p.today >= 3 else f"Catch {3-p.today} more to keep your streak"
        ratio = p.today / 3
        stats = [("PERSONAL BEST", p.best), ("FREEZES", p.shields), ("LEVEL", p.level)]
    else:
        headline = f"{p.earned} of {len(MILESTONES)}"
        goal = next((g for _, g in MILESTONES if g > p.count), None)
        metric = f"{p.count:,} / {goal:,} caught" if goal else f"{p.count:,} caught"
        note = f"{goal-p.count:,} to the next badge" if goal else "Every badge unlocked!"
        ratio = p.count / goal if goal else 1
        stats = None

    text(44, 138, headline, 86)
    text(48, 216, metric, 28, limit=324)
    percent = 100 if ratio >= 1 else min(99, round(max(0, ratio) * 100))
    d.rounded_rectangle((386, 196, 480, 236), 20, "#0a1129f5", accent + "99", 2)
    text(433, 216, f"{percent}%", 24, accent, "mm", 84)
    meter(d, ratio, page)
    text(48, 307, note, 25, SOFT)
    if stats:
        for i, (label, value) in enumerate(stats):
            x = 176 + i * 304
            if i:
                d.line((x-152, 395, x-152, 463), accent + "55", 2)
            text(x, 407, f"{value:,}", 40, WHITE, "mm", 276)
            text(x, 454, label, 20, accent, "mm")
    else:
        for i, (_, threshold) in enumerate(MILESTONES):
            x = 81 + i * 114
            earned = i < p.earned
            medal(d, x, i, earned)
            text(x, 461, f"{threshold:,}", 20, GOLD if earned else SOFT, "mm")
    out = BytesIO()
    canvas.save(out, "JPEG", quality=92, subsampling=0)
    return out.getvalue()
