import { equal, match } from "node:assert/strict";
import { missingRecordError } from "./product_page.ts";

Deno.test("a country-selection bounce gets its own message", () => {
  const error = missingRecordError("/en/select-country", "<html><title>Select</title></html>");
  equal(error.status, 502);
  match(error.message, /Türkiyə mağazasını/);
});

Deno.test("an anti-bot interstitial is named as a block", () => {
  const error = missingRecordError("/product", "<html><title>Just a moment...</title><div id=\"cf-chl\"></div></html>");
  equal(error.status, 502);
  match(error.message, /bloklayıb/);
});

Deno.test("a plain page without a record keeps the generic message", () => {
  const error = missingRecordError("/some-product-p-1", "<html><body>no props</body></html>");
  equal(error.status, 400);
  match(error.message, /oxunmadı/);
});
