"""Tests for speech_cache.py, with a temporary folder, a fake clock and a fake free space.
Run: uv run python -m unittest -v"""

import logging
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import speech_cache
from speech_cache import SpeechCache

logging.getLogger("voisynk").addHandler(logging.NullHandler())  # keep log lines out of the test output

START = 1_000_000.0  # the fake clock's first reading, in seconds
PLENTY = 100_000_000_000  # free bytes: not low
LOW = 1_000_000_000


def key(n: int) -> str:
    return f"{n:064x}"


class SpeechCacheTest(unittest.TestCase):
    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp(prefix="voisynk-test-speech-cache-"))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        self.clock = START
        self.free = PLENTY
        self.cache = SpeechCache(
            self.folder, limit=1000, protect=600, idle=600, now=lambda: self.clock, free_bytes=lambda: self.free
        )

    def put(self, n: int, size: int = 100, used: float | None = None) -> None:
        """An entry of `size` bytes in all (a 10-byte .json and the rest .wav), last used at `used` (default: now)."""
        moment = self.clock if used is None else used
        for kind, length in (("wav", size - 10), ("json", 10)):
            path = self.folder / f"{key(n)}.{kind}"
            path.write_bytes(b"x" * length)
            os.utime(path, (moment, moment))

    def idle_for_long(self) -> None:
        """Let entries wait far longer than `protect`, so a test of the size limit or the low disk isn't decided by the
        idle time (which, set to `protect`, leaves no entry that is neither in use nor idle)."""
        self.cache.idle = 100_000

    def keys(self) -> set[int]:
        return {
            int(path.stem, 16)
            for path in self.folder.glob("*.json")
            if (self.folder / f"{path.stem}.wav").exists()
        }

    def test_deletes_the_entries_used_longest_ago_until_under_the_limit(self) -> None:
        self.idle_for_long()
        for n in range(12):  # 1,200 bytes, over the 1,000-byte limit
            self.put(n, used=START - 10_000 + n)
        self.cache.trim()
        self.assertEqual(self.keys(), set(range(2, 12)))
        self.assertEqual(len(list(self.folder.iterdir())), 20)  # both halves of each deleted entry went

    def test_a_touch_moves_an_entry_to_the_back_of_the_queue(self) -> None:
        self.idle_for_long()
        for n in range(11):
            self.put(n, used=START - 10_000 + n)
        self.cache.touch(key(0))
        self.cache.trim()
        self.assertEqual(self.keys(), {0} | set(range(2, 11)))

    def test_touching_a_missing_entry_does_nothing(self) -> None:
        self.cache.touch(key(5))
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_keeps_entries_in_use_even_over_the_limit(self) -> None:
        self.idle_for_long()
        for n in range(12):
            self.put(n, used=START - 599)
        self.cache.trim()
        self.assertEqual(self.keys(), set(range(12)))
        self.clock += 2  # now they are 601 seconds old
        self.cache.trim()
        self.assertEqual(len(self.keys()), 10)

    def test_low_disk_keeps_only_the_entries_in_use(self) -> None:
        self.idle_for_long()
        self.put(1, used=START - 700)
        self.put(2, used=START - 100)
        self.free = LOW
        self.cache.trim()
        self.assertEqual(self.keys(), {2})
        self.clock += 600  # entry 2 is no longer in use
        self.cache.trim()
        self.assertEqual(self.keys(), set())

    def test_caches_as_normal_once_the_disk_has_room_again(self) -> None:
        self.idle_for_long()
        self.free = LOW
        self.cache.trim()
        self.free = PLENTY
        self.put(1, used=START - 700)
        self.cache.trim()
        self.assertEqual(self.keys(), {1})

    def test_logs_when_low_disk_starts_and_ends(self) -> None:
        self.free = LOW
        with self.assertLogs("voisynk.cache") as logs:
            self.cache.trim()
            self.cache.trim()
            self.free = PLENTY
            self.cache.trim()
        self.assertEqual(
            logs.output,
            [
                "INFO:voisynk.cache:cache: less than 5 GB free on the disk: keeping only the pieces in use",
                "INFO:voisynk.cache:cache: the disk has room again: caching as normal",
            ],
        )

    def test_a_failure_to_read_the_free_space_counts_as_room(self) -> None:
        self.idle_for_long()
        self.cache.free_bytes = mock.Mock(side_effect=OSError("no disk"))
        self.put(1, used=START - 700)
        with self.assertLogs("voisynk.cache", "WARNING") as logs:
            self.cache.trim()
        self.assertEqual(self.keys(), {1})
        self.assertIn("couldn't read the free disk space: no disk", logs.output[0])

    def test_logs_what_a_trim_deleted(self) -> None:
        self.idle_for_long()
        for n in range(11):
            self.put(n, used=START - 10_000 + n)
        with self.assertLogs("voisynk.cache") as logs:
            self.cache.trim()
        self.assertEqual(logs.output, ["INFO:voisynk.cache:cache: deleted 1 piece · 0.0 MB · 0.0 MB kept"])

    def test_deletes_a_lone_half_once_it_is_old_enough_not_to_be_mid_write(self) -> None:
        (self.folder / f"{key(1)}.wav").write_bytes(b"x")  # written just now: the .json may be on its way
        os.utime(self.folder / f"{key(1)}.wav", (START, START))
        (self.folder / f"{key(2)}.json").write_bytes(b"x")
        os.utime(self.folder / f"{key(2)}.json", (START - 601, START - 601))
        self.cache.trim()
        self.assertEqual(sorted(path.name for path in self.folder.iterdir()), [f"{key(1)}.wav"])
        self.assertEqual(self.cache.stats()["pieces"], 0)

    def test_deletes_temporary_files_after_an_hour(self) -> None:
        old, new = self.folder / f".{key(1)}.abc.wav.tmp", self.folder / f".{key(2)}.json.def.tmp"
        for path, age in ((old, 3601), (new, 3599)):
            path.write_bytes(b"x")
            os.utime(path, (START - age, START - age))
        self.cache.trim()
        self.assertEqual(list(self.folder.iterdir()), [new])

    def test_leaves_other_files_alone(self) -> None:
        for name in (".DS_Store", "secret"):  # secret: cache_secret.py's
            (self.folder / name).write_bytes(b"x")
            os.utime(self.folder / name, (0, 0))
        self.cache.clear()
        self.cache.trim()
        self.assertEqual(sorted(path.name for path in self.folder.iterdir()), [".DS_Store", "secret"])

    def test_clear_deletes_everything_not_in_use_and_says_how_much(self) -> None:
        self.put(1, size=300, used=START - 700)
        self.put(2, size=200, used=START - 5000)
        self.put(3, size=50, used=START - 10)
        self.assertEqual(self.cache.clear(), {"cleared": 500, "kept": 50})
        self.assertEqual(self.keys(), {3})

    def test_clear_can_delete_the_entries_in_use_too(self) -> None:
        self.put(1, size=300, used=START - 700)
        self.put(2, size=50, used=START - 10)
        self.assertEqual(self.cache.clear(everything=True), {"cleared": 350, "kept": 0})
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_stats_counts_complete_entries_and_says_if_the_disk_is_low(self) -> None:
        self.put(1, size=300)
        self.put(2, size=200)
        (self.folder / f"{key(3)}.wav").write_bytes(b"x" * 999)
        (self.folder / ".x.tmp").write_bytes(b"x" * 999)
        self.assertEqual(self.cache.stats(), {"bytes": 500, "pieces": 2, "limit": 1000, "lowDisk": False})
        self.free = LOW
        self.assertTrue(self.cache.stats()["lowDisk"])

    def test_skips_a_file_another_engine_deleted_first(self) -> None:
        self.idle_for_long()
        for n in range(11):
            self.put(n, used=START - 10_000 + n)
        unlink = os.unlink

        def deleted_first(path: Path) -> None:
            unlink(path)
            unlink(path)  # FileNotFoundError: as if another engine had just deleted it

        with mock.patch.object(speech_cache.os, "unlink", deleted_first), self.assertNoLogs("voisynk.cache", "WARNING"):
            self.cache.trim()
        self.assertEqual(self.keys(), set(range(1, 11)))

    def test_skips_an_entry_it_cannot_delete_and_carries_on(self) -> None:
        self.idle_for_long()
        for n in range(12):
            self.put(n, used=START - 10_000 + n)
        unlink = os.unlink

        def refuse_the_first(path: Path) -> None:
            if Path(path).name == f"{key(0)}.json":
                raise PermissionError(1, "Operation not permitted")
            unlink(path)

        refused = mock.patch.object(speech_cache.os, "unlink", refuse_the_first)
        with refused, self.assertLogs("voisynk.cache", "WARNING") as logs:
            self.cache.trim()
        self.assertEqual(self.keys(), {0} | set(range(3, 12)))
        self.assertEqual(
            logs.output,
            [f"WARNING:voisynk.cache:cache: couldn't delete 1 piece: {key(0)}.json: Operation not permitted"],
        )

    def test_a_new_wav_protects_an_entry_another_engine_is_rebuilding(self) -> None:
        self.put(1, used=START - 700)
        os.utime(self.folder / f"{key(1)}.wav", (START, START))  # the new .wav is in; the .json is not yet rewritten
        self.free = LOW
        self.cache.trim()
        self.assertEqual(self.keys(), {1})

    def test_a_time_in_the_future_counts_as_old(self) -> None:
        for n in range(12):
            self.put(n, used=START + 10 * 600)
        self.put(99, used=START)  # in use: a trim must skip it, not stop at it
        self.cache.trim()
        self.assertEqual(len(self.keys()), 10)
        self.assertIn(99, self.keys())
        self.assertEqual(self.cache.clear(), {"cleared": 900, "kept": 100})
        self.assertEqual(self.keys(), {99})

    def test_deletes_leftovers_dated_in_the_future(self) -> None:
        lone, temporary = self.folder / f"{key(1)}.wav", self.folder / f".{key(2)}.json.abc.tmp"
        for path, ahead in ((lone, 601), (temporary, 3601)):
            path.write_bytes(b"x")
            os.utime(path, (START + ahead, START + ahead))
        self.cache.trim()
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_does_not_delete_an_entry_touched_after_the_scan(self) -> None:
        self.idle_for_long()
        for n in range(11):
            self.put(n, used=START - 10_000 + n)

        scan = self.cache._scan

        def scan_then_touch_the_oldest():  # a use right after the scan, before anything is deleted
            result = scan()
            self.cache.touch(key(0))
            return result

        self.cache._scan = scan_then_touch_the_oldest
        self.cache.trim()
        self.assertEqual(self.keys(), {0} | set(range(2, 11)))

    def test_clear_counts_an_entry_it_fails_to_delete_as_kept(self) -> None:
        self.put(1, size=300, used=START - 700)
        self.put(2, size=200, used=START - 5000)
        unlink = os.unlink

        def refuse_the_first(path: Path) -> None:
            if Path(path).name == f"{key(1)}.json":
                raise PermissionError(1, "Operation not permitted")
            unlink(path)

        refused = mock.patch.object(speech_cache.os, "unlink", refuse_the_first)
        with refused, self.assertLogs("voisynk.cache", "WARNING"):
            self.assertEqual(self.cache.clear(), {"cleared": 200, "kept": 300})
        self.assertEqual(self.keys(), {1})

    def test_clear_leaves_a_lone_half_still_being_written(self) -> None:
        (self.folder / f"{key(1)}.wav").write_bytes(b"x")
        os.utime(self.folder / f"{key(1)}.wav", (START, START))
        self.cache.clear()
        self.assertEqual([path.name for path in self.folder.iterdir()], [f"{key(1)}.wav"])

    def test_deletes_entries_unused_for_longer_than_idle_even_under_the_limit(self) -> None:
        self.put(1, used=START - 601)  # unused for just over the idle time
        self.put(2, used=START - 599)  # used within it: kept
        self.cache.trim()
        self.assertEqual(self.keys(), {2})

    def test_idle_cannot_be_shorter_than_protect(self) -> None:
        with self.assertRaises(ValueError):
            SpeechCache(self.folder, protect=600, idle=599)

    def test_trims_every_so_often_by_itself(self) -> None:
        self.put(1, used=START - 10_000)
        stop = speech_cache.threading.Event()
        thread = speech_cache.trim_every(self.cache, 0.05, stop)
        deadline = speech_cache.time.monotonic() + 2
        while self.keys() and speech_cache.time.monotonic() < deadline:
            speech_cache.time.sleep(0.02)
        stop.set()
        thread.join(1)
        self.assertEqual(self.keys(), set())

    def test_a_trim_never_raises(self) -> None:
        shutil.rmtree(self.folder)
        with self.assertLogs("voisynk.cache", "WARNING") as logs:
            self.cache.trim()
        self.assertIn("couldn't trim", logs.output[0])


if __name__ == "__main__":
    unittest.main()
