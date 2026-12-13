#!/usr/bin/env python3
"""Fetch current Trendyol TR prices and submit them to the existing Supabase Edge Function."""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from trendyol.api import product_details


def required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value.rstrip("/") if name == "SUPABASE_URL" else value


def request_json(url: str, *, method: str = "GET", headers=None, body=None):
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            raw = response.read().decode("utf-8")
            return response.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code}: {raw[:1000]}") from None
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Network error: {exc.reason}") from None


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
            product_id = match.group(1)
            print(f"Extracted Trendyol product ID: {product_id}")
            return product_id

        # Some redirect parameters contain an encoded product URL rather than a path.
        decoded = urllib.parse.unquote(candidate)
        if decoded != candidate:
            candidate = decoded
            continue
        raise RuntimeError(f"Could not find a Trendyol product ID in path: {parsed.path}")

    raise RuntimeError("Too many nested Trendyol country-selection redirects.")


def resolve_product_id(url: str) -> str:
    """Expand ty.gl short links, then return the numeric Trendyol product ID."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or not host:
        raise RuntimeError("Product URL must be a valid HTTP(S) URL.")

    if host == "ty.gl" or host.endswith(".ty.gl"):
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "Mozilla/5.0 (compatible; TrendyolPriceTracker/1.0)"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as response:
                final_url = response.geturl()
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"Could not expand Trendyol short link (HTTP {exc.code}).") from None
        except urllib.error.URLError as exc:
            raise RuntimeError(f"Could not expand Trendyol short link: {exc.reason}") from None
        return extract_product_id(final_url)

    return extract_product_id(url)


def main() -> int:
    supabase_url = required_env("SUPABASE_URL")
    service_key = required_env("SUPABASE_SERVICE_ROLE_KEY")

    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Accept": "application/json",
    }
    query = urllib.parse.urlencode({
        "select": "id,title,url",
        "url": "not.is.null",
        "order": "id.asc",
    })
    products_url = f"{supabase_url}/rest/v1/tracked_products?{query}"
    _, products = request_json(products_url, headers=headers)

    if not isinstance(products, list):
        raise RuntimeError("Supabase did not return a product list.")
    if not products:
        print("No tracked products with a URL were found.")
        return 0

    edge_url = f"{supabase_url}/functions/v1/check-price"
    edge_headers = {**headers, "Content-Type": "application/json"}
    failures = 0
    processed = 0

    for product in products:
        product_id = str(product.get("id") or "").strip()
        product_url = str(product.get("url") or "").strip()
        title = str(product.get("title") or "").strip()
        if not product_id or not product_url:
            print("SKIP: a row is missing its UUID or product URL.")
            failures += 1
            continue

        try:
            product_id_from_url = resolve_product_id(product_url)
            details = product_details(product=product_id_from_url, country="TR")
            price_info = details.get("price") if isinstance(details, dict) else None
            if not isinstance(price_info, dict):
                raise RuntimeError("Scraper response has no price object.")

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
            print(f"ERROR for product UUID {product_id}: {exc}", file=sys.stderr)
        time.sleep(2)

    print(f"Finished: {processed} product(s) checked; {failures} failure(s).")
    return 1 if failures else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"FATAL: {exc}", file=sys.stderr)
        raise SystemExit(1)
