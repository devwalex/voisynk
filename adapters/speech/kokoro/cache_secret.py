"""The cache's secret, mixed into the name of every piece it holds.

Without it, a name is a hash of things a web page can know (the engine version, the voice, the text), so the page
could work out the names of a text's pieces and ask /api/audio for them to learn whether that text was read aloud.
The secret is kept in the cache folder, beside the audio it names: if the folder is emptied, both go together.
"""

import logging
import os
import re
import secrets
import tempfile
from pathlib import Path

FILE = "secret"
SIZE = 32  # bytes; kept in the file as 64 hex characters
SECRET = re.compile(rb"[0-9a-f]{64}")

log = logging.getLogger("voisynk.cache")


def load_secret(folder: Path) -> tuple[bytes, bool]:
    """The cache's secret, and whether this call made it (the pieces already there can't be found then). Never raises:
    a secret that can't be read or kept is used for this run only."""
    path = folder / FILE
    try:
        try:
            data = path.read_bytes()
        except FileNotFoundError:
            return _make(path, replace=False)
        if SECRET.fullmatch(data):
            return bytes.fromhex(data.decode()), False
        log.warning("cache: the secret for the cache's names isn't one: making a new one")
        return _make(path, replace=True)
    except OSError as err:
        log.warning(
            "cache: couldn't keep the secret for the cache's names (%s): pieces are cached until the engine stops", err
        )
        return secrets.token_bytes(SIZE), False


def _make(path: Path, replace: bool) -> tuple[bytes, bool]:
    """A new secret, written whole to `path`, readable only by the user, and True; or, when another engine starting at
    the same time made the file first, that engine's secret and False, so both use the same one."""
    secret = secrets.token_bytes(SIZE)
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=".secret-", suffix=".tmp")  # mode 600
    try:
        with os.fdopen(fd, "wb") as file:
            file.write(secret.hex().encode())
        if replace:
            os.replace(name, path)
            return secret, True
        try:
            os.link(name, path)  # unlike a rename, fails when the file exists
        except FileExistsError:
            data = path.read_bytes()
            if not SECRET.fullmatch(data):
                raise OSError(f"another engine's {FILE} file isn't a secret") from None
            return bytes.fromhex(data.decode()), False
        return secret, True
    finally:
        Path(name).unlink(missing_ok=True)
