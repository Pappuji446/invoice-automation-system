import { prisma } from "../prisma";

async function fixSourceUrl() {
  const sourceId = "cmot20bmj0000ngumxfxnwd2s";
  
  // Update this to your real Google Sheets CSV URL
  // Format: https://docs.google.com/spreadsheets/d/ID/pub?output=csv
  const newUrl = "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/pub?output=csv";

  try {
    const updated = await prisma.purchaseOrderSource.update({
      where: { id: sourceId },
      data: { 
        sourceUrl: newUrl,
        isHealthy: true,
        lastError: null
      }
    });
    console.log("✅ Updated PO Source URL to:", updated.sourceUrl);
  } catch (err: any) {
    console.error("❌ Failed to update source:", err.message);
  } finally {
    await prisma.$disconnect();
  }
}

fixSourceUrl();
