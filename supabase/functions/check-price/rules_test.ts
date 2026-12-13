import { equal as assertEquals } from "node:assert/strict";
import { decideAlert, isUuid, timingSafeEqual } from "./rules.ts";

Deno.test("first observation never alerts", () => {
  const d = decideAlert({ oldPrice: null, newPrice: 900, targetPrice: null, lastNotifiedPrice: null });
  assertEquals(d.notificationType, null);
  assertEquals(d.changed, false);
});

Deno.test("target reached for the first time alerts and records the price", () => {
  const d = decideAlert({ oldPrice: 1000, newPrice: 450, targetPrice: 500, lastNotifiedPrice: null });
  assertEquals(d.targetMet, true);
  assertEquals(d.notificationType, "target");
  assertEquals(d.nextLastNotifiedPrice, 450);
});

Deno.test("target already notified does not alert again", () => {
  const d = decideAlert({ oldPrice: 450, newPrice: 440, targetPrice: 500, lastNotifiedPrice: 450 });
  assertEquals(d.notificationType, null);
  assertEquals(d.nextLastNotifiedPrice, undefined);
});


Deno.test("a newly changed target can notify again after its marker is reset", () => {
  const d = decideAlert({ oldPrice: 550, newPrice: 550, targetPrice: 600, lastNotifiedPrice: null });
  assertEquals(d.targetMet, true);
  assertEquals(d.notificationType, "target");
  assertEquals(d.nextLastNotifiedPrice, 550);
});

Deno.test("price rising back above target clears the notified marker", () => {
  const d = decideAlert({ oldPrice: 450, newPrice: 600, targetPrice: 500, lastNotifiedPrice: 450 });
  assertEquals(d.targetMet, false);
  assertEquals(d.nextLastNotifiedPrice, null);
});

Deno.test("a 5% move without a target is a price-change alert", () => {
  const d = decideAlert({ oldPrice: 1000, newPrice: 950, targetPrice: null, lastNotifiedPrice: null });
  assertEquals(d.notificationType, "price_change");
  assertEquals(Math.round(d.changePct * 10) / 10, 5);
});

Deno.test("a 2% move is below the threshold and does not alert", () => {
  const d = decideAlert({ oldPrice: 1000, newPrice: 980, targetPrice: null, lastNotifiedPrice: null });
  assertEquals(d.changed, true);
  assertEquals(d.notificationType, null);
});

Deno.test("UUID validation", () => {
  assertEquals(isUuid("3f2504e0-4f89-11d3-9a0c-0305e82c3301"), true);
  assertEquals(isUuid("not-a-uuid"), false);
  assertEquals(isUuid("3f2504e0-4f89-11d3-9a0c-0305e82c3301; drop table"), false);
});

Deno.test("timingSafeEqual matches only identical strings", () => {
  assertEquals(timingSafeEqual("secret-value", "secret-value"), true);
  assertEquals(timingSafeEqual("secret-value", "secret-valuX"), false);
  assertEquals(timingSafeEqual("short", "longer-value"), false);
  assertEquals(timingSafeEqual("", "x"), false);
});
