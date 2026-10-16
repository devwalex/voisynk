"""Tests for server.py with a fake synthesizer: no model, no network. Run: uv run python -m unittest -v"""

import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

import kokoro_engine
import server

VOICES = ["af_heart", "bf_emma"]


class FakeSynth:
    """Writes a placeholder WAV and one timed word per space-separated token; records each call."""

    def __init__(self, fail: Exception | None = None):
        self.calls: list[tuple[str, str]] = []
        self.fail = fail

    def __call__(self, text: str, voice: str, wav_path: Path) -> list[dict]:
        self.calls.append((text, voice))
        if self.fail:
            wav_path.write_bytes(b"partial")
            raise self.fail
        wav_path.write_bytes(b"RIFF fake wav")
        return [{"text": word, "start": i, "end": i + 0.5} for i, word in enumerate(text.split())]


class ServerTest(unittest.TestCase):
    def start(self, synth: FakeSynth | None = None, cache_dir: Path | None = None, idle: float | None = None):
        self.synth = synth or FakeSynth()
        self.cache_dir = cache_dir or Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
        service = server.SpeechService(self.cache_dir, VOICES, self.synth, "test-engine/1")
        self.server = server.EngineServer(("127.0.0.1", 0), service, idle)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self) -> None:
        if hasattr(self, "server"):
            self.server.shutdown()
            self.server.server_close()

    def request(self, method: str, path: str, body: bytes | None = None) -> tuple[int, bytes]:
        req = urllib.request.Request(self.base + path, data=body, method=method)
        try:
            with urllib.request.urlopen(req) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as err:
            return err.code, err.read()

    def speak(self, body: object) -> tuple[int, dict]:
        status, data = self.request("POST", "/api/speech", json.dumps(body).encode())
        return status, json.loads(data)

    def test_lists_the_voices(self) -> None:
        self.start()
        status, data = self.request("GET", "/api/voices")
        self.assertEqual((status, json.loads(data)), (200, VOICES))

    def test_speaks_the_text_exactly_as_sent_and_returns_words_and_an_audio_url(self) -> None:
        self.start()
        status, body = self.speak({"text": "Hello there.", "voice": "bf_emma"})
        self.assertEqual(status, 200)
        self.assertEqual(body["text"], "Hello there.")
        self.assertEqual(body["voice"], "bf_emma")
        self.assertEqual(body["sampleRate"], kokoro_engine.SAMPLE_RATE)
        self.assertRegex(body["audio"], r"^/api/audio/[0-9a-f]{64}\.wav$")
        self.assertEqual(body["words"], [{"text": "Hello", "start": 0, "end": 0.5}, {"text": "there.", "start": 1, "end": 1.5}])
        self.assertEqual(self.synth.calls, [("Hello there.", "bf_emma")])

    def test_rejects_bad_requests_with_400(self) -> None:
        self.start()
        cases = [b"not json", b"[1, 2]", b'{"voice": "af_heart"}', b'{"text": 5, "voice": "af_heart"}', b'{"text": "Hi"}', b'{"text": "  ", "voice": "af_heart"}']
        for body in cases:
            status, data = self.request("POST", "/api/speech", body)
            self.assertEqual(status, 400, body)
            self.assertIn("error", json.loads(data))
        self.assertEqual(self.synth.calls, [])

    def test_does_not_trim_or_otherwise_change_the_text(self) -> None:
        self.start()
        _, body = self.speak({"text": " Hi.\x1c", "voice": "af_heart"})
        self.assertEqual(body["text"], " Hi.\x1c")  # Python's strip() would drop both ends
        self.assertEqual(self.synth.calls, [(" Hi.\x1c", "af_heart")])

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
        self.server.shutdown()
        self.server.server_close()
        self.start(cache_dir=self.cache_dir)  # a fresh server with the same cache
        self.assertEqual(self.speak({"text": "Hi there.", "voice": "af_heart"}), first)
        self.assertEqual(self.synth.calls, [])

    def test_serves_cached_audio_and_404s_anything_else(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        status, data = self.request("GET", body["audio"])
        self.assertEqual((status, data), (200, b"RIFF fake wav"))
        for path in ["/api/audio/" + "0" * 64 + ".wav", "/api/audio/../server.py", "/api/audio/" + "A" * 64 + ".wav", "/api/nope"]:
            self.assertEqual(self.request("GET", path)[0], 404, path)
        self.assertEqual(self.request("POST", "/api/nope", b"{}")[0], 404)

    def test_exits_after_being_idle(self) -> None:
        self.start(idle=0.3)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())
        del self.server  # already shut down by the idle timer

    def test_stays_up_while_requests_keep_coming(self) -> None:
        self.start(idle=0.4)
        for _ in range(4):
            time.sleep(0.15)
            self.request("GET", "/api/voices")
        self.assertTrue(self.thread.is_alive())


if __name__ == "__main__":
    unittest.main()
