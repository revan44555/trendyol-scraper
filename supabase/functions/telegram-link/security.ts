export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

export interface TelegramStart {
  chatId: string;
  challenge: string;
  username: string | null;
  firstName: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function parseTelegramStart(update: unknown): TelegramStart | null {
  const message = record(record(update)?.message);
  const chat = record(message?.chat);
  const sender = record(message?.from);
  if (!message || !chat || !sender || chat.type !== "private") return null;

  const chatId = String(chat.id ?? "");
  const senderId = String(sender.id ?? "");
  if (!/^[1-9]\d{0,15}$/.test(chatId) || senderId !== chatId) return null;

  const text = typeof message.text === "string" ? message.text.trim() : "";
  const match = /^\/start(?:@[A-Za-z0-9_]{5,32})?(?:\s+(\S+))?$/i.exec(text);
  if (!match) return null;

  const rawChallenge = match[1] ?? "";
  const challenge = /^[a-f0-9]{64}$/.test(rawChallenge) ? rawChallenge : "";
  return {
    chatId,
    challenge,
    username: typeof sender.username === "string" ? sender.username.slice(0, 64) : null,
    firstName: typeof sender.first_name === "string" ? sender.first_name.slice(0, 128) : null,
  };
}
