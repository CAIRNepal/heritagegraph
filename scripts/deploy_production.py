"""Ask Dokploy to deploy origin/main, then wait until the API answers again.

    python scripts/deploy_production.py            deploy and wait
    python scripts/deploy_production.py --check    show what would be deployed; send nothing
    python scripts/deploy_production.py --no-wait  start the deployment and return

The webhook address is a secret: whoever has it can start a deployment. It is read from
DOKPLOY_WEBHOOK_URL, else from .env.deploy in the repository root, else from
~/.config/heritagegraph/deploy.env (one line, DOKPLOY_WEBHOOK_URL=...). Never commit it.

Standard library only. See "Deploying" in CLAUDE.md.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BRANCH = "main"
HEALTH_URL = "https://api.heritagegraph.cair-nepal.org/health/"
NAME = "DOKPLOY_WEBHOOK_URL"
CONFIG_FILES = (ROOT / ".env.deploy", Path.home() / ".config/heritagegraph/deploy.env")
# How long the images may take to build before the running API is replaced.
START_GRACE = 600
STEADY_CHECKS = 3


def git(*args: str) -> str:
    done = subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8"
    )
    if done.returncode:
        sys.exit(f"git {' '.join(args)} failed: {done.stderr.strip()}")
    return done.stdout.strip()


def webhook_url() -> str:
    if os.environ.get(NAME):
        return os.environ[NAME].strip()
    for path in CONFIG_FILES:
        if path.is_file():
            for line in path.read_text(encoding="utf-8").splitlines():
                key, _, value = line.partition("=")
                if key.strip() == NAME and value.strip():
                    return value.strip().strip("\"'")
    sys.exit(
        f"{NAME} is not set. Put it in one of: {', '.join(map(str, CONFIG_FILES))}"
    )


def trigger(url: str, sha: str, message: str) -> None:
    """Dokploy only accepts a push event for the branch it deploys."""
    commit = {"id": sha, "message": message, "modified": []}
    body = {"ref": f"refs/heads/{BRANCH}", "head_commit": commit, "commits": [commit]}
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "X-GitHub-Event": "push"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            print(f"Dokploy: {response.read(500).decode(errors='replace')}")
    except urllib.error.HTTPError as exc:
        sys.exit(
            f"Dokploy refused (HTTP {exc.code}): {exc.read(500).decode(errors='replace')}"
        )
    except urllib.error.URLError as exc:  # the reason only: the address is a secret
        sys.exit(f"Could not reach Dokploy: {exc.reason}")


def healthy() -> bool:
    try:
        with urllib.request.urlopen(HEALTH_URL, timeout=10) as response:
            return response.status == 200
    except OSError:  # includes URLError, HTTPError and timeouts
        return False


def wait(timeout: int) -> None:
    """Return once the API has gone down and come back."""
    started = time.monotonic()
    went_down, steady = False, 0
    while (elapsed := time.monotonic() - started) < timeout:
        if healthy():
            steady += 1
            if went_down and steady >= STEADY_CHECKS:
                print(f"The API is back after {elapsed:.0f}s.")
                return
            if not went_down and elapsed > START_GRACE:
                sys.exit(
                    "The API never restarted: the build may have failed. Check Dokploy."
                )
        else:
            if not went_down:
                print(f"The API is restarting ({elapsed:.0f}s).", flush=True)
            went_down, steady = True, 0
        time.sleep(10)
    sys.exit(f"The API did not come back within {timeout}s. Check the Dokploy logs.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--check", action="store_true", help="show the commit; send nothing"
    )
    parser.add_argument(
        "--no-wait", action="store_true", help="do not wait for the site"
    )
    parser.add_argument(
        "--timeout", type=int, default=1800, help="seconds to wait (1800)"
    )
    args = parser.parse_args()

    git("fetch", "--quiet", "origin", BRANCH)
    sha, message = git("log", "-1", "--format=%H%x00%s", f"origin/{BRANCH}").split("\0")
    print(f"origin/{BRANCH} is {sha[:9]} {message}")
    unpushed = git("rev-list", "--count", f"origin/{BRANCH}..HEAD")
    if unpushed != "0":
        print(
            f"Note: {unpushed} commit(s) here are not on origin/{BRANCH} and will not deploy."
        )
    url = webhook_url()
    if args.check:
        return
    trigger(url, sha, message)
    if not args.no_wait:
        wait(args.timeout)


if __name__ == "__main__":
    main()
