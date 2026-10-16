"""Kokoro speech with native word timings: the engine behind server.py.

Heavy imports (torch, Kokoro, espeak) happen on the first synthesis, so the server starts fast
and a cache hit never loads the model.
"""

import atexit
import shutil
import tempfile
from importlib.metadata import version
from pathlib import Path

SAMPLE_RATE = 24_000
REPO_ID = "hexgrad/Kokoro-82M"
# Part of every cache key: Kokoro and its phonemizer (misaki) both shape the timings.
# Bump the suffix when the output for the same input would change.
ENGINE_VERSION = f"kokoro-{version('kokoro')}+misaki-{version('misaki')}/1"


class SynthesisError(Exception):
    """Kokoro could not produce audio with word timings for a request."""


def _fix_espeak_data_path() -> None:
    """Work around espeakng-loader's bundled libespeak-ng on macOS (harmless elsewhere).

    The bundled dylib bakes in a CI-runner data path, and when misaki hands it the real
    espeak-ng-data directory it rejects it and exits ("Error processing file ... phontab").
    It accepts a directory P only if P/espeak-ng-data exists AND P/phontab exists, so build
    such a directory out of symlinks and point the phonemizer wrapper at it.
    """
    import espeakng_loader
    from phonemizer.backend.espeak.wrapper import EspeakWrapper

    data = Path(espeakng_loader.get_data_path())
    shim = Path(tempfile.mkdtemp(prefix="espeak-data-"))
    atexit.register(shutil.rmtree, shim, ignore_errors=True)
    for entry in data.iterdir():
        (shim / entry.name).symlink_to(entry)
    (shim / "espeak-ng-data").symlink_to(data)
    EspeakWrapper.set_data_path(str(shim))


_pipelines: dict = {}
_model = None
_espeak_fixed = False


def _pipeline_for(voice: str):
    """One Kokoro pipeline per language (the voice's first letter), created on first use.

    All pipelines share one model: the weights are the same for every language, and a second copy
    would cost another load and about 330 MB more memory.
    Not thread-safe on its own: the server only calls synthesize() under its synthesis lock.
    """
    global _espeak_fixed, _model
    # Import Kokoro before the espeak fix: importing it (via misaki) resets the espeak data path.
    import torch
    from kokoro import KModel, KPipeline

    if not _espeak_fixed:
        _fix_espeak_data_path()
        _espeak_fixed = True
    lang = voice[0]
    if lang not in _pipelines:
        if _model is None:
            device = "cuda" if torch.cuda.is_available() else "cpu"  # what KPipeline would choose itself
            _model = KModel(repo_id=REPO_ID).to(device).eval()
        _pipelines[lang] = KPipeline(lang_code=lang, repo_id=REPO_ID, model=_model)
    return _pipelines[lang]


def _has_letter_or_digit(text: str) -> bool:
    return any(ch.isalnum() for ch in text)


def synthesize(text: str, voice: str, wav_path: Path) -> list[dict]:
    """Speak `text` in `voice` into `wav_path` (24 kHz mono WAV), chunk by chunk.

    Returns the timed words ({text, start, end} in seconds, continuous across chunks).
    Raises SynthesisError when Kokoro fails or produces no audio or no word timestamps.
    """
    import soundfile as sf

    words: list[dict] = []
    offset = 0.0
    try:
        pipeline = _pipeline_for(voice)
        with sf.SoundFile(wav_path, "w", samplerate=SAMPLE_RATE, channels=1, format="WAV", subtype="PCM_16") as wav:
            for result in pipeline(text, voice=voice):
                if result.audio is None:
                    continue
                audio = result.audio.cpu().numpy()
                for token in result.tokens or []:
                    if token.start_ts is None or token.end_ts is None:
                        continue
                    if not _has_letter_or_digit(token.text):
                        continue
                    words.append(
                        {
                            "text": token.text,
                            "start": round(offset + token.start_ts, 3),
                            "end": round(offset + token.end_ts, 3),
                        }
                    )
                wav.write(audio)
                offset += len(audio) / SAMPLE_RATE
    except Exception as err:  # Kokoro raises when a voice can't be loaded or synthesis fails
        raise SynthesisError(f"Kokoro could not synthesize with voice {voice}: {err}") from err
    if offset == 0:
        raise SynthesisError(f"Kokoro produced no audio for voice {voice}.")
    if not words:
        raise SynthesisError(f"Kokoro produced audio but no word timestamps for voice {voice}.")
    return words
