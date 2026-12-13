"""The 14 Trendyol endpoints, served with and without the /trendyol prefix.

Each request is validated by its schema in trendyol/schemas.py (unknown or
invalid parameters return HTTP 400), then answered by trendyol/api.py.
Paged endpoints return count / per_page / current_page / total_pages /
next / previous alongside the results.
"""
import hashlib
import hmac
import json
import logging
import math
import threading
import time
import uuid
from urllib.parse import urlencode

from bottle import HTTPResponse, hook, request, response, route

import config
from schema_fields import load_query
from scraper_errors import BadRequest, NotFound, Unavailable
from trendyol import api, schemas


log = logging.getLogger("trendyol-scraper")
_rate_limit_lock = threading.Lock()
_request_times = {}
_redis_client_lock = threading.Lock()
_redis_client = None
_redis_client_url = None

_REDIS_RATE_LIMIT_SCRIPT = """
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if count >= limit then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local retry = math.max(1, math.ceil((tonumber(oldest[2]) + window - now) / 1000))
  return {0, retry}
end
redis.call('ZADD', KEYS[1], now, member)
redis.call('PEXPIRE', KEYS[1], window)
return {1, 0}
"""


def _get_redis_client():
    """Create one lazy Redis client per configured URL."""
    global _redis_client, _redis_client_url
    url = config.RATE_LIMIT_REDIS_URL
    if not url:
        return None
    with _redis_client_lock:
        if _redis_client is None or _redis_client_url != url:
            from redis import Redis

            _redis_client = Redis.from_url(
                url,
                decode_responses=True,
                socket_connect_timeout=1,
                socket_timeout=1,
                health_check_interval=30,
            )
            _redis_client_url = url
        return _redis_client


def _redis_rate_limit(client, remote_addr, limit, window):
    """Apply a shared sliding-window limit using wall-clock epoch time."""
    # Unlike time.monotonic(), epoch time is comparable across API instances.
    timestamp_ms = int(time.time() * 1000)
    client_hash = hashlib.sha256((remote_addr or "unknown").encode("utf-8")).hexdigest()
    key = f"trendyol-scraper:rate-limit:{client_hash}"
    allowed, retry_after = client.eval(
        _REDIS_RATE_LIMIT_SCRIPT,
        1,
        key,
        timestamp_ms,
        window * 1000,
        limit,
        uuid.uuid4().hex,
    )
    if int(allowed) == 0:
        return 429, {"Retry-After": str(max(1, int(retry_after)))}, {"error": "rate limit exceeded"}
    return None


def _request_guard(path, remote_addr, authorization, now=None):
    """Return an HTTP error tuple or None. Health endpoints remain public."""
    if path in ("/", "/health"):
        return None

    now = time.monotonic() if now is None else now
    window = config.RATE_LIMIT_WINDOW_SECONDS
    limit = config.RATE_LIMIT_REQUESTS
    client = remote_addr or "unknown"

    # Apply the limit before checking credentials so invalid keys are also throttled.
    if config.RATE_LIMIT_REDIS_URL:
        try:
            shared_error = _redis_rate_limit(
                _get_redis_client(), client, limit, window
            )
        except Exception:
            # Do not silently fall back to a per-process limiter: that would make
            # a configured shared limit appear active while weakening it.
            log.exception("shared rate limiter unavailable")
            return 503, {"Retry-After": "5"}, {"error": "rate limiter unavailable"}
        if shared_error:
            return shared_error
    else:
        with _rate_limit_lock:
            recent = [stamp for stamp in _request_times.get(client, []) if now - stamp < window]
            if len(recent) >= limit:
                retry_after = max(1, math.ceil(window - (now - recent[0])))
                _request_times[client] = recent
                return 429, {"Retry-After": str(retry_after)}, {"error": "rate limit exceeded"}
            recent.append(now)
            _request_times[client] = recent
            # Bound memory if clients send many distinct source addresses.
            if len(_request_times) > 10000:
                cutoff = now - window
                for key in list(_request_times):
                    kept = [stamp for stamp in _request_times[key] if stamp > cutoff]
                    if kept:
                        _request_times[key] = kept
                    else:
                        _request_times.pop(key, None)

    expected = config.API_KEY
    if expected:
        supplied = ""
        if isinstance(authorization, str) and authorization.startswith("Bearer "):
            supplied = authorization[7:]
        if not supplied or not hmac.compare_digest(
            supplied.encode("utf-8"), expected.encode("utf-8")
        ):
            return 401, {"WWW-Authenticate": "Bearer"}, {"error": "unauthorized"}
    return None


@hook("before_request")
def protect_api():
    error = _request_guard(
        request.path,
        request.environ.get("REMOTE_ADDR", ""),
        request.get_header("Authorization", ""),
    )
    if error:
        status, headers, payload = error
        raise HTTPResponse(
            body=json.dumps(payload, ensure_ascii=False),
            status=status,
            headers={"Content-Type": "application/json", **headers},
        )


def json_response(data, status=200):
    response.status = status
    response.content_type = "application/json"
    return json.dumps(data, ensure_ascii=False)


def query_dict():
    """The request query as unicode strings (bottle 0.12's .get() hands back
    latin-1 decoded bytes, so a UTF-8 "Kadın" would arrive mangled)."""
    return {key: request.query.getunicode(key) for key in request.query.keys()}


def _as_int(value, default=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _page_link(params, page):
    if not page:
        return None
    query = {k: v for k, v in params.items() if v not in (None, "")}
    query["page"] = page
    parts = request.urlparts
    return f"{parts.scheme}://{parts.netloc}{parts.path}?{urlencode(query)}"


def paginate(result, raw_params):
    """Lift the pagination block into the top-level API response."""
    pagination = result.pop("pagination", None) or {}
    page = _as_int(pagination.get("page")) or _as_int(raw_params.get("page")) or 1
    if "has_next" in pagination:
        has_next = bool(pagination["has_next"])
        total_pages = pagination.get("total_pages")
        if total_pages is not None:
            total_pages = _as_int(total_pages, None)
    else:
        total_pages = max(_as_int(pagination.get("total_pages")), 0)
        has_next = page < total_pages
    out = {
        "count": pagination.get("total_count"),
        "per_page": pagination.get("items_per_page"),
        "current_page": page,
        "total_pages": total_pages,
        "next": _page_link(raw_params, page + 1 if has_next else None),
        "previous": _page_link(raw_params, page - 1 if page > 1 else None),
    }
    out.update(result)
    return out


def call(path, schema, fn, paginated):
    """Validate -> run -> map errors to stable HTTP responses."""
    raw = query_dict()
    data, error = load_query(schema, raw)
    if error:
        return json_response(error, 400)
    try:
        result = fn(**data)
    except ValueError as e:
        return json_response({"error": str(e)}, 400)
    except BadRequest as e:
        return json_response({"error": f"trendyol rejected the request: {e}"}, 400)
    except NotFound as e:
        return json_response({"error": str(e) or "not found"}, 404)
    except Unavailable as e:
        response.status = 503
        response.set_header("Retry-After", str(max(1, int(getattr(e, "retry_after", 120)))))
        return json_response({"error": str(e) or "temporarily unavailable"}, 503)
    except Exception:
        log.exception("trendyol %s failed", path.strip("/"))
        return json_response({"error": f"trendyol {path.strip('/')} failed"}, 500)
    if paginated:
        result = paginate(result, raw)
    return json_response(result)


ENDPOINTS = [
    ("/products/details", schemas.ProductSchema, api.product_details, False),
    ("/products/search", schemas.ProductsSearchSchema, api.products_search, True),
    ("/products/reviews", schemas.ProductReviewsSchema, api.product_reviews, True),
    ("/products/questions", schemas.ProductQuestionsSchema, api.product_questions, True),
    ("/products/variants", schemas.ProductSchema, api.product_variants, False),
    ("/products/similar", schemas.ProductSimilarSchema, api.product_similar, True),
    ("/categories/list", schemas.CountrySchema, api.categories_list, False),
    ("/categories/products", schemas.CategoryProductsSchema, api.categories_products, True),
    ("/brands/products", schemas.BrandProductsSchema, api.brands_products, True),
    ("/stores/details", schemas.StoreSchema, api.store_details, False),
    ("/stores/products", schemas.StoreProductsSchema, api.store_products, True),
    ("/stores/reviews", schemas.StoreReviewsSchema, api.store_reviews, True),
    ("/rankings/categories", schemas.CountrySchema, api.rankings_categories, False),
    ("/rankings/products", schemas.RankingsSchema, api.rankings_products, True),
]


def mount(path, schema, fn, paginated):
    """Serve one endpoint at /path and /trendyol/path."""
    def handler():
        return call(path, schema, fn, paginated)
    handler.__name__ = "trendyol_" + path.strip("/").replace("/", "_")
    route(path, method="GET")(handler)
    route("/trendyol" + path, method="GET")(handler)


for _path, _schema, _fn, _paginated in ENDPOINTS:
    mount(_path, _schema, _fn, _paginated)


@route("/", method="GET")
@route("/health", method="GET")
def health():
    return json_response({"status": "ok", "endpoints": [p for p, *_ in ENDPOINTS]})
