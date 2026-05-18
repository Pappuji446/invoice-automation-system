import { prisma } from "../prisma";
import { syncAllPOSources } from "../services/poSync";
import { logger } from "../utils/logger";

async function runStressTest() {
  console.log("=== VALERON PO SYNC STRESS TEST ===");
  console.log("Target: 5,000 Records via /api/po/sync/mock");
  
  const startTime = Date.now();
  const initialPOCount = await prisma.purchaseOrder.count();
  
  console.log(`Initial PO Count: ${initialPOCount}`);
  console.log("Starting Sync...");

  try {
    await syncAllPOSources();
    
    const endTime = Date.now();
    const finalPOCount = await prisma.purchaseOrder.count();
    const duration = (endTime - startTime) / 1000;
    
    console.log("=== RESULTS ===");
    console.log(`Final PO Count: ${finalPOCount}`);
    console.log(`New POs Added/Updated: ${finalPOCount - initialPOCount}`);
    console.log(`Total Duration: ${duration.toFixed(2)}s`);
    console.log(`Average Velocity: ${((finalPOCount - initialPOCount) / duration).toFixed(2)} POs/sec`);
    
    if (finalPOCount >= 5000) {
      console.log("SUCCESS: High-scale ingestion validated.");
    } else {
      console.log("WARNING: PO count below expected threshold.");
    }
  } catch (err: any) {
    console.error("STRESS TEST FAILED:", err.message);
    process.exit(1);
  }
  
  process.exit(0);
}

runStressTest();
