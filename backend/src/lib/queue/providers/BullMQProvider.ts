
import { Queue } from "bullmq";
import { IQueue, QueueJob, QueueOptions } from "../types";
import connection from "../../../redis";

export class BullMQProvider implements IQueue {
  private queue: Queue;

  constructor(name: string) {
    this.queue = new Queue(name, { connection });
  }

  async add(name: string, data: any, opts?: QueueOptions): Promise<QueueJob> {
    const job = await this.queue.add(name, data, opts as any);
    return {
      id: job.id || 'unknown',
      name: job.name,
      data: job.data
    };
  }

  async getWaitingCount(): Promise<number> { return this.queue.getWaitingCount(); }
  async getActiveCount(): Promise<number> { return this.queue.getActiveCount(); }
  async getCompletedCount(): Promise<number> { return this.queue.getCompletedCount(); }
  async getFailedCount(): Promise<number> { return this.queue.getFailedCount(); }
  async getDelayedCount(): Promise<number> { return this.queue.getDelayedCount(); }

  async close(): Promise<void> {
    await this.queue.close();
  }

  getName(): string {
    return this.queue.name;
  }

  isMock(): boolean {
    return false;
  }
}
