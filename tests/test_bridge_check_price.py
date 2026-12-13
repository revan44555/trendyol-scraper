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
