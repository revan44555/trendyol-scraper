// Trendyol product-link validation. No I/O: the redirect-following part lives in index.ts.
import { AppError } from "./errors.ts";

export function isTrendyolHost(host: string) {
  return /(^|\.)trendyol\.(com|ae|sa)$/i.test(host);
}

// Trendyol short links may pass through Adjust before reaching the product page.
// Every redirect destination is revalidated before the next network request.
export function isShortLinkHost(host: string) {
  return host === "ty.gl" || host.endsWith(".ty.gl") ||
    host === "adj.st" || host.endsWith(".adj.st");
}

export function validateProductUrl(raw: string): { url: string; productId: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new AppError("Düzgün Trendyol məhsul linki daxil edin.");
  }
  if (parsed.protocol !== "https:" || (parsed.port && parsed.port !== "443") || parsed.username || parsed.password || !isTrendyolHost(parsed.hostname)) {
    throw new AppError("Yalnız HTTPS Trendyol məhsul linkləri qəbul edilir.");
  }

  if (/\/select-country\/?$/i.test(parsed.pathname)) {
    const nested = parsed.searchParams.get("cb") || parsed.searchParams.get("url");
    if (!nested) throw new AppError("Trendyol yönləndirmə linkində məhsul ünvanı yoxdur.");
    return validateProductUrl(nested);
  }

  const match = parsed.pathname.match(/-p-(\d{3,12})(?:\/|$)/i);
  if (!match) throw new AppError("Linkdə Trendyol məhsul ID-si tapılmadı.");
  parsed.hash = "";
  return { url: parsed.toString(), productId: match[1] };
}
