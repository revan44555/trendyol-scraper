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
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      throw new Error("Telegram mesajı göndərilmədi.");
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// A row that keeps failing is skipped after this many attempts. Without the cap it
// stays at the head of the 20-row window forever and blocks newer notifications.
const MAX_NOTIFICATION_ATTEMPTS = 10;

async function deliverPendingNotifications(
  supabase: any,
  productId: string,
  destinationChatId: string | null,
  botToken: string,
) {
  const { data: rows, error } = await supabase
    .from("notification_outbox")
    .select("id,event_key,status,destination_chat_id,message_text")
    .eq("product_id", productId)
    .neq("status", "sent")
    .lt("attempts", MAX_NOTIFICATION_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) throw new Error("Pending Telegram notifications could not be loaded.");

  const sentEventKeys: string[] = [];
  let pending = rows?.length ?? 0;
  if (!destinationChatId || !botToken) return { sentEventKeys, pending };

  for (const row of rows ?? []) {
    if (row.status === "pending" && row.destination_chat_id !== destinationChatId) {
      const { error: destinationError } = await supabase
        .from("notification_outbox")
        .update({ destination_chat_id: destinationChatId, updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("status", "pending");
      if (destinationError) throw new Error("Pending notification destination could not be updated.");
    }

    const { data: claimData, error: claimError } = await supabase.rpc(
      "claim_notification_outbox",
      { p_outbox_id: row.id },
    );
    if (claimError) throw new Error("Pending notification could not be claimed.");
    const claimed = Array.isArray(claimData) ? claimData[0] : claimData;
    if (!claimed) continue;

    if (claimed.destination_chat_id !== destinationChatId) {
      const { error: destinationError } = await supabase
        .from("notification_outbox")
        .update({ destination_chat_id: destinationChatId, updated_at: new Date().toISOString() })
        .eq("id", claimed.id)
        .eq("status", "sending");
      if (destinationError) throw new Error("Claimed notification destination could not be updated.");
    }

    try {
      await sendTelegram(botToken, destinationChatId, claimed.message_text);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Telegram delivery failed.";
      const { error: retryError } = await supabase
        .from("notification_outbox")
        .update({
          status: "pending",
          lease_expires_at: null,
          last_error: message.slice(0, 500),
          updated_at: new Date().toISOString(),
        })
        .eq("id", claimed.id)
        .eq("status", "sending");
      if (retryError) console.error("Could not return notification to pending state:", retryError);
      continue;
    }

    const { error: sentError } = await supabase
      .from("notification_outbox")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        lease_expires_at: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", claimed.id)
      .eq("status", "sending");
    if (sentError) {
      console.error("Telegram accepted the message but outbox acknowledgement failed:", sentError);
      continue;
    }
    sentEventKeys.push(String(claimed.event_key));
    pending = Math.max(0, pending - 1);
  }

  return { sentEventKeys, pending };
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
      .select("id,user_id,title,url,merchant_name,current_price_tl,target_price_tl,tl_to_azn_rate,last_notified_price_tl,updated_at")
      .eq("id", productId)
      .single();
    if (readError || !product) throw new Error("Tracked product was not found.");

    const oldPrice = product.current_price_tl == null ? null : Number(product.current_price_tl);
    const targetPrice = product.target_price_tl == null ? null : Number(product.target_price_tl);
    const lastNotified = product.last_notified_price_tl == null ? null : Number(product.last_notified_price_tl);
    const rateValue = Number(product.tl_to_azn_rate);
    const rate = Number.isFinite(rateValue) && rateValue > 0 ? rateValue : 0.05;
    const priceAzn = newPrice * rate;
    const baseTitle = suppliedTitle || product.title || "Trendyol məhsulu";
    const title = product.merchant_name ? `${baseTitle} · ${String(product.merchant_name).slice(0, 160)}` : baseTitle;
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

    const notificationPayload = decision.notificationType && destinationChatId
      ? {
        event_key: await sha256Hex([
          productId,
          String(product.updated_at ?? ""),
          decision.notificationType,
          oldPrice === null ? "initial" : String(oldPrice),
          String(newPrice),
        ].join("|")),
        user_id: product.user_id ? String(product.user_id) : null,
        notification_type: decision.notificationType,
        old_price_tl: oldPrice,
        destination_chat_id: destinationChatId,
        message_text: decision.notificationType === "target"
          ? targetMessage(title, url, newPrice, priceAzn, targetPrice!, oldPrice)
          : priceChangeMessage(title, url, oldPrice!, newPrice, priceAzn,
            decision.changePct, decision.delta, targetPrice),
      }
      : null;

    // Atomically insert the outbox event, update the latest product snapshot and
    // target marker, and record the price history point.
    const { error: recordError } = await supabase.rpc("record_price_observation", {
      p_product_id: productId,
      p_new_price_tl: newPrice,
      p_update_last_notified: decision.nextLastNotifiedPrice !== undefined,
      p_last_notified_price_tl: decision.nextLastNotifiedPrice === undefined
        ? null
        : decision.nextLastNotifiedPrice,
      p_notification: notificationPayload,
    });
    if (recordError) {
      console.error("Price observation transaction failed:", recordError);
      throw new Error("Price observation and notification could not be saved.");
    }

    const delivery = await deliverPendingNotifications(
      supabase,
      productId,
      destinationChatId,
      botToken,
    );
    const notified = notificationPayload
      ? delivery.sentEventKeys.includes(notificationPayload.event_key)
      : false;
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
      notification_pending: delivery.pending > 0,
      notification_skipped: Boolean(decision.notificationType && !destinationChatId),
      notification_type: decision.notificationType,
    });
  } catch (error) {
    console.error("check-price error:", error);
    return json({ ok: false, error: error instanceof Error ? error.message : "Internal error" }, 500);
  }
});
