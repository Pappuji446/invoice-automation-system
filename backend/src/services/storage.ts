import * as Minio from "minio";
import fs from "fs";
import "dotenv/config";

const BUCKET_NAME = process.env.STORAGE_BUCKET || "invoices";

const minioClient = new Minio.Client({
  endPoint: process.env.AWS_ENDPOINT?.replace(/^https?:\/\//, '') || "s3.amazonaws.com",
  useSSL: process.env.AWS_ENDPOINT ? process.env.AWS_ENDPOINT.startsWith("https") : true,
  accessKey: process.env.AWS_ACCESS_KEY_ID || "admin",
  secretKey: process.env.AWS_SECRET_ACCESS_KEY || "password123",
  region: process.env.AWS_REGION || "us-east-1",
  pathStyle: process.env.AWS_PATH_STYLE === "true"
} as any);

// Ensure bucket exists
export const initStorage = async () => {
  try {
    // Basic connectivity check: listBuckets is a simple way to verify access
    await minioClient.listBuckets();
    console.log(`Connected to S3-compatible storage at ${process.env.AWS_ENDPOINT || "s3.amazonaws.com"}`);

    const exists = await minioClient.bucketExists(BUCKET_NAME);
    if (!exists) {
      try {
        await minioClient.makeBucket(BUCKET_NAME, "us-east-1");
        console.log(`Bucket '${BUCKET_NAME}' created.`);
      } catch (err: any) {
        // If the bucket exists, it means another call created it just after our existence check
        if (err.code === "BucketAlreadyOwnedByYou" || err.code === "BucketAlreadyExists") {
          console.log(`Bucket '${BUCKET_NAME}' already exists (handled race condition).`);
        } else {
          throw err;
        }
      }
    }
  } catch (error: any) {
    console.error("[CRITICAL] Storage Connection Failed:", error.message);
    throw new Error(`Storage is not reachable: ${error.message}`);
  }
};

export const uploadToStorage = async (filePath: string, fileName: string, tenantId: string) => {
  const objectName = `${tenantId}/${Date.now()}-${fileName}`;
  const fileStream = fs.createReadStream(filePath);
  const fileStat = fs.statSync(filePath);

  await minioClient.putObject(BUCKET_NAME, objectName, fileStream, fileStat.size, {
    "Content-Type": "application/pdf"
  });
  
  // Return full accessible URL for DB storage
  if (process.env.STORAGE_PUBLIC_URL) {
    return `${process.env.STORAGE_PUBLIC_URL}/${objectName}`;
  }
  return `https://${BUCKET_NAME}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${objectName}`;
};

export const uploadBuffer = async (buffer: Buffer, objectName: string, contentType: string) => {
  await minioClient.putObject(BUCKET_NAME, objectName, buffer, buffer.length, {
    "Content-Type": contentType,
  });
  if (process.env.STORAGE_PUBLIC_URL) {
    return `${process.env.STORAGE_PUBLIC_URL}/${objectName}`;
  }
  return `https://${BUCKET_NAME}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${objectName}`;
};

// Helper to extract objectName from full URL
const extractObjectName = (urlOrName: string) => {
  if (urlOrName.startsWith("http")) {
    try {
      const url = new URL(urlOrName);
      // Pathname is like /invoices/tenant/123.pdf
      const pathParts = url.pathname.split('/').filter(Boolean);
      if (pathParts[0] === BUCKET_NAME) {
        return pathParts.slice(1).join('/');
      }
      return url.pathname.substring(1);
    } catch {
      return urlOrName;
    }
  }
  return urlOrName;
};

export const getDownloadUrl = async (objectName: string) => {
  const cleanName = extractObjectName(objectName);
  return await minioClient.presignedUrl("GET", BUCKET_NAME, cleanName, 24 * 60 * 60);
};

export const getPreviewUrl = async (objectName: string) => {
  const cleanName = extractObjectName(objectName);
  return await minioClient.presignedUrl("GET", BUCKET_NAME, cleanName, 24 * 60 * 60, {
    "response-content-disposition": "inline",
    "response-content-type": "application/pdf"
  });
};

// Function to read object into buffer (for worker)
export const getObjectBuffer = async (objectName: string): Promise<Buffer> => {
  const cleanName = extractObjectName(objectName);
  const stream = await minioClient.getObject(BUCKET_NAME, cleanName);
  return new Promise((resolve, reject) => {
    const chunks: any[] = [];
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("end", () => {
      const result = Buffer.concat(chunks);
      console.log(`[Storage] Downloaded ${objectName}: ${result.length} bytes`);
      resolve(result);
    });
    stream.on("error", reject);
  });
};
