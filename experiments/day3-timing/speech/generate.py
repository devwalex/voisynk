"""Generate speech and word timings for a text file with Kokoro.

Usage:
    uv run generate.py <path-to-text-file>

Writes ../out/<name>.wav and ../out/<name>.json (a SpeechResult).
"""

import json
import sys
import tempfile
from pathlib import Path

import espeakng_loader
import numpy as np
import soundfile as sf
from kokoro import KPipeline
from phonemizer.backend.espeak.wrapper import EspeakWrapper

SAMPLE_RATE = 24_000
VOICE = "af_heart"
OUT_DIR = Path(__file__).resolve().parent.parent / "out"


def fix_espeak_data_path() -> None:
    """Work around espeakng-loader's bundled libespeak-ng on macOS.

    The bundled dylib bakes in a CI-runner data path, and when misaki hands it the real
    espeak-ng-data directory it rejects it and exits ("Error processing file ... phontab").
    It accepts a directory P only if P/espeak-ng-data exists AND P/phontab exists, so build
    such a directory out of symlinks and point the phonemizer wrapper at it.
    """
    data = Path(espeakng_loader.get_data_path())
    shim = Path(tempfile.mkdtemp(prefix="espeak-data-"))
    for entry in data.iterdir():
        (shim / entry.name).symlink_to(entry)
    (shim / "espeak-ng-data").symlink_to(data)
    EspeakWrapper.set_data_path(str(shim))


def has_letter_or_digit(text: str) -> bool:
    return any(ch.isalnum() for ch in text)


def synthesize(text: str) -> tuple[np.ndarray, list[dict]]:
    """Run Kokoro over the whole text. Returns (audio, words) with times continuous across chunks."""
    fix_espeak_data_path()
    pipeline = KPipeline(lang_code="a")
    chunks: list[np.ndarray] = []
    words: list[dict] = []
    offset = 0.0

    for result in pipeline(text, voice=VOICE):
        if result.audio is None:
            continue
        audio = result.audio.cpu().numpy()
        for token in result.tokens or []:
            if token.start_ts is None or token.end_ts is None:
                continue
            if not has_letter_or_digit(token.text):
                continue
            words.append(
                {
                    "text": token.text,
                    "start": round(offset + token.start_ts, 3),
                    "end": round(offset + token.end_ts, 3),
                }
            )
        chunks.append(audio)
        offset += len(audio) / SAMPLE_RATE

    if not chunks:
        sys.exit("Kokoro produced no audio.")
    if not words:
        sys.exit(
            "Kokoro produced audio but NO word timestamps. "
            "Native timing is unavailable with this kokoro version/language; record this in FINDINGS.md."
        )
    return np.concatenate(chunks), words


def print_table(words: list[dict]) -> None:
    print(f"{'word':<16} {'start':>7} {'end':>7}")
    print("-" * 32)
    for w in words:
        print(f"{w['text']:<16} {w['start']:>7.3f} {w['end']:>7.3f}")


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: uv run generate.py <path-to-text-file>")
    src = Path(sys.argv[1])
    if not src.is_file():
        sys.exit(f"input file not found: {src}")

    text = src.read_text(encoding="utf-8").strip()
    name = src.stem
    audio, words = synthesize(text)

    OUT_DIR.mkdir(exist_ok=True)
    sf.write(OUT_DIR / f"{name}.wav", audio, SAMPLE_RATE)
    speech_result = {
        "text": text,
        "audio": f"{name}.wav",
        "sampleRate": SAMPLE_RATE,
        "words": words,
    }
    (OUT_DIR / f"{name}.json").write_text(json.dumps(speech_result, indent=2), encoding="utf-8")

    print_table(words)
    print(f"\n{len(words)} words, {len(audio) / SAMPLE_RATE:.2f}s audio → {OUT_DIR / name}.{{wav,json}}")


if __name__ == "__main__":
    main()
