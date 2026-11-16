"""Kokoro speech with native word timings: the engine behind server.py.

Heavy imports (Kokoro, espeak) happen on the first synthesis or warm-up, so a cache hit never
needs the model.
"""

import atexit
import logging
import os
import shutil
import tempfile
import time
from collections.abc import Callable
from importlib.metadata import version
from pathlib import Path

from describe import quote

# Let operations the Apple GPU (MPS) lacks run on the CPU instead of failing. Must be set before torch loads.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

log = logging.getLogger("voisynk.engine")
# The phonemizer warns about every code block ("words count mismatch"); harmless, and it drowns the useful lines.
# It sets its own logger up as quiet but lets records pass on to ours; stop that. (It resets the level, not this.)
logging.getLogger("phonemizer").propagate = False

SAMPLE_RATE = 24_000
REPO_ID = "hexgrad/Kokoro-82M"
# The model's file in a --models-dir folder (beside config.json and voices/<name>.pt), as the Hub names it.
MODEL_FILE = "kokoro-v1_0.pth"
# Part of every cache key: Kokoro and its phonemizer (misaki) both shape the timings.
# Bump the suffix when the output for the same input would change.
ENGINE_VERSION = f"kokoro-{version('kokoro')}+misaki-{version('misaki')}/1"


DEVICES = ("cpu", "mps", "cuda")


class SynthesisError(Exception):
    """Kokoro could not produce audio with word timings for a request."""


def pick_device(requested: str | None = None) -> str:
    """`requested` if given, else the fastest available: Apple GPU (mps), then NVIDIA (cuda), then cpu.

    On this project's Mac the Apple GPU runs Kokoro about 2.7x faster than the CPU, with identical timings.
    Raises ValueError when `requested` isn't available on this machine.
    """
    import torch

    available = {"mps": torch.backends.mps.is_available(), "cuda": torch.cuda.is_available(), "cpu": True}
    if requested:
        if not available[requested]:
            raise ValueError(f"device {requested!r} isn't available on this machine")
        return requested
    return next(device for device, ok in available.items() if ok)


_device: str | None = None
# Where the model, its config and the voices are (use_local_files), or None to fetch them from the Hub.
_models_dir: Path | None = None


def configure(device: str | None) -> None:
    """Choose the device the model will run on (None: the fastest available). Call before the first synthesis."""
    global _device
    _device = device


def use_local_files(models_dir: Path, voices: list[str]) -> None:
    """Load the model, its config and `voices` from `models_dir` (as the desktop app's setup downloads them), never
    from the Hugging Face Hub: the Hub is switched offline too, so nothing falls back to downloading.

    Raises ValueError naming the first file that's missing. Call before the first synthesis.
    """
    global _models_dir
    if "," in str(models_dir):
        raise ValueError(f"{models_dir} can't be used: Kokoro reads a comma in a voice's path as a list of voices")
    for name in ["config.json", MODEL_FILE, *(f"voices/{voice}.pt" for voice in voices)]:
        if not (models_dir / name).is_file():
            raise ValueError(f"{models_dir / name} is missing")
    os.environ["HF_HUB_OFFLINE"] = "1"  # read when huggingface_hub is imported, which happens with Kokoro, later
    _models_dir = models_dir


def _voice_file(voice: str) -> str:
    """What Kokoro loads `voice` from: its file in the models folder, else its name (fetched from the Hub)."""
    return str(_models_dir / "voices" / f"{voice}.pt") if _models_dir else voice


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
    global _espeak_fixed, _model, _device
    started = time.perf_counter()
    # Import Kokoro before the espeak fix: importing it (via misaki) resets the espeak data path.
    from kokoro import KModel, KPipeline

    if not _espeak_fixed:
        _fix_espeak_data_path()
        _espeak_fixed = True
    lang = voice[0]
    if lang not in _pipelines:
        if _model is None:
            _device = pick_device(_device)
            if _models_dir:
                _model = KModel(repo_id=REPO_ID, config=str(_models_dir / "config.json"), model=str(_models_dir / MODEL_FILE))
            else:
                _model = KModel(repo_id=REPO_ID)
            _model = _model.to(_device).eval()
            log.info("model loaded on %s in %.1fs (imports included)", _device, time.perf_counter() - started)
            started = time.perf_counter()
        _pipelines[lang] = KPipeline(lang_code=lang, repo_id=REPO_ID, model=_model)
        log.info("pronunciation for language %r ready in %.1fs", lang, time.perf_counter() - started)
    return _pipelines[lang]


def _release_gpu_memory() -> None:
    """Give the Apple GPU's cached buffers back after a synthesis.

    PyTorch keeps them for reuse, but each text has its own length, so they're rarely reused: the engine grew
    by about 45 MB a request (14 GB in a day), macOS swapped it out while idle, and the first request after a
    pause waited 5-15 s for it to come back. Emptying the cache keeps it at about 2 GB, and is no slower.
    """
    if _device == "mps":
        import torch

        try:
            torch.mps.empty_cache()
        except Exception:  # housekeeping: never hide the synthesis result or its error
            log.debug("could not empty the MPS cache", exc_info=True)


def _has_letter_or_digit(text: str) -> bool:
    return any(ch.isalnum() for ch in text)


def synthesize(text: str, voice: str, wav_path: Path) -> list[dict]:
    """Speak `text` in `voice` into `wav_path` (24 kHz mono WAV), chunk by chunk.

    Returns the timed words ({text, start, end} in seconds, continuous across chunks); none when Kokoro gave
    audio without word timestamps (it then plays without highlighting rather than failing the whole reading).
    Raises SynthesisError when Kokoro fails or produces no audio.
    """
    import soundfile as sf

    words: list[dict] = []
    offset = 0.0
    first_chunk: float | None = None
    try:
        pipeline = _pipeline_for(voice)
        started = time.perf_counter()
        with sf.SoundFile(wav_path, "w", samplerate=SAMPLE_RATE, channels=1, format="WAV", subtype="PCM_16") as wav:
            for result in pipeline(text, voice=_voice_file(voice)):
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
                if first_chunk is None:
                    first_chunk = time.perf_counter() - started
    except Exception as err:  # Kokoro raises when a voice can't be loaded or synthesis fails
        # Its kind only: Kokoro's or misaki's own message can quote words of the text. The cause keeps it, for this
        # Mac's log.
        raise SynthesisError(f"Kokoro couldn't make speech in voice {voice}: {type(err).__name__}") from err
    finally:
        _release_gpu_memory()
    if offset == 0:
        raise SynthesisError(f"Kokoro produced no audio for voice {voice}.")
    if not words:
        log.warning("Kokoro gave audio but no word timestamps for %s (voice %s); it plays without highlighting", quote(text), voice)
    took = time.perf_counter() - started
    log.debug(
        "synthesized %.1fs of audio in %.1fs (%.1fx real-time speed) · first chunk %.1fs · %s",
        offset, took, offset / took, first_chunk or 0.0, _device,
    )
    return words


def warm_up_steps(voices: list[str], first: str) -> list[Callable[[], None]]:
    """The warm-up, one step per language, `first`'s language first: each speaks a short sentence in one voice of
    its language, so first requests needn't wait for the model or the language's pronunciation setup.

    On the Apple GPU the very first run is several times slower (it compiles its kernels), and each language's
    pronunciation setup loads on its first use; this pays both early. The first step also loads the model, and
    logs "warm-up done": the engine is then ready for the user's voice, while the other languages follow.
    """
    first_per_language = {first[0]: first}
    for voice in voices:
        first_per_language.setdefault(voice[0], voice)

    def step(voice: str, ready: bool) -> Callable[[], None]:
        def run() -> None:
            started = time.perf_counter()
            with tempfile.TemporaryDirectory() as tmp:
                synthesize("Getting ready to read.", voice, Path(tmp) / f"{voice}.wav")
            if ready:
                # the desktop app parses this line (engine.rs engine_url / is_ready)
                log.info("warm-up done in %.1fs", time.perf_counter() - started)
            else:
                log.info("warmed language %r in %.1fs", voice[0], time.perf_counter() - started)

        return run

    return [step(voice, i == 0) for i, voice in enumerate(first_per_language.values())]


def keep_warm(voice: str) -> None:
    """Speak one short word and throw it away, so the model stays in memory while the engine waits."""
    started = time.perf_counter()
    with tempfile.TemporaryDirectory() as tmp:
        synthesize("Ready.", voice, Path(tmp) / "warm.wav")
    log.info("kept the voice ready (%.1fs)", time.perf_counter() - started)
