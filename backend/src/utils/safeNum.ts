/**
 * CONFIDENCE LIFECYCLE STATES
 * VALID: Numeric confidence available and reliable.
 * UNKNOWN: Extraction path reached but no signals found.
 * DEGRADED: AI provider unavailable, falling back to basic patterns.
 * SKIPPED: Extraction not attempted due to critical infrastructure failure.
 * RECOVERY: AI failed but Regex provided a high-confidence match.
 */
export type ConfidenceState = 'VALID' | 'UNKNOWN' | 'DEGRADED' | 'SKIPPED' | 'RECOVERY';

export interface ConfidenceResult {
  value: number;
  state: ConfidenceState;
}

/**
 * Guarantees a valid ConfidenceResult.
 */
export function wrapConfidence(value: any, state: ConfidenceState = 'VALID'): ConfidenceResult {
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  const safeValue = !Number.isFinite(n) ? 0 : Math.max(0, Math.min(1, n));
  
  // Auto-downgrade to UNKNOWN if value is 0 and it was marked VALID
  let finalState = state;
  if (state === 'VALID' && safeValue === 0) finalState = 'UNKNOWN';
  if (state === 'VALID' && safeValue < 0.3) finalState = 'DEGRADED';
  
  return { value: safeValue, state: finalState };
}

/**
 * Legacy support for raw numeric guards.
 * Ensures NO NaN propagation.
 */
export function safeConfidence(value: any, fallback: number = 0): number {
  if (value === null || value === undefined) return fallback;
  
  // If it's already a number, just bound it
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return fallback;
    return Math.max(0, Math.min(1, value));
  }

  // Parse strings or other types
  const n = parseFloat(String(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

/**
 * Guarantees a finite numeric value.
 * Handles: undefined, null, NaN, Infinity, strings.
 */
export function safeNum(value: any, fallback: number = 0): number {
  if (value === null || value === undefined) return fallback;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  if (!Number.isFinite(n)) return fallback;
  return n;
}

/**
 * Safely averages an array of potentially non-numeric values.
 * Filters out NaN/undefined before averaging.
 */
export function safeAverage(values: any[], fallback: number = 0): number {
  const valid = values
    .map(v => typeof v === 'number' && Number.isFinite(v) ? v : parseFloat(String(v)))
    .filter(n => Number.isFinite(n));
    
  if (valid.length === 0) return fallback;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

