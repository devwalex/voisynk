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
# Each one's letters, as ranges of code points: Python has no script property, and a letter's name misleads (々 and ー
# are Chinese/Japanese, ＡＢＣ is Latin, ª is Latin). reading/describe.ts holds the same table, so both say the same.
RANGES = [
    ("Latin", 0x41, 0x5A), ("Latin", 0x61, 0x7A), ("Latin", 0xAA, 0xAA), ("Latin", 0xBA, 0xBA),
    ("Latin", 0xC0, 0x24F), ("Latin", 0x250, 0x2AF), ("Latin", 0x1E00, 0x1EFF), ("Latin", 0x2C60, 0x2C7F),
    ("Latin", 0xA720, 0xA7FF), ("Latin", 0xAB30, 0xAB6F), ("Latin", 0xFB00, 0xFB06),
    ("Latin", 0xFF21, 0xFF3A), ("Latin", 0xFF41, 0xFF5A),
    ("Cyrillic", 0x400, 0x52F), ("Cyrillic", 0x1C80, 0x1C8F), ("Cyrillic", 0x2DE0, 0x2DFF), ("Cyrillic", 0xA640, 0xA69F),
    ("Greek", 0x370, 0x3FF), ("Greek", 0x1F00, 0x1FFF),
    ("Arabic", 0x600, 0x6FF), ("Arabic", 0x750, 0x77F), ("Arabic", 0x8A0, 0x8FF), ("Arabic", 0xFB50, 0xFDFF),
    ("Arabic", 0xFE70, 0xFEFF),
    ("Hebrew", 0x590, 0x5FF), ("Hebrew", 0xFB1D, 0xFB4F),
    ("Devanagari", 0x900, 0x97F), ("Devanagari", 0xA8E0, 0xA8FF),
    ("Chinese/Japanese", 0x3005, 0x3007), ("Chinese/Japanese", 0x3021, 0x3029), ("Chinese/Japanese", 0x3031, 0x3035),
    ("Chinese/Japanese", 0x303B, 0x303C), ("Chinese/Japanese", 0x3040, 0x30FF), ("Chinese/Japanese", 0x31F0, 0x31FF),
    ("Chinese/Japanese", 0x3400, 0x4DBF), ("Chinese/Japanese", 0x4E00, 0x9FFF), ("Chinese/Japanese", 0xF900, 0xFAFF),
    ("Chinese/Japanese", 0xFF66, 0xFF9F), ("Chinese/Japanese", 0x20000, 0x3134F),
    ("Korean", 0x1100, 0x11FF), ("Korean", 0x3130, 0x318F), ("Korean", 0xA960, 0xA97F), ("Korean", 0xAC00, 0xD7FF),
    ("Korean", 0xFFA0, 0xFFDC),
    ("Thai", 0xE00, 0xE7F),
]
# Accents are counted on these: other scripts' vowel signs are marks too, and Russian's й and ё are letters of their own.
ACCENTED = {"Latin", "Greek"}
# A space between words, as JavaScript's \s has it (Python's str.split also splits at \x1c to \x1f): the same in both.
SPACES = "\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
SPACE = re.compile(f"[{SPACES}]+")
LINE_BREAKS = "\n\r\u2028\u2029"
# Both with SPACES, not \\s (Python's and JavaScript's differ), and case folded on ASCII only (Python's would match ſ).
WEB_ADDRESS = re.compile(f"(?:https?://|www\\.)[^{SPACES}]", re.IGNORECASE | re.ASCII)
# Without + at either end: one that scans each run without spaces from every start takes seconds on Japanese text.
EMAIL_ADDRESS = re.compile(f"[^{SPACES}@]@[^{SPACES}@]+\\.[^{SPACES}@]")


def quote(text: str) -> str:
    """The start of `text` on one line, between « and », for the log (reports leave out what's between them)."""
    flat = " ".join("".join(c if c.isprintable() else " " for c in text).split())
    # Inside, « and » become ‹ and ›, so the text can't end the marker early.
    flat = flat.replace("«", "‹").replace("»", "›")
    return f"«{flat[:QUOTE_LENGTH]}…»" if len(flat) > QUOTE_LENGTH else f"«{flat}»"


def script(letter: str) -> str:
    """The writing system of `letter`."""
    code = ord(letter)
    return next((name for name, first, last in RANGES if first <= code <= last), "other")


def emoji(ch: str) -> bool:
    """Emoji, by block (the same blocks as describe.ts): Miscellaneous Symbols and Dingbats, and U+1F000 to U+1FAFF."""
    return 0x2600 <= ord(ch) <= 0x27BF or 0x1F000 <= ord(ch) <= 0x1FAFF


def accented(text: str) -> bool:
    """Whether a Latin or Greek letter of `text` carries an accent (a combining mark, once decomposed)."""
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
    """'about: 96 characters · Latin, Cyrillic · numbers, a web address, emoji · longest word 31 letters'.

    Approximate by design, and the same in reading/describe.ts: letters are what Unicode calls letters (\\p{L}), their
    writing system comes from RANGES; numbers are decimal digits (\\p{Nd}); emoji are by block (Miscellaneous Symbols,
    Dingbats, and U+1F000 to U+1FAFF), so ⌚ counts as a symbol; symbols are the rest of \\p{S}; line breaks are
    \\n, \\r, U+2028 and U+2029; words are split at SPACE. Unicode versions differ a little between the two.
    """
    parts = [count(len(text), "character", "characters")]
    letters: dict[str, int] = {}
    for ch in text:
        if ch.isalpha():
            name = script(ch)
            letters[name] = letters.get(name, 0) + 1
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
        ("line breaks", any(ch in LINE_BREAKS for ch in text)),
    ]
    contains = [name for name, present in found if present]
    if contains:
        parts.append(", ".join(contains))
    longest = max((sum(ch.isalpha() for ch in word) for word in SPACE.split(text)), default=0)
    if longest:
        parts.append(f"longest word {count(longest, 'letter', 'letters')}")
    return "about: " + " · ".join(parts)
