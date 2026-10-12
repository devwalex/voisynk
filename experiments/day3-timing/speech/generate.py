"""Generate speech and word timings with Kokoro, for one or more text files and voices.

Usage:
    uv run generate.py [--voice V ...] [--voices-file PATH] FILE [FILE ...]

For each FILE and voice, writes ../out/<name>.<voice>.wav and ../out/<name>.<voice>.json
(a SpeechResult) and records the voice in ../out/voices.json. The default voice is af_heart.
"""

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

import espeakng_loader
import numpy as np
import soundfile as sf
from kokoro import KPipeline
from phonemizer.backend.espeak.wrapper import EspeakWrapper

SAMPLE_RATE = 24_000
DEFAULT_VOICE = "af_heart"
OUT_DIR = Path(__file__).resolve().parent.parent / "out"
MANIFEST = OUT_DIR / "voices.json"
LANGUAGES = {"a": "American English", "b": "British English"}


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


_pipelines: dict[str, KPipeline] = {}


def pipeline_for(voice: str) -> KPipeline:
    """One Kokoro pipeline per language (the voice's first letter), created on first use."""
    lang = voice[0]
    if lang not in _pipelines:
        _pipelines[lang] = KPipeline(lang_code=lang)
    return _pipelines[lang]


def synthesize(text: str, voice: str) -> tuple[np.ndarray, list[dict]]:
    """Run Kokoro over the whole text. Returns (audio, words) with times continuous across chunks."""
    chunks: list[np.ndarray] = []
    words: list[dict] = []
    offset = 0.0

    try:
        results = list(pipeline_for(voice)(text, voice=voice))
    except Exception as err:  # Kokoro raises when a voice can't be downloaded or loaded
        sys.exit(f"could not synthesize with voice {voice}: {err}")

    for result in results:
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
        sys.exit(f"Kokoro produced no audio for voice {voice}.")
    if not words:
        sys.exit(
            f"Kokoro produced audio but NO word timestamps for voice {voice}. "
            "Native timing is unavailable with this kokoro version/language; record this in FINDINGS.md."
        )
    return np.concatenate(chunks), words


def read_voices(args: argparse.Namespace) -> list[str]:
    """--voice values plus --voices-file lines ("#" comments allowed), deduplicated in order."""
    voices: list[str] = list(args.voice or [])
    if args.voices_file:
        if not Path(args.voices_file).is_file():
            sys.exit(f"voices file not found: {args.voices_file}")
        for line in Path(args.voices_file).read_text(encoding="utf-8").splitlines():
            name = line.split("#", 1)[0].strip()
            if name:
                voices.append(name)
    return list(dict.fromkeys(voices)) or [DEFAULT_VOICE]


def record_in_manifest(name: str, voice: str) -> None:
    """Add `voice` to `name`'s list in out/voices.json (read-modify-write, so runs accumulate).

    Written to a temporary file and renamed, so an interrupted run never leaves half a manifest.
    """
    manifest: dict = {}
    if MANIFEST.is_file():
        try:
            manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            manifest = None  # type: ignore[assignment]
        if not isinstance(manifest, dict):
            sys.exit(f"{MANIFEST} is damaged; delete it and re-run generate-all.sh to rebuild it.")
    manifest[name] = sorted(set(manifest.get(name, [])) | {voice})
    tmp = MANIFEST.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8")
    os.replace(tmp, MANIFEST)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate speech + word timings with Kokoro.")
    parser.add_argument("--voice", action="append", help="Kokoro voice, e.g. af_heart (repeatable)")
    parser.add_argument("--voices-file", help='file with one voice per line ("#" starts a comment)')
    parser.add_argument("files", nargs="+", help="text files to synthesize")
    args = parser.parse_args()

    sources = [Path(f) for f in args.files]
    for src in sources:
        if not src.is_file():
            sys.exit(f"input file not found: {src}")
    voices = read_voices(args)
    for voice in voices:  # fail before any synthesis, not halfway through a long run
        if voice[0] not in LANGUAGES:
            sys.exit(f"only English voices (a*, b*) are supported: {voice}")

    fix_espeak_data_path()
    OUT_DIR.mkdir(exist_ok=True)
    for src in sources:
        text = src.read_text(encoding="utf-8").strip()
        name = src.stem
        for voice in voices:
            audio, words = synthesize(text, voice)
            stem = f"{name}.{voice}"
            sf.write(OUT_DIR / f"{stem}.wav", audio, SAMPLE_RATE)
            speech_result = {
                "text": text,
                "audio": f"{stem}.wav",
                "sampleRate": SAMPLE_RATE,
                "voice": voice,
                "words": words,
            }
            (OUT_DIR / f"{stem}.json").write_text(json.dumps(speech_result, indent=2), encoding="utf-8")
            record_in_manifest(name, voice)
            print(f"{name} / {voice}: {len(words)} words, {len(audio) / SAMPLE_RATE:.2f}s audio → {OUT_DIR / stem}.{{wav,json}}")


if __name__ == "__main__":
    main()
