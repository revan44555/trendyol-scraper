import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { parseTelegramStart, timingSafeEqual } from "./security.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function reply(token: string, chatId: string, text: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: controller.signal,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      console.error("Telegram link confirmation failed:", response.status);
    }
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") || "";
  const providedSecret = req.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!webhookSecret || !timingSafeEqual(providedSecret, webhookSecret)) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }

  try {
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!botToken || !supabaseUrl || !serviceKey) {
      return json({ ok: false, error: "Server configuration is incomplete" }, 500);
    }

    const update = await req.json().catch(() => null);
    const start = parseTelegramStart(update);
    if (!start) return json({ ok: true, ignored: true });

    const { chatId, challenge, username, firstName } = start;
    if (!challenge) {
      await reply(botToken, chatId, "Hesabınızı bağlamaq üçün əvvəlcə qiymət izləyicisi dashboard-unda Telegram bağlantısı yaradın.");
      return json({ ok: true, linked: false });
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const tokenHash = await sha256(challenge);
    // Consume the challenge atomically before linking. Concurrent/replayed webhook
    // deliveries cannot redeem the same one-time token twice.
    const { data: consumed, error: consumeError } = await admin
      .from("telegram_link_tokens")
      .delete()
      .eq("token_hash", tokenHash)
      .gt("expires_at", new Date().toISOString())
      .select("user_id")
      .maybeSingle();
    if (consumeError) throw consumeError;
    if (!consumed) {
      await reply(botToken, chatId, "Bağlantı kodu etibarsızdır və ya vaxtı bitib. Dashboard-dan yeni kod yaradın.");
      return json({ ok: true, linked: false });
    }

    const { error: linkError } = await admin.from("telegram_chat_links").upsert({
      user_id: consumed.user_id,
      chat_id: chatId,
      telegram_username: username,
      first_name: firstName,
      linked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (linkError) {
      // A chat already linked to a different account must not silently transfer ownership.
      if (linkError.code === "23505") {
        await reply(botToken, chatId, "Bu Telegram hesabı artıq başqa dashboard hesabına bağlıdır. Əvvəlki əlaqəni ayırmadan yenidən bağlamaq mümkün deyil.");
        return json({ ok: true, linked: false });
      }
      throw linkError;
    }

    await reply(botToken, chatId, "Telegram hesabınız qiymət izləyicisinə uğurla bağlandı. Qiymət bildirişləri bu şəxsi çata göndəriləcək.");
    return json({ ok: true, linked: true });
  } catch (error) {
    console.error("telegram-link webhook error:", error);
    return json({ ok: false, error: "Internal error" }, 500);
  }
});
