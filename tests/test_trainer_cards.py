import unittest
from html import unescape
from xml.etree import ElementTree
from utils.trainer_cards import GUIDES, achievements, guide, streak_card, welcome


class TrainerCards(unittest.TestCase):
    def test_welcome_escapes_names_and_stays_short(self):
        message = welcome("Ash & <Sam> " + "x" * 200, True, False, 12)
        self.assertIn("Ash &amp; &lt;Sam&gt;", message)
        self.assertIn("Lv. 12", message)
        self.assertLess(len(message), 500)
        self.assertIn("/claim", welcome("A", True, True))

    def test_group_welcome_omits_personal_data(self):
        text = welcome("My private nickname", False, False, 678)
        self.assertNotIn("private nickname", text)
        self.assertNotIn("678", text)
        self.assertIn("/catch", text)

    def test_guide_topics_fit_captions(self):
        for topic in GUIDES:
            message = guide(topic)
            ElementTree.fromstring("<root>" + message + "</root>")
            self.assertLess(len(unescape(message)), 1024)

    def test_milestones(self):
        goals = [("First", 100), ("Second", 200)]
        self.assertIn("100 more", achievements("A", 0, goals))
        self.assertIn("1 more", achievements("A", 199, goals))
        self.assertIn("All collection badges", achievements("A", 200, goals))

    def test_streak_states(self):
        def render(n, frozen=False, broken=False):
            return streak_card("Ash", 1, 5, "Silver", n, frozen, 1, broken)
        self.assertIn("1 more", render(2))
        self.assertIn("complete", render(7))
        self.assertIn("protected", render(1, True))
        self.assertIn("start a new streak", render(1, broken=True))
