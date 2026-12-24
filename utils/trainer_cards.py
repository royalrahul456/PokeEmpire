"""Short Telegram HTML messages shared by commands and inline menus."""
from html import escape


def label(value, limit=40):
    value = " ".join(str(value or "Trainer").split()) or "Trainer"
    return escape(value if len(value) <= limit else value[:limit - 1] + "…")


def meter(value, total):
    filled = min(10, max(0, int(10 * value / total))) if total else 0
    return "▰" * filled + "▱" * (10 - filled)


def days(n):
    return f"{n:,} day" + ("" if n == 1 else "s")


def welcome(name, private, new, level=1):
    if not private:
        return (
            "⚡ <b>PokéEmpire · Group guide</b>\n\n"
            "When a wild Pokémon appears, send its name with /catch.\n"
            "<blockquote>Example   <code>/catch pikachu</code></blockquote>\n"
            "Open a private chat for your profile and collection."
        )
    greeting = "Welcome" if new else "Welcome back"
    intro = ("Your first catch awaits. Try /claim for today’s Pokémon." if new
             else "Your trainer pass is ready. Tap it to see today’s goals.")
    return (
        f"⚡ <b>PokéEmpire</b>  ·  Lv. {level}\n\n"
        f"{greeting}, <b>{label(name)}</b>!\n{intro}\n\n"
        + ("<blockquote>🌿 <b>Your first hunt</b>\nWhen a Pokémon appears in a group, send its name like this.\n<code>/catch pikachu</code></blockquote>" if new else
           "<blockquote>🎒 /pokemon   ·   Your collection\n📜 /quests   ·   Daily goals\n🏅 /achievements   ·   Next badge</blockquote>")
    )


GUIDES = {
    "start": ("🌱 Start", (
        "Start with /claim for a daily Pokémon. In a group, wait for a wild Pokémon to appear.",
        "<code>/catch pikachu</code>  ·  Example catch",
        "/check pikachu  ·  Look up a species",
        "/pokemon  ·  Open your collection",
        "/pokedex  ·  See your species progress",
    )),
    "trainer": ("🎒 Trainer", (
        "/pass  ·  Level, streak and badges in one card",
        "/profile  ·  Trainer card and collection rank",
        "/achievements  ·  Your next badge",
        "/streak  ·  Today’s catch goal",
        "/streaklb  ·  Streak leaderboard",
        "/quests  ·  Daily and weekly goals",
        "/daily  ·  Daily reward",
        "/transactions  ·  Recent account activity",
        "/shop  ·  Browse items",
    )),
    "friends": ("🤝 Friends", (
        "/guild  ·  Find or manage your guild",
        "/leaderboard  ·  Check the rankings",
        "/pvp  ·  Free trainer duel with 20-second turns",
        "/trivia  ·  Answer a quiz",
        "/scribble  ·  Unscramble Pokémon names",
        "<code>/gift @trainer 25</code>  ·  Example gift command",
    )),
    "support": ("🛠 Support", (
        "/sync  ·  Refresh your Telegram details",
        "<code>/report missing artwork</code>  ·  Example bug report",
        "\n<b>Group admins</b>",
        "/settings  ·  Group settings",
        "/toggle_spawns  ·  Turn spawns on or off",
        "/setspawn  ·  Configure spawn frequency",
    )),
}


def guide(topic):
    title, lines = GUIDES[topic]
    step = list(GUIDES).index(topic) + 1
    dots = "  ".join("◆" if n == step else "◇" for n in range(1, len(GUIDES) + 1))
    return f"<b>{title}</b>   ·   {dots}\n\n<blockquote>" + "\n".join(lines) + "</blockquote>\n\n<i>Choose a topic below.</i>"


def achievements(name, count, milestones):
    earned = [(title, target) for title, target in milestones if count >= target]
    remaining = milestones[len(earned):]
    lines = [f"🏆 <b>{label(name)}</b>  ·  Achievements",
             f"{len(earned)} of {len(milestones)} earned  ·  {count:,} Pokémon", ""]
    if remaining:
        title, goal = remaining[0]
        lines += [f"<blockquote><b>Next  ·  {escape(title)}</b>",
                  f"<code>{meter(count, goal)}</code>  {count:,} / {goal:,}",
                  f"Collect {goal-count:,} more to unlock.</blockquote>"]
    else:
        lines.append("<blockquote>All collection badges earned! 👑</blockquote>")
    if earned:
        lines += ["", "<b>Earned</b>", *[f"{escape(t)}  ·  {n:,}" for t, n in reversed(earned)]]
    if len(remaining) > 1:
        lines += ["", "<blockquote expandable><b>Badge path</b>", *[f"{escape(t)}  ·  {n:,}" for t, n in remaining[1:]], "</blockquote>"]
    return "\n".join(lines)


def streak_card(name, current, best, rank, caught, frozen, shields, broken):
    caught = min(3, max(0, caught))
    left = 3 - caught
    if not left:
        tip = "Today’s goal is complete. Come back tomorrow!"
    elif frozen:
        tip = f"Yesterday was protected. Catch {left} more to unfreeze."
    elif broken and best:
        tip = f"Catch {left} more to start a new streak."
    else:
        tip = f"Catch {left} more to secure today’s streak."
    return (
        f"🔥 <b>{label(name)}</b>  ·  {label(rank)}\n"
        f"Current <b>{days(current)}</b>    Best <b>{days(best)}</b>\n\n"
        f"<blockquote><b>Today’s catches</b>\n"
        f"{'🟦' * caught}{'⬜' * left}  {caught} / 3\n{tip}</blockquote>\n"
        f"❄️ Freeze shields available  ·  <b>{shields}</b>"
    )

def profile_caption(p, *, name, uid, title, vip, guild_html, favorite, coins, gems,
                    rank, species, rarities, forms):
    """Keep the next goals visible and the collection breakdown expandable."""
    from utils.trainer_pass import MILESTONES

    lines = [
        f"<b>{label(name)}</b>{'  👑 VIP' if vip else ''}  ·  {label(title)}",
    ]
    if guild_html:
        lines.append(guild_html)
    lines.append(f"💰 <b>{coins:,}</b> coins    💎 <b>{gems:,}</b> gems")
    lines.append("")
    if p.earned < len(MILESTONES):
        badge, goal = MILESTONES[p.earned]
        lines.extend([
            f"<blockquote><b>Next badge  ·  {escape(badge)}</b>",
            f"<code>{meter(p.count, goal)}</code>  {p.count:,} / {goal:,}",
            f"Catch <b>{goal-p.count:,}</b> more Pokémon to unlock it.</blockquote>",
        ])
    else:
        lines.append(f"<blockquote>🏆 <b>All {len(MILESTONES)} collection badges earned!</b></blockquote>")
    if p.level >= 100:
        lines.append("⚡ <b>Level 100</b>  ·  Maximum level reached")
    else:
        lines.append(f"⚡ <b>{max(0, p.required-p.xp):,} XP</b> to level {p.level+1}")
    lines.extend([
        "",
        "<blockquote expandable><b>📖 Collection details</b>",
        f"#{rank:,} by collection  ·  {p.shiny:,} shiny",
        f"Pokédex  ·  {p.unique:,} / {species:,} species",
        f"🔥 {days(p.streak)}  ·  Best {days(p.best)}",
        f"⭐ Favorite  ·  {label(favorite)}" if favorite else "⭐ Choose a favorite with /fav",
        f"Trainer ID  ·  <code>{uid}</code>",
        "", "<b>Rarities</b>", rarities, "", "<b>Special forms</b>",
    ])
    # Keep whole HTML lines, including when a guild uses many custom forms.
    for line in forms:
        if len("\n".join(lines + [line])) > 970:
            lines.append("… More in your Pokédex")
            break
        lines.append(line)
    return "\n".join(lines) + "</blockquote>"
