export interface VariantOption {
  product_id: string;
  label: string;
  selected: boolean;
  url: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/** Flatten Trendyol slicing-attribute groups into safe product IDs for the picker. */
export function parseVariantOptions(payload: unknown): VariantOption[] {
  const root = asRecord(payload);
  const groups = Array.isArray(root.result) ? root.result : [];
  const byId = new Map<string, VariantOption>();

  for (const rawGroup of groups) {
    const group = asRecord(rawGroup);
    const groupName = String(group.title ?? group.name ?? "").trim();
    const values = Array.isArray(group.values) ? group.values : [];
    for (const rawValue of values) {
      const value = asRecord(rawValue);
      const valueName = String(value.name ?? "").trim();
      const products = Array.isArray(value.products) ? value.products : [];
      for (const rawProduct of products) {
        const product = asRecord(rawProduct);
        const id = String(product.id ?? "").trim();
        if (!/^\d{1,20}$/.test(id) || /^0+$/.test(id)) continue;
        const productName = String(product.name ?? "").trim();
        const parts = [groupName, valueName, productName].filter(Boolean);
        const label = parts.length ? parts.join(" · ").slice(0, 180) : `Məhsul ${id}`;
        const selected = Boolean(product.isSelected ?? product.is_selected ?? value.isSelected ?? value.is_selected);
        const url = variantProductUrl(id);
        if (!url) continue;
        const existing = byId.get(id);
        if (existing) {
          existing.selected ||= selected;
          continue;
        }
        byId.set(id, { product_id: id, label, selected, url });
      }
    }
  }

  return Array.from(byId.values()).slice(0, 80);
}

/** Construct a predictable product URL instead of trusting an upstream link. */
export function variantProductUrl(productId: string): string | null {
  if (!/^\d{1,20}$/.test(productId) || /^0+$/.test(productId)) return null;
  return `https://www.trendyol.com/urun-p-${productId}`;
}
