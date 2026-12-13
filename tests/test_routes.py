import json
from wsgiref.util import setup_testing_defaults

import pytest
from bottle import HTTPResponse, request

import routes
from scraper_errors import Unavailable


def test_unavailable_maps_to_503_with_retry_after(monkeypatch):
    monkeypatch.setattr(routes, "query_dict", lambda: {})
    monkeypatch.setattr(routes, "load_query", lambda schema, raw: ({}, None))

    def unavailable(**kwargs):
        raise Unavailable("upstream is cooling down")

    body = routes.call("/products/search", object, unavailable, False)

    assert routes.response.status_code == 503
    assert routes.response.get_header("Retry-After") == "120"
    assert json.loads(body) == {"error": "upstream is cooling down"}


def test_api_key_required_when_configured(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "test-secret")
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REQUESTS", 10)
    monkeypatch.setattr(routes, "_request_times", {})
    assert routes._request_guard("/products/details", "192.0.2.10", "")[0] == 401
    assert routes._request_guard(
        "/products/details", "192.0.2.10", "Bearer test-secret"
    ) is None


def test_bad_api_key_is_rejected(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "test-secret")
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REQUESTS", 10)
    monkeypatch.setattr(routes, "_request_times", {})
    status, headers, payload = routes._request_guard(
        "/products/details", "192.0.2.11", "Bearer wrong"
    )
    assert status == 401
    assert headers["WWW-Authenticate"] == "Bearer"
    assert payload == {"error": "unauthorized"}


def test_non_ascii_bearer_is_rejected_not_crashing(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "test-secret")
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REQUESTS", 10)
    monkeypatch.setattr(routes, "_request_times", {})
    status, headers, payload = routes._request_guard(
        "/products/details", "192.0.2.12", "Bearer sırrı-ğüş"
    )
    assert status == 401
    assert payload == {"error": "unauthorized"}


def test_rate_limit_returns_retry_after(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "")
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REQUESTS", 2)
    monkeypatch.setattr(routes.config, "RATE_LIMIT_WINDOW_SECONDS", 60)
    monkeypatch.setattr(routes, "_request_times", {})
    assert routes._request_guard("/products/details", "192.0.2.12", "", now=100) is None
    assert routes._request_guard("/products/details", "192.0.2.12", "", now=101) is None
    status, headers, payload = routes._request_guard(
        "/products/details", "192.0.2.12", "", now=102
    )
    assert status == 429
    assert headers["Retry-After"] == "58"
    assert payload == {"error": "rate limit exceeded"}


def test_health_is_exempt_from_auth_and_rate_limit(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "test-secret")
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REQUESTS", 1)
    monkeypatch.setattr(routes, "_request_times", {})
    assert routes._request_guard("/health", "192.0.2.13", "") is None
    assert routes._request_guard("/", "192.0.2.13", "") is None


def test_http_request_is_stopped_when_api_key_is_missing(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "test-secret")
    monkeypatch.setattr(routes, "_request_times", {})
    environ = {}
    setup_testing_defaults(environ)
    environ["PATH_INFO"] = "/products/details"
    environ["REMOTE_ADDR"] = "192.0.2.14"
    request.bind(environ)
    with pytest.raises(HTTPResponse) as raised:
        routes.protect_api()
    assert raised.value.status_code == 401
    assert json.loads(raised.value.body) == {"error": "unauthorized"}


def test_health_endpoint_remains_public(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "test-secret")
    monkeypatch.setattr(routes, "_request_times", {})
    environ = {}
    setup_testing_defaults(environ)
    environ["PATH_INFO"] = "/health"
    environ["REMOTE_ADDR"] = "192.0.2.15"
    request.bind(environ)
    assert routes.protect_api() is None


class FakeRedisRateLimiter:
    def __init__(self):
        self.entries = {}
        self.now_ms = 100_000

    def eval(self, script, numkeys, key, now_ms, window_ms, limit, member):
        current = self.entries.setdefault(key, [])
        current[:] = [(stamp, item) for stamp, item in current if now_ms - stamp < window_ms]
        if len(current) >= limit:
            oldest = min(stamp for stamp, _ in current)
            retry = max(1, (oldest + window_ms - now_ms + 999) // 1000)
            return [0, retry]
        current.append((now_ms, member))
        return [1, 0]


def test_redis_rate_limit_is_shared_and_returns_retry_after(monkeypatch):
    redis = FakeRedisRateLimiter()
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REDIS_URL", "redis://cache.example")
    monkeypatch.setattr(routes, "_get_redis_client", lambda: redis)
    monkeypatch.setattr(routes.config, "API_KEY", "")
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REQUESTS", 2)
    monkeypatch.setattr(routes.config, "RATE_LIMIT_WINDOW_SECONDS", 60)
    monkeypatch.setattr(routes.time, "time", lambda: 100)

    assert routes._request_guard("/products/details", "192.0.2.20", "") is None
    monkeypatch.setattr(routes.time, "time", lambda: 101)
    assert routes._request_guard("/products/details", "192.0.2.20", "") is None
    monkeypatch.setattr(routes.time, "time", lambda: 102)
    status, headers, payload = routes._request_guard(
        "/products/details", "192.0.2.20", ""
    )
    assert status == 429
    assert headers["Retry-After"] == "58"
    assert payload == {"error": "rate limit exceeded"}

    # A different source IP receives its own shared bucket.
    assert routes._request_guard("/products/details", "192.0.2.21", "") is None


def test_redis_rate_limiter_fails_closed_when_unavailable(monkeypatch):
    monkeypatch.setattr(routes.config, "RATE_LIMIT_REDIS_URL", "redis://cache.example")
    monkeypatch.setattr(
        routes,
        "_get_redis_client",
        lambda: (_ for _ in ()).throw(ConnectionError("redis unavailable")),
    )
    monkeypatch.setattr(routes, "_request_times", {})

    status, headers, payload = routes._request_guard(
        "/products/details", "192.0.2.22", "", now=100
    )
    assert status == 503
    assert headers["Retry-After"] == "5"
    assert payload == {"error": "rate limiter unavailable"}
    assert routes._request_times == {}
