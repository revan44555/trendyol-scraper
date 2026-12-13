import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { AppError } from "./errors.ts";
import { isShortLinkHost, isTrendyolHost, validateProductUrl } from "./product_url.ts";
import { parseVariantOptions } from "./product_variants.ts";

const ALLOWED_ORIGIN = "https://revan44555.github.io";
const MAX_TARGET_PRICE_TL = 10_000_000;
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function resolveProductUrl(raw: string): Promise<{ url: string; productId: string }> {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new AppError("Düzgün Trendyol məhsul linki daxil edin.");
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:" || (parsed.port && parsed.port !== "443") || parsed.username || parsed.password) {
    throw new AppError("Yalnız HTTPS Trendyol məhsul linkləri qəbul edilir.");
  }
  if (isShortLinkHost(host)) {
    let target = parsed.toString();
    for (let hop = 0; hop < 5; hop++) {
      const current = new URL(target);
      const currentHost = current.hostname.toLowerCase();
      if ((current.port && current.port !== "443") || current.username || current.password || !(isShortLinkHost(currentHost) || isTrendyolHost(currentHost))) {
        throw new AppError("Qısa link etibarlı Trendyol ünvanına yönləndirmir.");
      }
      if (isTrendyolHost(currentHost)) return validateProductUrl(target);
      const response = await fetch(target, {
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; TrendyolPriceTracker/1.0)" },
      });
      const location = response.headers.get("location");
      if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
        throw new AppError("Trendyol qısa linki açıla bilmədi.", 502);
      }
      target = new URL(location, target).toString();
    }
    throw new AppError("Trendyol qısa linkində həddindən artıq yönləndirmə var.");
  }
  return validateProductUrl(raw);
}

function extractSharedProps(html: string) {
  const marker = 'window["__envoy__SHARED_PROPS"]=';
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const first = start + marker.length;
  if (html[first] !== "{") return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = first; i < html.length; i++) {
    const char = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(first, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function moneyValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value === "object" && "value" in value) {
    const nested = (value as { value?: unknown }).value;
    return typeof nested === "number" && Number.isFinite(nested) ? nested : null;
  }
  return null;
}

function imageUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let candidate = value.trim();
  if (candidate.startsWith("//")) candidate = "https:" + candidate;
  else if (candidate.startsWith("/")) candidate = "https://cdn.dsmcdn.com" + candidate;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || !/(^|\.)dsmcdn\.com$/i.test(parsed.hostname)) return null;
    return candidate.replace(/\/mnresize\/[^/]*\/[^/]*\//, "/");
  } catch {
    return null;
  }
}

async function fetchProduct(rawUrl: string) {
  const initial = await resolveProductUrl(rawUrl);
  let target = initial.url;
  let response: Response | null = null;

  for (let hop = 0; hop <= 5; hop++) {
    const parsed = new URL(target);
    if (parsed.protocol !== "https:" || (parsed.port && parsed.port !== "443") || parsed.username || parsed.password || !isTrendyolHost(parsed.hostname)) {
      throw new AppError("Trendyol yönləndirməsi etibarlı domenə aparmır.");
    }
    response = await fetch(target, {
      redirect: "manual",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; TrendyolPriceTracker/1.0)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.7",
      },
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === 5) throw new AppError("Trendyol yönləndirməsi tamamlanmadı.", 502);
      target = new URL(location, target).toString();
      continue;
    }
    break;
  }

  if (!response || !response.ok) {
    const status = response?.status ?? 502;
    throw new AppError(
      status === 404 ? "Trendyol məhsulu tapılmadı." : `Trendyol məhsul səhifəsi açıla bilmədi (HTTP ${status}).`,
      status === 404 ? 404 : 502,
    );
  }
  const finalUrl = new URL(response.url || target);
  if (finalUrl.protocol !== "https:" || (finalUrl.port && finalUrl.port !== "443") || finalUrl.username || finalUrl.password || !isTrendyolHost(finalUrl.hostname)) {
    throw new AppError("Trendyol cavabı etibarlı domenə aid deyil.", 502);
  }
  const html = await response.text();
  if (html.length > 5_000_000) throw new AppError("Məhsul səhifəsinin cavabı gözləniləndən böyükdür.");

  const props = extractSharedProps(html);
  const product = props?.product;
  if (!product || !product.id) throw new AppError("Məhsul məlumatı Trendyol səhifəsindən oxunmadı.");
  if (String(product.id) !== initial.productId) throw new AppError("Linkdəki məhsul ID-si ilə Trendyol-dan gələn məhsul uyğun gəlmir.");

  const listing = product.merchantListing && typeof product.merchantListing === "object"
    ? product.merchantListing : {};
  const winner = listing.winnerVariant && typeof listing.winnerVariant === "object"
    ? listing.winnerVariant : {};
  const mainPrice = winner.price && typeof winner.price === "object" ? winner.price : {};
  const mainPriceValue = moneyValue(mainPrice.discountedPrice) ?? moneyValue(mainPrice.sellingPrice);
  const mainMerchant = listing.merchant && typeof listing.merchant === "object" ? listing.merchant : {};
  const mainMerchantId = String(mainMerchant.id ?? "").trim();
  const rawOtherMerchants = Array.isArray(listing.otherMerchants) ? listing.otherMerchants : [];
  const offerPrice = (offer: Record<string, unknown>) => {
    const variants = Array.isArray(offer.variants) ? offer.variants : [];
    const firstVariant = variants.find((item) => item && typeof item === "object") as Record<string, unknown> | undefined;
    const price = offer.price && typeof offer.price === "object"
      ? offer.price as Record<string, unknown>
      : firstVariant?.price && typeof firstVariant.price === "object"
      ? firstVariant.price as Record<string, unknown>
      : {};
    const value = moneyValue(price.discountedPrice) ?? moneyValue(price.sellingPrice);
    const currency = String(price.currency || "TRY").toUpperCase();
    return currency === "TRY" || currency === "TL" ? value : null;
  };
  const sellerOffers: Array<{
    merchant_id: string;
    merchant_name: string;
    price_tl: number;
    selected: boolean;
    url: string;
  }> = [];
  if (mainMerchantId && mainPriceValue !== null && mainPriceValue > 0) {
    sellerOffers.push({
      merchant_id: mainMerchantId,
      merchant_name: String(mainMerchant.name || "Trendyol").slice(0, 160),
      price_tl: mainPriceValue,
      selected: false,
      url: "",
    });
  }
  for (const rawOffer of rawOtherMerchants) {
    if (!rawOffer || typeof rawOffer !== "object") continue;
    const offer = rawOffer as Record<string, unknown>;
    const merchantId = String(offer.id ?? "").trim();
    const price = offerPrice(offer);
    if (!/^\\d{1,20}$/.test(merchantId) || /^0+$/.test(merchantId) || price === null || price <= 0) continue;
    sellerOffers.push({
      merchant_id: merchantId,
      merchant_name: String(offer.name || "Satıcı").trim().slice(0, 160),
      price_tl: price,
      selected: false,
      url: "",
    });
  }
  const requestedMerchantId = new URL(initial.url).searchParams.get("merchantId")?.trim() || mainMerchantId;
  const selectedOffer = sellerOffers.find((offer) => offer.merchant_id === requestedMerchantId);
  if (!selectedOffer) {
    throw new AppError("Seçilmiş satıcı bu məhsul üçün artıq mövcud deyil.", 404);
  }
  selectedOffer.selected = true;
  const currentPrice = selectedOffer.price_tl;
  const selectedMerchantName = selectedOffer.merchant_name;
  const currency = "TRY";
  if (currentPrice === null || currentPrice <= 0) {
    throw new AppError("Məhsulun etibarlı cari qiyməti tapılmadı.");
  }

  const images = Array.isArray(product.images) ? product.images : [];
  const image = images.map(imageUrl).find(Boolean) || null;
  const canonicalMatch = html.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
  let canonical = finalUrl.toString();
  if (canonicalMatch) {
    try {
      const candidate = new URL(canonicalMatch[1], finalUrl);
      if (candidate.protocol === "https:" && isTrendyolHost(candidate.hostname)) canonical = candidate.toString();
    } catch { /* retain the validated final URL */ }
  }

  const canonicalUrl = new URL(canonical);
  canonicalUrl.searchParams.set("merchantId", requestedMerchantId);
  for (const offer of sellerOffers) {
    const offerUrl = new URL(canonical);
    offerUrl.searchParams.set("merchantId", offer.merchant_id);
    offer.url = offerUrl.toString();
  }

  return {
    trendyol_product_id: String(product.id),
    merchant_id: requestedMerchantId,
    merchant_name: selectedMerchantName,
    seller_offers: sellerOffers.slice(0, 20),
    title: String(product.name || "Trendyol məhsulu").trim().slice(0, 500),
    url: canonicalUrl.toString(),
    image_url: image,
    current_price_tl: currentPrice,
    currency,
    in_stock: selectedOffer.merchant_id === mainMerchantId ? Boolean(product.inStock) : true,
    product_group_id: product.productGroupId ? String(product.productGroupId) : null,
  };
}

async function fetchVariantOptions(productId: string, groupId: string) {
  if (!/^\d{1,20}$/.test(groupId) || /^0+$/.test(groupId)) return [];
  const endpoint = new URL(
    "https://apigw.trendyol.com/discovery-storefront-trproductgw-service/api/slicing-attributes/product-group/" +
      groupId + "/slicing-attributes",
  );
  endpoint.searchParams.set("contentId", productId);
  endpoint.searchParams.set("channelId", "1");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(endpoint, {
      headers: {
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        "Origin": "https://www.trendyol.com",
        "Referer": "https://www.trendyol.com/",
        "x-agentname": "web",
        "x-platform": "web",
        "Cookie": "storefrontId=1; countryCode=TR; language=tr; platform=web",
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Trendyol variant API HTTP " + response.status);
    return parseVariantOptions(await response.json());
  } catch (error) {
    // Variant discovery is optional: the main product preview remains usable.
    console.warn("Trendyol variant options unavailable:", error);
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && origin !== ALLOWED_ORIGIN && !origin.startsWith("http://localhost:")) {
      return new Response("Forbidden", { status: 403 });
    }
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  if (origin && origin !== ALLOWED_ORIGIN && !origin.startsWith("http://localhost:")) {
    return json({ ok: false, error: "Origin not allowed" }, 403);
  }

  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ ok: false, error: "Authentication required" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) throw new Error("Server configuration is incomplete.");

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ ok: false, error: "Invalid or expired session" }, 401);
    const userId = authData.user.id;

    const body = await req.json();
    const action = String(body.action || "");

    if (action === "telegram-link-unlink") {
      const { data, error } = await admin.from("telegram_chat_links")
        .delete().eq("user_id", userId).select("user_id").maybeSingle();
      if (error) throw error;
      return json({ ok: true, unlinked: Boolean(data) });
    }

    if (action === "telegram-link-status") {
      const { data, error } = await admin.from("telegram_chat_links")
        .select("telegram_username,first_name,linked_at")
        .eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return json({ ok: true, linked: Boolean(data), link: data || null });
    }

    if (action === "telegram-link-start") {
      const botUsername = (Deno.env.get("TELEGRAM_BOT_USERNAME") || "").replace(/^@/, "").trim();
      if (!/^[A-Za-z0-9_]{5,32}$/.test(botUsername)) {
        throw new AppError("Telegram bot username serverdə konfiqurasiya edilməyib.", 503);
      }
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const challenge = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(challenge));
      const tokenHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const { error } = await admin.from("telegram_link_tokens").upsert({
        user_id: userId,
        token_hash: tokenHash,
        expires_at: expiresAt,
        created_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw error;
      return json({
        ok: true,
        url: `https://t.me/${botUsername}?start=${challenge}`,
        expires_at: expiresAt,
      });
    }

    if (action === "preview") {
      const product = await fetchProduct(String(body.url || ""));
      const variants = product.product_group_id
        ? await fetchVariantOptions(product.trendyol_product_id, product.product_group_id)
        : [];
      return json({ ok: true, product: { ...product, variants } });
    }

    if (action === "create") {
      const targetPrice = Number(body.target_price_tl);
      const rate = Number(body.tl_to_azn_rate);
      if (!Number.isFinite(targetPrice) || targetPrice <= 0 || targetPrice > MAX_TARGET_PRICE_TL) {
        return json({ ok: false, error: "Hədəf qiymət 0 ilə 10000000 TL arasında olmalıdır." }, 400);
      }
      if (!Number.isFinite(rate) || rate <= 0 || rate > 10) {
        return json({ ok: false, error: "TL/AZN məzənnəsi etibarlı deyil." }, 400);
      }

      const product = await fetchProduct(String(body.url || ""));
      const { data: duplicate, error: duplicateError } = await admin
        .from("tracked_products").select("id")
        .eq("user_id", userId)
        .eq("trendyol_product_id", product.trendyol_product_id)
        .eq("merchant_id", product.merchant_id)
        .maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) return json({ ok: false, error: "Bu məhsul artıq izləmə siyahınızdadır." }, 409);

      const productId = crypto.randomUUID();
      const { error: insertError } = await admin.from("tracked_products").insert({
        id: productId,
        user_id: userId,
        trendyol_product_id: product.trendyol_product_id,
        merchant_id: product.merchant_id,
        merchant_name: product.merchant_name,
        title: product.title,
        url: product.url,
        image_url: product.image_url,
        current_price_tl: product.current_price_tl,
        target_price_tl: targetPrice,
        tl_to_azn_rate: rate,
        last_notified_price_tl: null,
        updated_at: new Date().toISOString(),
      });
      if (insertError) {
        // The pre-insert duplicate lookup is advisory; concurrent requests can
        // still race against the unique index. Convert that race into a conflict.
        if (insertError.code === "23505") {
          return json({ ok: false, error: "Bu məhsul artıq izləmə siyahınızdadır." }, 409);
        }
        throw insertError;
      }

      const { error: historyError } = await admin.from("price_history").insert({
        product_id: productId,
        price_tl: product.current_price_tl,
      });
      if (historyError) {
        await admin.from("tracked_products").delete().eq("id", productId).eq("user_id", userId);
        throw new AppError("Məhsulun ilkin qiymət tarixçəsi yazılmadı; əlavə etmə geri qaytarıldı.", 500);
      }
      return json({ ok: true, product: { ...product, id: productId, target_price_tl: targetPrice } }, 201);
    }

    const productId = String(body.id || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(productId)) {
      return json({ ok: false, error: "Məhsul identifikatoru düzgün deyil." }, 400);
    }

    if (action === "update") {
      const targetPrice = Number(body.target_price_tl);
      if (!Number.isFinite(targetPrice) || targetPrice <= 0 || targetPrice > MAX_TARGET_PRICE_TL) {
        return json({ ok: false, error: "Hədəf qiymət 0 ilə 10000000 TL arasında olmalıdır." }, 400);
      }
      const { data, error } = await admin.from("tracked_products")
        .select("id,target_price_tl,last_notified_price_tl")
        .eq("id", productId).eq("user_id", userId).maybeSingle();
      if (error) throw error;
      if (!data) return json({ ok: false, error: "Məhsul tapılmadı və ya bu hesaba aid deyil." }, 404);
      const update: Record<string, unknown> = {
        target_price_tl: targetPrice,
        updated_at: new Date().toISOString(),
      };
      if (Number(data.target_price_tl) !== targetPrice) update.last_notified_price_tl = null;
      const { data: updated, error: updateError } = await admin.from("tracked_products")
        .update(update)
        .eq("id", productId).eq("user_id", userId)
        .select("id,target_price_tl,last_notified_price_tl").maybeSingle();
      if (updateError) throw updateError;
      if (!updated) return json({ ok: false, error: "Məhsul tapılmadı və ya bu hesaba aid deyil." }, 404);
      return json({ ok: true, product: updated });
    }

    if (action === "delete") {
      const { data, error } = await admin.from("tracked_products")
        .delete().eq("id", productId).eq("user_id", userId)
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) return json({ ok: false, error: "Məhsul tapılmadı və ya bu hesaba aid deyil." }, 404);
      return json({ ok: true, deleted: true });
    }

    return json({ ok: false, error: "Unknown action" }, 400);
  } catch (error) {
    if (error instanceof AppError) return json({ ok: false, error: error.message }, error.status);
    console.error("manage-products error:", error);
    return json({ ok: false, error: "Daxili server xətası baş verdi." }, 500);
  }
});
