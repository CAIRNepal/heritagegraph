"""``hg auth``: device sign-in and tokens."""

from __future__ import annotations

import platform
import time
import webbrowser

import typer
from rich import box
from rich.markup import escape
from rich.panel import Panel

from ..client.http import Client, segment
from ..core import brand, config, errors, prompts
from ..core.errors import HgError
from ..core.output import busy, emit, note, stderr
from ..core.state import options


def _scopes(value: str) -> list[str]:
    return [s for s in value.replace(",", " ").split() if s]


def _request_code(client: Client, name: str, scopes: list[str]) -> dict:
    try:
        return client.post("auth/device/code/", json={"client_name": name, "scopes": scopes})
    except HgError as exc:
        if exc.code != "endpoint_missing":
            raise
        raise HgError(
            f"{client.host} does not support signing in from hg yet.",
            code="sign_in_unavailable",
            exit_code=errors.UNAVAILABLE,
            hint="The server needs an update that adds it. Reading works without an account, for example hg search.",
        ) from exc


def _show_code(grant: dict) -> None:
    console = stderr()
    code, address = grant["user_code"], grant["verification_uri"]
    if not console.is_terminal:
        note(f"! First copy your one-time code: {code}")
        note(f"Then approve it at {address}")
        return

    def panel(shown: str) -> Panel:
        body = f"[hg.label]Your code[/]   [hg.code]{shown}[/]\n[hg.label]Approve at[/]  {escape(address)}"
        return Panel(body, title="[hg.title]Sign in to HeritageGraph[/]", title_align="left",
                     border_style="hg.border", box=box.SQUARE, padding=(1, 2), expand=False)  # fmt: skip

    brand.reveal_code(console, code, panel)


def _device_login(host: str, scopes: list[str], open_browser: bool) -> dict:
    client = Client(host, anonymous=True)
    grant = _request_code(client, f"hg on {platform.node() or 'this computer'}", scopes)
    _show_code(grant)
    if open_browser and prompts.interactive():
        webbrowser.open(grant["verification_uri_complete"])
    interval = max(1, int(grant.get("interval", 5)))
    deadline = time.monotonic() + int(grant.get("expires_in", 600))
    with busy("Waiting for your approval in the browser. Ctrl+C cancels.") as say:
        while time.monotonic() < deadline:
            time.sleep(interval)
            try:
                return client.post("auth/device/token/", json={"device_code": grant["device_code"]})
            except HgError as exc:
                if exc.code == "slow_down":
                    interval += 5
                elif exc.code == "access_denied":
                    raise HgError("The sign-in was refused.", code=exc.code, exit_code=errors.NOT_ALLOWED) from exc
                elif exc.code != "authorization_pending":
                    raise HgError(exc.message, code=exc.code, exit_code=errors.NOT_SIGNED_IN,
                                  command="hg auth login") from exc  # fmt: skip
            left = max(0, int(deadline - time.monotonic()))
            say(f"Waiting for your approval in the browser, {left // 60}:{left % 60:02d} left. Ctrl+C cancels.")
    raise HgError("The code expired.", code="expired_token", exit_code=errors.NOT_SIGNED_IN, command="hg auth login")


def _remember(host: str, info: dict) -> None:
    data = config.load()
    data["current_host"] = host
    data.setdefault("hosts", {})[host] = info
    config.save(data)


def _finish(host: str, issued: dict) -> None:
    where = config.store_token(host, issued["access_token"])
    info = {k: issued.get(k) for k in ("username", "scopes", "expires_at")}
    _remember(host, info)
    access = ", ".join(info["scopes"] or [])
    message = f"[green]Signed in[/] to {escape(host)} as [bold]{escape(info['username'] or '')}[/] ({escape(access)})."
    emit("auth.login", {"host": host, **info, "stored_in": where}, human=lambda c: c.print(message, soft_wrap=True))


def login(
    scopes: str = typer.Option("", "--scopes", "-s", help="Extra scopes: review, moderate, admin."),
    no_browser: bool = typer.Option(False, "--no-browser", help="Only print the address."),
    with_token: bool = typer.Option(False, "--with-token", help="Read a token from stdin."),
    dev_user: str = typer.Option("", "--dev-user", help="Local development server only: sign in as this email."),
):
    """Sign in through the browser."""
    host = config.current_host()
    if with_token:
        import sys

        token = sys.stdin.readline().strip()
        if not token.startswith("hgu_"):
            raise errors.usage("Expected an hgu_ token on stdin.")
        current = next((t for t in Client(host, token).get("auth/tokens/")["results"] if t["current"]), {})
        me = Client(host, token).get("data/user/me/")
        _finish(host, {"access_token": token, "username": me.get("username", ""), **current})
        return
    wanted = ["read", "contribute", *_scopes(scopes)]
    if dev_user:
        _finish(host, _dev_login(host, dev_user, wanted))
        return
    _finish(host, _device_login(host, wanted, not no_browser))


def _dev_login(host: str, email: str, scopes: list[str]) -> dict:
    """Approve our own device code with the dev header. Production ignores it."""
    from urllib.parse import urlsplit

    if urlsplit(host).hostname not in config.LOCAL_NAMES:
        raise errors.usage("--dev-user only works against a local development server.")
    client = Client(host, anonymous=True)
    grant = _request_code(client, "hg (dev)", scopes)
    client.post("auth/device/approve/", json={"user_code": grant["user_code"], "approve": True},
                headers={"X-Dev-User": email})  # fmt: skip
    return client.post("auth/device/token/", json={"device_code": grant["device_code"]})


def refresh(
    scopes: str = typer.Option("", "--scopes", "-s", help="Scopes to add."),
    no_browser: bool = typer.Option(False, "--no-browser"),
):
    """Sign in again, keeping current scopes and adding more. The old token is revoked."""
    host = config.current_host()
    have = (config.load().get("hosts", {}).get(host) or {}).get("scopes") or ["read", "contribute"]
    old = config.get_token(host)
    issued = _device_login(host, sorted({*have, *_scopes(scopes)}), not no_browser)
    if old:
        try:
            Client(host, old).request("DELETE", "auth/tokens/current/")
        except HgError:
            note("The old token could not be revoked; remove it from your account page.")
    _finish(host, issued)


def logout():
    """Revoke this token and forget it."""
    host = config.current_host()
    revoked = False
    if config.get_token(host):
        try:
            Client(host).request("DELETE", "auth/tokens/current/")
            revoked = True
        except HgError as exc:
            note(f"Could not revoke on the server: {exc.message}. Revoke it from your account page.")
    config.delete_token(host)
    data = config.load()
    data.get("hosts", {}).pop(host, None)
    config.save(data)
    emit("auth.logout", {"host": host, "revoked": revoked}, human=lambda c: c.print(f"Signed out of {host}."))


def status():
    """Who you are signed in as, and with what access."""
    host = config.current_host()
    token = config.get_token(host)
    if not token:
        raise HgError(f"Not signed in to {host}.", code="not_signed_in", exit_code=errors.NOT_SIGNED_IN,
                      command="hg auth login")  # fmt: skip
    client = Client(host)
    me = client.get("data/user/me/")
    current = next((t for t in client.get("auth/tokens/")["results"] if t["current"]), {})
    emit("auth.status", {"host": host, "username": me.get("username"), "scopes": current.get("scopes"),
                         "expires_at": current.get("expires_at")})  # fmt: skip


def token():
    """Print the token, for use in another tool."""
    host = config.current_host()
    value = config.get_token(host)
    if not value:
        raise HgError("Not signed in.", code="not_signed_in", exit_code=errors.NOT_SIGNED_IN, command="hg auth login")
    if options.json:
        emit("auth.token", {"host": host, "token": value})
    else:
        print(value)


def switch(host: str = typer.Argument(..., help="API address, for example localhost:8000.")):
    """Change the server used by default."""
    value = config.normalise_host(host)
    data = config.load()
    data["current_host"] = value
    config.save(data)
    emit("auth.switch", {"host": value, "signed_in": bool(config.get_token(value))})


def tokens_list():
    """Tokens on every device."""
    emit("auth.tokens", Client().get("auth/tokens/"))


def tokens_revoke(token_id: str, yes: bool = typer.Option(False, "--yes", "-y")):
    """Revoke a token. Other devices' tokens are revoked from the account page."""
    prompts.confirm("Revoke this token?", yes=yes)
    Client().request("DELETE", f"auth/tokens/{segment(token_id)}/")
    emit("auth.tokens.revoke", {"revoked": token_id})


COMMANDS = {
    "auth login": login,
    "auth refresh": refresh,
    "auth logout": logout,
    "auth status": status,
    "auth token": token,
    "auth switch": switch,
    "auth tokens list": tokens_list,
    "auth tokens revoke": tokens_revoke,
}
COVERS = [
    "POST auth/device/code/",
    "POST auth/device/token/",
    "GET auth/device/approve/",
    "POST auth/device/approve/",
    "GET auth/tokens/",
    "DELETE auth/tokens/{}/",
]
