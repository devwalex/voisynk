"""Tests for cache_secret.py, with a temporary folder. Run: uv run python -m unittest -v"""

import errno
import logging
import os
import shutil
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import cache_secret
from cache_secret import load_secret

logging.getLogger("voisynk").addHandler(logging.NullHandler())  # keep log lines out of the test output


class LoadSecretTest(unittest.TestCase):
    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-secret-"))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        self.file = self.folder / "secret"

    def names(self) -> list[str]:
        return sorted(path.name for path in self.folder.iterdir())

    def test_makes_a_secret_only_the_user_can_read(self) -> None:
        secret, made = load_secret(self.folder)
        self.assertTrue(made)
        self.assertEqual(len(secret), 32)
        self.assertEqual(self.file.read_text(), secret.hex())
        self.assertEqual(stat.S_IMODE(self.file.stat().st_mode), 0o600)
        self.assertEqual(self.names(), ["secret"])  # no temporary file left

    def test_keeps_the_secret_from_one_start_to_the_next(self) -> None:
        first, _ = load_secret(self.folder)
        again, made = load_secret(self.folder)
        self.assertEqual((again, made), (first, False))

    def test_makes_a_different_secret_for_each_cache(self) -> None:
        other = Path(tempfile.mkdtemp(prefix="voisynk-test-cache-secret-"))
        self.addCleanup(shutil.rmtree, other, ignore_errors=True)
        self.assertNotEqual(load_secret(self.folder)[0], load_secret(other)[0])

    def test_uses_the_secret_of_another_engine_that_made_it_first(self) -> None:
        theirs = "ab" * 32
        link = os.link

        def made_first(source: str, target: Path) -> None:  # the other engine links its file just before this one
            Path(target).write_text(theirs)
            link(source, target)

        with mock.patch.object(cache_secret.os, "link", side_effect=made_first):
            secret, made = load_secret(self.folder)
        self.assertEqual((secret, made), (bytes.fromhex(theirs), False))
        self.assertEqual(self.file.read_text(), theirs)
        self.assertEqual(self.names(), ["secret"])

    def test_another_engine_replacing_a_damaged_secret_first_wins(self) -> None:
        self.file.write_text("not a secret")
        theirs = "cd" * 32
        link = os.link

        def made_first(source: str, target: Path) -> None:
            Path(target).write_text(theirs)
            link(source, target)

        with mock.patch.object(cache_secret.os, "link", side_effect=made_first), self.assertLogs("voisynk.cache", "WARNING"):
            secret, made = load_secret(self.folder)
        self.assertEqual((secret, made), (bytes.fromhex(theirs), False))
        self.assertEqual(self.names(), ["secret"])

    def test_replaces_a_secret_that_isnt_one_and_says_so(self) -> None:
        for damaged in ("ab" * 31, "AB" * 32, "ab" * 32 + "\n", "not a secret"):
            self.file.write_text(damaged)
            with self.assertLogs("voisynk.cache", "WARNING") as logs:
                secret, made = load_secret(self.folder)
            self.assertTrue(made, damaged)
            self.assertEqual(self.file.read_text(), secret.hex())
            self.assertIn("isn't one", logs.output[0])
            self.assertEqual(self.names(), ["secret"])

    def test_a_failure_after_the_temporary_file_leaves_nothing_behind(self) -> None:
        failure = OSError(errno.EPERM, "Operation not permitted")
        with mock.patch.object(cache_secret.os, "link", side_effect=failure), self.assertLogs("voisynk.cache", "WARNING") as logs:
            secret, made = load_secret(self.folder)
        self.assertEqual((len(secret), made), (32, False))
        self.assertIn("couldn't keep the secret for the cache's names", logs.output[0])
        self.assertEqual(self.names(), [])

    @unittest.skipIf(os.geteuid() == 0, "file modes don't stop root")
    def test_a_folder_that_cant_be_written_gives_a_secret_for_this_run(self) -> None:
        self.folder.chmod(0o500)
        self.addCleanup(self.folder.chmod, 0o700)
        with self.assertLogs("voisynk.cache", "WARNING") as logs:
            secret, made = load_secret(self.folder)
        self.assertEqual((len(secret), made), (32, False))
        self.assertIn("couldn't keep the secret for the cache's names", logs.output[0])
        self.assertIn("pieces are cached until the engine stops", logs.output[0])
        self.assertEqual(self.names(), [])
        self.assertNotEqual(load_secret(self.folder)[0], secret)  # a new one each run

    @unittest.skipIf(os.geteuid() == 0, "file modes don't stop root")
    def test_a_secret_that_cant_be_read_gives_a_secret_for_this_run(self) -> None:
        self.file.write_text("ab" * 32)
        self.file.chmod(0)
        self.addCleanup(self.file.chmod, 0o600)
        with self.assertLogs("voisynk.cache", "WARNING") as logs:
            secret, made = load_secret(self.folder)
        self.assertEqual((len(secret), made), (32, False))
        self.assertNotEqual(secret, bytes.fromhex("ab" * 32))
        self.assertIn("couldn't keep the secret", logs.output[0])


if __name__ == "__main__":
    unittest.main()
