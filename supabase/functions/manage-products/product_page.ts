// Diagnosis of a Trendyol product page that carries no product record.
// Pure: no I/O, so it is covered by product_page_test.ts.
import { AppError } from "./errors.ts";

// Markers of an anti-bot interstitial (the same list the Python scraper uses).
const CHALLENGE_MARKERS = [
  "just a moment", "attention required", "cf-chl", "challenge-platform", "sorry, you have been blocked",
];

/**
 * The error for a page that answered 200 but has no window["__envoy__SHARED_PROPS"].
 * A storefront bounce and an anti-bot page look the same to the parser, so name
 * the cause when it is visible; otherwise keep the generic message.
 */
export function missingRecordError(finalPath: string, html: string): AppError {
  if (finalPath.includes("select-country")) {
    return new AppError("Trendyol Türkiyə mağazasını açmadı. Bir az sonra yenidən cəhd edin.", 502);
  }
  const head = html.slice(0, 4000).toLowerCase();
  if (CHALLENGE_MARKERS.some((marker) => head.includes(marker))) {
    return new AppError("Trendyol sorğunu yoxlama səhifəsi ilə bloklayıb. Bir az sonra yenidən cəhd edin.", 502);
  }
  return new AppError("Məhsul məlumatı Trendyol səhifəsindən oxunmadı.");
}
