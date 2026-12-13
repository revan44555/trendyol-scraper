import { deepEqual, throws } from "node:assert/strict";
import { isShortLinkHost, validateProductUrl } from "./product_url.ts";

Deno.test("accepts a standard Trendyol product link", () => {
  deepEqual(validateProductUrl("https://www.trendyol.com/brand/product-p-123456?boutiqueId=1#x"), {
    url: "https://www.trendyol.com/brand/product-p-123456?boutiqueId=1",
    productId: "123456",
  });
});

Deno.test("accepts the regional Trendyol hosts", () => {
  deepEqual(validateProductUrl("https://www.trendyol.ae/x/y-p-7654321").productId, "7654321");
  deepEqual(validateProductUrl("https://www.trendyol.sa/x/y-p-7654321").productId, "7654321");
});

Deno.test("unwraps a country-selection redirect", () => {
  const inner = encodeURIComponent("https://www.trendyol.com/brand/product-p-987654");
  deepEqual(validateProductUrl(`https://www.trendyol.com/select-country?cb=${inner}`).productId, "987654");
});

Deno.test("rejects lookalike and foreign hosts", () => {
  for (const url of [
    "https://trendyol.com.evil.example/x-p-123456",
    "https://eviltrendyol.com/x-p-123456",
    "https://169.254.169.254/x-p-123456",
    "https://ty.gl/abc",
  ]) {
    throws(() => validateProductUrl(url), /Yalnız HTTPS|Trendyol/, url);
  }
});

Deno.test("rejects http, unusual ports and links without a product id", () => {
  throws(() => validateProductUrl("http://www.trendyol.com/x-p-123456"));
  throws(() => validateProductUrl("https://www.trendyol.com:8443/x-p-123456"));
  throws(() => validateProductUrl("https://user:pass@www.trendyol.com/x-p-123456"));
  throws(() => validateProductUrl("https://www.trendyol.com/brand/no-id"));
  throws(() => validateProductUrl("not a url"));
});


Deno.test("allows only the expected short-link redirect domains", () => {
  for (const host of ["ty.gl", "go.ty.gl", "adj.st", "track.adj.st"]) {
    if (!isShortLinkHost(host)) throw new Error(`Expected ${host} to be allowed`);
  }
  for (const host of ["evil.example", "adj.st.evil.example", "notty.gl"]) {
    if (isShortLinkHost(host)) throw new Error(`Unexpectedly allowed ${host}`);
  }
});
