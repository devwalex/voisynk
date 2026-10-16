"""Voisynk's local speech engine: Kokoro behind a small HTTP API, with a disk cache.

Usage (from adapters/speech/kokoro):
    uv run server.py [--port 8787] [--idle-exit MINUTES] [--cache-dir PATH]

Endpoints (127.0.0.1 only):
    GET  /api/voices              -> ["af_heart", ...]
    POST /api/speech {text, voice} -> {text, voice, sampleRate, audio, words}  (text spoken exactly as sent)
    GET  /api/audio/<key>.wav     -> the cached WAV
Errors are JSON: {"error": "..."}.
"""

import argparse
import hashlib
import json
import os
import re
import sys
import threading
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import kokoro_engine

HERE = Path(__file__).resolve().parent
MAX_TEXT = 100_000
AUDIO_PATH = re.compile(r"^/api/audio/([0-9a-f]{64})\.wav$")

Synthesize = Callable[[str, str, Path], list[dict]]


def default_cache_dir() -> Path:
    """$XDG_CACHE_HOME/voisynk/speech, else ~/Library/Caches (macOS) or ~/.cache."""
    if os.environ.get("XDG_CACHE_HOME"):
        return Path(os.environ["XDG_CACHE_HOME"]) / "voisynk" / "speech"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "voisynk" / "speech"
    return Path.home() / ".cache" / "voisynk" / "speech"


def read_voices(path: Path) -> list[str]:
    """Voice ids from a voices file: one per line, "#" starts a comment."""
    voices = []
    for line in path.read_text(encoding="utf-8").splitlines():
        name = line.split("#", 1)[0].strip()
        if name:
            voices.append(name)
    return voices


class RequestError(Exception):
    """A request the client got wrong; `status` is the HTTP status to answer with."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class SpeechService:
    """Validation, the disk cache and synthesis, with no HTTP in it (so tests can fake synthesis)."""

    def __init__(self, cache_dir: Path, voices: list[str], synthesize: Synthesize, engine_version: str):
        self.cache_dir = cache_dir
        self.voices = voices
        self.synthesize = synthesize
        self.engine_version = engine_version
        # One synthesis at a time: there is one model, and parallel runs would double memory.
        self.lock = threading.Lock()
        cache_dir.mkdir(parents=True, exist_ok=True)

    def key(self, text: str, voice: str) -> str:
        return hashlib.sha256(f"{self.engine_version}\0{voice}\0{text}".encode()).hexdigest()

    def speak(self, body: object) -> dict:
        """Answer a /api/speech body: from the cache, or by synthesizing. Raises RequestError."""
        if not isinstance(body, dict):
            raise RequestError(400, "Expected a JSON object with text and voice.")
        text, voice = body.get("text"), body.get("voice")
        if not isinstance(text, str) or not isinstance(voice, str):
            raise RequestError(400, "text and voice must both be strings.")
        # Speak the text exactly as sent: clients trim it, and the reply's text must match the request.
        if not text.strip():
            raise RequestError(400, "text is empty.")
        if len(text) > MAX_TEXT:
            raise RequestError(413, f"text is longer than {MAX_TEXT} characters.")
        if voice not in self.voices:
            raise RequestError(400, f"Unknown voice {voice!r}. Available: {', '.join(self.voices)}.")

        key = self.key(text, voice)
        cached = self._cached(key)
        if cached is not None:
            return cached
        with self.lock:
            cached = self._cached(key)  # another request may have made it while we waited
            if cached is not None:
                return cached
            wav = self.cache_dir / f"{key}.wav"
            tmp_wav = self.cache_dir / f".{key}.wav.tmp"
            try:
                words = self.synthesize(text, voice, tmp_wav)
            except Exception as err:  # SynthesisError, or anything unexpected from the synthesizer
                tmp_wav.unlink(missing_ok=True)
                raise RequestError(500, str(err)) from err
            os.replace(tmp_wav, wav)
            result = {
                "text": text,
                "voice": voice,
                "sampleRate": kokoro_engine.SAMPLE_RATE,
                "audio": f"/api/audio/{key}.wav",
                "words": words,
            }
            tmp_json = self.cache_dir / f".{key}.json.tmp"
            tmp_json.write_text(json.dumps(result), encoding="utf-8")
            os.replace(tmp_json, self.cache_dir / f"{key}.json")
            return result

    def _cached(self, key: str) -> dict | None:
        path = self.cache_dir / f"{key}.json"
        if not path.is_file() or not (self.cache_dir / f"{key}.wav").is_file():
            return None
        return json.loads(path.read_text(encoding="utf-8"))

    def audio_file(self, path: str) -> Path | None:
        """The cached WAV for an /api/audio/<key>.wav path, or None (bad key or not cached)."""
        match = AUDIO_PATH.match(path)
        if not match:
            return None
        wav = self.cache_dir / f"{match.group(1)}.wav"
        return wav if wav.is_file() else None


class Handler(BaseHTTPRequestHandler):
    server: "EngineServer"

    def do_GET(self) -> None:
        with self.server.busy():
            if self.path == "/api/voices":
                self.send_json(200, self.server.service.voices)
                return
            wav = self.server.service.audio_file(self.path)
            if wav is None:
                self.send_json(404, {"error": f"Not found: {self.path}"})
                return
            data = wav.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    def do_POST(self) -> None:
        with self.server.busy():
            if self.path != "/api/speech":
                self.send_json(404, {"error": f"Not found: {self.path}"})
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
                try:
                    body = json.loads(self.rfile.read(length) or b"null")
                except (json.JSONDecodeError, UnicodeDecodeError) as err:
                    raise RequestError(400, "Body is not valid JSON.") from err
                self.send_json(200, self.server.service.speak(body))
            except RequestError as err:
                self.send_json(err.status, {"error": str(err)})
            except Exception as err:  # never leave the client without an answer
                self.send_json(500, {"error": f"Speech engine error: {err}"})

    def send_json(self, status: int, body: object) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class EngineServer(ThreadingHTTPServer):
    """The HTTP server, plus an optional exit after `idle_exit_seconds` with no requests."""

    daemon_threads = True

    def __init__(self, address: tuple[str, int], service: SpeechService, idle_exit_seconds: float | None = None):
        super().__init__(address, Handler)
        self.service = service
        self._active = 0
        self._last_activity = time.monotonic()
        self._activity = threading.Lock()
        if idle_exit_seconds:
            threading.Thread(target=self._exit_when_idle, args=(idle_exit_seconds,), daemon=True).start()

    def busy(self) -> "_Busy":
        return _Busy(self)

    def _exit_when_idle(self, limit: float) -> None:
        while True:
            time.sleep(min(limit / 4, 5.0))
            with self._activity:
                idle = self._active == 0 and time.monotonic() - self._last_activity >= limit
            if idle:
                print(f"Idle for {limit:g}s; exiting.", file=sys.stderr, flush=True)
                self.shutdown()
                return


class _Busy:
    """Marks a request in progress, so the idle timer never fires during a long synthesis."""

    def __init__(self, server: EngineServer):
        self.server = server

    def __enter__(self) -> None:
        with self.server._activity:
            self.server._active += 1

    def __exit__(self, *_: object) -> None:
        with self.server._activity:
            self.server._active -= 1
            self.server._last_activity = time.monotonic()


def main() -> None:
    parser = argparse.ArgumentParser(description="Voisynk's local Kokoro speech engine.")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--idle-exit", type=float, metavar="MINUTES", help="exit after this many idle minutes")
    parser.add_argument("--cache-dir", type=Path, default=None)
    args = parser.parse_args()

    cache_dir = args.cache_dir or default_cache_dir()
    service = SpeechService(cache_dir, read_voices(HERE / "voices.txt"), kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION)
    idle = args.idle_exit * 60 if args.idle_exit else None
    server = EngineServer(("127.0.0.1", args.port), service, idle)
    print(f"Voisynk speech engine on http://127.0.0.1:{args.port} (cache: {cache_dir})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
