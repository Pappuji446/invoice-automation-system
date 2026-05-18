import { logger } from "./logger";

/**
 * Retries an async function with exponential backoff
 * @param fn The function to retry
 * @param retries Number of retries (default: 3)
 * @param delay Initial delay in ms (default: 1000)
 */
export async function withRetry<T>(
  fn: () => Promise<T>, 
  retries = 3, 
  delay = 1000,
  context = "Database Operation"
): Promise<T> {
  let lastError: any;
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      
      // Don't retry if it's a known non-transient error (optional, but good)
      if (err.message.includes("unique constraint") || err.message.includes("ForeignKeyConstraintViolation")) {
        throw err;
      }

      logger.warn({ 
        stage: "retry_attempt", 
        attempt: i + 1, 
        context, 
        error: err.message 
      }, `Retryable error encountered. Retrying in ${delay}ms...`);

      if (i < retries - 1) {
        await new Promise(resolve => setTimeout(resolve, delay));
        // Exponential backoff
        delay *= 2;
      }
    }
  }
  
  logger.error({ 
    stage: "retry_failed", 
    attempts: retries, 
    context, 
    error: lastError.message 
  }, `All ${retries} retry attempts failed.`);
  
  throw lastError;
}
