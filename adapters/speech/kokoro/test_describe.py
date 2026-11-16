import json
import time
import unittest
from pathlib import Path

from describe import describe, quote

EXAMPLES = json.loads((Path(__file__).resolve().parent / "tests" / "describe_examples.json").read_text())["examples"]


class DescribeTest(unittest.TestCase):
    def test_describes_each_shared_example_as_the_desktop_app_does(self) -> None:
        for example in EXAMPLES:
            text = example["text"] * example.get("repeat", 1)
            with self.subTest(text=text[:40]):
                self.assertEqual(describe(text), example["about"])

    def test_describes_a_long_text_without_spaces_quickly(self) -> None:
        # Chinese, Japanese and Thai have no spaces between words; the engine describes a failed piece under its lock.
        started = time.perf_counter()
        describe("日本語" * 34_000)
        describe("a" * 50_000 + "@" + "b" * 50_000)
        self.assertLess(time.perf_counter() - started, 0.5)

    def test_never_holds_a_word_of_the_text(self) -> None:
        about = describe("Quorvel bramishes the tindlewort at Plaxmouth")
        for word in ["Quorvel", "bramishes", "tindlewort", "Plaxmouth"]:
            self.assertNotIn(word, about)


class QuoteTest(unittest.TestCase):
    def test_marks_the_start_of_a_text_on_one_line(self) -> None:
        self.assertEqual(quote("Short."), "«Short.»")
        self.assertEqual(quote("Two\n  lines\there."), "«Two lines here.»")
        self.assertEqual(quote("x" * 60), "«" + "x" * 40 + "…»")

    def test_the_text_cannot_end_the_marker_early(self) -> None:
        self.assertEqual(quote("He said «stop» and left."), "«He said ‹stop› and left.»")
        self.assertEqual(quote("»"), "«›»")

    def test_drops_control_and_direction_characters(self) -> None:
        quoted = quote("a\x1b[31mb‮c")
        self.assertNotIn("\x1b", quoted)
        self.assertNotIn("‮", quoted)


if __name__ == "__main__":
    unittest.main()
