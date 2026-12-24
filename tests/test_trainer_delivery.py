import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from aiogram.exceptions import TelegramBadRequest
from handlers.profile import cmd_achievements, cmd_profile, cmd_streak
from handlers.trainer_pass import CardDelivery, command_pass, LOADING


class CardDeliveryTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.notice = AsyncMock()
        self.msg = SimpleNamespace(chat=SimpleNamespace(type="private"),
                                   from_user=SimpleNamespace(id=42, username="trainer", first_name="T"),
                                   answer=AsyncMock(return_value=self.notice), answer_photo=AsyncMock())

    async def test_command_status_before_work(self):
        for command, page in ((cmd_achievements, "badges"), (cmd_streak, "streak"),
                              (command_pass, "level"), (cmd_profile, "profile")):
            self.msg.answer.reset_mock()
            async def result(*args, **kwargs):
                self.msg.answer.assert_awaited_once_with(LOADING[page], parse_mode=None)
                return MagicMock()

            db = SimpleNamespace(get=result, execute=result)
            with patch("handlers.profile.show_profile", side_effect=result), \
                 patch("handlers.profile.show_pass", new_callable=AsyncMock), \
                 patch("handlers.trainer_pass.show_pass", new_callable=AsyncMock):
                await command(self.msg, db)
            self.msg.answer.assert_awaited_once_with(LOADING[page], parse_mode=None)

    async def test_replace_notice(self):
        async with CardDelivery(self.msg, "profile") as delivery:
            await delivery.photo("photo-id", "Profile", None)
        self.assertEqual(self.notice.edit_media.await_args.kwargs["media"].caption, "Profile")
        self.notice.delete.assert_not_awaited()
        self.msg.answer_photo.assert_not_awaited()

    async def test_rejected_edit(self):
        self.notice.edit_media.side_effect = TelegramBadRequest(method=MagicMock(), message="cannot edit")
        async with CardDelivery(self.msg, "streak") as delivery:
            await delivery.photo("photo-id", "Stats", None)
        self.msg.answer_photo.assert_awaited_once()
        self.notice.delete.assert_awaited_once()

    async def test_group(self):
        self.msg.chat.type = "supergroup"
        async with CardDelivery(self.msg, "level") as delivery:
            await delivery.photo("photo-id", "Pass", None)
        self.msg.answer.assert_not_awaited()
        self.msg.answer_photo.assert_awaited_once()

    async def test_error_notice(self):
        with self.assertRaises(RuntimeError):
            async with CardDelivery(self.msg, "badges"):
                raise RuntimeError()
        self.notice.edit_text.assert_awaited_once()
