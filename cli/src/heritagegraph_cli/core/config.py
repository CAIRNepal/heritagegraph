"""Settings and tokens on this computer.

Tokens go to the system keyring. Without one they go to a file that only the
current user can read, and ``hg auth status`` says so.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from platformdirs import user_config_dir

from .errors import usage
from .state import options

SERVICE = "heritagegraph-cli"
DEFAULT_HOST = "https://api.heritagegraph.cair-nepal.org"
LOCAL_NAMES = {"localhost", "127.0.0.1", "::1", "backend.localhost"}


def config_dir() -> Path:
    return Path(os.environ.get("HG_CONFIG_DIR") or user_config_dir("heritagegraph", appauthor=False))


def _read(name: str) -> dict:
    try:
        return json.loads((config_dir() / name).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        raise usage(f"Cannot read {config_dir() / name}: {exc}", hint="Fix or delete that file.") from exc


def _write(name: str, data: dict, *, private: bool = False) -> None:
    directory = config_dir()
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / name
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600 if private else 0o644)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2)
    os.replace(tmp, path)


def load() -> dict:
    return _read("config.json")


def save(data: dict) -> None:
    _write("config.json", data)


def normalise_host(value: str) -> str:
    value = value.strip().rstrip("/")
    if "://" not in value:
        name = value.split("/")[0].rsplit(":", 1)[0].strip("[]")
        value = ("http://" if name in LOCAL_NAMES else "https://") + value
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise usage(f"Not a host: {value!r}")
    if parts.scheme == "http" and parts.hostname not in LOCAL_NAMES:
        raise usage("Refusing plain http for a remote host; a token would be sent unencrypted.")
    return f"{parts.scheme}://{parts.netloc}"


def current_host() -> str:
    value = options.host or os.environ.get("HG_HOST") or load().get("current_host") or DEFAULT_HOST
    return normalise_host(value)


def _web_base(host: str, name: str) -> str:
    """The web address that belongs to an API host: ``api.example.org`` -> ``<name>example.org``."""
    if urlsplit(host).hostname in LOCAL_NAMES:
        return "http://localhost:3000"
    return host.replace("://api.", f"://{name}", 1)


def app_url(host: str, path: str) -> str:
    """A page of the curator app. ``HG_WEB_URL`` or the saved ``web_url`` wins."""
    base = os.environ.get("HG_WEB_URL") or load().get("web_url") or _web_base(host, "app.")
    return base.rstrip("/") + path


def public_url(host: str, path: str) -> str:
    """A page of the public site, which serves ``/heritage/<id>``."""
    return _web_base(host, "").rstrip("/") + path


def _keyring():
    if os.environ.get("HG_NO_KEYRING"):
        return None
    try:
        import keyring
        from keyring.backends.fail import Keyring as FailKeyring

        return None if isinstance(keyring.get_keyring(), FailKeyring) else keyring
    except Exception:  # noqa: BLE001 - a broken backend means "no keyring"
        return None


def env_token_applies(host: str) -> bool:
    """``HG_TOKEN`` belongs to ``HG_HOST`` (or the saved host), never to ``--host``."""
    own = os.environ.get("HG_HOST") or load().get("current_host") or DEFAULT_HOST
    return host == normalise_host(own)


def get_token(host: str) -> str:
    env = os.environ.get("HG_TOKEN", "").strip()
    if env and env_token_applies(host):
        return env
    ring = _keyring()
    if ring is not None:
        try:
            found = ring.get_password(SERVICE, host)
            if found:
                return found
        except Exception:  # noqa: BLE001 - fall back to the file
            pass
    return _read("credentials.json").get(host, "")


def store_token(host: str, token: str) -> str:
    """Save the token; returns where it went."""
    ring = _keyring()
    if ring is not None:
        try:
            ring.set_password(SERVICE, host, token)
            _drop_from_file(host)
            return "system keyring"
        except Exception:  # noqa: BLE001 - fall back to the file
            pass
    data = _read("credentials.json")
    data[host] = token
    _write("credentials.json", data, private=True)
    return str(config_dir() / "credentials.json")


def _drop_from_file(host: str) -> None:
    data = _read("credentials.json")
    if data.pop(host, None) is not None:
        _write("credentials.json", data, private=True)


def delete_token(host: str) -> None:
    ring = _keyring()
    if ring is not None:
        try:
            ring.delete_password(SERVICE, host)
        except Exception:  # noqa: BLE001 - nothing stored there
            pass
    _drop_from_file(host)
