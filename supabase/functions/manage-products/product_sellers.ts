export interface SellerOffer {
  merchant_id: string;
  merchant_name: string;
  price_tl: number;
  in_stock: boolean;
  selected: boolean;
  url: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function priceValue(value: unknown): number | null {
  const price = asRecord(value);
  const discounted = asRecord(price.discountedPrice).value;
  const selling = asRecord(price.sellingPrice).value;
  const result = typeof discounted === "number" && discounted > 0 ? discounted : selling;
  return typeof result === "number" && Number.isFinite(result) && result > 0
    ? result
    : null;
}

/** Read the winning seller and otherMerchants from Trendyol shared props. */
export function parseSellerOffers(listingValue: unknown, productInStock: boolean): SellerOffer[] {
  const listing = asRecord(listingValue);
  const offers: SellerOffer[] = [];
  const seen = new Set<string>();
  const main = asRecord(listing.merchant);
  const winner = asRecord(listing.winnerVariant);
  const mainId = String(main.id ?? "").trim();
  const mainPrice = asRecord(winner.price);
  const mainCurrency = String(mainPrice.currency || "TRY").toUpperCase();
  const mainValue = mainCurrency === "TRY" || mainCurrency === "TL"
    ? priceValue(mainPrice)
    : null;
  if (/^\d{1,20}$/.test(mainId) && !/^0+$/.test(mainId) && mainValue !== null) {
    offers.push({
      merchant_id: mainId,
      merchant_name: String(main.name || "Trendyol").trim().slice(0, 160),
      price_tl: mainValue,
      in_stock: productInStock,
      selected: false,
      url: "",
    });
    seen.add(mainId);
  }

  const alternatives = Array.isArray(listing.otherMerchants) ? listing.otherMerchants : [];
  for (const raw of alternatives) {
    const offer = asRecord(raw);
    const id = String(offer.id ?? "").trim();
    if (!/^\d{1,20}$/.test(id) || /^0+$/.test(id) || seen.has(id)) continue;
    const variants = Array.isArray(offer.variants) ? offer.variants.map(asRecord) : [];
    const variantPrice = variants.find((variant) => variant.price)?.price;
    const price = asRecord(offer.price);
    const chosenPrice = Object.keys(price).length ? price : asRecord(variantPrice);
    const currency = String(chosenPrice.currency || "TRY").toUpperCase();
    const amount = currency === "TRY" || currency === "TL" ? priceValue(chosenPrice) : null;
    if (amount === null) continue;
    const inStock = typeof offer.inStock === "boolean"
      ? offer.inStock
      : typeof offer.sellable === "boolean"
      ? offer.sellable
      : variants.length
      ? variants.some((variant) => Boolean(variant.inStock ?? variant.sellable))
      : true;
    offers.push({
      merchant_id: id,
      merchant_name: String(offer.name || "Satıcı").trim().slice(0, 160),
      price_tl: amount,
      in_stock: inStock,
      selected: false,
      url: "",
    });
    seen.add(id);
  }

  return offers.slice(0, 20);
}
