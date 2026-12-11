"""In-process sliding window extracted from ServeTrace."""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass


@dataclass
class RateLimitSnapshot:
    key: str
    limit: int
    window_s: float
    count_in_window: int
    remaining: int
    allowed: bool
    retry_after_s: float
    backend: str = "memory"


class SlidingWindowLimiter:
    """In-process sliding window (M1 default)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def backend_name(self) -> str:
        return "memory"

    def wired(self) -> bool:
        return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    def check(self, key: str, limit: int, window_s: float) -> RateLimitSnapshot:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            cutoff = now - window_s
            while q and q[0] < cutoff:
                q.popleft()
            count = len(q)
            if count >= limit:
                retry = window_s - (now - q[0]) if q else window_s
                return RateLimitSnapshot(
                    key=key,
                    limit=limit,
                    window_s=window_s,
                    count_in_window=count,
                    remaining=0,
                    allowed=False,
                    retry_after_s=max(0.01, round(retry, 3)),
                    backend="memory",
                )
            q.append(now)
            new_count = len(q)
            return RateLimitSnapshot(
                key=key,
                limit=limit,
                window_s=window_s,
                count_in_window=new_count,
                remaining=max(0, limit - new_count),
                allowed=True,
                retry_after_s=0.0,
                backend="memory",
            )
