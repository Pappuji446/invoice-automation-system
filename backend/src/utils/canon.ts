/**
 * Universal Canonicalization Utility (Intelligence v3)
 * Strips all noise and standardizes prefixes for PO/Invoice matches.
 */
export function canon(s?: string | null) {
  if (!s) return null;
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")           // Strip all non-alphanumeric noise
    .replace(/^(PO|PONUMBER|INV|INVOICE)/, "") // Strip common prefixes
    .trim() || null;
}

export function canonPO(str?: string | null): string {
  if (!str) return "";
  return str
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "") // Keep only A-Z0-9 (removes spaces, dashes, punctuation)
    .replace(/^(PO|INV)/, "")  // Remove common prefixes
    .trim();
}

export function normalizeVendor(str?: string | null): string {
  if (!str) return "";
  return str
    .toUpperCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, "") // Remove punctuation
    .replace(/\b(INC|LTD|CORP|PVT|LLC)\b/g, "") // Remove legal suffixes
    .replace(/\s+/g, " ") // Normalize spaces
    .trim();
}
