// Called only by the scheduled GitHub Actions bridge (bridge_check_price.py).
// Server-to-server: no CORS, and every request must carry the shared secret in
// the x-scheduler-secret header. The secret is compared in constant time.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decideAlert, isUuid, MAX_PRICE_TL, MAX_TITLE_LENGTH, timingSafeEqual } from "./rules.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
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

function targetMessage(title: string, url: string, newPrice: number, priceAzn: number,
  targetPrice: number, oldPrice: number | null): string {
  return `🎯 <b>HƏDƏF QİYMƏTƏ ÇATILDI</b>\n\n` +
    `<b>${escapeHtml(title)}</b>\n\n` +
    `💰 Cari qiymət: <b>${money(newPrice)} TL</b> (≈ ${money(priceAzn)} AZN)\n` +
    `🏷 Hədəf qiymət: <b>${money(targetPrice)} TL</b>\n` +
    (oldPrice !== null ? `📉 Əvvəlki qiymət: ${money(oldPrice)} TL\n` : "") +
    `\n<a href="${escapeHtml(url)}">Trendyol-da məhsula bax</a>`;
}

function priceChangeMessage(title: string, url: string, oldPrice: number, newPrice: number,
  priceAzn: number, changePct: number, delta: number, targetPrice: number | null): string {
  const down = delta < 0;
  const arrow = down ? "📉" : "📈";
  const direction = down ? "QİYMƏT AZALDI" : "QİYMƏT ARTDI";
  const signed = down ? "−" : "+";
  return `${arrow} <b>${direction}</b>\n\n` +
    `<b>${escapeHtml(title)}</b>\n\n` +
    `Əvvəlki qiymət: ${money(oldPrice)} TL\n` +
    `Yeni qiymət: <b>${money(newPrice)} TL</b> (≈ ${money(priceAzn)} AZN)\n` +
    `Dəyişiklik: <b>${signed}${changePct.toFixed(1)}%</b>\n` +
    (targetPrice !== null ? `Hədəf qiymət: ${money(targetPrice)} TL\n` : "") +
    `\n<a href="${escapeHtml(url)}">Trendyol-da məhsula bax</a>`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
    const schedulerSecret = Deno.env.get("SCHEDULER_SECRET");
    if (!supabaseUrl || !serviceKey || !schedulerSecret) {
      throw new Error("Server secrets are not configured.");
    }

    // Authenticate before touching the body or the database.
    const provided = req.headers.get("x-scheduler-secret") ?? "";
    if (!timingSafeEqual(provided, schedulerSecret)) {
      return json({ ok: false, error: "Unauthorized" }, 401);
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return json({ ok: false, error: "A JSON object body is required" }, 400);
    }
    const productId = String(body.product_id ?? "").trim();
    const newPrice = Number(body.new_price_tl ?? body.price_tl);
    const suppliedTitle = String(body.title ?? "").trim().slice(0, MAX_TITLE_LENGTH);
    if (!isUuid(productId)) {
      return json({ ok: false, error: "product_id must be a UUID" }, 400);
    }
    if (!Number.isFinite(newPrice) || newPrice <= 0 || newPrice > MAX_PRICE_TL) {
      return json({ ok: false, error: "new_price_tl must be a positive price within bounds" }, 400);
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: product, error: readError } = await supabase
      .from("tracked_products")
      .select("id,user_id,title,url,current_price_tl,target_price_tl,tl_to_azn_rate,last_notified_price_tl")
      .eq("id", productId)
      .single();
    if (readError || !product) throw new Error("Tracked product was not found.");

    const oldPrice = product.current_price_tl == null ? null : Number(product.current_price_tl);
    const targetPrice = product.target_price_tl == null ? null : Number(product.target_price_tl);
    const lastNotified = product.last_notified_price_tl == null ? null : Number(product.last_notified_price_tl);
    const rateValue = Number(product.tl_to_azn_rate);
    const rate = Number.isFinite(rateValue) && rateValue > 0 ? rateValue : 0.05;
    const priceAzn = newPrice * rate;
    const title = suppliedTitle || product.title || "Trendyol məhsulu";
    const url = product.url || "https://www.trendyol.com/";

    const decision = decideAlert({ oldPrice, newPrice, targetPrice, lastNotifiedPrice: lastNotified });

    // User-owned products are sent only to that owner's verified private chat.
    // Legacy unassigned rows may continue using the legacy global chat ID.
    let destinationChatId: string | null = null;
    if (product.user_id) {
      const { data: link, error: linkError } = await supabase
        .from("telegram_chat_links")
        .select("chat_id")
        .eq("user_id", product.user_id)
        .maybeSingle();
      if (linkError) throw new Error("Telegram link could not be loaded.");
      destinationChatId = link?.chat_id ? String(link.chat_id) : null;
    } else {
      destinationChatId = Deno.env.get("TELEGRAM_CHAT_ID") || null;
    }

    // Do not advance the price snapshot when a notification is due but no verified
    // destination exists. The next scheduled run retries the same alert after linking.
    if (decision.notificationType && !destinationChatId) {
      return json({
        ok: true,
        product_id: productId,
        old_price_tl: oldPrice,
        new_price_tl: newPrice,
        target_price_tl: targetPrice,
        target_met: decision.targetMet,
        notified: false,
        notification_skipped: true,
        notification_type: decision.notificationType,
      }, 202);
    }

    let notified = false;
    if (decision.notificationType && destinationChatId) {
      if (!botToken) throw new Error("TELEGRAM_BOT_TOKEN is not configured.");
      if (decision.notificationType === "target") {
        await sendTelegram(botToken, destinationChatId,
          targetMessage(title, url, newPrice, priceAzn, targetPrice!, oldPrice));
        notified = true;
      } else if (decision.notificationType === "price_change") {
        await sendTelegram(botToken, destinationChatId,
          priceChangeMessage(title, url, oldPrice!, newPrice, priceAzn,
            decision.changePct, decision.delta, targetPrice));
        notified = true;
      }
    }

    // 2. Persist the new state. If this write fails after Telegram accepted the alert,
    //    the next run may send it again (at-least-once; an outbox would remove this).
    const update: Record<string, unknown> = {
      current_price_tl: newPrice,
      updated_at: new Date().toISOString(),
    };
    if (decision.nextLastNotifiedPrice !== undefined &&
      (!decision.notificationType || notified)) {
      update.last_notified_price_tl = decision.nextLastNotifiedPrice;
    }
    const { error: updateError } = await supabase
      .from("tracked_products")
      .update(update)
      .eq("id", productId);
    if (updateError) throw new Error("Product price could not be updated.");

    // 3. Record the observation for the dashboard chart. Written after the state
    //    update so a failed alert never leaves a phantom history point behind.
    const { error: historyError } = await supabase.from("price_history").insert({
      product_id: productId,
      price_tl: newPrice,
    });
    if (historyError) {
      // Keep the full Postgres error in protected Edge Function logs. The response
      // includes a redacted diagnostic so the scheduler's CI log identifies the
      // failing constraint/column without exposing product UUIDs or row values.
      const redactDiagnostic = (value: string | null | undefined) => value
        ? value
          .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi, "[redacted-uuid]")
          .replace(/Key \([^)]*\)=\([^)]*\)/gi, "Key [redacted]")
        : null;
      const diagnostic = {
        stage: "price_history.insert",
        code: historyError.code || null,
        message: redactDiagnostic(historyError.message),
        details: redactDiagnostic(historyError.details),
        hint: redactDiagnostic(historyError.hint),
      };
      console.error("check-price database write failed:", diagnostic, {
        // Full server-side error is retained for investigation in Supabase logs.
        message: historyError.message,
        details: historyError.details,
        hint: historyError.hint,
      });
      return json({
        ok: false,
        error: "Price history could not be saved.",
        diagnostic,
      }, 500);
    }

    return json({
      ok: true,
      product_id: productId,
      old_price_tl: oldPrice,
      new_price_tl: newPrice,
      price_azn: Number(priceAzn.toFixed(2)),
      target_price_tl: targetPrice,
      target_met: decision.targetMet,
      change_percent: Number(decision.changePct.toFixed(2)),
      filtered_below_3_percent: decision.changed && decision.changePct < 3 && !decision.targetAlert,
      notified,
      notification_skipped: Boolean(decision.notificationType && !destinationChatId),
      notification_type: decision.notificationType,
    });
  } catch (error) {
    console.error("check-price error:", error);
    return json({ ok: false, error: error instanceof Error ? error.message : "Internal error" }, 500);
  }
});
