import { prisma } from "../prisma";
import axios from "axios";
import crypto from "crypto";
import { logger } from "../utils/logger";

const BATCH_SIZE = 25; // Smaller batches for better DB connection stability
const SYNC_TIMEOUT = 60000; // 60s timeout for external fetches

export async function syncAllPOSources() {
  const sources = await prisma.purchaseOrderSource.findMany();
  logger.info({ count: sources.length }, "Starting automated PO sync for all sources");

  for (const source of sources) {
    try {
      await syncSource(source.id);
    } catch (err: any) {
      logger.error({ sourceId: source.id, error: err.message || String(err) }, "Automated PO sync failed for source");
      await prisma.purchaseOrderSource.update({
        where: { id: source.id },
        data: { 
          lastError: err.message,
          isHealthy: false
        }
      });
    }
  }
}

export async function syncSource(sourceId: string) {
  const source = await prisma.purchaseOrderSource.findUnique({
    where: { id: sourceId }
  });

  if (!source) throw new Error("Source not found");

  try {
    const response = await axios.get(source.sourceUrl, { timeout: SYNC_TIMEOUT });
    let rawPOs: any[] = [];

    // --- Parser Logic ---
    if (source.sourceType === 'csv') {
      const content = response.data;
      const lines = content.split(/\r?\n/).filter((l: string) => l.trim());
      for (const line of lines) {
        if (line.toLowerCase().includes("number")) continue;
        const [poNum, vendor, amount, docUrl] = line.split(",").map((p: string) => p.trim());
        if (poNum && vendor && amount) {
          rawPOs.push({ 
            poNumber: poNum.trim(), 
            vendor: vendor.trim().toUpperCase(), 
            amount: parseFloat(amount.replace(/[^\d.]/g, "")) || 0,
            documentUrl: docUrl || null,
            tenantId: source.tenantId 
          });
        }
      }
    } else if (source.sourceType === 'api') {
      const data = Array.isArray(response.data) ? response.data : [response.data];
      for (const item of data) {
        if (item.poNumber || item.number) {
          rawPOs.push({
            poNumber: String(item.poNumber || item.number).trim(),
            vendor: String(item.vendor || item.supplier || "UNKNOWN").trim().toUpperCase(),
            amount: parseFloat(String(item.total || item.amount || 0)),
            documentUrl: item.documentUrl || item.link || null,
            tenantId: source.tenantId
          });
        }
      }
    }

    logger.info({ sourceId, count: rawPOs.length }, "Source data fetched, starting resilient ingestion");

    // --- Resilient Batch Ingestion ---
    let updatedCount = 0;
    for (let i = 0; i < rawPOs.length; i += BATCH_SIZE) {
      const batch = rawPOs.slice(i, i + BATCH_SIZE);
      
      // Parallel execution within the batch, but sequential between batches
      await Promise.all(batch.map(async (po) => {
        const tenantId = source.tenantId;
        const poNumber = po.poNumber;
        
        let retries = 3;
        while (retries > 0) {
          try {
            await prisma.purchaseOrder.upsert({
              where: { tenantId_poNumber: { tenantId, poNumber } },
              update: { 
                vendor: po.vendor, 
                amount: po.amount, 
                documentUrl: po.documentUrl, 
                updatedAt: new Date() 
              },
              create: { 
                ...po, 
                id: crypto.randomUUID(), 
                tenantId 
              }
            });
            break; 
          } catch (err: any) {
            retries--;
            if (retries === 0) throw err;
            // Delay to avoid simultaneous retry bursts
            await new Promise(resolve => setTimeout(resolve, 200 + Math.random() * 300)); 
          }
        }
      }));

      updatedCount += batch.length;
      if (i % 500 === 0 || i + BATCH_SIZE >= rawPOs.length) {
        logger.info({ 
          progress: `${Math.round((updatedCount / rawPOs.length) * 100)}%`,
          total: rawPOs.length 
        }, "Resilient ingestion progress");
      }
    }

    await prisma.purchaseOrderSource.update({
      where: { id: source.id },
      data: { 
        lastSyncedAt: new Date(),
        lastError: null,
        isHealthy: true
      }
    });

    logger.info({ sourceId: source.id, total: rawPOs.length, updated: updatedCount }, "Source sync complete");
    return updatedCount;
  } catch (err: any) {
    throw err;
  }
}
