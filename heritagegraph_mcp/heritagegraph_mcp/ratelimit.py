"""Per-caller rate limiting, in-flight caps and an LLM spend budget.

Three layers, cheapest first:

1. Token buckets per (caller, bucket). Buckets are priced by cost:
     read   - canned queries, search, describe, ontology browsing
     sparql - caller-written SPARQL (unbounded shape, so tighter)
     nl     - natural-language questions (each may cost several LLM calls)
   A bucket of N per window refills continuously (N / window per second), so a
   caller can burst to N and then proceeds at the steady rate - no cliff at the
   window boundary as with fixed windows.
2. An in-flight cap per caller, so one client cannot hold every worker.
3. A global daily LLM call budget and an LLM concurrency semaphore, so a flood
   of NL questions cannot run up an unbounded model bill.

Like BrainKB's limiter this is per-process: it is a first line of defence, not
a replacement for an edge proxy / WAF in front of a public deployment.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import threading
import time
from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional, Tuple


@dataclass
class Decision:
    allowed: bool
    bucket: str
    limit: int = 0
    retry_after_s: float = 0.0
    reason: str = ""

    def as_error(self) -> Dict[str, object]:
        return {
            "error": True,
            "status_code": 429,
            "bucket": self.bucket,
            "retry_after_s": round(self.retry_after_s, 1),
            "detail": self.reason or (
                f"Rate limit exceeded for '{self.bucket}'. Retry in "
                f"{max(1, round(self.retry_after_s))}s."),
        }


class TokenBucketLimiter:
    def __init__(self, limits: Dict[str, int], window_s: int, max_keys: int = 20000,
                 clock=time.monotonic):
        self._limits = dict(limits)
        self._window = max(1, window_s)
        self._max_keys = max_keys
        self._clock = clock
        self._lock = threading.Lock()
        # (caller, bucket) -> [tokens, last_ts]
        self._state: Dict[Tuple[str, str], List[float]] = {}

    def limit(self, bucket: str) -> int:
        return self._limits.get(bucket, 0)

    def check(self, caller: str, bucket: str, cost: float = 1.0) -> Decision:
        cap = self._limits.get(bucket, 0)
        if cap <= 0:
            return Decision(True, bucket)
        rate = cap / self._window  # tokens per second
        now = self._clock()
        key = (caller, bucket)
        with self._lock:
            st = self._state.get(key)
            if st is None:
                if len(self._state) >= self._max_keys:
                    self._evict(now)
                    if len(self._state) >= self._max_keys:
                        # A flood of distinct callers: fail closed rather than grow.
                        return Decision(False, bucket, cap, self._window,
                                        "Server is under heavy load; retry shortly.")
                st = [float(cap), now]
                self._state[key] = st
            tokens = min(cap, st[0] + (now - st[1]) * rate)
            st[1] = now
            if tokens >= cost:
                st[0] = tokens - cost
                return Decision(True, bucket, cap)
            st[0] = tokens
            return Decision(False, bucket, cap, (cost - tokens) / rate,
                            f"Rate limit for '{bucket}' is {cap} per {self._window}s.")

    def _evict(self, now: float) -> None:
        # Drop callers whose bucket is full again (idle for >= one window).
        stale = [k for k, (_, ts) in self._state.items() if now - ts >= self._window]
        for k in stale:
            self._state.pop(k, None)


class InflightTracker:
    def __init__(self, per_caller: int):
        self._per = per_caller
        self._lock = threading.Lock()
        self._n: Dict[str, int] = {}

    def acquire(self, caller: str) -> bool:
        if self._per <= 0:
            return True
        with self._lock:
            if self._n.get(caller, 0) >= self._per:
                return False
            self._n[caller] = self._n.get(caller, 0) + 1
            return True

    def release(self, caller: str) -> None:
        if self._per <= 0:
            return
        with self._lock:
            n = self._n.get(caller, 0) - 1
            if n <= 0:
                self._n.pop(caller, None)
            else:
                self._n[caller] = n


class DailyBudget:
    """Global cap on LLM calls per UTC day (0 = unlimited)."""

    def __init__(self, per_day: int, clock=time.time):
        self._cap = per_day
        self._clock = clock
        self._lock = threading.Lock()
        self._day = -1
        self._used = 0

    def take(self, n: int = 1) -> bool:
        if self._cap <= 0:
            return True
        day = int(self._clock() // 86400)
        with self._lock:
            if day != self._day:
                self._day, self._used = day, 0
            if self._used + n > self._cap:
                return False
            self._used += n
            return True

    @property
    def used(self) -> int:
        """Calls made today; 0 once the day has turned, before any new call."""
        with self._lock:
            return self._used if int(self._clock() // 86400) == self._day else 0

    @property
    def cap(self) -> int:
        return self._cap


# --------------------------------------------------------------------------- #
# Caller identity
# --------------------------------------------------------------------------- #

def _nets(entries: Iterable[str]):
    out = []
    for e in entries:
        try:
            out.append(ipaddress.ip_network(e, strict=False))
        except ValueError:
            pass
    return out


def caller_key(headers: Dict[str, str], peer: Optional[str], trusted_proxies: List[str],
               session_id: Optional[str] = None, keys: Optional[Iterable[str]] = None) -> str:
    """Whom to count a call against.

    * A configured API key (``keys``), hashed: many users behind one NAT stay
      apart. Any other bearer token is ignored, or a caller on a public server
      could send a new made-up token each time and never be limited.
    * Else the client IP. X-Forwarded-For is believed only from a configured
      proxy, and only its RIGHTMOST entry (what that proxy observed) - the
      leftmost entry is caller-chosen and trivially spoofed.
    * Else the MCP session, else "local" (stdio: the single local user).
    """
    authz = headers.get("authorization", "")
    token = authz[7:].strip() if authz.lower().startswith("bearer ") else ""
    if token and keys and any(hmac.compare_digest(token.encode(), k.encode()) for k in keys if k):
        return "key:" + hashlib.sha256(token.encode()).hexdigest()[:16]
    if peer:
        trusted = False
        try:
            ip = ipaddress.ip_address(peer)
            trusted = any(ip in n for n in _nets(trusted_proxies))
        except ValueError:
            trusted = peer in trusted_proxies
        if trusted:
            xff = headers.get("x-forwarded-for", "")
            if xff:
                return "ip:" + xff.split(",")[-1].strip()
            if headers.get("x-real-ip"):
                return "ip:" + headers["x-real-ip"].strip()
        return "ip:" + peer
    if session_id:
        return "sess:" + session_id
    return "local"
