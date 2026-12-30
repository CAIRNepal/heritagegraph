"""The one place requests are made."""

from __future__ import annotations

import time
from urllib.parse import quote, urlsplit

import httpx

from .. import __version__
from ..core import config, errors
from ..core.errors import HgError
from ..core.output import busy, note

API = "/api/v1/"
MAX_PAGES = 200
MAX_WAIT = 60
RETRIES = 3
# Tests replace this with an httpx.MockTransport.
transport: httpx.BaseTransport | None = None


def segment(value: str) -> str:
    """A value for one path segment; it cannot climb out of its route."""
    if value in ("", ".", ".."):
        raise errors.usage(f"Not a valid id: {value!r}")
    return quote(str(value), safe="")


class Client:
    def __init__(self, host: str | None = None, token: str | None = None, *, anonymous: bool = False):
        self.host = host or config.current_host()
        self.token = "" if anonymous else (token if token is not None else config.get_token(self.host))

    def url(self, path: str) -> str:
        if "://" in path:
            parts = urlsplit(path)
            if f"{parts.scheme}://{parts.netloc}" != self.host:
                raise errors.usage(f"{path} is not on {self.host}; the token is only sent there.")
            return path
        if path.startswith("/"):
            return self.host + path
        return self.host + API + path

    def request(
        self,
        method: str,
        path: str,
        *,
        params: dict | list | None = None,
        json: object = None,
        data: dict | None = None,
        files: list | None = None,
        headers: dict | None = None,
        raw: bool = False,
    ):
        url = self.url(path)
        sent = {"User-Agent": f"hg/{__version__}", "Accept": "application/json", **(headers or {})}
        if self.token:
            sent["Authorization"] = f"Bearer {self.token}"
        method = method.upper()
        for attempt in range(RETRIES):
            try:
                with httpx.Client(timeout=120, transport=transport) as session:
                    with busy(self.host):
                        response = session.request(
                            method, url, params=params, json=json, data=data, files=files, headers=sent
                        )
            except httpx.HTTPError as exc:
                if method == "GET" and attempt < RETRIES - 1:
                    time.sleep(1 + attempt)
                    continue
                raise HgError(
                    f"Cannot reach {self.host}: {exc}",
                    code="unreachable",
                    exit_code=errors.UNAVAILABLE,
                    hint="Check your connection, or set another server with --host or HG_HOST.",
                ) from exc
            # Only reads are repeated: a write may already have happened.
            if response.status_code in (429, 502, 503, 504) and method == "GET" and attempt < RETRIES - 1:
                wait = _retry_after(response, attempt)
                if wait <= MAX_WAIT:
                    note(f"Server busy; waiting {wait}s.")
                    time.sleep(wait)
                    continue
            break
        if response.status_code >= 400 or 300 <= response.status_code < 400:
            raise self.error(response)
        if raw:
            return response
        if not response.content:
            return None
        if "json" not in response.headers.get("content-type", ""):
            return response.text
        return response.json()

    def get(self, path: str, **kwargs):
        return self.request("GET", path, **kwargs)

    def post(self, path: str, **kwargs):
        return self.request("POST", path, **kwargs)

    def paginate(self, path: str, *, params: dict | None = None, limit: int = 0):
        """All rows of a limit/offset list, keeping the response's other keys."""
        first = self.get(path, params=params)
        if not isinstance(first, dict) or "results" not in first:
            return first
        rows, url, pages = list(first["results"]), first.get("next"), 1
        while url and isinstance(url, str) and "://" in url and pages < MAX_PAGES:
            if limit and len(rows) >= limit:
                break
            parts = urlsplit(url)
            # The server may name itself differently behind a proxy.
            page = self.get(self.host + parts.path + (f"?{parts.query}" if parts.query else ""))
            rows.extend(page["results"])
            url, pages = page.get("next"), pages + 1
        return {**first, "results": rows[:limit] if limit else rows, "next": None}

    def error(self, response: httpx.Response) -> HgError:
        try:
            body = response.json()
        except ValueError:
            body = None
        status = response.status_code
        message, code, details = f"HTTP {status}", f"http_{status}", None
        if isinstance(body, dict):
            found = body.get("detail") or body.get("message")
            inner = body.get("details")
            if not found and isinstance(inner, dict):
                found = inner.get("message")
            if not found and isinstance(body.get("error"), str):
                found = body["error"]
            message = str(found) if found else message
            code = str(body.get("code") or body.get("error") or code)
            details = body if not found else inner
        hint = command = ""
        exit_code = errors.FAILURE
        if status in (400, 413, 415, 422):
            exit_code = errors.USAGE
            if not message or message == f"HTTP {status}":
                message = "The server rejected the input."
        elif status == 401:
            exit_code = errors.NOT_SIGNED_IN
            command = "hg auth login"
        elif status in (403, 428):
            exit_code = errors.NOT_ALLOWED
            if isinstance(body, dict) and body.get("required_scope"):
                command = f"hg auth refresh --scopes {body['required_scope']}"
            elif code == "contributor_terms_required":
                command = "hg terms accept"
            elif not self.token:
                exit_code, command = errors.NOT_SIGNED_IN, "hg auth login"
            else:
                hint = "Your account may lack the role this needs."
        elif status == 404:
            exit_code = errors.NOT_FOUND
            if body is None:  # the API answers in JSON, so the route itself is missing
                code = "endpoint_missing"
                message = f"{self.host} does not offer {response.request.url.path}."
                hint = f"The server may be older than hg {__version__}. Update it, or use another with --host."
        elif status in (409, 410):
            exit_code = errors.CONFLICT
        elif status == 429 or status >= 500:
            exit_code = errors.UNAVAILABLE
            hint = f"Retry in {_retry_after(response, 0)}s." if status == 429 else "Try again later."
        elif 300 <= status < 400:
            hint = f"The server redirected to {response.headers.get('location')}; set that as the host."
        error = HgError(message, code=code, exit_code=exit_code, hint=hint, command=command, details=details)
        error.status = status
        return error


def _retry_after(response: httpx.Response, attempt: int) -> int:
    try:
        return max(1, int(response.headers.get("retry-after", "")))
    except ValueError:
        return 2**attempt
