"""Errors carry an exit code and say how to fix the problem."""

from __future__ import annotations

# Part of the public contract: scripts and agents branch on these.
FAILURE = 1
USAGE = 2
NOT_FOUND = 3
NOT_SIGNED_IN = 4
NOT_ALLOWED = 5
CONFLICT = 6
CHECKS_FAILED = 7
PENDING = 8
UNAVAILABLE = 9

EXIT_CODES = {
    0: "success",
    FAILURE: "unexpected failure",
    USAGE: "wrong usage or invalid input",
    NOT_FOUND: "not found",
    NOT_SIGNED_IN: "not signed in, or the token expired",
    NOT_ALLOWED: "not allowed",
    CONFLICT: "conflict or wrong state",
    CHECKS_FAILED: "checks failed or questions are blocking",
    PENDING: "still in progress",
    UNAVAILABLE: "offline, rate limited or server error",
}


class HgError(Exception):
    def __init__(
        self,
        message: str,
        *,
        code: str = "error",
        exit_code: int = FAILURE,
        hint: str = "",
        command: str = "",
        details: object = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.exit_code = exit_code
        self.hint = hint
        self.command = command
        self.details = details
        self.status = 0  # the HTTP status, when the server answered

    def as_dict(self) -> dict:
        body = {"code": self.code, "message": self.message}
        for key in ("hint", "command", "details"):
            if getattr(self, key):
                body[key] = getattr(self, key)
        return body


def usage(message: str, **kwargs) -> HgError:
    return HgError(message, code=kwargs.pop("code", "usage"), exit_code=USAGE, **kwargs)
