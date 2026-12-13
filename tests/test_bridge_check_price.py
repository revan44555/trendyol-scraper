"""Offline unit tests for the URL validation used by the price bridge."""
from urllib.parse import quote

import pytest

from bridge_check_price import extract_product_id


def test_extracts_product_id_from_standard_trendyol_url():
    assert extract_product_id("https://www.trendyol.com/brand/product-p-123456") == "123456"


def test_extracts_product_id_from_country_selection_callback():
    product_url = "https://www.trendyol.com/brand/product-p-987654"
    country_url = "https://www.trendyol.com/select-country?cb=" + quote(product_url, safe="")
    assert extract_product_id(country_url) == "987654"


def test_accepts_relative_trendyol_product_path():
    assert extract_product_id("/brand/product-p-456789") == "456789"


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "https://trendyol.com.attacker.example/product-p-123456",
        "https://example.com/product-p-123456",
        "https://www.trendyol.com/product/no-id",
    ],
)
def test_rejects_invalid_or_non_trendyol_urls(url):
    with pytest.raises(RuntimeError):
        extract_product_id(url)


# ---- log references and short-link handling ----------------------------------------

import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import bridge_check_price as bridge


def test_log_ref_hides_full_uuid():
    uuid = "3f2504e0-4f89-11d3-9a0c-0305e82c3301"
    ref = bridge.log_ref(uuid)
    assert uuid not in ref
    assert ref == bridge.log_ref(uuid)  # stable, so the same product is recognisable
    assert ref.startswith("product-ref ")


@pytest.mark.parametrize(
    "url",
    [
        "https://ty.gl:8443/a",
        "http://ty.gl/a",
        "https://user:pass@ty.gl/a",
        "https://www.trendyol.com:8443/x-p-123456",
        "https://user:pass@www.trendyol.com/x-p-123456",
    ],
)
def test_resolver_rejects_credentials_and_unusual_ports_before_fetch(url, monkeypatch):
    monkeypatch.setattr(bridge, "_follow_short_link_once", lambda value: pytest.fail("must not fetch"))
    with pytest.raises(RuntimeError, match="HTTPS|credentials|unusual port"):
        bridge.resolve_product_id(url)


def test_trendyol_url_is_resolved_without_any_fetch(monkeypatch):
    def fail(url):
        raise AssertionError(f"must not fetch {url}")
    monkeypatch.setattr(bridge, "_follow_short_link_once", fail)
    assert bridge.resolve_product_id("https://www.trendyol.com/brand/product-p-123456") == "123456"


def test_foreign_host_is_rejected_without_any_fetch(monkeypatch):
    def fail(url):
        raise AssertionError(f"must not fetch {url}")
    monkeypatch.setattr(bridge, "_follow_short_link_once", fail)
    with pytest.raises(RuntimeError):
        bridge.resolve_product_id("https://169.254.169.254/latest/meta-data/x-p-123456")


def test_short_link_chain_is_followed_hop_by_hop(monkeypatch):
    hops = {
        "https://ty.gl/a": "https://ty.gl/b",
        "https://ty.gl/b": "https://www.trendyol.com/brand/product-p-555555",
    }
    monkeypatch.setattr(bridge, "_follow_short_link_once", lambda url: hops[url])
    assert bridge.resolve_product_id("https://ty.gl/a") == "555555"


def test_short_link_chain_through_adjust_tracker_resolves(monkeypatch):
    # Real chain seen in production: ty.gl -> Adjust tracker -> Trendyol product.
    hops = {
        "https://ty.gl/a": "https://p8zh.adj.st/?redirect=x",
        "https://p8zh.adj.st/?redirect=x": "https://www.trendyol.com/brand/product-p-777777",
    }
    monkeypatch.setattr(bridge, "_follow_short_link_once", lambda url: hops[url])
    assert bridge.resolve_product_id("https://ty.gl/a") == "777777"


def test_short_link_to_unknown_host_is_never_fetched(monkeypatch):
    fetched = []

    def fake_follow(url):
        fetched.append(url)
        return "https://evil.example/steal"

    monkeypatch.setattr(bridge, "_follow_short_link_once", fake_follow)
    with pytest.raises(RuntimeError, match="did not resolve to Trendyol"):
        bridge.resolve_product_id("https://ty.gl/a")
    assert fetched == ["https://ty.gl/a"]


def test_short_link_loop_is_bounded(monkeypatch):
    monkeypatch.setattr(bridge, "_follow_short_link_once", lambda url: "https://ty.gl/loop")
    with pytest.raises(RuntimeError, match="Too many redirects"):
        bridge.resolve_product_id("https://ty.gl/loop")


class _RedirectHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(302)
        self.send_header("Location", "/brand/product-p-777777")
        self.end_headers()

    def log_message(self, *args):
        pass


def test_one_hop_returns_location_instead_of_following_it():
    server = HTTPServer(("127.0.0.1", 0), _RedirectHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = f"http://127.0.0.1:{server.server_address[1]}/short"
        assert bridge._follow_short_link_once(url) == f"http://127.0.0.1:{server.server_address[1]}/brand/product-p-777777"
    finally:
        server.shutdown()
        server.server_close()


# ---- main(): scheduler secret and log hygiene ----------------------------------------

def _run_main(monkeypatch, capsys, products, edge_result=None, fail_product=None):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc-key")
    monkeypatch.setenv("SCHEDULER_SECRET", "sched-secret")
    monkeypatch.setattr(bridge.time, "sleep", lambda s: None)
    edge_calls = []

    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        if "/rest/v1/tracked_products" in url:
            if return_headers:
                total = len(products)
                end = len(products) - 1
                content_range = f"0-{end}/{total}" if total else "*/0"
                return 200, products, {"Content-Range": content_range}
            return 200, products
        edge_calls.append((url, dict(headers or {}), body))
        return 200, edge_result or {"ok": True, "target_met": False, "notified": False}

    def fake_details(product, country):
        if product == fail_product:
            raise RuntimeError("boom")
        return {"name": "Test", "price": {"current": 1000, "currency": "TRY"}}

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    monkeypatch.setattr(bridge, "product_details", fake_details)
    monkeypatch.setattr(bridge, "resolve_product_id", lambda url: url.rsplit("-p-", 1)[-1])
    code = bridge.main()
    out, err = capsys.readouterr()
    return code, edge_calls, out, err


def test_edge_call_carries_scheduler_secret(monkeypatch, capsys):
    uuid = "3f2504e0-4f89-11d3-9a0c-0305e82c3301"
    code, calls, out, err = _run_main(monkeypatch, capsys,
                                      [{"id": uuid, "title": "T", "url": "https://www.trendyol.com/x-p-1"}])
    assert code == 0
    assert calls and calls[0][1]["x-scheduler-secret"] == "sched-secret"


def test_error_log_never_contains_full_product_uuid(monkeypatch, capsys):
    uuid = "3f2504e0-4f89-11d3-9a0c-0305e82c3301"
    code, _, out, err = _run_main(monkeypatch, capsys,
                                  [{"id": uuid, "title": "T", "url": "https://www.trendyol.com/x-p-1"}],
                                  fail_product="1")
    assert code == 1
    assert uuid not in out and uuid not in err
    assert "product-ref" in err


def test_missing_scheduler_secret_stops_before_any_request(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc-key")
    monkeypatch.delenv("SCHEDULER_SECRET", raising=False)
    monkeypatch.setattr(bridge, "request_json", lambda *a, **k: pytest.fail("no request should be made"))
    with pytest.raises(RuntimeError, match="SCHEDULER_SECRET"):
        bridge.main()


# ---- Supabase keyset pagination ------------------------------------------------------

def _page_response(page, remaining):
    end = len(page) - 1
    total = "*" if remaining is None else remaining
    content_range = f"0-{end}/{total}" if page else f"*/{total}"
    return 200, page, {"Content-Range": content_range}


def test_fetch_tracked_products_uses_keyset_and_exact_count(monkeypatch):
    pages = [
        ([{"id": "a"}, {"id": "b"}], 5),
        ([{"id": "c"}, {"id": "d"}], None),
        ([{"id": "e"}], None),
    ]
    requests = []

    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        requests.append((url, dict(headers or {}), return_headers))
        return _page_response(*pages[len(requests) - 1])

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    products = bridge.fetch_tracked_products(
        "https://example.supabase.co",
        {"apikey": "key"},
        page_size=2,
    )

    assert [product["id"] for product in products] == ["a", "b", "c", "d", "e"]
    assert [r[1]["Range"] for r in requests] == ["0-1", "0-1", "0-1"]
    assert requests[0][1]["Prefer"] == "count=exact"
    assert all("Prefer" not in r[1] for r in requests[1:])
    assert "id=gt.b" in requests[1][0]
    assert "id=gt.d" in requests[2][0]
    assert all(r[2] is True for r in requests)


def test_fetch_tracked_products_continues_when_server_caps_page_below_requested(monkeypatch):
    # page_size=500 but the server max-rows is simulated as 200.
    pages = [
        ([{"id": f"{i:04d}"} for i in range(200)], 450),
        ([{"id": f"{i:04d}"} for i in range(200, 400)], None),
        ([{"id": f"{i:04d}"} for i in range(400, 450)], None),
    ]
    calls = []

    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        calls.append(url)
        return _page_response(*pages[len(calls) - 1])

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    products = bridge.fetch_tracked_products("https://example.supabase.co", {}, page_size=500)

    assert len(products) == 450
    assert products[0]["id"] == "0000"
    assert products[-1]["id"] == "0449"
    assert "id=gt.0199" in calls[1]
    assert "id=gt.0399" in calls[2]


def test_fetch_tracked_products_handles_empty_table(monkeypatch):
    calls = []

    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        calls.append(url)
        return _page_response([], 0)

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    assert bridge.fetch_tracked_products("https://example.supabase.co", {}, page_size=2) == []
    assert len(calls) == 1


def test_fetch_tracked_products_fails_closed_without_exact_content_range(monkeypatch):
    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        return 200, [{"id": "a"}], {"Content-Range": "0-0/*"}

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    with pytest.raises(RuntimeError, match="exact initial product count"):
        bridge.fetch_tracked_products("https://example.supabase.co", {}, page_size=2)


def test_fetch_tracked_products_rejects_empty_page_with_remaining_rows(monkeypatch):
    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        return _page_response([], 3)

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    with pytest.raises(RuntimeError, match="empty page"):
        bridge.fetch_tracked_products("https://example.supabase.co", {}, page_size=2)


def test_fetch_tracked_products_rejects_duplicate_or_unordered_ids(monkeypatch):
    pages = [([{"id": "b"}], 2), ([{"id": "b"}], None)]

    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        return _page_response(*pages.pop(0))

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    with pytest.raises(RuntimeError, match="duplicate or out-of-order"):
        bridge.fetch_tracked_products("https://example.supabase.co", {}, page_size=1)


@pytest.mark.parametrize("page_size", [0, -1, 1001, 1.5, True])
def test_fetch_tracked_products_rejects_invalid_page_size(page_size):
    with pytest.raises(ValueError, match="page_size"):
        bridge.fetch_tracked_products("https://example.supabase.co", {}, page_size=page_size)



def test_fetch_tracked_products_rejects_content_range_length_mismatch(monkeypatch):
    def fake_request_json(url, *, method="GET", headers=None, body=None, return_headers=False):
        return 200, [{"id": "a"}], {"Content-Range": "0-1/1"}

    monkeypatch.setattr(bridge, "request_json", fake_request_json)
    with pytest.raises(RuntimeError, match="does not match"):
        bridge.fetch_tracked_products("https://example.supabase.co", {}, page_size=2)


def test_select_seller_price_returns_main_offer_when_no_seller_is_selected():
    details = {"price": {"current": 100}, "merchant": {"id": 10}, "other_merchants": []}
    assert bridge.select_seller_price(details, None) == {"current": 100}


def test_select_seller_price_returns_requested_alternative_offer():
    details = {
        "price": {"current": 100},
        "merchant": {"id": 10},
        "other_merchants": [{"id": 20, "price": {"current": 90, "currency": "TRY"}}],
    }
    assert bridge.select_seller_price(details, "20") == {"current": 90, "currency": "TRY"}


def test_select_seller_price_fails_closed_when_offer_disappears():
    details = {"price": {"current": 100}, "merchant": {"id": 10}, "other_merchants": []}
    with pytest.raises(RuntimeError, match="no longer listed"):
        bridge.select_seller_price(details, "20")


def test_select_seller_price_does_not_fallback_when_offer_has_no_price():
    details = {"price": {"current": 100}, "merchant": {"id": 10}, "other_merchants": [{"id": 20, "price": {}}]}
    with pytest.raises(RuntimeError, match="no longer has a valid price"):
        bridge.select_seller_price(details, "20")