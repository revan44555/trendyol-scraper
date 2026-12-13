#!/usr/bin/env python3
"""Fetch current Trendyol TR prices and submit them to the existing Supabase Edge Function.

Required environment:
    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  -- read tracked products, call check-price
    SCHEDULER_SECRET                         -- shared secret sent as x-scheduler-secret;
                                                must match the check-price function secret
"""
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from trendyol.api import product_details

SHORT_LINK_HOSTS = ("ty.gl",)
# Trendyol short links hop through Adjust's tracking domain before reaching Trendyol.
# Only these two domain families are ever requested while expanding a link.
FOLLOWABLE_REDIRECT_HOSTS = ("ty.gl", "adj.st")
REDIRECT_CODES = {301, 302, 303, 307, 308}
MAX_SHORT_LINK_HOPS = 5
USER_AGENT = "Mozilla/5.0 (compatible; TrendyolPriceTracker/1.0)"


def required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value.rstrip("/") if name == "SUPABASE_URL" else value


def request_json(
    url: str,
    *,
    method: str = "GET",
    headers=None,
    body=None,
    return_headers: bool = False,
):
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            raw = response.read().decode("utf-8")
            payload = json.loads(raw) if raw else {}
            if return_headers:
                return response.status, payload, dict(response.headers.items())
            return response.status, payload
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code}: {raw[:1000]}") from None
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Network error: {exc.reason}") from None


def _parse_content_range(response_headers: dict):
    """Return (returned_row_count, exact_total_or_none) from PostgREST headers."""
    content_range = next(
        (value for key, value in response_headers.items() if key.lower() == "content-range"),
        None,
    )
    match = re.fullmatch(
        r"(?:(\d+)-(\d+)|\*)/(\d+|\*)",
        str(content_range or "").strip(),
    )
    if not match:
        raise RuntimeError(
            "Supabase response did not include a valid Content-Range header; "
            "refusing to silently skip tracked products."
        )

    first, last, total = match.groups()
    if first is None:
        returned_count = 0
    else:
        returned_count = int(last) - int(first) + 1
        if int(first) != 0:
            raise RuntimeError("Supabase returned an unexpected range for a keyset page.")
    exact_total = int(total) if total != "*" else None
    return returned_count, exact_total


def fetch_tracked_products(supabase_url: str, headers: dict, page_size: int = 500) -> list:
    """Fetch tracked products using keyset pagination and PostgREST range validation.

    The first request asks for an exact count. Later pages use id > last_id and
    reuse that initial count, avoiding a costly exact COUNT over the remaining
    table on every page. Content-Range is validated on every response so a
    server-side max-rows cap cannot be mistaken for the end of the result set.

    Keyset pagination avoids offset shifts when earlier rows are deleted. This
    is not a transactionally consistent database snapshot: concurrent changes
    can still make the scan fail, in which case it fails closed for a retry.
    """
    if type(page_size) is not int or page_size < 1 or page_size > 1000:
        raise ValueError("page_size must be an integer between 1 and 1000")

    base_query = {
        "select": "id,title,url,merchant_id,merchant_name",
        "url": "not.is.null",
        "order": "id.asc",
    }
    products = []
    last_id = None
    seen_ids = set()
    initial_total = None

    while True:
        query = dict(base_query)
        if last_id is not None:
            query["id"] = f"gt.{last_id}"
        products_url = (
            f"{supabase_url}/rest/v1/tracked_products?"
            f"{urllib.parse.urlencode(query)}"
        )
        page_headers = {
            **headers,
            "Range-Unit": "items",
            "Range": f"0-{page_size - 1}",
        }
        if initial_total is None:
            page_headers["Prefer"] = "count=exact"
        else:
            page_headers.pop("Prefer", None)

        _, page, response_headers = request_json(
            products_url,
            headers=page_headers,
            return_headers=True,
        )
        if not isinstance(page, list):
            raise RuntimeError("Supabase did not return a product list.")

        range_count, exact_total = _parse_content_range(response_headers)
        if range_count != len(page):
            raise RuntimeError(
                "Supabase Content-Range does not match the number of returned products."
            )
        if initial_total is None:
            if exact_total is None:
                raise RuntimeError(
                    "Supabase did not return an exact initial product count; "
                    "refusing to start an incomplete scan."
                )
            initial_total = exact_total

        if not page:
            if len(products) < initial_total:
                raise RuntimeError(
                    "Supabase returned an empty page before all initially counted products "
                    "were fetched; the table may have changed during pagination."
                )
            break

        for product in page:
            if not isinstance(product, dict):
                raise RuntimeError("Supabase returned a malformed tracked-product row.")
            product_id = product.get("id")
            if not isinstance(product_id, str) or not product_id:
                raise RuntimeError("Supabase returned a tracked product without a valid ID.")
            if product_id in seen_ids or (last_id is not None and product_id <= last_id):
                raise RuntimeError("Supabase pagination returned a duplicate or out-of-order product ID.")
            seen_ids.add(product_id)
            last_id = product_id
            products.append(product)

        if len(products) >= initial_total:
            break

    return products


def select_seller_price(details: dict, merchant_id: str | None) -> dict | None:
    """Select the tracked seller price, failing closed if the seller disappeared."""
    if not merchant_id:
        return details.get("price") if isinstance(details, dict) else None

    main_merchant = details.get("merchant") if isinstance(details.get("merchant"), dict) else {}
    if str(main_merchant.get("id") or "") == str(merchant_id):
        return details.get("price") if isinstance(details.get("price"), dict) else None

    offers = details.get("other_merchants") if isinstance(details.get("other_merchants"), list) else []
    for offer in offers:
        if isinstance(offer, dict) and str(offer.get("id") or "") == str(merchant_id):
            price = offer.get("price")
            if isinstance(price, dict) and price.get("current") is not None:
                return price
            raise RuntimeError("Selected seller no longer has a valid price.")
    raise RuntimeError("Selected seller is no longer listed for this product.")

def log_ref(product_id: str) -> str:
    """A short, non-reversible reference for log lines. Full UUIDs must not appear in
    CI logs: the repository is public and its Actions logs are readable by anyone."""
    return "product-ref " + hashlib.sha256(product_id.encode("utf-8")).hexdigest()[:8]


def extract_product_id(url: str) -> str:
    """Extract the numeric Trendyol product ID from a product or country redirect URL."""
    candidate = url.strip()

    for _ in range(4):
        if candidate.startswith("/"):
            candidate = "https://www.trendyol.com" + candidate
        elif candidate.startswith("//"):
            candidate = "https:" + candidate
        parsed = urllib.parse.urlparse(candidate)
        host = (parsed.hostname or "").lower()
        if parsed.scheme not in ("http", "https") or not host:
            raise RuntimeError("Product URL must be a valid HTTP(S) URL.")
        if host != "trendyol.com" and not host.endswith(".trendyol.com"):
            raise RuntimeError(f"URL did not resolve to Trendyol (host: {host}).")

        if parsed.path.rstrip("/").endswith("/select-country"):
            params = urllib.parse.parse_qs(parsed.query)
            nested = params.get("cb") or params.get("url") or []
            if not nested:
                raise RuntimeError("Trendyol country-selection page has no cb product URL.")
            candidate = nested[0].strip()
            continue

        match = re.search(r"-p-(\d+)(?:/|$)", parsed.path)
        if match:
            return match.group(1)

        # Some redirect parameters contain an encoded product URL rather than a path.
        decoded = urllib.parse.unquote(candidate)
        if decoded != candidate:
            candidate = decoded
            continue
        raise RuntimeError(f"Could not find a Trendyol product ID in path: {parsed.path}")

    raise RuntimeError("Too many nested Trendyol country-selection redirects.")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Stop urllib from following redirects on its own: each hop is checked first."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def _is_short_link_host(host: str) -> bool:
    return any(host == h or host.endswith("." + h) for h in FOLLOWABLE_REDIRECT_HOSTS)


def _follow_short_link_once(url: str) -> str:
    """One hop of a short link: the Location it redirects to. Only ever called for a
    FOLLOWABLE_REDIRECT_HOSTS URL, so no other host is contacted."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT}, method="GET")
    try:
        with _OPENER.open(req, timeout=30):
            raise RuntimeError("Short link did not redirect to a Trendyol product.")
    except urllib.error.HTTPError as exc:
        if exc.code not in REDIRECT_CODES:
            raise RuntimeError(f"Could not expand Trendyol short link (HTTP {exc.code}).") from None
        location = exc.headers.get("Location")
        if not location:
            raise RuntimeError("Short link redirect has no Location header.") from None
        return urllib.parse.urljoin(url, location)
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Could not expand Trendyol short link: {exc.reason}") from None


def resolve_product_id(url: str) -> str:
    """Expand ty.gl short links hop by hop, then return the numeric Trendyol product ID."""
    target = url
    for _ in range(MAX_SHORT_LINK_HOPS + 1):
        parsed = urllib.parse.urlparse(target)
        host = (parsed.hostname or "").lower()
        if parsed.scheme not in ("http", "https") or not host:
            raise RuntimeError("Product URL must be a valid HTTP(S) URL.")
        allowed_ports = {"http": {None, 80}, "https": {None, 443}}
        if parsed.port not in allowed_ports[parsed.scheme] or parsed.username or parsed.password:
            raise RuntimeError("Product URL must not contain credentials or use an unusual port.")
        if _is_short_link_host(host) and parsed.scheme != "https":
            raise RuntimeError("Trendyol short links must use HTTPS.")
        if not _is_short_link_host(host):
            # Trendyol (or anything else): extract_product_id validates the host and
            # never fetches anything, so a non-Trendyol URL cannot be requested here.
            return extract_product_id(target)
        target = _follow_short_link_once(target)
    raise RuntimeError("Too many redirects while expanding a Trendyol short link.")


def main() -> int:
    supabase_url = required_env("SUPABASE_URL")
    service_key = required_env("SUPABASE_SERVICE_ROLE_KEY")
    scheduler_secret = required_env("SCHEDULER_SECRET")

    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Accept": "application/json",
    }
    products = fetch_tracked_products(supabase_url, headers)

    if not products:
        print("No tracked products with a URL were found.")
        return 0

    edge_url = f"{supabase_url}/functions/v1/check-price"
    edge_headers = {**headers, "Content-Type": "application/json", "x-scheduler-secret": scheduler_secret}
    failures = 0
    processed = 0

    for product in products:
        product_id = str(product.get("id") or "").strip()
        product_url = str(product.get("url") or "").strip()
        title = str(product.get("title") or "").strip()
        if not product_id or not product_url:
            print("SKIP: a row is missing its ID or product URL.")
            failures += 1
            continue

        try:
            product_id_from_url = resolve_product_id(product_url)
            details = product_details(product=product_id_from_url, country="TR")
            price_info = select_seller_price(details, product.get("merchant_id"))
            if not isinstance(price_info, dict):
                raise RuntimeError("Scraper response has no price object for the tracked seller.")

            currency = str(price_info.get("currency") or "").upper()
            current_price = price_info.get("current")
            if currency not in ("TRY", "TL"):
                raise RuntimeError(f"Unexpected currency from TR storefront: {currency or 'missing'}")
            if isinstance(current_price, bool) or not isinstance(current_price, (int, float)) or current_price <= 0:
                raise RuntimeError(f"Invalid current price: {current_price!r}")

            payload = {
                "product_id": product_id,
                "new_price_tl": float(current_price),
                "title": str(details.get("name") or title or "Trendyol məhsulu"),
            }
            _, result = request_json(edge_url, method="POST", headers=edge_headers, body=payload)
            if not isinstance(result, dict) or result.get("ok") is not True:
                raise RuntimeError(f"check-price returned an unexpected response: {result}")

            processed += 1
            print(
                f"OK: {payload['title']} | {current_price} TL | "
                f"target_met={result.get('target_met')} | notified={result.get('notified')}"
            )
        except Exception as exc:
            failures += 1
            print(f"ERROR for {log_ref(product_id)}: {exc}", file=sys.stderr)
        time.sleep(2)

    print(f"Finished: {processed} product(s) checked; {failures} failure(s).")
    return 1 if failures else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"FATAL: {exc}", file=sys.stderr)
        raise SystemExit(1)
