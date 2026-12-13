import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
  })[char]!);

const money = (value: number) =>
  new Intl.NumberFormat("az-AZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

async function sendTelegram(token: string, chatId: string, text: string) {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true) {
    throw new Error("Telegram mesajı göndərilmədi.");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    const chatId = Deno.env.get("TELEGRAM_CHAT_ID");
    if (!supabaseUrl || !serviceKey || !botToken || !chatId) {
      throw new Error("Server secrets are not configured.");
    }

    const body = await req.json();
    const productId = String(body.product_id ?? "").trim();
    const newPrice = Number(body.new_price_tl ?? body.price_tl);
    const suppliedTitle = String(body.title ?? "").trim();
    if (!productId || !Number.isFinite(newPrice) || newPrice <= 0) {
      return json({ ok: false, error: "product_id and a positive new_price_tl are required" }, 400);
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: product, error: readError } = await supabase
      .from("tracked_products")
      .select("id,title,url,current_price_tl,target_price_tl,tl_to_azn_rate,last_notified_price_tl")
      .eq("id", productId)
      .single();
    if (readError || !product) throw new Error("Tracked product was not found.");

    const oldPrice = product.current_price_tl == null ? null : Number(product.current_price_tl);
    const targetPrice = product.target_price_tl == null ? null : Number(product.target_price_tl);
    const rateValue = Number(product.tl_to_azn_rate);
    const rate = Number.isFinite(rateValue) && rateValue > 0 ? rateValue : 0.05;
    const priceAzn = newPrice * rate;
    const title = suppliedTitle || product.title || "Trendyol məhsulu";
    const url = product.url || "https://www.trendyol.com/";
    const changed = oldPrice !== null && oldPrice !== newPrice;
    const delta = oldPrice === null ? 0 : newPrice - oldPrice;
    const changePct = oldPrice && oldPrice > 0 ? Math.abs(delta / oldPrice) * 100 : 0;
    const targetMet = targetPrice !== null && newPrice <= targetPrice;
    const previouslyNotifiedTarget = product.last_notified_price_tl !== null &&
      product.last_notified_price_tl !== undefined &&
      Number(product.last_notified_price_tl) <= (targetPrice ?? -1);
    const targetAlert = targetMet && !previouslyNotifiedTarget;
    const significantChange = changed && changePct >= 3;
    const priceChangeAlert = significantChange && !targetAlert;

    // Record each successful observation for the dashboard's historical chart.
    const { error: historyError } = await supabase.from("price_history").insert({
      product_id: productId,
      price_tl: newPrice,
    });
    if (historyError) throw new Error("Price history could not be saved.");

    let notified = false;
    if (targetAlert) {
      const message =
        `🎯 <b>HƏDƏF QİYMƏTƏ ÇATILDI</b>\n\n` +
        `<b>${escapeHtml(title)}</b>\n\n` +
        `💰 Cari qiymət: <b>${money(newPrice)} TL</b> (≈ ${money(priceAzn)} AZN)\n` +
        `🏷 Hədəf qiymət: <b>${money(targetPrice!)} TL</b>\n` +
        (oldPrice !== null ? `📉 Əvvəlki qiymət: ${money(oldPrice)} TL\n` : "") +
        `\n<a href="${escapeHtml(url)}">Trendyol-da məhsula bax</a>`;
      await sendTelegram(botToken, chatId, message);
      notified = true;
    } else if (priceChangeAlert) {
      const down = delta < 0;
      const arrow = down ? "📉" : "📈";
      const direction = down ? "QİYMƏT AZALDI" : "QİYMƏT ARTDI";
      const signed = down ? "−" : "+";
      const message =
        `${arrow} <b>${direction}</b>\n\n` +
        `<b>${escapeHtml(title)}</b>\n\n` +
        `Əvvəlki qiymət: ${money(oldPrice!)} TL\n` +
        `Yeni qiymət: <b>${money(newPrice)} TL</b> (≈ ${money(priceAzn)} AZN)\n` +
        `Dəyişiklik: <b>${signed}${changePct.toFixed(1)}%</b>\n` +
        (targetPrice !== null ? `Hədəf qiymət: ${money(targetPrice)} TL\n` : "") +
        `\n<a href="${escapeHtml(url)}">Trendyol-da məhsula bax</a>`;
      await sendTelegram(botToken, chatId, message);
      notified = true;
    }

    // Persist the new state only after Telegram accepted the alert.
    // This gives alert delivery at-least-once semantics: a Telegram failure
    // leaves the old price in place so the next scheduled poll retries it.
    // A database failure after Telegram success can still cause a duplicate;
    // a durable outbox is the follow-up for stronger delivery guarantees.
    const update: Record<string, unknown> = {
      current_price_tl: newPrice,
      updated_at: new Date().toISOString(),
    };
    if (targetAlert) update.last_notified_price_tl = newPrice;
    if (!targetMet && product.last_notified_price_tl != null) {
      update.last_notified_price_tl = null;
    }
    const { error: updateError } = await supabase
      .from("tracked_products")
      .update(update)
      .eq("id", productId);
    if (updateError) throw new Error("Product price could not be updated.");

    return json({
      ok: true,
      product_id: productId,
      old_price_tl: oldPrice,
      new_price_tl: newPrice,
      price_azn: Number(priceAzn.toFixed(2)),
      target_price_tl: targetPrice,
      target_met: targetMet,
      change_percent: Number(changePct.toFixed(2)),
      filtered_below_3_percent: changed && changePct < 3 && !targetAlert,
      notified,
      notification_type: targetAlert ? "target" : priceChangeAlert ? "price_change" : null,
    });
  } catch (error) {
    console.error("check-price error:", error);
    return json({ ok: false, error: error instanceof Error ? error.message : "Internal error" }, 500);
  }
});
