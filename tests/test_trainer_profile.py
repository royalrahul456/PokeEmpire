import unittest
from io import BytesIO
from types import SimpleNamespace as NS
from unittest.mock import AsyncMock, MagicMock, patch
from aiogram.types import Message
from PIL import Image
from handlers.profile import cb_profile_view, profile_photo, cmd_profile
from utils.profile_id import render_profile
from utils.trainer_cards import profile_caption
from utils.trainer_pass import Progress


class TrainerProfileTests(unittest.IsolatedAsyncioTestCase):
    def test_portrait_and_fallback(self):
        p = Progress(100, 23456, 20000, 999999, 500, 100, 12, 13, 0, 0)
        args = (p, "Long trainer name " * 4, "Legendary Champion", 1234567)
        self.assertEqual(render_profile(*args), render_profile(*args, b"broken"))
        photo = BytesIO()
        Image.new("RGB", (160, 200), "red").save(photo, "PNG")
        card = Image.open(BytesIO(render_profile(*args, photo.getvalue())))
        self.assertEqual(card.size, (960, 678))
        self.assertGreater(card.getpixel((105, 145))[0], 240)

    def test_profile_details(self):
        p = Progress(24, 3150, 4800, 824, 337, 18, 12, 24, 2, 1)
        args = (p, "Rahul", "Rookie Trainer", 17)
        default = render_profile(*args)
        for details in ({"guild": "Sky Riders" * 10}, {"favorite": "Dragonite"},
                        {"total_species": 1025}):
            self.assertNotEqual(default, render_profile(*args, **details))
        self.assertEqual(default, render_profile(*args, total_species=0))

    def test_profile_caption(self):
        opts = dict(name="A & B", uid=42, title="Rookie Trainer", vip=True,
                    guild_html="🛡 <b>Sky Riders</b>", favorite="A < B", coins=3000,
                    gems=12, rank=17, species=1025, rarities="Rare  ·  42", forms=["Form"] * 300)
        text = profile_caption(Progress(24, 3150, 4800, 824, 337, 18, 12, 24, 2, 1), **opts)
        for value in ("Centurion", "176", "1,650 XP", "A &amp; B", "A &lt; B",
                      "Sky Riders", "VIP", "More in your Pokédex"):
            self.assertIn(value, text)
        self.assertLessEqual(len(text), 1024)
        self.assertTrue(text.endswith("</blockquote>"))
        opts.update(guild_html="", favorite=None, vip=False)
        text = profile_caption(Progress(100, 0, 20000, 25000, 999, 0, 1, 1, 0, 0), **opts)
        self.assertIn("All 8 collection badges earned", text)
        self.assertNotIn("level 101", text)
        self.assertIn("Maximum level", text)
        self.assertIn("/fav", text)
        self.assertNotIn("VIP", text)

    async def test_photo(self):
        bot = AsyncMock()
        bot.get_user_profile_photos.return_value = NS(photos=[])
        self.assertIsNone(await profile_photo(bot, 42))
        bot.get_user_profile_photos.return_value = NS(photos=[["small", "big"]])
        bot.download.return_value = BytesIO(b"photo")
        self.assertEqual(await profile_photo(bot, 42), b"photo")
        bot.download.assert_awaited_once_with("small")

    async def test_navigation(self):
        msg = MagicMock(spec=Message)
        user = NS(id=42)
        cb = NS(message=msg, from_user=user, answer=AsyncMock())
        db = AsyncMock()
        with patch("handlers.profile.show_profile", new_callable=AsyncMock) as show:
            for page in ("cover", "view"):
                cb.data = f"profile_{page}_99"
                await cb_profile_view(cb, db)
                show.assert_not_awaited()
                cb.data = f"profile_{page}_42"
                await cb_profile_view(cb, db)
                show.assert_awaited_once_with(msg, db, user, cb)
                show.reset_mock()
