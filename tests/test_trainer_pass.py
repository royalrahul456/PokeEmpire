import unittest
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from PIL import Image
from handlers.trainer_pass import show_pass, change_page, keyboard
from utils.trainer_pass import Progress, render


class TrainerPassTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.progress = Progress(24, 3150, 4800, 824, 337, 18, 12, 24, 2, 1)

    def test_visual_pages(self):
        for page in ("level", "streak", "badges"):
            image = Image.open(BytesIO(render(page, self.progress)))
            self.assertEqual(image.size, (960, 510))
            image.verify()
        self.assertEqual(self.progress.earned, 4)

    def test_progress_extremes_and_cached_art(self):
        empty = Progress(1, 0, 100, 0, 0, 0, 0, 0, 0, 0)
        complete = Progress(1000, 1000000, 1000000, 12345678, 1025, 1290,
                            12345, 12345, 3, 10)
        self.assertEqual((empty.earned, complete.earned), (0, 8))
        for page in ("level", "streak", "badges"):
            first = render(page, empty)
            self.assertNotEqual(first, render(page, complete))
            self.assertEqual(first, render(page, empty))

    def test_group_keyboard(self):
        rows = keyboard(123, "level", False).inline_keyboard
        self.assertEqual(len(rows[0]), 3)
        self.assertTrue(all(b.callback_data.startswith("pass:123:") for row in rows for b in row))

    async def test_edits_same_card(self):
        msg = SimpleNamespace(text=None, chat=SimpleNamespace(type="private"),
                              edit_media=AsyncMock(), answer_photo=AsyncMock())
        with patch("handlers.trainer_pass.build_pass", return_value=(self.progress, "Stats")):
            await show_pass(msg, SimpleNamespace(id=42), None, "level", edit=True)
        msg.edit_media.assert_awaited_once()
        msg.answer_photo.assert_not_awaited()

    async def test_wrong_player(self):
        from aiogram.types import Message
        from unittest.mock import MagicMock
        cb = SimpleNamespace(data="pass:123:level", from_user=SimpleNamespace(id=22),
                             answer=AsyncMock(), message=MagicMock(spec=Message))
        db = AsyncMock()
        await change_page(cb, db)
        db.get.assert_not_awaited()
        self.assertTrue(cb.answer.await_args.kwargs["show_alert"])
