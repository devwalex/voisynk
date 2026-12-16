"""Voisynk's local speech engine: Kokoro behind a small HTTP API, with a disk cache.

Usage (from adapters/speech/kokoro):
    uv run server.py [--port 8787] [--idle-exit MINUTES] [--cache-dir PATH]
                     [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]
                     [--allow-origin ORIGIN ...] [--exit-with PID]
                     [--keep-warm MINUTES] [--models-dir PATH] [--voice NAME]

Endpoints (127.0.0.1 only; requests must be addressed to 127.0.0.1 or localhost, and a browser page may call
them only from an origin given with --allow-origin):
    GET  /api/voices              -> ["af_heart", ...]
    POST /api/speech {text, voice} -> {text, voice, sampleRate, audio, words}  (text spoken exactly as sent)
    GET  /api/audio/<key>.wav     -> the cached WAV (supports a single byte Range, so browsers can seek); speech
                                     answers add ?made=<ms>, so audio made again has its own address (any query is
                                     ignored here)
    GET  /api/cache               -> {bytes, pieces, limit, lowDisk}
    POST /api/cache/clear {}      -> {cleared, kept}  (bytes; pieces in use by a reading are kept)
When the app gives the engine a key (VOISYNK_ENGINE_KEY), every request but audio needs
`Authorization: Bearer <key>`, or it gets 401. An engine started by hand has no key and answers as above.
Errors are JSON: {"error": "..."}.
"""

import argparse
import hashlib
import hmac
import io
import json
import logging
import os
import re
import signal
import sys
import tempfile
import threading
import time
import traceback
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import kokoro_engine
from cache_secret import load_secret
from describe import describe, quote
import speech_cache
from speech_cache import SpeechCache

HERE = Path(__file__).resolve().parent
MAX_TEXT = 100_000
# Comfortably above the largest valid body (MAX_TEXT characters, JSON-escaped), and far below anything harmful.
MAX_BODY = 2_000_000
# Seconds a connection may stall while sending its request; synthesis time doesn't count.
READ_TIMEOUT = 30.0
AUDIO_PATH = re.compile(r"/api/audio/([0-9a-f]{64})\.wav")
# Between warm-up steps: a request waiting for the synthesis lock takes it before the next step does.
STEP_GAP = 0.05
RANGE = re.compile(r"bytes=(\d*)-(\d*)")

Synthesize = Callable[[str, str, Path], list[dict]]

log = logging.getLogger("voisynk.server")


class LogFormat(logging.Formatter):
    """'11:05:02  message' for the log people read; warnings and errors say what they are."""

    def format(self, record: logging.LogRecord) -> str:
        level = f"{record.levelname}  " if record.levelno >= logging.WARNING else ""
        line = f"{self.formatTime(record, '%H:%M:%S')}  {level}{record.getMessage()}"
        if record.exc_info:
            line += "\n" + self.formatException(record.exc_info)
        return line

    def formatException(self, exc_info) -> str:  # noqa: N802 (logging's name)
        """The traceback, each error's message marked «…» unless it's the engine's own or a file's: Kokoro's and
        misaki's messages can hold words of the text, and a report leaves out what's marked."""
        text = super().formatException(exc_info)
        seen: set[int] = set()
        chain = [exc_info[1]]
        found: list[tuple[str, str]] = []
        while chain:
            err = chain.pop()
            if err is None or id(err) in seen:
                continue
            seen.add(id(err))
            chain += [err.__cause__, err.__context__, *getattr(err, "exceptions", ())]
            if isinstance(err, (kokoro_engine.SynthesisError, RequestError, OSError)) or not str(err):
                continue
            said = "".join(traceback.format_exception_only(type(err), err)).rstrip("\n")
            found.append((said, f"{said.partition(': ')[0]}: {quote(str(err))}"))
        # The longest first: a message that starts another one would otherwise mark only its start.
        for said, marked in sorted(found, key=lambda pair: -len(pair[0])):
            text = text.replace(said, marked)
        return text


def log_uncaught(kind, value, trace) -> None:
    """An error nothing caught (in a thread, or at the top), through the log: its message is then marked «…» as any
    traceback's is, where Python would print it unmarked."""
    log.error("uncaught error", exc_info=(kind, value, trace))


class Printed(io.TextIOBase):
    """What libraries print (misaki prints words it can't say), a line at a time and marked «…»: the engine's output is
    the log a report is built from, and a report leaves out what's marked."""

    # As a text stream says them: libraries read these from sys.stdout.
    encoding = "utf-8"
    errors = "replace"

    def __init__(self, out) -> None:
        self.out = out
        self.partial = ""
        self.lock = threading.Lock()  # the engine's threads may print at once

    def writable(self) -> bool:
        return True

    def write(self, text: str) -> int:
        with self.lock:
            *lines, self.partial = (self.partial + text).split("\n")
            for line in lines:
                self.out.write(f"printed: {quote(line)}\n")
        return len(text)

    def flush(self) -> None:
        with self.lock:
            if self.out.closed:
                return
            if self.partial:
                self.out.write(f"printed: {quote(self.partial)}\n")
                self.partial = ""
            self.out.flush()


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


def byte_range(header: str | None, size: int) -> tuple[int, int, int]:
    """(status, first, last) bytes to send for a Range header, inclusive.

    200 for the whole file (no header, or one we don't parse, such as several ranges),
    206 for one satisfiable range, 416 when the range lies outside the file.
    """
    match = RANGE.fullmatch(header.strip()) if header else None
    if not match or match.groups() == ("", ""):
        return 200, 0, size - 1
    first, last = match.groups()
    if first:
        start = int(first)
        end = min(int(last), size - 1) if last else size - 1
    else:  # "bytes=-N": the last N bytes
        if int(last) == 0:
            return 416, 0, size - 1
        start, end = max(0, size - int(last)), size - 1
    if start >= size or start > end:
        return 416, 0, size - 1
    return 206, start, end


class RequestError(Exception):
    """A request the client got wrong; `status` is the HTTP status to answer with."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class SpeechService:
    """Validation, the disk cache and synthesis, with no HTTP in it (so tests can fake synthesis)."""

    def __init__(
        self, cache: SpeechCache, voices: list[str], synthesize: Synthesize, engine_version: str, secret: bytes
    ):
        self.cache = cache
        self.cache_dir = cache.folder
        self.voices = voices
        self.synthesize = synthesize
        self.engine_version = engine_version
        self.secret = secret
        # One synthesis at a time: there is one model, and parallel runs would double memory. Trimming and clearing
        # the cache take it too, so they never run alongside each other.
        self.lock = threading.Lock()

    def key(self, text: str, voice: str) -> str:
        # Keyed with the cache's secret, so a web page can't work out a piece's name to ask /api/audio for it.
        return hmac.new(self.secret, f"{self.engine_version}\0{voice}\0{text}".encode(), hashlib.sha256).hexdigest()

    def speak(self, body: object) -> dict:
        """Answer a /api/speech body: from the cache, or by synthesizing. Raises RequestError."""
        if not isinstance(body, dict):
            raise RequestError(400, "Expected a JSON object with text and voice.")
        text, voice = body.get("text"), body.get("voice")
        if not isinstance(text, str) or not isinstance(voice, str):
            raise RequestError(400, "text and voice must both be strings.")
        try:
            text.encode("utf-8")
        except UnicodeEncodeError as err:  # e.g. a lone surrogate escaped in the JSON
            raise RequestError(400, "text is not valid Unicode.") from err
        # Speak the text exactly as sent: clients trim it, and the reply's text must match the request.
        if not text.strip():
            raise RequestError(400, "text is empty.")
        if len(text) > MAX_TEXT:
            raise RequestError(413, f"text is longer than {MAX_TEXT} characters.")
        if voice not in self.voices:
            raise RequestError(400, f"Unknown voice {quote(voice)}. Available: {', '.join(self.voices)}.")

        started = time.perf_counter()
        about = f"{len(text):,} characters · {quote(text)}"
        key = self.key(text, voice)
        self.cache.touch(key)  # before reading it, so a trim on another thread leaves it alone
        cached = self._cached(key)
        if cached is not None:
            log.info("from the cache · %s", about)
            return cached
        with self.lock:
            self.cache.touch(key)
            cached = self._cached(key)  # another request may have made it while we waited
            if cached is not None:
                log.info("from the cache, after a wait of %.1fs · %s", time.perf_counter() - started, about)
                return cached
            tmp_wav = self._temp(f".{key}.", ".wav.tmp")
            try:
                words = self.synthesize(text, voice, tmp_wav)
                os.replace(tmp_wav, self.cache_dir / f"{key}.wav")
            except Exception as err:  # SynthesisError, or anything unexpected from the synthesizer
                tmp_wav.unlink(missing_ok=True)
                # What kind of text it was, for a report: the failure's own line (just after) may not say. Describing it
                # must never take the place of the failure itself.
                try:
                    log.error("piece that failed: %s", describe(text))
                except Exception:
                    log.exception("couldn't describe the piece that failed")
                # Our own errors say what happened; anything else is named by its kind only, as its message could hold
                # words of the text (its traceback, in this Mac's log, keeps the rest).
                said = str(err) if isinstance(err, kokoro_engine.SynthesisError) else f"The speech engine failed: {type(err).__name__}"
                raise RequestError(500, said) from err
            result = {
                "text": text,
                "voice": voice,
                "sampleRate": kokoro_engine.SAMPLE_RATE,
                # When it was made: audio is served as immutable, so audio made again (after the cache was cleared)
                # needs an address of its own, or a web view could play the copy it kept, or keep a failure.
                "audio": f"/api/audio/{key}.wav?made={time.time_ns() // 1_000_000}",
                "words": words,
            }
            # The JSON goes last: an entry counts as cached only once both files exist.
            self._write_atomically(self.cache_dir / f"{key}.json", json.dumps(result).encode())
            log.info("made %s characters in %.1fs · %s", f"{len(text):,}", time.perf_counter() - started, quote(text))
            self.cache.trim()
            return result

    def clear_cache(self) -> dict:
        """Settings' "Clear cache": {"cleared": bytes, "kept": bytes}."""
        with self.lock:
            return self.cache.clear()

    def warm_up(self, warm: Callable[[], None], first: bool = True) -> bool:
        """Run `warm` (e.g. load the model) under the synthesis lock, so requests wait for it instead of racing it.
        `first`: the warm-up's first step, after which the engine counts as ready. Returns whether it worked."""
        with self.lock:
            try:
                warm()
            except Exception as err:  # a failed warm-up only costs speed: the first request loads the model instead
                if first:
                    # the desktop app parses this line (engine.rs engine_url / is_ready)
                    log.warning("warm-up failed: %s", err, exc_info=True)
                else:
                    log.warning("a later warm-up step failed: %s", err, exc_info=True)
                return False
        return True

    def _temp(self, prefix: str, suffix: str) -> Path:
        """A new, uniquely named file in the cache directory (unique even across engine processes)."""
        fd, name = tempfile.mkstemp(dir=self.cache_dir, prefix=prefix, suffix=suffix)
        os.close(fd)
        return Path(name)

    def _write_atomically(self, path: Path, data: bytes) -> None:
        tmp = self._temp(f".{path.name}.", ".tmp")
        try:
            tmp.write_bytes(data)
            os.replace(tmp, path)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise

    def _cached(self, key: str) -> dict | None:
        """The cached result for `key`, or None; an unreadable entry counts as missing and is rebuilt."""
        path = self.cache_dir / f"{key}.json"
        if not path.is_file() or not (self.cache_dir / f"{key}.wav").is_file():
            return None
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) and isinstance(data.get("words"), list) else None

    def audio_file(self, path: str) -> Path | None:
        """The cached WAV for an /api/audio/<key>.wav path (any query ignored), or None (bad key or not cached)."""
        match = AUDIO_PATH.fullmatch(path.split("?", 1)[0])
        if not match:
            return None
        wav = self.cache_dir / f"{match.group(1)}.wav"
        if not wav.is_file():
            return None
        self.cache.touch(match.group(1))  # a piece being played stays in use
        return wav


class Handler(BaseHTTPRequestHandler):
    server: "EngineServer"

    def log_message(self, format: str, *args: object) -> None:
        # Every request line (voices, audio ranges, …) at debug; the useful summaries are logged at info.
        log.debug("%s %s", self.address_string(), format % args)

    def log_error(self, format: str, *args: object) -> None:
        # Malformed requests and the like: worth seeing at the default level. What the client sent is marked «…»: the
        # app reads the engine's own lines from this log (engine.rs), and a report leaves out what's marked.
        marked = tuple(quote(arg) if isinstance(arg, str) else arg for arg in args)
        log.warning("%s %s", self.address_string(), format % marked)

    def setup(self) -> None:
        # A socket timeout, so a client that stalls mid-request can't hold a handler (and idle exit) forever.
        self.timeout = self.server.read_timeout
        super().setup()

    def allowed_origin(self) -> str | None:
        """The request's Origin when it's one this server allows browsers to call from, else None."""
        # No headers yet when send_error answers a malformed request line.
        origin = self.headers.get("Origin") if hasattr(self, "headers") else None
        return origin if origin in self.server.allowed_origins else None

    def admitted(self) -> bool:
        """Refuse (403) a request addressed to another host name (DNS rebinding) or from an origin not allowed."""
        port = self.server.server_address[1]
        if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            self.send_json(403, {"error": "This engine only answers requests addressed to 127.0.0.1 or localhost."})
            return False
        if self.headers.get("Origin") is not None and self.allowed_origin() is None:
            self.send_json(403, {"error": "This origin may not call the speech engine."})
            return False
        return True

    def has_key(self) -> bool:
        """Refuse (401) a request without the key the app gave this engine (VOISYNK_ENGINE_KEY), when it has one: other
        programs on the Mac (another account, a sandboxed app) can reach this port too. Audio is the exception: its
        names can't be guessed (keyed with the cache's secret) and come only from /api/speech, and <audio> can't send
        a header."""
        key = self.server.key
        if key is None:
            return True
        sent = (self.headers.get("Authorization") or "").encode("utf-8", "replace")
        if hmac.compare_digest(sent, f"Bearer {key}".encode()):
            return True
        log.warning("refused a request without the engine's key")
        self.discard_body()  # so the client gets the 401 rather than a connection reset
        self.send_json(401, {"error": "This engine answers only Voisynk."}, {"WWW-Authenticate": "Bearer"})
        return False

    def discard_body(self) -> None:
        """Read and drop a request's body when it has a sane size (the read timeout bounds the wait)."""
        length = self.headers.get("Content-Length") or "0"
        if length.isascii() and length.isdigit() and 0 < int(length) <= MAX_BODY:
            self.rfile.read(int(length))

    def end_headers(self) -> None:
        # Every answer to an allowed origin says so, so its page may read it.
        origin = self.allowed_origin()
        if origin is not None:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        # A browser's preflight before a cross-origin POST with a JSON body.
        if not self.admitted():
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        if not self.admitted():
            return
        if not self.path.startswith("/api/audio/") and not self.has_key():
            return
        if self.path in ("/api/voices", "/api/cache"):
            with self.server.busy():
                if self.path == "/api/voices":
                    self.send_json(200, self.server.service.voices)
                    return
                try:
                    self.send_json(200, self.server.service.cache.stats())
                except OSError as err:
                    log.error("cache: couldn't read it: %s", err)
                    self.send_json(500, {"error": f"Couldn't read the speech cache: {err}"})
            return
        # Names that aren't there are answered before the request counts as activity for the idle exit.
        wav = self.server.service.audio_file(self.path)
        if wav is None:
            self.send_json(404, {"error": f"Not found: {self.path}"})
            return
        with self.server.busy():
            try:
                self.send_audio(wav)
            except FileNotFoundError:  # deleted since audio_file(); send_audio stats the file before sending anything
                self.send_json(404, {"error": f"Not found: {self.path}"})

    def do_POST(self) -> None:
        if not self.admitted():
            return
        if not self.has_key():
            return
        with self.server.busy():
            answers = {"/api/speech": self.server.service.speak, "/api/cache/clear": self.clear_cache}
            answer = answers.get(self.path)
            if answer is None:
                self.send_json(404, {"error": f"Not found: {self.path}"})
                return
            what = "speech" if self.path == "/api/speech" else "cache"
            try:
                # Requiring JSON makes browsers preflight cross-site requests, which this server allows only for
                # --allow-origin origins, so other web pages can't make it synthesize or clear its cache.
                content_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if content_type != "application/json":
                    raise RequestError(415, "Send the body as application/json.")
                length = self.headers.get("Content-Length") or "0"
                if not (length.isascii() and length.isdigit()):
                    raise RequestError(400, "Content-Length must be a number of bytes.")
                if int(length) > MAX_BODY:
                    raise RequestError(413, f"Body is larger than {MAX_BODY} bytes.")
                try:
                    body = json.loads(self.rfile.read(int(length)) or b"null")
                except (json.JSONDecodeError, UnicodeDecodeError) as err:
                    raise RequestError(400, "Body is not valid JSON.") from err
                self.send_json(200, answer(body))
            except RequestError as err:
                (log.error if err.status >= 500 else log.warning)(
                    "%s request failed: %s %s", what, err.status, err, exc_info=err.status >= 500
                )
                self.send_json(err.status, {"error": str(err)})
            except TimeoutError:  # the client stalled mid-request: drop it quietly
                self.close_connection = True
            except (BrokenPipeError, ConnectionResetError):  # the client left (e.g. a page reload); the result is cached
                self.close_connection = True
            except Exception as err:  # never leave the client without an answer
                log.exception("%s request failed", what)
                # Its kind only: an unexpected error's message could hold words of the text (its traceback just above,
                # marked, keeps the rest).
                self.send_json(500, {"error": f"Speech {'engine' if what == 'speech' else 'cache'} error: {type(err).__name__}"})

    def clear_cache(self, body: object) -> dict:
        if body != {}:
            raise RequestError(400, "Send {} to clear the cache.")
        try:
            return self.server.service.clear_cache()
        except OSError as err:
            raise RequestError(500, f"Couldn't clear the speech cache: {err}") from err

    def send_json(self, status: int, body: object, headers: dict[str, str] | None = None) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def send_audio(self, wav: Path) -> None:
        """Stream the WAV, or the one byte range asked for: browsers need ranges to seek in audio. Raises
        FileNotFoundError, before sending anything, if the file is gone."""
        with wav.open("rb") as audio:  # opened first: a delete after this can't cut the reply short
            size = os.fstat(audio.fileno()).st_size
            status, start, end = byte_range(self.headers.get("Range"), size)
            self.send_response(status)
            self.send_header("Accept-Ranges", "bytes")
            if status == 416:
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self.send_header("Content-Type", "audio/wav")
            # Keys are content hashes, so a URL's audio never changes: let the browser keep what it has
            # (it then needn't ask the engine again to replay or seek).
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
            self.send_header("Content-Length", str(end - start + 1))
            if status == 206:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            try:
                audio.seek(start)
                remaining = end - start + 1
                while remaining > 0:
                    chunk = audio.read(min(64 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):  # browsers often abort audio requests mid-way; normal
                self.close_connection = True


class EngineServer(ThreadingHTTPServer):
    """The HTTP server, plus an optional exit after `idle_exit_seconds` with no requests."""

    daemon_threads = True

    def handle_error(self, request, client_address) -> None:
        # Through the log, not printed: the traceback's messages are then marked «…».
        log.exception("a request from %s failed", client_address[0] if client_address else "?")

    def __init__(
        self,
        address: tuple[str, int],
        service: SpeechService,
        idle_exit_seconds: float | None = None,
        read_timeout: float = READ_TIMEOUT,
        allowed_origins: frozenset[str] = frozenset(),
        key: str | None = None,
    ):
        self._closed = threading.Event()  # before super().__init__, which closes the server if it can't bind
        super().__init__(address, Handler)
        self.service = service
        self.read_timeout = read_timeout
        self.allowed_origins = allowed_origins
        self.key = key
        self._active = 0
        self._last_activity = time.monotonic()
        self._activity = threading.Lock()
        if idle_exit_seconds:
            threading.Thread(target=self._exit_when_idle, args=(idle_exit_seconds,), daemon=True).start()

    def server_close(self) -> None:
        self._closed.set()  # ends the keep-warm loop at once
        super().server_close()

    def busy(self) -> "_Busy":
        return _Busy(self)

    def warm_up(self, steps: list[Callable[[], None]]) -> None:
        """The service's warm-up, step by step, counted as activity: idle exit waits for it, and its clock starts
        after it. Each step holds the synthesis lock on its own, and a short gap after each lets a request that was
        waiting for it go first (one; others may still wait for the next step); a step that fails ends the warm-up
        (the first request then loads what it needs)."""
        with self.busy():
            for i, step in enumerate(steps):
                if i > 0:
                    time.sleep(STEP_GAP)
                if not self.service.warm_up(step, first=i == 0):
                    break

    def keep_warm(self, every: float, warm: Callable[[], None]) -> None:
        """Run `warm` after each `every` seconds without requests, under the synthesis lock.

        macOS pages an idle engine out of memory, and the first reading after a pause then waited 1-4 s for it to
        come back (0.4 s warm). It isn't activity: idle exit, if set, still happens.
        """

        def loop() -> None:
            last_warm = time.monotonic()
            while not self._closed.wait(min(every / 4, 5.0)):
                with self._activity:
                    quiet = self._active == 0 and time.monotonic() - max(self._last_activity, last_warm) >= every
                if quiet:
                    with self.service.lock:
                        try:
                            warm()
                        except Exception as err:  # a failed keep-warm only costs speed; one line, not a traceback every time
                            log.warning("could not keep the voice ready: %s", err)
                    last_warm = time.monotonic()

        threading.Thread(target=loop, daemon=True).start()

    def _exit_when_idle(self, limit: float) -> None:
        # A request still sending its headers isn't counted yet; if one lands in that instant it is cut off,
        # and the client sees the engine as gone (as it must handle anyway, e.g. if espeak kills the process).
        while True:
            time.sleep(min(limit / 4, 5.0))
            with self._activity:
                idle = self._active == 0 and time.monotonic() - self._last_activity >= limit
            if idle:
                log.info("idle for %gs; exiting", limit)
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


def alive(pid: int) -> bool:
    """Whether process `pid` still exists."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True  # it exists, but belongs to someone else
    return True


def exit_with(pid: int, on_gone: Callable[[], None], interval: float = 1.0) -> threading.Thread:
    """Call `on_gone` once process `pid` has ended: a host app that crashes or is killed takes the engine with it."""

    def watch() -> None:
        while alive(pid):
            time.sleep(interval)
        log.info("process %d is gone; exiting", pid)
        on_gone()

    thread = threading.Thread(target=watch, daemon=True)
    thread.start()
    return thread


def positive_minutes(value: str) -> float:
    minutes = float(value)
    if minutes <= 0:
        raise argparse.ArgumentTypeError("must be a number of minutes above 0")
    return minutes


def origin(value: str) -> str:
    if not re.fullmatch(r"[a-z][a-z0-9+.-]*://[a-z0-9.-]+(:[0-9]+)?", value):
        raise argparse.ArgumentTypeError(
            f"{value!r} is not an origin: write scheme://host[:port] in lowercase, with no path or trailing slash, "
            "e.g. http://localhost:1420 or tauri://localhost"
        )
    return value


def chosen_voice(asked: str | None, voices: list[str]) -> str:
    """The voice the user reads in (--voice): the warm-up's first language, and the keep-warm's voice. The first
    voice in voices.txt when none is asked for, or one the engine doesn't have."""
    if asked in voices:
        return asked
    if asked is not None:
        log.warning("unknown voice %r: using %s", asked, voices[0])
    return voices[0]


def open_cache(folder: Path, **options: Any) -> tuple[SpeechCache, bytes]:
    """The engine's cache (SpeechCache's `options`, for tests), trimmed, and the secret for its names. When the secret
    is new, the pieces already there can't be found any more, so they're all cleared, those in use too: their names can
    still be worked out, and a reading makes a missing piece again."""
    cache = SpeechCache(folder, **options)
    secret, made = load_secret(folder)
    if made:
        log.info("cache: new secret for the cache's names: earlier pieces can't be found any more, so they're cleared")
        try:
            cache.clear(everything=True)
        except Exception as err:  # the cache never fails speech
            log.warning("cache: couldn't clear it: %s", err, exc_info=not isinstance(err, OSError))
    cache.trim()
    return cache, secret


def take_key(environ) -> str | None:
    """The key the app gave this engine, removed from the environment so nothing it starts can read it."""
    return environ.pop("VOISYNK_ENGINE_KEY", None) or None


def main() -> None:
    key = take_key(os.environ)
    parser = argparse.ArgumentParser(description="Voisynk's local Kokoro speech engine.")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--idle-exit", type=positive_minutes, metavar="MINUTES", help="exit after this many idle minutes")
    parser.add_argument("--cache-dir", type=Path, default=None)
    parser.add_argument("--device", choices=("auto", *kokoro_engine.DEVICES), default="auto",
                        help="where the model runs (default: the Apple GPU or an NVIDIA GPU if there is one, else the CPU)")
    parser.add_argument("--no-warm-up", action="store_true", help="load the model on the first request instead of at start")
    parser.add_argument("--log-level", choices=("debug", "info", "warning"), default="info")
    parser.add_argument("--allow-origin", type=origin, action="append", default=[], metavar="ORIGIN",
                        help="let browser pages from this origin call the engine, e.g. tauri://localhost (repeatable)")
    parser.add_argument("--exit-with", type=int, metavar="PID", help="exit when this process (the host app) has ended")
    parser.add_argument("--keep-warm", type=positive_minutes, metavar="MINUTES",
                        help="speak a short word after this many idle minutes, so macOS keeps the model in memory")
    parser.add_argument("--models-dir", type=Path, metavar="PATH",
                        help="load the model, config.json and voices/<name>.pt from this folder; nothing is downloaded")
    parser.add_argument("--voice", metavar="NAME",
                        help="the voice the user reads in: its language is warmed up first, and it keeps the engine warm "
                        "(default: the first in voices.txt)")
    parser.add_argument("--require-key", action="store_true",
                        help="refuse to start without the key the app gives (VOISYNK_ENGINE_KEY)")
    args = parser.parse_args()
    if args.require_key and key is None:
        parser.error("--require-key: no key in VOISYNK_ENGINE_KEY")
    sys.stdout = Printed(sys.__stdout__)
    sys.excepthook = log_uncaught
    threading.excepthook = lambda args: log_uncaught(args.exc_type, args.exc_value, args.exc_traceback)
    handler = logging.StreamHandler()
    handler.setFormatter(LogFormat())
    logging.basicConfig(level=args.log_level.upper(), handlers=[handler])
    # Only at debug: torch's and Kokoro's warnings about internals on every start (dropout, weight_norm, …),
    # and the Hugging Face Hub checking the model files (a line per file, and a note about tokens).
    logging.captureWarnings(True)
    if args.log_level != "debug":
        for name in ("py.warnings", "httpx"):
            logging.getLogger(name).setLevel(logging.ERROR)
        os.environ.setdefault("HF_HUB_VERBOSITY", "error")  # the Hub sets its logger's level from this when imported
    if args.device != "auto":
        try:
            kokoro_engine.pick_device(args.device)
        except ValueError as err:
            parser.error(str(err))

    cache_dir = args.cache_dir or default_cache_dir()
    # Picked when the model loads (which logs it), so the port opens without waiting for torch.
    kokoro_engine.configure(None if args.device == "auto" else args.device)
    voices = read_voices(HERE / "voices.txt")
    if args.models_dir:
        try:
            kokoro_engine.use_local_files(args.models_dir, voices)
        except ValueError as err:
            parser.error(str(err))
    cache, secret = open_cache(cache_dir)
    speech_cache.trim_every(cache, speech_cache.TRIM_EVERY, threading.Event())
    service = SpeechService(cache, voices, kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION, secret)
    idle = args.idle_exit * 60 if args.idle_exit else None
    server = EngineServer(("127.0.0.1", args.port), service, idle, allowed_origins=frozenset(args.allow_origin), key=key)
    port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
    # the desktop app parses this line (engine.rs engine_url / is_ready)
    log.info("engine on http://127.0.0.1:%d · device %s · cache %s", port, args.device, cache_dir)
    voice = chosen_voice(args.voice, voices)
    if not args.no_warm_up:
        threading.Thread(target=server.warm_up, args=(kokoro_engine.warm_up_steps(voices, voice),), daemon=True).start()
    if args.keep_warm:
        server.keep_warm(args.keep_warm * 60, lambda: kokoro_engine.keep_warm(voice))
    # Exit cleanly on SIGTERM too (how a host such as Tauri stops it), so exit handlers run.
    def stop(*_: object) -> None:
        signal.signal(signal.SIGTERM, lambda *_: None)  # a second SIGTERM (pkill + uv, or --exit-with) mustn't interrupt shutdown
        sys.exit(0)

    signal.signal(signal.SIGTERM, stop)
    if args.exit_with:
        exit_with(args.exit_with, lambda: os.kill(os.getpid(), signal.SIGTERM))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
