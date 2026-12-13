import { equal as assertEquals } from "node:assert/strict";
import { parseSellerOffers } from "./product_sellers.ts";

Deno.test("seller offers include the winner and alternatives with independent prices", () => {
  const offers = parseSellerOffers({
    merchant: { id: 968, name: "Trendyol" },
    winnerVariant: {
      price: {
        currency: "TRY",
        discountedPrice: { value: 62000 },
        sellingPrice: { value: 62500 },
      },
    },
    otherMerchants: [
      {
        id: 275331,
        name: "MediaMarkt",
        variants: [{ inStock: true, price: { currency: "TRY", discountedPrice: { value: 60000 } } }],
      },
      {
        id: 522362,
        name: "Referans Bilişim",
        price: { currency: "TRY", discountedPrice: { value: 62899 } },
        variants: [{ inStock: true }],
      },
      { id: 333333, name: "Fallback Seller", price: { currency: "TRY", discountedPrice: { value: 0 }, sellingPrice: { value: 130 } } },
      { id: 275331, name: "Duplicate", price: { discountedPrice: { value: 1 } } },
      { id: "bad", name: "Invalid", price: { discountedPrice: { value: 1 } } },
      { id: 888, name: "Foreign currency", price: { currency: "USD", discountedPrice: { value: 50 } } },
    ],
  }, true);

  assertEquals(offers.length, 4);
  assertEquals(offers[0].merchant_id, "968");
  assertEquals(offers[0].price_tl, 62000);
  assertEquals(offers[1].merchant_id, "275331");
  assertEquals(offers[1].price_tl, 60000);
  assertEquals(offers[1].in_stock, true);
  assertEquals(offers[2].merchant_name, "Referans Bilişim");
  assertEquals(offers[2].price_tl, 62899);
  assertEquals(offers[3].price_tl, 130);
});

Deno.test("seller parser rejects missing prices and non-numeric seller IDs", () => {
  const offers = parseSellerOffers({
    merchant: { id: "bad", name: "Invalid" },
    winnerVariant: { price: { currency: "TRY", discountedPrice: { value: 0 } } },
    otherMerchants: [
      { id: 0, price: { discountedPrice: { value: 20 } } },
      { id: 2, price: { currency: "USD", discountedPrice: { value: 20 } } },
      { id: 3, price: {} },
    ],
  }, false);
  assertEquals(offers.length, 0);
});

Deno.test("seller parser caps offers and keeps stock status", () => {
  const otherMerchants = Array.from({ length: 30 }, (_, index) => ({
    id: index + 1,
    name: "Seller " + index,
    variants: [{ inStock: false, price: { currency: "TRY", sellingPrice: { value: 100 + index } } }],
  }));
  const offers = parseSellerOffers({
    merchant: { id: 999, name: "Winner" },
    winnerVariant: { price: { currency: "TRY", discountedPrice: { value: 99 } } },
    otherMerchants,
  }, true);
  assertEquals(offers.length, 20);
  assertEquals(offers[1].in_stock, false);
});
