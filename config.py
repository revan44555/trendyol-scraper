"""Configuration for the Trendyol Scraper.

    PORT                       port the API listens on (default 8000)
    API_KEY                    optional Bearer token for API endpoints
    RATE_LIMIT_REQUESTS        requests per client IP in the rolling window (default 60)
    RATE_LIMIT_WINDOW_SECONDS  rolling rate-limit window (default 60)
    RATE_LIMIT_REDIS_URL       optional Redis URL for shared multi-instance rate limiting
    TRENDYOL_PROXY             optional proxy URL

The API key is optional for loopback-only development. run.py refuses to bind
to a non-loopback interface unless API_KEY is configured.
"""
import os

PORT = int(os.environ.get("PORT", "8000"))
API_KEY = os.environ.get("API_KEY", "").strip()
RATE_LIMIT_REQUESTS = max(1, int(os.environ.get("RATE_LIMIT_REQUESTS", "60")))
RATE_LIMIT_WINDOW_SECONDS = max(1, int(os.environ.get("RATE_LIMIT_WINDOW_SECONDS", "60")))
RATE_LIMIT_REDIS_URL = os.environ.get("RATE_LIMIT_REDIS_URL", "").strip()

# Retry policy for transport errors and blocks (every request).
MAX_RETRIES = 3
RETRY_BACKOFF = 2

TRENDYOL_PROXY = os.environ.get("TRENDYOL_PROXY") or None


def trendyol_proxy():
    """The proxy for a new HTTP session (None = direct)."""
    return os.environ.get("TRENDYOL_PROXY") or None
