"""The speech cache's rules: speech unused for an hour is deleted, a size limit, a low-disk safeguard and "Clear cache".

An entry is a pair, <key>.json and <key>.wav (server.py writes the .wav first and the .json last). Its last use is
the later of the two files' modified times. Entries used within `protect` seconds are never deleted: the reader makes a
whole text's pieces ahead, so they may belong to a reading in progress. Everything here reads the folder rather than keeping a count, so two engines sharing it stay correct.
"""

import logging
import os
import re
import shutil
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

LIMIT = 500_000_000  # bytes, as Finder counts them: about 2.9 hours of speech
MIN_FREE = 5_000_000_000  # below this much free disk space, the cache keeps only the entries in use
PROTECT = 3600.0  # seconds: the reader makes a whole text's pieces ahead, so a piece can wait this long to be played
IDLE = 3600.0  # seconds: speech unused for this long is deleted (most text isn't read twice); never below PROTECT
TRIM_EVERY = 600.0  # seconds between trims while the engine runs, so an idle Mac clears too
LEFTOVER_AGE = 3600.0  # seconds before a temporary file counts as left by a crash
ENTRY_FILE = re.compile(r"([0-9a-f]{64})\.(json|wav)")

log = logging.getLogger("voisynk.cache")


@dataclass
class Entry:
    key: str
    used: float
    size: int


def pieces(count: int) -> str:
    return f"{count} piece" if count == 1 else f"{count} pieces"


def megabytes(size: int) -> str:
    return f"{size / 1_000_000:.1f} MB"


class SpeechCache:
    def __init__(
        self,
        folder: Path,
        limit: int = LIMIT,
        min_free: int = MIN_FREE,
        protect: float = PROTECT,
        idle: float = IDLE,
        now: Callable[[], float] = time.time,
        free_bytes: Callable[[], int] | None = None,
    ):
        if idle < protect:
            raise ValueError("idle must be at least protect")
        self.folder = folder
        self.limit = limit
        self.min_free = min_free
        self.protect = protect
        self.idle = idle
        self.now = now
        self.free_bytes = free_bytes or (lambda: shutil.disk_usage(folder).free)
        self.low = False  # whether the disk was low at the last check, to log when that changes
        folder.mkdir(parents=True, exist_ok=True)

    def touch(self, key: str) -> None:
        """Mark the entry as used now."""
        moment = self.now()
        try:
            os.utime(self.folder / f"{key}.json", (moment, moment))
        except FileNotFoundError:
            pass
        except OSError as err:  # the cache never fails speech: an entry that can't be marked may just be trimmed sooner
            log.debug("cache: couldn't mark %s as used: %s", key, err)

    def trim(self) -> None:
        """Delete entries unused for `idle`, and then, the one used longest ago first, until the cache fits: under the
        limit, or, when the disk is low, down to the entries in use. Never raises: the cache never fails speech."""
        try:
            entries, failures = self._sweep()
            target = 0 if self.low_disk() else self.limit
            total = sum(entry.size for entry in entries)
            deleted, freed = 0, 0
            for entry in sorted(entries, key=lambda entry: entry.used):
                if total <= target and self.now() - entry.used < self.idle:
                    continue
                if self._in_use(entry.used) or self._used_since_scan(entry.key):
                    continue
                failure = self._delete(entry.key)
                if failure:
                    failures.append(failure)
                    continue
                total -= entry.size
                deleted += 1
                freed += entry.size
        except Exception as err:
            log.warning("cache: couldn't trim: %s", err, exc_info=not isinstance(err, OSError))
            return
        if deleted:
            log.info("cache: deleted %s · %s · %s kept", pieces(deleted), megabytes(freed), megabytes(total))
        if failures:
            log.warning("cache: couldn't delete %s: %s", pieces(len(failures)), failures[0])

    def clear(self, everything: bool = False) -> dict[str, int]:
        """Delete every entry not in use, or with `everything`, every entry; {"cleared": bytes, "kept": bytes}."""
        entries, failures = self._sweep()
        cleared, kept = 0, 0
        for entry in entries:
            if not everything and (self._in_use(entry.used) or self._used_since_scan(entry.key)):
                kept += entry.size
                continue
            failure = self._delete(entry.key)
            if failure:
                failures.append(failure)
                kept += entry.size
            else:
                cleared += entry.size
        log.info("cache: cleared %s · %s kept", megabytes(cleared), megabytes(kept))
        if failures:
            log.warning("cache: couldn't delete %s: %s", pieces(len(failures)), failures[0])
        return {"cleared": cleared, "kept": kept}

    def stats(self) -> dict[str, int | bool]:
        """The cache's size: complete entries only. May raise OSError (the server answers 500); also records whether
        the disk is low."""
        entries, _, _ = self._scan()
        return {
            "bytes": sum(entry.size for entry in entries),
            "pieces": len(entries),
            "limit": self.limit,
            "lowDisk": self.low_disk(),
        }

    def low_disk(self) -> bool:
        try:
            low = self.free_bytes() < self.min_free
        except OSError as err:
            log.warning("cache: couldn't read the free disk space: %s", err)
            low = False
        if low != self.low:
            self.low = low
            if low:
                log.info(
                    "cache: less than %g GB free on the disk: keeping only the pieces in use",
                    self.min_free / 1_000_000_000,
                )
            else:
                log.info("cache: the disk has room again: caching as normal")
        return low

    def _in_use(self, used: float) -> bool:
        now = self.now()
        return now - self.protect < used <= now + self.protect  # a time in the future (a clock set back) counts as old

    def _used_since_scan(self, key: str) -> bool:
        """Whether the entry was used after the scan (a touch, or another engine rebuilding it): checked just before
        deleting it."""
        used = 0.0
        for kind in ("json", "wav"):
            try:
                used = max(used, os.stat(self.folder / f"{key}.{kind}").st_mtime)
            except FileNotFoundError:
                pass
        return self._in_use(used)

    def _scan(self) -> tuple[list[Entry], list[tuple[Path, float]], list[tuple[Path, float]]]:
        """The complete entries; the lone halves of entries; the temporary files (each with its modified time)."""
        halves: dict[str, dict[str, os.stat_result]] = {}
        lone: list[tuple[Path, float]] = []
        temporary: list[tuple[Path, float]] = []
        with os.scandir(self.folder) as items:
            for item in items:
                try:
                    info = item.stat()
                except FileNotFoundError:  # deleted since the listing (another engine)
                    continue
                match = ENTRY_FILE.fullmatch(item.name)
                if match:
                    halves.setdefault(match.group(1), {})[match.group(2)] = info
                elif item.name.startswith(".") and item.name.endswith(".tmp"):
                    temporary.append((Path(item.path), info.st_mtime))
        entries = []
        for key, files in halves.items():
            if len(files) == 2:
                used = max(files["json"].st_mtime, files["wav"].st_mtime)
                entries.append(Entry(key, used, files["json"].st_size + files["wav"].st_size))
            else:
                for kind, info in files.items():
                    lone.append((self.folder / f"{key}.{kind}", info.st_mtime))
        return entries, lone, temporary

    def _sweep(self) -> tuple[list[Entry], list[str]]:
        """Delete what a crash or a cut-off delete left, once it is old enough not to be mid-write; the complete entries
        and the failures to delete."""
        entries, lone, temporary = self._scan()
        now = self.now()
        failures = []
        for path, modified in lone:
            if modified <= now - self.protect or modified > now + self.protect:
                failure = self._remove(path)
                if failure:
                    failures.append(failure)
        for path, modified in temporary:
            if modified <= now - LEFTOVER_AGE or modified > now + LEFTOVER_AGE:
                failure = self._remove(path)
                if failure:
                    failures.append(failure)
        return entries, failures

    def _delete(self, key: str) -> str | None:
        """Delete an entry, its .json first (so a delete cut off halfway leaves it missing, not half there); the
        failure, or None."""
        for kind in ("json", "wav"):
            failure = self._remove(self.folder / f"{key}.{kind}")
            if failure:
                return failure
        return None

    def _remove(self, path: Path) -> str | None:
        try:
            os.unlink(path)
        except FileNotFoundError:  # another engine got there first
            pass
        except OSError as err:
            return f"{path.name}: {err.strerror or err}"
        return None


def trim_every(cache: SpeechCache, every: float, stop: threading.Event) -> threading.Thread:
    """Trim `cache` every `every` seconds until `stop` is set, on a daemon thread (trim never raises)."""

    def loop() -> None:
        while not stop.wait(every):
            cache.trim()

    thread = threading.Thread(target=loop, daemon=True)
    thread.start()
    return thread
