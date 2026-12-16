"""Tests for server.py with a fake synthesizer: no model, no network. Run: uv run python -m unittest -v"""

import argparse
import hashlib
import http.client
import io
import json
import logging
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import kokoro_engine
import server
import speech_cache

logging.getLogger("voisynk").addHandler(logging.NullHandler())  # keep log lines out of the test output

VOICES = ["af_heart", "bf_emma"]
SECRET = bytes(range(32))  # the cache's secret, in place of cache_secret.py's
WAV = b"RIFF fake wav"  # 13 bytes


def key_of(audio: str) -> str:
    """The cache key behind an audio URL ("/api/audio/<key>.wav?made=…")."""
    return audio.split("/")[-1].split("?")[0].removesuffix(".wav")


def without_made(body: dict) -> dict:
    """A /api/speech answer without its audio URL's ?made=, which changes each time the audio is made."""
    return {**body, "audio": body["audio"].split("?")[0]}


class FakeSynth:
    """Writes a placeholder WAV and one timed word per space-separated token; records each call.

    `fail` makes it raise; `gate` makes it wait until the test sets the event.
    """

    def __init__(self, fail: Exception | None = None, gate: threading.Event | None = None):
        self.calls: list[tuple[str, str]] = []
        self.fail = fail
        self.gate = gate

    def __call__(self, text: str, voice: str, wav_path: Path) -> list[dict]:
        self.calls.append((text, voice))
        if self.gate:
            self.gate.wait(timeout=5)
        if self.fail:
            wav_path.write_bytes(b"partial")
            raise self.fail
        wav_path.write_bytes(WAV)
        return [{"text": word, "start": i, "end": i + 0.5} for i, word in enumerate(text.split())]


class ServerTest(unittest.TestCase):
    def start(
        self,
        synth: FakeSynth | None = None,
        cache_dir: Path | None = None,
        idle: float | None = None,
        read_timeout: float = server.READ_TIMEOUT,
        allowed_origins: frozenset[str] = frozenset(),
        limit: int = speech_cache.LIMIT,
        key: str | None = None,
    ):
        self.synth = synth or FakeSynth()
        self.cache_dir = cache_dir or Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
        # Plenty of free space, so the tests don't depend on the disk they run on.
        cache = speech_cache.SpeechCache(self.cache_dir, limit=limit, free_bytes=lambda: 10**12)
        service = server.SpeechService(cache, VOICES, self.synth, "test-engine/1", SECRET)
        self.server = server.EngineServer(("127.0.0.1", 0), service, idle, read_timeout, allowed_origins, key=key)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()
        self.port = self.server.server_address[1]

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def tearDown(self) -> None:
        if self.thread.is_alive():
            self.stop()
        else:
            self.server.server_close()

    def request(self, method: str, path: str, body: bytes | None = None, headers: dict | None = None, timeout: float = 5):
        """(status, headers, body) for one request; POSTs default to Content-Type: application/json."""
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        all_headers = {"Content-Type": "application/json"} if method == "POST" else {}
        all_headers.update(headers or {})
        conn.request(method, path, body=body, headers=all_headers)
        response = conn.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        conn.close()
        return result

    def speak(self, body: object) -> tuple[int, dict]:
        status, _, data = self.request("POST", "/api/speech", json.dumps(body).encode())
        return status, json.loads(data)

    def test_lists_the_voices(self) -> None:
        self.start()
        status, _, data = self.request("GET", "/api/voices")
        self.assertEqual((status, json.loads(data)), (200, VOICES))

    def test_speaks_the_text_exactly_as_sent_and_returns_words_and_an_audio_url(self) -> None:
        self.start()
        status, body = self.speak({"text": "Hello there.", "voice": "bf_emma"})
        self.assertEqual(status, 200)
        self.assertEqual(body["text"], "Hello there.")
        self.assertEqual(body["voice"], "bf_emma")
        self.assertEqual(body["sampleRate"], kokoro_engine.SAMPLE_RATE)
        self.assertRegex(body["audio"], r"^/api/audio/[0-9a-f]{64}\.wav\?made=\d+$")
        self.assertEqual(body["words"], [{"text": "Hello", "start": 0, "end": 0.5}, {"text": "there.", "start": 1, "end": 1.5}])
        self.assertEqual(self.synth.calls, [("Hello there.", "bf_emma")])

    def test_does_not_trim_or_otherwise_change_the_text(self) -> None:
        self.start()
        _, body = self.speak({"text": " Hi.\x1c", "voice": "af_heart"})
        self.assertEqual(body["text"], " Hi.\x1c")  # Python's strip() would drop both ends
        self.assertEqual(self.synth.calls, [(" Hi.\x1c", "af_heart")])

    def test_rejects_bad_requests_with_400(self) -> None:
        self.start()
        cases = [
            b"not json",
            b"\xff\xfe",
            b"[1, 2]",
            b'{"voice": "af_heart"}',
            b'{"text": 5, "voice": "af_heart"}',
            b'{"text": "Hi"}',
            b'{"text": "Hi", "voice": 7}',
            b'{"text": "  ", "voice": "af_heart"}',
            b'{"text": "\\ud800 hi", "voice": "af_heart"}',  # a lone surrogate
        ]
        for body in cases:
            status, _, data = self.request("POST", "/api/speech", body)
            self.assertEqual(status, 400, body)
            self.assertIn("error", json.loads(data))
        self.assertEqual(self.synth.calls, [])

    def test_rejects_a_bad_content_length_with_400(self) -> None:
        self.start()
        for length in ["abc", "\xb2"]:  # "²" is a digit to str.isdigit(), but not to int()
            conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
            conn.putrequest("POST", "/api/speech")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", length)
            conn.endheaders()
            self.assertEqual(conn.getresponse().status, 400, repr(length))
            conn.close()

    def test_rejects_a_body_that_is_too_large_with_413_without_reading_it(self) -> None:
        self.start()
        status, _, _ = self.request("POST", "/api/speech", b"{}", {"Content-Length": str(server.MAX_BODY + 1)})
        self.assertEqual(status, 413)

    def test_rejects_requests_that_are_not_json_with_415(self) -> None:
        # A cross-site page can send text/plain without a CORS preflight; it must not reach synthesis.
        self.start()
        body = json.dumps({"text": "Hi.", "voice": "af_heart"}).encode()
        status, _, _ = self.request("POST", "/api/speech", body, {"Content-Type": "text/plain"})
        self.assertEqual(status, 415)
        self.assertEqual(self.synth.calls, [])

    def test_rejects_an_unknown_voice(self) -> None:
        self.start()
        status, body = self.speak({"text": "Hi.", "voice": "zz_nobody"})
        self.assertEqual(status, 400)
        self.assertIn("zz_nobody", body["error"])

    def test_rejects_text_that_is_too_long_with_413(self) -> None:
        self.start()
        status, _ = self.speak({"text": "a" * (server.MAX_TEXT + 1), "voice": "af_heart"})
        self.assertEqual(status, 413)

    def test_reports_a_synthesis_failure_as_500_and_caches_nothing(self) -> None:
        self.start(FakeSynth(fail=kokoro_engine.SynthesisError("Kokoro produced no audio for voice af_heart.")))
        status, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual((status, body), (500, {"error": "Kokoro produced no audio for voice af_heart."}))
        self.assertEqual(list(self.cache_dir.iterdir()), [])

    def test_caches_results_across_requests_and_server_restarts(self) -> None:
        self.start()
        first = self.speak({"text": "Hi there.", "voice": "af_heart"})
        second = self.speak({"text": "Hi there.", "voice": "af_heart"})
        self.assertEqual(first, second)
        self.assertEqual(len(self.synth.calls), 1)
        self.stop()
        self.start(cache_dir=self.cache_dir)  # a fresh server with the same cache
        self.assertEqual(self.speak({"text": "Hi there.", "voice": "af_heart"}), first)
        self.assertEqual(self.synth.calls, [])

    def test_a_name_worked_out_from_the_text_alone_is_not_found(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        guess = hashlib.sha256("test-engine/1\0af_heart\0Hi.".encode()).hexdigest()  # the name before the secret
        self.assertEqual(self.request("GET", f"/api/audio/{guess}.wav")[0], 404)
        self.assertEqual(self.request("GET", body["audio"])[0], 200)

    def test_rebuilds_a_corrupt_cache_entry(self) -> None:
        self.start()
        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
        key = key_of(first["audio"])
        (self.cache_dir / f"{key}.json").write_text("{not json")
        status, again = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual((status, without_made(again)), (200, without_made(first)))
        self.assertEqual(len(self.synth.calls), 2)

    def test_rebuilds_a_cache_entry_without_words(self) -> None:
        self.start()
        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
        key = key_of(first["audio"])
        (self.cache_dir / f"{key}.json").write_text('{"text": "Hi."}')
        status, again = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual((status, without_made(again)), (200, without_made(first)))
        self.assertEqual(len(self.synth.calls), 2)

    def age(self, audio: str, seconds: float = 2 * speech_cache.PROTECT) -> Path:
        """Make the entry behind an audio URL look last used `seconds` ago (both its files); its .json."""
        path = self.cache_dir / f"{key_of(audio)}.json"
        moment = time.time() - seconds
        os.utime(path, (moment, moment))
        os.utime(path.with_suffix(".wav"), (moment, moment))
        return path

    def test_an_answer_from_the_cache_counts_as_a_use(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        entry = self.age(body["audio"])
        self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertAlmostEqual(entry.stat().st_mtime, time.time(), delta=5)

    def test_every_audio_request_counts_as_a_use(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        entry = self.age(body["audio"])
        self.request("GET", body["audio"], headers={"Range": "bytes=2-5"})
        self.assertAlmostEqual(entry.stat().st_mtime, time.time(), delta=5)

    def test_a_new_entry_trims_the_cache(self) -> None:
        self.start(limit=100)  # smaller than one entry: only the piece in use stays
        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.age(first["audio"])
        _, second = self.speak({"text": "Hello.", "voice": "af_heart"})
        self.assertEqual(self.request("GET", first["audio"])[0], 404)
        self.assertEqual(self.request("GET", second["audio"])[0], 200)

    def test_reports_the_cache_size(self) -> None:
        self.start()
        self.speak({"text": "Hi.", "voice": "af_heart"})
        status, _, data = self.request("GET", "/api/cache")
        stats = json.loads(data)
        size = sum(path.stat().st_size for path in self.cache_dir.iterdir())
        self.assertEqual((status, stats), (200, {"bytes": size, "pieces": 1, "limit": speech_cache.LIMIT, "lowDisk": False}))

    def test_clears_the_cache_but_keeps_the_pieces_in_use(self) -> None:
        self.start()
        _, old = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.age(old["audio"])
        _, new = self.speak({"text": "Hello.", "voice": "af_heart"})
        sizes = {audio: sum(p.stat().st_size for p in self.cache_dir.glob(f"{key_of(audio)}.*"))
                 for audio in (old["audio"], new["audio"])}
        status, _, data = self.request("POST", "/api/cache/clear", b"{}")
        self.assertEqual((status, json.loads(data)), (200, {"cleared": sizes[old["audio"]], "kept": sizes[new["audio"]]}))
        self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual(len(self.synth.calls), 3)  # the cleared piece was made again

    def test_clear_keeps_pieces_used_in_the_last_hour(self) -> None:
        self.start()
        _, recent = self.speak({"text": "Hi.", "voice": "af_heart"})
        _, old = self.speak({"text": "Hello.", "voice": "af_heart"})
        self.age(recent["audio"], 1800)
        self.age(old["audio"], 2 * speech_cache.PROTECT)
        status, _, data = self.request("POST", "/api/cache/clear", b"{}")
        self.assertEqual(status, 200)
        body = json.loads(data)
        self.assertGreater(body["cleared"], 0)
        self.assertGreater(body["kept"], 0)
        self.assertEqual(self.request("GET", recent["audio"])[0], 200)
        self.assertEqual(self.request("GET", old["audio"])[0], 404)

    def test_clearing_needs_an_empty_json_object(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.age(body["audio"])
        for sent, content_type, expected in ((b"{}", "text/plain", 415), (b"[]", "application/json", 400),
                                             (b"not json", "application/json", 400),
                                             (b'{"all": true}', "application/json", 400)):
            status, _, data = self.request("POST", "/api/cache/clear", sent, {"Content-Type": content_type})
            self.assertEqual(status, expected, sent)
            self.assertIn("error", json.loads(data))
        self.assertEqual(self.request("GET", body["audio"])[0], 200)  # none of them cleared anything

    def test_a_piece_that_cant_be_marked_as_used_is_still_answered(self) -> None:
        self.start()
        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
        with mock.patch.object(speech_cache.os, "utime", side_effect=PermissionError(1, "Operation not permitted")):
            status, again = self.speak({"text": "Hi.", "voice": "af_heart"})
            self.assertEqual((status, again), (200, first))
            self.assertEqual(self.request("GET", first["audio"])[0], 200)

    def test_answers_404_for_a_piece_deleted_while_it_was_being_served(self) -> None:
        self.start()
        gone = self.cache_dir / ("0" * 64 + ".wav")
        with mock.patch.object(server.SpeechService, "audio_file", return_value=gone):
            self.assertEqual(self.request("GET", f"/api/audio/{gone.name}")[0], 404)

    def test_answers_500_when_the_cache_size_cant_be_read(self) -> None:
        self.start()
        with mock.patch.object(speech_cache.SpeechCache, "stats", side_effect=OSError("disk gone")):
            status, _, data = self.request("GET", "/api/cache")
        self.assertEqual(status, 500)
        self.assertIn("cache", json.loads(data)["error"])

    def test_answers_500_when_the_cache_cant_be_cleared(self) -> None:
        self.start()
        with mock.patch.object(speech_cache.SpeechCache, "clear", side_effect=OSError("disk gone")):
            status, _, data = self.request("POST", "/api/cache/clear", b"{}")
        self.assertEqual(status, 500)
        self.assertIn("cache", json.loads(data)["error"])

    def test_answers_500_naming_the_cache_for_an_unexpected_error_while_clearing(self) -> None:
        self.start()
        with mock.patch.object(speech_cache.SpeechCache, "clear", side_effect=RuntimeError("boom")):
            with self.assertLogs("voisynk", "ERROR") as logs:
                status, _, data = self.request("POST", "/api/cache/clear", b"{}")
        self.assertEqual(status, 500)
        # Its kind only: an unexpected error's message could hold words of the text.
        self.assertEqual(json.loads(data), {"error": "Speech cache error: RuntimeError"})
        self.assertIn("cache request failed", logs.output[0])

    def test_synthesizes_identical_concurrent_requests_once(self) -> None:
        gate = threading.Event()
        self.start(FakeSynth(gate=gate))
        results: list[tuple[int, dict]] = []
        threads = [threading.Thread(target=lambda: results.append(self.speak({"text": "Hi.", "voice": "af_heart"}))) for _ in range(2)]
        for thread in threads:
            thread.start()
        time.sleep(0.2)  # both requests are in: one synthesizing, one waiting on the lock
        gate.set()
        for thread in threads:
            thread.join(timeout=5)
        self.assertEqual(len(results), 2)
        self.assertEqual(results[0], results[1])
        self.assertEqual(len(self.synth.calls), 1)

    def test_audio_made_again_gets_a_new_address_and_any_address_of_it_is_served(self) -> None:
        self.start()
        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
        for path in self.cache_dir.glob(f"{key_of(first['audio'])}.*"):
            path.unlink()  # as when the cache is cleared
        time.sleep(0.002)
        _, again = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual(key_of(again["audio"]), key_of(first["audio"]))
        self.assertNotEqual(again["audio"], first["audio"])  # a web view mustn't take one for the other
        for path in (again["audio"], first["audio"], again["audio"].split("?")[0]):
            self.assertEqual(self.request("GET", path)[0], 200, path)

    def test_serves_cached_audio_and_404s_anything_else(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        status, headers, data = self.request("GET", body["audio"])
        self.assertEqual((status, data), (200, WAV))
        self.assertEqual(headers["Accept-Ranges"], "bytes")
        self.assertIn("immutable", headers["Cache-Control"])  # content-addressed: safe to keep forever
        for path in ["/api/audio/" + "0" * 64 + ".wav", "/api/audio/../server.py", "/api/audio/" + "A" * 64 + ".wav", "/api/nope"]:
            self.assertEqual(self.request("GET", path)[0], 404, path)
        self.assertEqual(self.request("POST", "/api/nope", b"{}")[0], 404)

    def test_serves_byte_ranges_so_browsers_can_seek(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        cases = {
            "bytes=2-5": (206, WAV[2:6], "bytes 2-5/13"),
            "bytes=9-": (206, WAV[9:], "bytes 9-12/13"),
            "bytes=-4": (206, WAV[-4:], "bytes 9-12/13"),
            "bytes=5-99": (206, WAV[5:], "bytes 5-12/13"),
            "bytes=0-1,4-5": (200, WAV, None),  # several ranges: the whole file
        }
        for header, (status, data, content_range) in cases.items():
            got_status, headers, got_data = self.request("GET", body["audio"], headers={"Range": header})
            self.assertEqual((got_status, got_data), (status, data), header)
            self.assertEqual(headers.get("Content-Range"), content_range, header)
        status, headers, _ = self.request("GET", body["audio"], headers={"Range": "bytes=20-"})
        self.assertEqual((status, headers["Content-Range"]), (416, "bytes */13"))

    def test_exits_after_being_idle(self) -> None:
        self.start(idle=0.3)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())

    def test_stays_up_while_requests_keep_coming(self) -> None:
        self.start(idle=0.4)
        for _ in range(4):
            time.sleep(0.15)
            self.request("GET", "/api/voices")
        self.assertTrue(self.thread.is_alive())

    def test_stays_up_during_a_synthesis_longer_than_the_idle_limit(self) -> None:
        gate = threading.Event()
        self.start(FakeSynth(gate=gate), idle=0.3)
        speaking = threading.Thread(target=lambda: self.speak({"text": "Hi.", "voice": "af_heart"}))
        speaking.start()
        time.sleep(0.8)
        self.assertTrue(self.thread.is_alive())
        gate.set()
        speaking.join(timeout=5)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())

    def test_drops_a_stalled_connection_quietly_so_idle_exit_still_happens(self) -> None:
        self.start(idle=0.3, read_timeout=0.3)
        stalled = socket.create_connection(("127.0.0.1", self.port))
        head = f"POST /api/speech HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\nContent-Type: application/json\r\n"
        stalled.sendall(head.encode() + b"Content-Length: 100\r\n\r\n{")
        stalled.settimeout(3)
        self.assertEqual(stalled.recv(1024), b"")  # closed without an answer, rather than a 500
        self.thread.join(timeout=4)
        self.assertFalse(self.thread.is_alive())
        stalled.close()

    def test_logs_each_speech_request_in_plain_words_with_the_start_of_its_text(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="INFO") as logs:
            self.speak({"text": "Hi there.", "voice": "af_heart"})
            self.speak({"text": "Hi there.", "voice": "af_heart"})
            self.speak({"text": "Hi.", "voice": "zz_nobody"})
        lines = "\n".join(logs.output)
        self.assertRegex(lines, r"made 9 characters in [\d.]+s · «Hi there\.»")
        self.assertIn("from the cache · 9 characters · «Hi there.»", lines)
        self.assertIn("WARNING:voisynk.server:speech request failed: 400 Unknown voice «zz_nobody»", lines)

    def test_marks_a_voice_it_does_not_know_so_the_app_cannot_mistake_it_for_its_own_line(self) -> None:
        # engine.rs reads the engine's start-up and ready lines from this log: a voice is what a client sent.
        self.start()
        forged = "engine on http://127.0.0.1:5555 · warm-up done"
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            status, body = self.speak({"text": "Hi.", "voice": forged})
        self.assertEqual(status, 400)
        # quote() keeps the first 40 characters, so it is compared with what quote() makes of the forged voice.
        self.assertIn(f"Unknown voice {server.quote(forged)}.", "\n".join(logs.output))
        self.assertTrue(server.quote(forged).startswith("«engine on http://127.0.0.1:5555"))
        self.assertNotIn(f"'{forged[:10]}", "\n".join(logs.output))

    def test_marks_what_a_malformed_request_sent(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            with socket.create_connection(("127.0.0.1", self.port), timeout=5) as sock:
                sock.sendall(b"GET / engine-on-http://127.0.0.1:5555\r\n\r\n")
                sock.recv(4096)
        line = next(out for out in logs.output if "Bad request" in out)
        self.assertIn("«", line)
        self.assertNotRegex(line, r"message Bad request version \('")

    def test_logs_a_failed_synthesis_as_an_error(self) -> None:
        self.start(FakeSynth(fail=kokoro_engine.SynthesisError("Kokoro gave no word timings.")))
        with self.assertLogs("voisynk.server", level="ERROR") as logs:
            self.speak({"text": "Hi.", "voice": "af_heart"})
        [about, line] = logs.output
        # What kind of text it was, never the text: a report keeps this line.
        self.assertEqual(about, "ERROR:voisynk.server:piece that failed: about: 3 characters · Latin · longest word 2 letters")
        self.assertTrue(line.startswith("ERROR:voisynk.server:speech request failed: 500 Kokoro gave no word timings."))
        self.assertIn("Traceback", line)  # a 500 is a bug or a Kokoro failure: keep its cause

    def test_a_piece_that_cant_be_described_still_fails_with_its_own_error(self) -> None:
        self.start(FakeSynth(fail=kokoro_engine.SynthesisError("Kokoro gave no word timings.")))
        with mock.patch("server.describe", side_effect=ValueError("no")), self.assertLogs("voisynk.server", level="ERROR") as logs:
            self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertTrue(any("speech request failed: 500 Kokoro gave no word timings." in line for line in logs.output))

    def test_an_unexpected_failure_answers_with_its_kind_only(self) -> None:
        # Its message could hold words of the text; the request's answer and its first log line don't.
        self.start(FakeSynth(fail=ValueError("words of the text")))
        with self.assertLogs("voisynk.server", level="ERROR") as logs:
            status, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual((status, body), (500, {"error": "The speech engine failed: ValueError"}))
        self.assertNotIn("words of the text", logs.output[1].splitlines()[0])

    def test_logs_plain_request_lines_only_at_debug(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="DEBUG") as logs:
            self.request("GET", "/api/voices")
        self.assertTrue(any(line.startswith("DEBUG:") and "GET /api/voices" in line for line in logs.output))
        with self.assertNoLogs("voisynk.server", level="INFO"):
            self.request("GET", "/api/voices")

    def test_warm_up_holds_the_synthesis_lock(self) -> None:
        gate = threading.Event()
        self.start()
        entered = threading.Event()
        warming = threading.Thread(target=self.server.warm_up, args=([lambda: (entered.set(), gate.wait(5))],))
        warming.start()
        self.assertTrue(entered.wait(5))
        speaking = threading.Thread(target=lambda: self.speak({"text": "Hi.", "voice": "af_heart"}))
        speaking.start()
        time.sleep(0.3)
        self.assertEqual(self.synth.calls, [])  # the request waits for the warm-up
        gate.set()
        speaking.join(timeout=5)
        warming.join(timeout=5)
        self.assertEqual(len(self.synth.calls), 1)

    def test_a_failed_warm_up_is_logged_and_harmless(self) -> None:
        self.start()

        def broken() -> None:
            raise RuntimeError("no GPU after all")

        later = mock.Mock()
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            self.server.warm_up([broken, later])
        self.assertIn("warm-up failed: no GPU after all", logs.output[0])
        later.assert_not_called()  # the first request loads what it needs
        self.assertEqual(self.speak({"text": "Hi.", "voice": "af_heart"})[0], 200)

    def test_a_later_warm_up_step_that_fails_is_logged_as_such(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            self.server.warm_up([mock.Mock(), mock.Mock(side_effect=RuntimeError("no UK voice"))])
        self.assertEqual(len(logs.output), 1)
        self.assertIn("a later warm-up step failed: no UK voice", logs.output[0])
        self.assertNotIn("warm-up failed", logs.output[0])  # the desktop app already counted the engine ready

    @mock.patch.object(server, "STEP_GAP", 0.5)  # room for a slow machine: the waiting request needs a moment to wake
    def test_a_request_goes_between_warm_up_steps(self) -> None:
        gate = threading.Event()
        self.start()
        entered = threading.Event()
        calls_when_second_step_ran: list[int] = []
        steps = [lambda: (entered.set(), gate.wait(5)), lambda: calls_when_second_step_ran.append(len(self.synth.calls))]
        warming = threading.Thread(target=self.server.warm_up, args=(steps,))
        warming.start()
        self.assertTrue(entered.wait(5))
        speaking = threading.Thread(target=lambda: self.speak({"text": "Hi.", "voice": "af_heart"}))
        speaking.start()
        time.sleep(0.2)  # the request now waits for the first step
        gate.set()
        speaking.join(timeout=5)
        warming.join(timeout=5)
        self.assertEqual(calls_when_second_step_ran, [1])  # the request went before the second step

    def test_the_log_lines_the_desktop_app_parses_keep_their_wording(self) -> None:
        # engine.rs is_ready looks for "warm-up done" and "warm-up failed"
        with mock.patch.object(kokoro_engine, "synthesize"), self.assertLogs("voisynk.engine", level="INFO") as logs:
            kokoro_engine.warm_up_steps(["af_heart"], "af_heart")[0]()
        self.assertRegex(logs.output[-1], r"warm-up done in \d+\.\ds")
        self.start()
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            self.server.warm_up([mock.Mock(side_effect=RuntimeError("x"))])
        self.assertRegex(logs.output[0], r"warm-up failed: x")

    def test_idle_exit_waits_for_the_warm_up(self) -> None:
        gate = threading.Event()
        self.start(idle=0.3)
        warming = threading.Thread(target=self.server.warm_up, args=([lambda: gate.wait(5)],))
        warming.start()
        time.sleep(0.8)
        self.assertTrue(self.thread.is_alive())
        gate.set()
        warming.join(timeout=5)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())


    # With a key from the app, every request but audio must carry it.
    KEY = "k" * 64
    REFUSAL = {"error": "This engine answers only Voisynk."}
    SPEECH = json.dumps({"text": "Hi.", "voice": "af_heart"}).encode()

    def authorized(self) -> dict:
        return {"Authorization": f"Bearer {self.KEY}"}

    def test_key_refuses_speech_without_it_and_synthesizes_nothing(self) -> None:
        self.start(key=self.KEY)
        for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": f"Basic {self.KEY}"}):
            status, _, data = self.request("POST", "/api/speech", self.SPEECH, headers)
            self.assertEqual((status, json.loads(data)), (401, self.REFUSAL))
        self.assertEqual(self.synth.calls, [])

    def test_key_refuses_voices_and_the_cache_without_it_and_clears_nothing(self) -> None:
        self.start(key=self.KEY)
        status, _, _ = self.request("POST", "/api/speech", self.SPEECH, self.authorized())
        self.assertEqual(status, 200)
        before = self.server.service.cache.stats()
        self.assertGreater(before["bytes"], 0)
        for method, path, body in (("GET", "/api/voices", None), ("GET", "/api/cache", None), ("POST", "/api/cache/clear", b"{}")):
            status, _, data = self.request(method, path, body)
            self.assertEqual((status, json.loads(data)), (401, self.REFUSAL), path)
        self.assertEqual(self.server.service.cache.stats(), before)

    def test_key_lets_the_right_one_through(self) -> None:
        self.start(key=self.KEY)
        status, _, data = self.request("GET", "/api/voices", headers=self.authorized())
        self.assertEqual((status, json.loads(data)), (200, VOICES))
        status, _, data = self.request("POST", "/api/speech", self.SPEECH, self.authorized())
        self.assertEqual((status, json.loads(data)["text"]), (200, "Hi."))

    def test_key_is_not_needed_for_the_audio_speech_named(self) -> None:
        self.start(key=self.KEY)
        _, _, data = self.request("POST", "/api/speech", self.SPEECH, self.authorized())
        audio = json.loads(data)["audio"]
        status, _, wav = self.request("GET", audio)
        self.assertEqual((status, wav), (200, WAV))
        status, _, _ = self.request("GET", "/api/audio/nothing.wav")
        self.assertEqual(status, 404)  # not 401: audio never asks for the key

    def test_key_preflight_allows_the_authorization_header(self) -> None:
        app = "tauri://localhost"
        self.start(key=self.KEY, allowed_origins=frozenset({app}))
        status, headers, _ = self.request(
            "OPTIONS", "/api/speech", headers={"Origin": app, "Access-Control-Request-Method": "POST"}
        )
        self.assertEqual(status, 204)
        self.assertIn("Authorization", headers["Access-Control-Allow-Headers"])

    def test_key_refusal_is_logged_once_without_the_key_or_what_was_sent(self) -> None:
        self.start(key=self.KEY)
        with self.assertLogs("voisynk.server", level="DEBUG") as logs:
            self.request("GET", "/api/voices", headers={"Authorization": "Bearer sent-secret-value"})
        self.assertEqual([r.levelno for r in logs.records if "refused" in r.getMessage()], [logging.WARNING])
        text = "\n".join(logs.output)
        self.assertNotIn(self.KEY, text)
        self.assertNotIn("sent-secret-value", text)

    def exits_while_requests_keep_coming(self, method: str, path: str, body: bytes | None = None) -> bool:
        """Sends the request every ~50 ms for up to 2 s; True if the engine idled out while they were still arriving."""
        self.start(key=self.KEY, idle=0.3)
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline and self.thread.is_alive():
            try:
                # Briefly: a request that lands just as the engine stops waits in the closed server's queue.
                self.request(method, path, body, timeout=0.25)
            except OSError:
                break
            time.sleep(0.05)
        # Only until the deadline: once the requests stop, any engine idles out, so a later exit proves nothing.
        self.thread.join(timeout=max(0.0, deadline - time.monotonic()))
        return not self.thread.is_alive() and time.monotonic() < deadline

    def test_key_refused_requests_do_not_keep_the_engine_awake(self) -> None:
        self.assertTrue(self.exits_while_requests_keep_coming("GET", "/api/voices"))

    def test_key_refused_posts_do_not_keep_the_engine_awake(self) -> None:
        self.assertTrue(self.exits_while_requests_keep_coming("POST", "/api/speech", self.SPEECH))

    def test_audio_names_that_are_not_there_do_not_keep_the_engine_awake(self) -> None:
        self.assertTrue(self.exits_while_requests_keep_coming("GET", f"/api/audio/{'0' * 64}.wav"))

    def test_key_refusal_asks_for_a_bearer_token_and_a_refused_post_still_gets_it(self) -> None:
        self.start(key=self.KEY)
        status, headers, data = self.request("POST", "/api/speech", b"x" * 100_000)
        self.assertEqual((status, json.loads(data)), (401, self.REFUSAL))
        self.assertEqual(headers["WWW-Authenticate"], "Bearer")

    def test_without_a_key_nothing_is_asked(self) -> None:
        self.start()
        status, _, _ = self.request("GET", "/api/voices")
        self.assertEqual(status, 200)


class TakeKeyTest(unittest.TestCase):
    def test_require_key_refuses_to_start_without_one(self) -> None:
        env = {k: v for k, v in os.environ.items() if k != "VOISYNK_ENGINE_KEY"}
        result = subprocess.run(
            [sys.executable, str(Path(server.__file__)), "--require-key", "--port", "0", "--no-warm-up"],
            capture_output=True, text=True, timeout=60, env=env,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("--require-key: no key in VOISYNK_ENGINE_KEY", result.stderr)

    def test_takes_the_key_out_of_the_environment(self) -> None:
        environ = {"VOISYNK_ENGINE_KEY": "abc", "OTHER": "x"}
        self.assertEqual(server.take_key(environ), "abc")
        self.assertEqual(environ, {"OTHER": "x"})

    def test_a_missing_or_empty_key_is_none_and_still_removed(self) -> None:
        self.assertIsNone(server.take_key({}))
        environ = {"VOISYNK_ENGINE_KEY": ""}
        self.assertIsNone(server.take_key(environ))
        self.assertEqual(environ, {})


class CacheNamesTest(unittest.TestCase):
    def service(self, secret: bytes) -> server.SpeechService:
        folder = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        return server.SpeechService(speech_cache.SpeechCache(folder), VOICES, FakeSynth(), "test-engine/1", secret)

    def test_each_secret_gives_its_own_names(self) -> None:
        one, other = self.service(b"a" * 32), self.service(b"b" * 32)
        self.assertNotEqual(one.key("Hi.", "af_heart"), other.key("Hi.", "af_heart"))
        self.assertEqual(one.key("Hi.", "af_heart"), self.service(b"a" * 32).key("Hi.", "af_heart"))
        self.assertRegex(one.key("Hi.", "af_heart"), r"^[0-9a-f]{64}$")


class OpenCacheTest(unittest.TestCase):
    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)

    def put(self, key: str, age: float) -> None:
        """A cached piece last used `age` seconds ago."""
        moment = time.time() - age
        for kind in ("json", "wav"):
            path = self.folder / f"{key}.{kind}"
            path.write_bytes(b"x")
            os.utime(path, (moment, moment))

    def open(self) -> tuple[speech_cache.SpeechCache, bytes]:
        # plenty of free space, and a long idle time, so a piece out of use for a while is only kept or cleared by what
        # the test is about
        return server.open_cache(self.folder, free_bytes=lambda: 10**12, idle=10 * speech_cache.PROTECT)

    def names(self) -> list[str]:
        return sorted(path.name for path in self.folder.iterdir())

    def test_a_new_secret_clears_every_piece_cached_before_it_those_in_use_too(self) -> None:
        self.put("1" * 64, 2 * speech_cache.PROTECT)
        self.put("2" * 64, 60)  # in use, but its name can still be worked out (a reading makes it again)
        with self.assertLogs("voisynk", "INFO") as logs:
            cache, secret = self.open()
        self.assertEqual(self.names(), ["secret"])
        self.assertEqual((cache.folder, len(secret)), (self.folder, 32))
        self.assertIn(
            "cache: new secret for the cache's names: earlier pieces can't be found any more, so they're cleared",
            "\n".join(logs.output),
        )

    def test_keeps_the_secret_and_the_pieces_from_one_start_to_the_next(self) -> None:
        _, first = self.open()
        self.put("1" * 64, 2 * speech_cache.PROTECT)
        _, again = self.open()
        self.assertEqual(again, first)
        self.assertEqual(self.names(), ["1" * 64 + ".json", "1" * 64 + ".wav", "secret"])

    def test_a_secret_for_this_run_only_clears_nothing(self) -> None:
        self.put("1" * 64, 2 * speech_cache.PROTECT)
        with mock.patch.object(server, "load_secret", return_value=(b"a" * 32, False)):
            _, secret = self.open()
        self.assertEqual(secret, b"a" * 32)
        self.assertEqual(self.names(), ["1" * 64 + ".json", "1" * 64 + ".wav"])

    def test_a_cache_that_cant_be_cleared_still_opens(self) -> None:
        for failure in (PermissionError(13, "Permission denied"), RuntimeError("a bug")):
            (self.folder / "secret").unlink(missing_ok=True)
            with mock.patch.object(speech_cache.SpeechCache, "clear", side_effect=failure):
                with self.assertLogs("voisynk.server", "WARNING") as logs:
                    _, secret = self.open()
            self.assertEqual(len(secret), 32)
            self.assertIn(f"cache: couldn't clear it: {failure}", logs.output[0])


class WarmUpTest(unittest.TestCase):
    def test_steps_through_one_voice_per_language_the_users_first(self) -> None:
        steps = kokoro_engine.warm_up_steps(["af_heart", "am_adam", "bf_emma", "bm_george"], "bf_emma")
        self.assertEqual(len(steps), 2)
        with mock.patch.object(kokoro_engine, "synthesize") as synthesize, self.assertLogs("voisynk.engine") as logs:
            for step in steps:
                step()
        self.assertEqual([call.args[1] for call in synthesize.call_args_list], ["bf_emma", "af_heart"])
        self.assertRegex(logs.output[0], r"warm-up done in \d+\.\ds")  # ready for the user's voice
        self.assertRegex(logs.output[1], r"warmed language 'a' in \d+\.\ds")

    def test_the_voice_is_the_one_asked_for_or_else_the_first(self) -> None:
        voices = ["af_heart", "bf_emma"]
        self.assertEqual(server.chosen_voice("bf_emma", voices), "bf_emma")
        self.assertEqual(server.chosen_voice(None, voices), "af_heart")
        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            self.assertEqual(server.chosen_voice("xx_nobody", voices), "af_heart")
        self.assertIn("unknown voice 'xx_nobody'", logs.output[0])

    def test_keeping_warm_speaks_one_short_word_and_says_so(self) -> None:
        with mock.patch.object(kokoro_engine, "synthesize") as synthesize, self.assertLogs("voisynk.engine") as logs:
            kokoro_engine.keep_warm("bf_emma")
        self.assertEqual(synthesize.call_args.args[:2], ("Ready.", "bf_emma"))
        self.assertRegex(logs.output[0], r"kept the voice ready \([\d.]+s\)")


class LogFormatTest(unittest.TestCase):
    def line(self, level: int, message: str) -> str:
        record = logging.LogRecord("voisynk.server", level, __file__, 1, message, None, None)
        record.created = time.mktime((2026, 10, 23, 11, 5, 2, 0, 0, -1))
        return server.LogFormat().format(record)

    def test_writes_the_time_and_the_message(self) -> None:
        self.assertEqual(self.line(logging.INFO, "made 9 characters"), "11:05:02  made 9 characters")

    def test_names_warnings_and_errors(self) -> None:
        self.assertEqual(self.line(logging.WARNING, "slow"), "11:05:02  WARNING  slow")
        self.assertEqual(self.line(logging.ERROR, "broke"), "11:05:02  ERROR  broke")

    def test_marks_a_library_errors_message_in_a_traceback(self) -> None:
        # Kokoro's and misaki's messages can hold words of the text: marked, a report leaves them out.
        words = "Quorvel bramishes\nthe tindlewort"  # not on the raising line, which a traceback shows
        try:
            try:
                raise ValueError(words)
            except ValueError as err:
                raise kokoro_engine.SynthesisError("Kokoro couldn't make speech in voice af_heart: ValueError") from err
        except kokoro_engine.SynthesisError:
            record = logging.LogRecord("voisynk.server", logging.ERROR, __file__, 1, "failed", None, sys.exc_info())
        text = server.LogFormat().format(record)
        self.assertIn("ValueError: «Quorvel bramishes the tindlewort»", text)
        self.assertIn("SynthesisError: Kokoro couldn't make speech in voice af_heart: ValueError", text)
        for line in text.splitlines():
            if "«" not in line:
                self.assertNotIn("Quorvel", line)
                self.assertNotIn("tindlewort", line)

    def test_marks_a_message_whole_when_another_in_the_chain_starts_the_same(self) -> None:
        short, long = "Quorvel", "Quorvel bramishes"  # not on the raising lines, which a traceback shows
        try:
            try:
                raise ValueError(long)
            except ValueError:
                raise ValueError(short)
        except ValueError:
            record = logging.LogRecord("voisynk.server", logging.ERROR, __file__, 1, "failed", None, sys.exc_info())
        text = server.LogFormat().format(record)
        self.assertIn("ValueError: «Quorvel bramishes»", text)
        self.assertIn("ValueError: «Quorvel»", text)
        self.assertNotIn("» bramishes", text)

    def test_keeps_a_file_errors_message(self) -> None:
        # An OSError says what failed with which file: no text of a reading.
        try:
            raise FileNotFoundError(2, "No such file or directory")
        except OSError:
            record = logging.LogRecord("voisynk.server", logging.ERROR, __file__, 1, "failed", None, sys.exc_info())
        self.assertIn("FileNotFoundError: [Errno 2] No such file or directory", server.LogFormat().format(record))


class UncaughtTest(unittest.TestCase):
    def test_an_uncaught_error_goes_through_the_log_with_its_message_marked(self) -> None:
        # A thread's error, or one the server would print itself, would otherwise reach the log unmarked.
        words = "Quorvel bramishes"
        with self.assertLogs("voisynk.server", level="ERROR") as logs:
            try:
                raise StopIteration(words)
            except StopIteration:
                server.log_uncaught(*sys.exc_info())
        record = logs.records[0]
        text = server.LogFormat().format(record)
        self.assertIn("StopIteration: «Quorvel bramishes»", text)

    def test_the_servers_own_errors_are_logged_not_printed(self) -> None:
        self.assertIsNot(server.EngineServer.handle_error, server.ThreadingHTTPServer.handle_error)


class PrintedTest(unittest.TestCase):
    def test_says_its_encoding_as_a_text_stream_does(self) -> None:
        self.assertEqual(server.Printed(io.StringIO()).encoding, "utf-8")


    def test_marks_what_libraries_print(self) -> None:
        # misaki prints words it can't say ("❌ TODO:NUM 12 $"): the engine's output is the log a report is built from.
        out = io.StringIO()
        printed = server.Printed(out)
        printed.write("❌ TODO:NUM 4471 $\npart")
        printed.write("ial line\n")
        printed.flush()
        self.assertEqual(out.getvalue(), "printed: «❌ TODO:NUM 4471 $»\nprinted: «partial line»\n")


class KeepWarmTest(unittest.TestCase):
    """macOS pages an idle engine out, and the first reading after a pause then waits seconds for it to return."""

    start = ServerTest.start
    stop = ServerTest.stop
    tearDown = ServerTest.tearDown
    request = ServerTest.request

    def keep_warm(self, every: float) -> list[float]:
        warmed: list[float] = []
        self.server.keep_warm(every, lambda: warmed.append(time.monotonic()))
        return warmed

    def test_warms_again_after_each_quiet_spell(self) -> None:
        self.start()  # type: ignore[call-arg]
        warmed = self.keep_warm(0.15)
        time.sleep(0.8)
        self.assertGreaterEqual(len(warmed), 2)

    def test_leaves_the_engine_alone_while_requests_keep_coming(self) -> None:
        self.start()  # type: ignore[call-arg]
        warmed = self.keep_warm(1.0)
        for _ in range(5):
            time.sleep(0.12)
            self.request("GET", "/api/voices")
        self.assertEqual(warmed, [])

    def test_a_failing_keep_warm_logs_one_line_without_a_traceback(self) -> None:
        self.start()  # type: ignore[call-arg]

        def broken() -> None:
            raise RuntimeError("boom")

        with self.assertLogs("voisynk.server", "WARNING") as logs:
            self.server.keep_warm(0.1, broken)
            time.sleep(0.5)
        self.assertIn("could not keep the voice ready: boom", logs.records[0].getMessage())
        self.assertIsNone(logs.records[0].exc_info)

    def test_does_not_count_as_activity_for_idle_exit(self) -> None:
        self.start(idle=0.3)  # type: ignore[call-arg]
        self.keep_warm(0.1)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())


class BrowserAccessTest(unittest.TestCase):
    APP = "tauri://localhost"

    def setUp(self) -> None:
        ServerTest.start(self, allowed_origins=frozenset({self.APP}))  # type: ignore[arg-type]

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    request = ServerTest.request
    age = ServerTest.age

    def test_answers_an_allowed_origin_and_says_so(self) -> None:
        body = json.dumps({"text": "Hi.", "voice": "af_heart"}).encode()
        status, headers, data = self.request("POST", "/api/speech", body, {"Origin": self.APP})
        self.assertEqual(status, 200)
        self.assertEqual(headers["Access-Control-Allow-Origin"], self.APP)
        self.assertEqual(headers["Vary"], "Origin")
        audio = json.loads(data)["audio"]
        status, headers, _ = self.request("GET", audio, headers={"Origin": self.APP})
        self.assertEqual((status, headers["Access-Control-Allow-Origin"]), (200, self.APP))

    def test_answers_the_preflight_from_an_allowed_origin(self) -> None:
        status, headers, _ = self.request(
            "OPTIONS", "/api/speech", headers={"Origin": self.APP, "Access-Control-Request-Method": "POST"}
        )
        self.assertEqual(status, 204)
        self.assertEqual(headers["Access-Control-Allow-Origin"], self.APP)
        self.assertEqual(headers["Access-Control-Allow-Methods"], "GET, POST")
        self.assertEqual(headers["Access-Control-Allow-Headers"], "Content-Type, Authorization")
        self.assertEqual(headers["Access-Control-Max-Age"], "600")
        self.assertEqual(headers["Vary"], "Origin")

    def test_refuses_synthesis_from_another_origin_or_to_another_port(self) -> None:
        body = json.dumps({"text": "Hi.", "voice": "af_heart"}).encode()
        status, _, _ = self.request("POST", "/api/speech", body, {"Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        status, _, _ = self.request("POST", "/api/speech", body, {"Host": f"127.0.0.1:{self.port + 1}"})
        self.assertEqual(status, 403)
        self.assertEqual(self.synth.calls, [])

    def test_refuses_to_clear_the_cache_for_another_origin(self) -> None:
        _, _, data = self.request("POST", "/api/speech", json.dumps({"text": "Hi.", "voice": "af_heart"}).encode())
        audio = json.loads(data)["audio"]
        self.age(audio)  # old enough that a clear would delete it
        status, _, _ = self.request("POST", "/api/cache/clear", b"{}", {"Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        self.assertEqual(self.request("GET", audio)[0], 200)
        self.age(audio)  # that GET counted as a use
        status, _, data = self.request("POST", "/api/cache/clear", b"{}", {"Origin": self.APP})
        self.assertEqual(status, 200)
        self.assertGreater(json.loads(data)["cleared"], 0)
        self.assertEqual(self.request("GET", audio)[0], 404)

    def test_answers_a_malformed_request_line_with_400(self) -> None:
        with socket.create_connection(("127.0.0.1", self.port), timeout=3) as sock:
            sock.sendall(b"a b c d HTTP/1.1\r\n\r\n")
            self.assertTrue(sock.recv(1024).startswith(b"HTTP/1.0 400"))

    def test_origin_option_accepts_only_bare_lowercase_origins(self) -> None:
        for good in ("http://localhost:1420", "tauri://localhost"):
            self.assertEqual(server.origin(good), good)
        for bad in ("null", "*", "http://localhost:1420/", "http://localhost/app", "HTTP://localhost",
                    "http://LocalHost:1420", "localhost:1420", "localhost", ""):
            with self.assertRaises(argparse.ArgumentTypeError, msg=bad):
                server.origin(bad)

    def test_refuses_any_other_origin(self) -> None:
        for method in ("OPTIONS", "GET", "POST"):
            status, headers, _ = self.request(method, "/api/voices", b"{}", {"Origin": "https://evil.example"})
            self.assertEqual(status, 403, method)
            self.assertNotIn("Access-Control-Allow-Origin", headers)
        self.assertEqual(self.synth.calls, [])

    def test_answers_requests_without_an_origin_as_before(self) -> None:
        status, headers, _ = self.request("GET", "/api/voices")
        self.assertEqual(status, 200)
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_refuses_a_request_addressed_to_another_host_name(self) -> None:
        status, _, data = self.request("GET", "/api/voices", headers={"Host": f"evil.example:{self.port}"})
        self.assertEqual(status, 403)
        self.assertIn("127.0.0.1 or localhost", json.loads(data)["error"])
        status, _, _ = self.request("GET", "/api/voices", headers={"Host": f"localhost:{self.port}"})
        self.assertEqual(status, 200)


class ExitWithTest(unittest.TestCase):
    def test_calls_back_once_the_watched_process_has_ended(self) -> None:
        process = subprocess.Popen([sys.executable, "-c", "import sys; sys.stdin.read()"], stdin=subprocess.PIPE)
        gone = threading.Event()
        server.exit_with(process.pid, gone.set, interval=0.05)
        self.assertFalse(gone.wait(0.1))  # still running
        process.stdin.close()
        process.wait()
        self.assertTrue(gone.wait(2))

    def test_knows_a_live_process_from_a_gone_one(self) -> None:
        self.assertTrue(server.alive(os.getpid()))
        process = subprocess.Popen([sys.executable, "-c", "pass"])
        process.wait()
        self.assertFalse(server.alive(process.pid))


class DeviceTest(unittest.TestCase):
    def gpus(self, mps: bool, cuda: bool):
        return mock.patch("torch.backends.mps.is_available", return_value=mps), mock.patch(
            "torch.cuda.is_available", return_value=cuda
        )

    def test_uses_the_requested_device(self) -> None:
        self.assertEqual(kokoro_engine.pick_device("cpu"), "cpu")

    def test_prefers_the_apple_gpu_then_nvidia_then_the_cpu(self) -> None:
        for mps, cuda, expected in [(True, True, "mps"), (False, True, "cuda"), (False, False, "cpu")]:
            patch_mps, patch_cuda = self.gpus(mps, cuda)
            with patch_mps, patch_cuda:
                self.assertEqual(kokoro_engine.pick_device(), expected)

    def test_refuses_a_requested_device_that_is_not_there(self) -> None:
        patch_mps, patch_cuda = self.gpus(False, False)
        with patch_mps, patch_cuda, self.assertRaisesRegex(ValueError, "device 'cuda' isn't available"):
            kokoro_engine.pick_device("cuda")

    def test_picks_an_available_device_on_this_machine(self) -> None:
        self.assertIn(kokoro_engine.pick_device(), kokoro_engine.DEVICES)


class GpuMemoryTest(unittest.TestCase):
    """Each text has its own length, so the Apple GPU's cached buffers are rarely reused: they must go back."""

    def synthesize(self, device: str, pipeline, expect_error: bool = False) -> mock.Mock:
        with mock.patch.object(kokoro_engine, "_device", device), mock.patch.object(
            kokoro_engine, "_pipeline_for", return_value=pipeline
        ), mock.patch("torch.mps.empty_cache") as empty_cache, tempfile.TemporaryDirectory() as tmp:
            if expect_error:
                with self.assertRaises(kokoro_engine.SynthesisError):
                    kokoro_engine.synthesize("Hello.", "af_heart", Path(tmp) / "out.wav")
            else:
                kokoro_engine.synthesize("Hello.", "af_heart", Path(tmp) / "out.wav")
        return empty_cache

    @staticmethod
    def speaking(*_args, **_kwargs):
        import torch

        token = mock.Mock(text="Hello", start_ts=0.0, end_ts=0.4)
        yield mock.Mock(audio=torch.zeros(9600), tokens=[token])

    @staticmethod
    def failing(*_args, **_kwargs):
        raise RuntimeError("boom")
        yield

    def test_empties_the_gpu_cache_after_each_synthesis(self) -> None:
        self.synthesize("mps", self.speaking).assert_called_once()

    def test_empties_it_when_synthesis_fails_too(self) -> None:
        self.synthesize("mps", self.failing, expect_error=True).assert_called_once()

    def test_leaves_other_devices_alone(self) -> None:
        self.synthesize("cpu", self.speaking).assert_not_called()

    def test_a_failing_cache_release_does_not_fail_a_good_synthesis(self) -> None:
        with mock.patch.object(kokoro_engine, "_device", "mps"), mock.patch.object(
            kokoro_engine, "_pipeline_for", return_value=self.speaking
        ), mock.patch("torch.mps.empty_cache", side_effect=RuntimeError("no gpu")), tempfile.TemporaryDirectory() as tmp:
            words = kokoro_engine.synthesize("Hello.", "af_heart", Path(tmp) / "out.wav")
        self.assertEqual([word["text"] for word in words], ["Hello"])

    def test_a_failing_cache_release_does_not_hide_the_synthesis_error(self) -> None:
        with mock.patch.object(kokoro_engine, "_device", "mps"), mock.patch.object(
            kokoro_engine, "_pipeline_for", return_value=self.failing
        ), mock.patch("torch.mps.empty_cache", side_effect=RuntimeError("no gpu")), tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(kokoro_engine.SynthesisError) as caught:
                kokoro_engine.synthesize("Hello.", "af_heart", Path(tmp) / "out.wav")
        # Kokoro's own message could hold words of the text: the error names its kind; the cause keeps the rest.
        self.assertEqual(str(caught.exception), "Kokoro couldn't make speech in voice af_heart: RuntimeError")
        self.assertEqual(str(caught.exception.__cause__), "boom")

    @staticmethod
    def speaking_without_timestamps(*_args, **_kwargs):
        import torch

        yield mock.Mock(audio=torch.zeros(9600), tokens=[mock.Mock(text="Hello", start_ts=None, end_ts=None)])

    def test_audio_without_word_timestamps_plays_without_highlighting(self) -> None:
        with mock.patch.object(kokoro_engine, "_device", "cpu"), mock.patch.object(
            kokoro_engine, "_pipeline_for", return_value=self.speaking_without_timestamps
        ), tempfile.TemporaryDirectory() as tmp, self.assertLogs("voisynk.engine", "WARNING") as logs:
            words = kokoro_engine.synthesize("Hello.", "af_heart", Path(tmp) / "out.wav")
            self.assertGreater((Path(tmp) / "out.wav").stat().st_size, 44)
        self.assertEqual(words, [])
        self.assertIn("no word timestamps for «Hello.» (voice af_heart)", logs.output[0])


class QuietPhonemizerTest(unittest.TestCase):
    def test_phonemizer_warnings_stay_out_of_the_engine_log(self) -> None:
        from phonemizer.logger import get_logger

        get_logger()  # what the phonemizer does when Kokoro sets it up; it resets the logger's level
        with self.assertNoLogs(level="WARNING"):
            logging.getLogger("phonemizer").warning("words count mismatch on 100.0%% of the lines (1/1)")


class LocalFilesTest(unittest.TestCase):
    """--models-dir: the model, its config and the voices come from a folder (the desktop app's setup), never the Hub."""

    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp(prefix="voisynk-models-"))
        (self.dir / "voices").mkdir()
        for name in ["config.json", kokoro_engine.MODEL_FILE, "voices/af_heart.pt", "voices/bf_emma.pt"]:
            (self.dir / name).write_bytes(b"x")
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        # use_local_files changes the engine's state and the environment: undo both after each test.
        patches = [mock.patch.object(kokoro_engine, "_models_dir", None), mock.patch.dict(os.environ)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def test_needs_every_file_and_names_the_first_one_missing(self) -> None:
        (self.dir / "voices/bf_emma.pt").unlink()
        with self.assertRaisesRegex(ValueError, r"voices/bf_emma\.pt is missing"):
            kokoro_engine.use_local_files(self.dir, VOICES)
        self.assertIsNone(kokoro_engine._models_dir)

    def test_refuses_a_folder_with_a_comma_in_its_path(self) -> None:
        comma_dir = self.dir / "a,b"
        comma_dir.mkdir()
        with self.assertRaisesRegex(ValueError, "comma"):
            kokoro_engine.use_local_files(comma_dir, VOICES)
        self.assertIsNone(kokoro_engine._models_dir)

    def test_the_server_refuses_a_folder_with_files_missing(self) -> None:
        empty = self.dir / "empty"
        empty.mkdir()
        result = subprocess.run(
            [sys.executable, str(Path(server.__file__)), "--models-dir", str(empty)],
            capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("config.json", result.stderr)

    def test_turns_the_hub_offline_and_hands_kokoro_the_voice_files(self) -> None:
        os.environ.pop("HF_HUB_OFFLINE", None)
        kokoro_engine.use_local_files(self.dir, VOICES)
        self.assertEqual(os.environ["HF_HUB_OFFLINE"], "1")
        self.assertEqual(kokoro_engine._voice_file("af_heart"), str(self.dir / "voices/af_heart.pt"))

    def test_without_a_folder_kokoro_gets_the_voice_name(self) -> None:
        self.assertEqual(kokoro_engine._voice_file("af_heart"), "af_heart")

    def test_builds_the_model_from_the_local_files(self) -> None:
        kokoro_engine.use_local_files(self.dir, VOICES)
        fake = mock.Mock()
        with mock.patch.dict(sys.modules, {"kokoro": fake}), mock.patch.object(
            kokoro_engine, "_espeak_fixed", True
        ), mock.patch.object(kokoro_engine, "_model", None), mock.patch.object(
            kokoro_engine, "_pipelines", {}
        ), mock.patch.object(kokoro_engine, "_device", "cpu"), mock.patch.object(
            kokoro_engine, "pick_device", return_value="cpu"
        ):
            kokoro_engine._pipeline_for("af_heart")
        fake.KModel.assert_called_once_with(
            repo_id=kokoro_engine.REPO_ID,
            config=str(self.dir / "config.json"),
            model=str(self.dir / kokoro_engine.MODEL_FILE),
        )

    def test_synthesis_speaks_with_the_voice_file(self) -> None:
        kokoro_engine.use_local_files(self.dir, VOICES)
        heard: list[str] = []

        def pipeline(_text, voice):
            heard.append(voice)
            return iter(())

        with mock.patch.object(kokoro_engine, "_pipeline_for", return_value=pipeline), tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(kokoro_engine.SynthesisError):  # no audio from the stand-in pipeline
                kokoro_engine.synthesize("Hello.", "bf_emma", Path(tmp) / "out.wav")
        self.assertEqual(heard, [str(self.dir / "voices/bf_emma.pt")])


if __name__ == "__main__":
    unittest.main()
