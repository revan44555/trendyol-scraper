import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseTelegramStart, timingSafeEqual } from "./security.ts";

const challenge = "a".repeat(64);
const update = (text: string, chatType = "private", senderId = 123456) => ({
  update_id: 1,
  message: {
    text,
    chat: { id: 123456, type: chatType },
    from: { id: senderId, username: "test_user", first_name: "Test" },
  },
});

Deno.test("timingSafeEqual compares equal and unequal strings", () => {
  assertEquals(timingSafeEqual("secret", "secret"), true);
  assertEquals(timingSafeEqual("secret", "secreT"), false);
  assertEquals(timingSafeEqual("secret", "short"), false);
  assertEquals(timingSafeEqual("", ""), true);
});

Deno.test("parses a private /start challenge", () => {
  assertEquals(parseTelegramStart(update("/start " + challenge)), {
    chatId: "123456",
    challenge,
    username: "test_user",
    firstName: "Test",
  });
});

Deno.test("accepts a bot-addressed /start command", () => {
  assertEquals(parseTelegramStart(update("/start@PriceTrackerBot " + challenge))?.challenge, challenge);
});

Deno.test("rejects command-prefix lookalikes and unrelated commands", () => {
  assertEquals(parseTelegramStart(update("/startjunk " + challenge)), null);
  assertEquals(parseTelegramStart(update("/help " + challenge)), null);
});

Deno.test("does not parse group messages", () => {
  assertEquals(parseTelegramStart(update("/start " + challenge, "group")), null);
});

Deno.test("does not link when sender and private chat IDs differ", () => {
  assertEquals(parseTelegramStart(update("/start " + challenge, "private", 999999)), null);
});

Deno.test("returns an empty challenge for missing or malformed arguments", () => {
  assertEquals(parseTelegramStart(update("/start"))?.challenge, "");
  assertEquals(parseTelegramStart(update("/start not-a-token"))?.challenge, "");
  assertEquals(parseTelegramStart(update("/start " + challenge + " extra"))?.challenge, "");
});

Deno.test("rejects malformed private chat IDs", () => {
  const malformed = update("/start " + challenge);
  malformed.message.chat.id = -123;
  assertEquals(parseTelegramStart(malformed), null);
});
