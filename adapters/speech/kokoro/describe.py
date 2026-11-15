"""What the log may say about a text that's read: its start, marked, and a description that never holds the text.

The desktop app builds a report from the log when the person asks to send one, and leaves out everything between
« and »: so every place that writes read text to the log quotes it with `quote`. `describe` says what kind of text it
was instead (its length, writing systems and kinds of characters), and is kept in step with the desktop app's
reading/describe.ts by one list of examples (tests/describe_examples.json).
"""

import re
import unicodedata

# How much of a text its log line quotes: enough to tell which piece of a reading it is.
QUOTE_LENGTH = 40

# The writing systems a description names, in the order that breaks a tie; letters of any other are "other".
SCRIPTS = ["Latin", "Cyrillic", "Greek", "Arabic", "Hebrew", "Devanagari", "Chinese/Japanese", "Korean", "Thai"]
# The first word of a letter's Unicode name, for each (Python has no script property; the names start with it).
NAMES = {
    "LATIN": "Latin",
    "CYRILLIC": "Cyrillic",
    "GREEK": "Greek",
    "ARABIC": "Arabic",
    "HEBREW": "Hebrew",
    "DEVANAGARI": "Devanagari",
    "CJK": "Chinese/Japanese",
    "HIRAGANA": "Chinese/Japanese",
    "KATAKANA": "Chinese/Japanese",
    "HANGUL": "Korean",
    "THAI": "Thai",
}
# Accents are counted on these: other scripts' vowel signs are marks too, and aren't accents.
ACCENTED = {"Latin", "Cyrillic", "Greek"}
WEB_ADDRESS = re.compile(r"https?://\S|www\.\S", re.IGNORECASE)
EMAIL_ADDRESS = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")


def quote(text: str) -> str:
    """The start of `text` on one line, between « and », for the log (reports leave out what's between them)."""
    flat = " ".join("".join(c if c.isprintable() else " " for c in text).split())
    # Inside, « and » become ‹ and ›, so the text can't end the marker early.
    flat = flat.replace("«", "‹").replace("»", "›")
    return f"«{flat[:QUOTE_LENGTH]}…»" if len(flat) > QUOTE_LENGTH else f"«{flat}»"


def script(letter: str) -> str:
    """The writing system of `letter`."""
    return NAMES.get(unicodedata.name(letter, "").split(" ")[0], "other")


def emoji(ch: str) -> bool:
    """Emoji, by block (the same blocks as describe.ts): Miscellaneous Symbols and Dingbats, and U+1F000 to U+1FAFF."""
    return 0x2600 <= ord(ch) <= 0x27BF or 0x1F000 <= ord(ch) <= 0x1FAFF


def accented(text: str) -> bool:
    """Whether a Latin, Cyrillic or Greek letter of `text` carries an accent (a combining mark, once decomposed)."""
    base = None
    for ch in unicodedata.normalize("NFD", text):
        if unicodedata.category(ch) == "Mn":
            if base is not None and base.isalpha() and script(base) in ACCENTED:
                return True
        else:
            base = ch
    return False


def count(n: int, one: str, many: str) -> str:
    return f"{n:,} {one if n == 1 else many}"


def describe(text: str) -> str:
    """'about: 96 characters · Latin, Cyrillic · numbers, a web address, emoji · longest word 31 letters'."""
    parts = [count(len(text), "character", "characters")]
    letters: dict[str, int] = {}
    for ch in text:
        if ch.isalpha():
            letters[script(ch)] = letters.get(script(ch), 0) + 1
    order = SCRIPTS + ["other"]
    scripts = sorted(letters, key=lambda name: (-letters[name], order.index(name)))
    if scripts:
        parts.append(", ".join(scripts))
    found = [
        ("numbers", any(unicodedata.category(ch) == "Nd" for ch in text)),
        ("a web address", WEB_ADDRESS.search(text) is not None),
        ("an email address", EMAIL_ADDRESS.search(text) is not None),
        ("emoji", any(emoji(ch) for ch in text)),
        ("symbols", any(unicodedata.category(ch).startswith("S") and not emoji(ch) for ch in text)),
        ("accented letters", accented(text)),
        ("line breaks", "\n" in text or "\r" in text),
    ]
    contains = [name for name, present in found if present]
    if contains:
        parts.append(", ".join(contains))
    longest = max((sum(ch.isalpha() for ch in word) for word in text.split()), default=0)
    if longest:
        parts.append(f"longest word {count(longest, 'letter', 'letters')}")
    return "about: " + " · ".join(parts)
