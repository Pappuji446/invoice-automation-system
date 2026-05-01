export function formatReason(reason?: string) {
  const map: Record<string, string> = {
    NO_PO: "PO not found",
    NO_GR: "GR not found",
    AMOUNT_MISMATCH: "Amount mismatch",
    MISSING_PO_AND_AMOUNT: "Missing PO & Amount",
    MISSING_PO: "Missing PO Number",
    MISSING_AMOUNT: "Missing Amount",
    EXTRACTION_TIMEOUT: "Timeout",
    AI_FAILURE: "AI failure",
    DUPLICATE: "Duplicate",
  };

  const tooltips: Record<string, string> = {
    NO_PO: "The Purchase Order extracted was not found in the system for this tenant.",
    NO_GR: "PO found, but no Goods Receipt (GR) has been recorded yet.",
    AMOUNT_MISMATCH: "The invoice total does not match the PO amount.",
    MISSING_PO_AND_AMOUNT: "Both the Purchase Order number and total Amount could not be extracted.",
    MISSING_PO: "The Purchase Order number could not be found on the document.",
    MISSING_AMOUNT: "The total invoice Amount could not be extracted.",
    EXTRACTION_TIMEOUT: "Extraction took too long. Likely complex document layout.",
    AI_FAILURE: "The AI model could not process this file reliably.",
    DUPLICATE: "This file has already been processed for this tenant.",
  };

  if (!reason || reason === "null") return { text: "-", tooltip: "" };
  
  return {
    text: map[reason] || reason,
    tooltip: tooltips[reason] || reason
  };
}
