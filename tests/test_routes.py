import json

from bottle import TestApp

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
    response = TestApp(__import__("bottle").default_app()).get(
        "/products/details?product=123", status=401
    )
    assert response.json == {"error": "unauthorized"}
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_health_endpoint_remains_public(monkeypatch):
    monkeypatch.setattr(routes.config, "API_KEY", "test-secret")
    monkeypatch.setattr(routes, "_request_times", {})
    response = TestApp(__import__("bottle").default_app()).get("/health")
    assert response.status_code == 200
    assert response.json["status"] == "ok"
