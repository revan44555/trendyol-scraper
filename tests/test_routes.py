import json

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
