/**
 * RENDER SLA TRACKER
 * Aggregates real-time performance metrics for the document preview pipeline.
 */

class RenderSLATracker {
  private static instance: RenderSLATracker;
  private metrics = {
    totalRequests: 0,
    l1Hits: 0,
    l2Hits: 0,
    latencies: [] as number[],
    errors: 0
  };

  private constructor() {}

  public static getInstance(): RenderSLATracker {
    if (!RenderSLATracker.instance) {
      RenderSLATracker.instance = new RenderSLATracker();
    }
    return RenderSLATracker.instance;
  }

  public record(latencyMs: number, source: 'L1' | 'L2' | 'REMOTE', isError: boolean = false) {
    this.metrics.totalRequests++;
    if (source === 'L1') this.metrics.l1Hits++;
    if (source === 'L2') this.metrics.l2Hits++;
    if (isError) this.metrics.errors++;
    
    this.metrics.latencies.push(latencyMs);
    if (this.metrics.latencies.length > 100) {
      this.metrics.latencies.shift(); // Keep sliding window of last 100
    }
  }

  public getStats() {
    const avgLatency = this.metrics.latencies.length > 0 
      ? this.metrics.latencies.reduce((a, b) => a + b, 0) / this.metrics.latencies.length 
      : 0;
    
    const cacheHitRate = this.metrics.totalRequests > 0 
      ? ((this.metrics.l1Hits + this.metrics.l2Hits) / this.metrics.totalRequests) 
      : 0;

    const successRate = this.metrics.totalRequests > 0 
      ? ((this.metrics.totalRequests - this.metrics.errors) / this.metrics.totalRequests) 
      : 1;

    return {
      avgLatencyMs: Math.round(avgLatency),
      cacheHitRate,
      l1HitRate: this.metrics.totalRequests > 0 ? (this.metrics.l1Hits / this.metrics.totalRequests) : 0,
      l2HitRate: this.metrics.totalRequests > 0 ? (this.metrics.l2Hits / this.metrics.totalRequests) : 0,
      successRate,
      sampleSize: this.metrics.totalRequests
    };
  }
}

export const renderSla = RenderSLATracker.getInstance();
