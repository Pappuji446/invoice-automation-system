import { logger } from "./logger";

export interface VendorHints {
  preferredAmountLabel?: string;
  ignoreLabels?: string[];
  invoiceNumberPattern?: string;
  nonDestructive?: boolean;
}

export interface VendorProfile {
  name: string;
  commonPatterns: string[];
  hints: VendorHints;
}

const knownVendors: VendorProfile[] = [
  {
    name: "RELIANCE",
    commonPatterns: ["RELIANCE INDUSTRIES", "RELIANCE RETAIL"],
    hints: {
      preferredAmountLabel: "Total Payable",
      ignoreLabels: ["IGST", "CGST", "SGST"],
      nonDestructive: true
    }
  },
  {
    name: "AMAZON",
    commonPatterns: ["AMAZON WEB SERVICES", "AWS", "AMAZON SELLER"],
    hints: {
      preferredAmountLabel: "Grand Total",
      invoiceNumberPattern: "^[A-Z0-9-]+$"
    }
  },
  {
    name: "TATA",
    commonPatterns: ["TATA CONSULTANCY", "TATA MOTORS", "TCS"],
    hints: {
      ignoreLabels: ["Subtotal"],
      nonDestructive: true
    }
  }
];

export function getVendorHints(rawText: string): VendorHints | null {
  const upperText = rawText.toUpperCase();
  for (const vendor of knownVendors) {
    for (const pattern of vendor.commonPatterns) {
      if (upperText.includes(pattern)) {
        logger.info({ stage: "vendor_intelligence", vendor: vendor.name, nonDestructive: vendor.hints.nonDestructive }, "Matched profile for vendor");
        return vendor.hints;
      }
    }
  }
  return null;
}
