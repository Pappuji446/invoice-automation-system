import { createClient } from "@supabase/supabase-js";
import "dotenv/config";
import { logger } from "../utils/logger";
import crypto from "crypto";
import fs from "fs-extra";
import path from "path";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const BUCKET_NAME = process.env.STORAGE_BUCKET || "invoices";
const CACHE_DIR = path.join(process.cwd(), "cache");

const LOCAL_STORAGE_DIR = path.join(process.cwd(), "test-storage");
const isLocalMode = process.env.STORAGE_MODE === "local";

// Ensure directories exist
fs.ensureDirSync(CACHE_DIR);
if (isLocalMode) fs.ensureDirSync(LOCAL_STORAGE_DIR);

let supabaseInstance: ReturnType<typeof createClient> | null = null;
const getSupabaseClient = () => {
  if (supabaseInstance) return supabaseInstance;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error("Missing Supabase configuration. Ensure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY) are set.");
  }
  supabaseInstance = createClient(url, key);
  return supabaseInstance;
};

// Memory Cache for Rendered Buffers (Edge Cache)
const renderCache = new Map<string, { buffer: Buffer; timestamp: number }>();
const CACHE_TTL = 1000 * 60 * 30; // 30 Minutes

export const initStorage = async () => {
  if (isLocalMode) {
    logger.info("[Storage] Local test storage mode enabled");
    return true;
  }
  const first20 = SUPABASE_URL ? SUPABASE_URL.substring(0, 20) : "undefined";
  logger.info(`[Storage] Initializing storage: URL prefix = ${first20}, bucket = ${BUCKET_NAME}`);
  try {
    const { data, error } = await getSupabaseClient().storage.getBucket(BUCKET_NAME);
    if (error) {
      logger.error({ error: error.message }, "[Storage] Bucket check failed");
      throw new Error(`Storage bucket '${BUCKET_NAME}' inaccessible: ${error.message}`);
    }
    logger.info("[Storage] Supabase storage connected");
    return true;
  } catch (error: any) {
    logger.error({ error: error.message }, "Supabase connection error");
    throw error;
  }
};

/**
 * MULTI-LEVEL DURABLE RETRIEVAL
 * 1. Memory Cache (L1) - Instant
 * 2. Disk Cache (L2) - High Speed
 * 3. Supabase (Remote) - Durable Fallback with Backoff
 */
export const getObjectBuffer = async (objectName: string, cid: string = "system"): Promise<Buffer> => {
  const cleanName = extractObjectName(objectName);

  // Local Test Mode
  if (isLocalMode) {
    const localPath = path.join(LOCAL_STORAGE_DIR, cleanName);
    if (await fs.pathExists(localPath)) {
      const buffer = await fs.readFile(localPath);
      logger.info({ cid, objectName: cleanName, source: "local_storage" }, "Serving from local test storage");
      return buffer;
    }
    throw new Error("Object not found in local storage (Expected Cache Miss)");
  }

  const cacheKey = crypto.createHash("md5").update(cleanName).digest("hex");
  const diskCachePath = path.join(CACHE_DIR, `${cacheKey}.bin`);

  // 1. Check Memory Cache (L1)
  const cached = renderCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < CACHE_TTL)) {
    logger.info({ cid, objectName: cleanName, source: "memory_cache" }, "Serving from L1 Memory Cache");
    return cached.buffer;
  }

  // 2. Check Disk Cache (L2)
  if (await fs.pathExists(diskCachePath)) {
    try {
      const buffer = await fs.readFile(diskCachePath);
      logger.info({ cid, objectName: cleanName, source: "disk_cache" }, "Serving from L2 Disk Cache");
      
      // Warm up L1
      renderCache.set(cacheKey, { buffer, timestamp: Date.now() });
      return buffer;
    } catch (diskErr) {
      logger.warn({ cid, objectName: cleanName, error: diskErr }, "Disk cache read failed, falling back to storage");
    }
  }

  // 3. Remote Retrieval with Exponential Backoff
  let attempts = 0;
  const maxAttempts = 3;
  
  while (attempts < maxAttempts) {
    const startTime = Date.now();
    try {
      const { data, error } = await getSupabaseClient().storage.from(BUCKET_NAME).download(cleanName);
      
      if (error || !data) throw error || new Error("No data returned");

      const arrayBuffer = await data.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const latency = Date.now() - startTime;

      logger.info({ cid, objectName: cleanName, latency, attempt: attempts + 1, source: "remote_storage" }, "Storage retrieval successful");

      // Update Caches
      renderCache.set(cacheKey, { buffer, timestamp: Date.now() });
      await fs.writeFile(diskCachePath, buffer).catch(e => logger.warn({ error: e }, "Failed to write disk cache"));

      return buffer;
    } catch (err: any) {
      // 3b. DO NOT RETRY ON 404 (File Not Found)
      const isNotFound = err?.status === 404 || err?.message?.includes("Object not found") || err?.error === "Object not found";
      
      if (isNotFound) {
        logger.info({ cid, objectName: cleanName }, "Object not found in storage (Expected Cache Miss)");
        throw err; // Propagate 404 immediately
      }

      attempts++;
      const latency = Date.now() - startTime;
      logger.warn({ cid, objectName: cleanName, latency, attempt: attempts, error: err.message }, "Remote storage retrieval failed (Retrying)");
      
      if (attempts >= maxAttempts) {
        logger.error({ cid, objectName: cleanName, totalAttempts: attempts }, "Durable retrieval failed after all retries");
        throw err;
      }
      
      await new Promise(r => setTimeout(r, Math.pow(2, attempts) * 1000));
    }
  }

  throw new Error("Durable retrieval unreachable");
};

/**
 * DURABLE UPLOAD with Exponential Backoff
 */
export const uploadBuffer = async (buffer: Buffer, objectName: string, contentType: string) => {
  if (isLocalMode) {
    const filePath = path.join(LOCAL_STORAGE_DIR, objectName);
    await fs.ensureDir(path.dirname(filePath));
    await fs.writeFile(filePath, buffer);
    return objectName;
  }

  let attempts = 0;
  const maxAttempts = 3;

  while (attempts < maxAttempts) {
    try {
      const { data, error } = await getSupabaseClient().storage
        .from(BUCKET_NAME)
        .upload(objectName, buffer, {
          contentType,
          upsert: true,
        });

      if (error) throw error;
      return objectName;
    } catch (err: any) {
      attempts++;
      logger.warn({ objectName, attempt: attempts, error: err.message }, "[Storage] Upload failed (Retrying)");
      
      if (attempts >= maxAttempts) {
        logger.error({ objectName, totalAttempts: attempts }, "[Storage] Durable upload failed after all retries");
        throw err;
      }
      
      await new Promise(r => setTimeout(r, Math.pow(2, attempts) * 1000));
    }
  }
  return objectName;
};


export const getDownloadUrl = async (objectName: string) => {
  if (isLocalMode) {
    return path.join(LOCAL_STORAGE_DIR, objectName);
  }
  if (objectName.startsWith("http")) return objectName;
  const { data: publicUrlData } = getSupabaseClient().storage.from(BUCKET_NAME).getPublicUrl(objectName);
  return publicUrlData.publicUrl;
};

export const getPreviewUrl = async (objectName: string) => {
  return getDownloadUrl(objectName);
};

export const deleteFromStorage = async (urlOrName: string) => {
  if (isLocalMode) {
    const cleanName = extractObjectName(urlOrName);
    const filePath = path.join(LOCAL_STORAGE_DIR, cleanName);
    if (await fs.pathExists(filePath)) {
      await fs.unlink(filePath);
    }
    return { data: null, error: null };
  }
  
  const cleanName = extractObjectName(urlOrName);
  const { data, error } = await getSupabaseClient().storage.from(BUCKET_NAME).remove([cleanName]);
  if (error) throw error;
  
  // Invalidate Cache
  const cacheKey = crypto.createHash("md5").update(cleanName).digest("hex");
  renderCache.delete(cacheKey);
  
  return data;
};

const extractObjectName = (urlOrName: string) => {
  if (urlOrName.startsWith("http")) {
    try {
      const url = new URL(urlOrName);
      const pathParts = url.pathname.split("/storage/v1/object/public/").filter(Boolean);
      if (pathParts.length > 0) {
        const parts = pathParts[0].split("/");
        if (parts[0] === BUCKET_NAME) return parts.slice(1).join("/");
      }
      return url.pathname.substring(1);
    } catch {
      return urlOrName;
    }
  }
  return urlOrName;
};
