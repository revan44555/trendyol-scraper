// Pure decision logic for check-price. No I/O, no imports, so it can be unit-tested
// without Supabase, Telegram or the network.

export const MAX_PRICE_TL = 10_000_000;
export const MAX_TITLE_LENGTH = 500;
const SIGNIFICANT_CHANGE_PERCENT = 3;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/** Constant-time string comparison, so the scheduler secret cannot be guessed byte by byte. */
export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

export interface DecisionInput {
  oldPrice: number | null;
  newPrice: number;
  targetPrice: number | null;
  lastNotifiedPrice: number | null;
}

export interface Decision {
  changed: boolean;
  delta: number;
  changePct: number;
  targetMet: boolean;
  targetAlert: boolean;
  priceChangeAlert: boolean;
  notificationType: "target" | "price_change" | null;
  /** undefined = leave last_notified_price_tl as it is; otherwise the new value (or null). */
  nextLastNotifiedPrice: number | null | undefined;
}

export function decideAlert(input: DecisionInput): Decision {
  const { oldPrice, newPrice, targetPrice, lastNotifiedPrice } = input;
  const changed = oldPrice !== null && oldPrice !== newPrice;
  const delta = oldPrice === null ? 0 : newPrice - oldPrice;
  const changePct = oldPrice !== null && oldPrice > 0 ? Math.abs(delta / oldPrice) * 100 : 0;
  const targetMet = targetPrice !== null && newPrice <= targetPrice;
  const previouslyNotifiedTarget =
    lastNotifiedPrice !== null && lastNotifiedPrice <= (targetPrice ?? -1);
  const targetAlert = targetMet && !previouslyNotifiedTarget;
  const significantChange = changed && changePct >= SIGNIFICANT_CHANGE_PERCENT;
  const priceChangeAlert = significantChange && !targetAlert;

  let nextLastNotifiedPrice: number | null | undefined = undefined;
  if (targetAlert) {
    nextLastNotifiedPrice = newPrice;
  } else if (!targetMet && lastNotifiedPrice !== null) {
    nextLastNotifiedPrice = null;
  }

  return {
    changed,
    delta,
    changePct,
    targetMet,
    targetAlert,
    priceChangeAlert,
    notificationType: targetAlert ? "target" : priceChangeAlert ? "price_change" : null,
    nextLastNotifiedPrice,
  };
}
