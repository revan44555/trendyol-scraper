import { equal as assertEquals } from "node:assert/strict";
import { parseVariantOptions, variantProductUrl } from "./product_variants.ts";

Deno.test("variant options are flattened, deduplicated and safely linked", () => {
  const options = parseVariantOptions({
    result: [
      {
        title: "Rəng",
        values: [
          {
            name: "Qara",
            isSelected: true,
            products: [
              { id: 123, name: "Telefon qara", isSelected: true },
              { id: "not-an-id", name: "Invalid" },
              { id: 456, name: "Telefon mavi" },
            ],
          },
        ],
      },
      {
        title: "Yaddaş",
        values: [
          { name: "128 GB", products: [{ id: 123, name: "Telefon qara" }, { id: 789 }] },
        ],
      },
    ],
  });

  assertEquals(options.length, 3);
  assertEquals(options[0].product_id, "123");
  assertEquals(options[0].selected, true);
  assertEquals(options[0].url, "https://www.trendyol.com/urun-p-123");
  assertEquals(options[1].url, "https://www.trendyol.com/urun-p-456");
});

Deno.test("malformed variant payloads return an empty list", () => {
  assertEquals(parseVariantOptions(null).length, 0);
  assertEquals(parseVariantOptions({ result: "invalid" }).length, 0);
  assertEquals(parseVariantOptions({ result: [{ values: [{ products: [{ id: 0 }, { id: -1 }] }] }] }).length, 0);
});

Deno.test("variant URLs reject invalid identifiers", () => {
  assertEquals(variantProductUrl("123"), "https://www.trendyol.com/urun-p-123");
  assertEquals(variantProductUrl("1/evil"), null);
  assertEquals(variantProductUrl("0"), null);
});
