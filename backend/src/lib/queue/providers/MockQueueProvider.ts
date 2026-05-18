
import { IQueue, QueueJob, QueueOptions } from "../types";
import { logger } from "../../../utils/logger";

export class MockQueueProvider implements IQueue {
  private name: string;
  private processor: any;

  constructor(name: string) {
    this.name = name;
    logger.warn(`⚠️ INITIALIZING MOCK QUEUE: ${name} (Degraded Mode)`);
  }

  private static activeJobs = 0;
  private static maxConcurrency = 4; // Target: 2-4 workers max for stability
  private static jobQueue: (() => Promise<void>)[] = [];

  private async runJob(fn: () => Promise<void>) {
    if (MockQueueProvider.activeJobs >= MockQueueProvider.maxConcurrency) {
      MockQueueProvider.jobQueue.push(fn);
      return;
    }

    MockQueueProvider.activeJobs++;
    try {
      await fn();
    } finally {
      MockQueueProvider.activeJobs--;
      if (MockQueueProvider.jobQueue.length > 0) {
        const next = MockQueueProvider.jobQueue.shift();
        if (next) this.runJob(next);
      }
    }
  }

  async add(name: string, data: any, opts?: QueueOptions): Promise<QueueJob> {
    logger.info({ queue: this.name, job: name, activeJobs: MockQueueProvider.activeJobs }, "Mock Queue: Enqueuing job for throttled execution");

    const jobId = `mock-job-${Math.random().toString(36).slice(2, 9)}`;

    this.runJob(async () => {
      try {
        if (this.name === 'invoice-queue') {
          const { processInvoice } = require("../../../services/processor");
          await processInvoice(data.invoiceId, data.tenantId, data.objectName, data.cid || 'mock-seed');
        } else if (this.name === 'po-sync-queue') {
           const { syncPO } = require("../../../services/poSync");
           await syncPO(data.tenantId, data.poId);
        }
      } catch (err) {
        logger.error({ err, jobId }, "Mock processing failed");
      }
    });

    return {
      id: jobId,
      name,
      data
    };
  }

  async getWaitingCount(): Promise<number> { return 0; }
  async getActiveCount(): Promise<number> { return 0; }
  async getCompletedCount(): Promise<number> { return 0; }
  async getFailedCount(): Promise<number> { return 0; }
  async getDelayedCount(): Promise<number> { return 0; }

  async close(): Promise<void> {
    logger.info(`Mock queue ${this.name} closed.`);
  }

  getName(): string {
    return this.name;
  }

  isMock(): boolean {
    return true;
  }
}
