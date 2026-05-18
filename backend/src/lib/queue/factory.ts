
import { IQueue } from "./types";
import { MockQueueProvider } from "./providers/MockQueueProvider";
import { BullMQProvider } from "./providers/BullMQProvider";
import { logger } from "../../utils/logger";

const QUEUE_MODE = process.env.QUEUE_MODE || 'mock';

class QueueFactory {
  private static instances: Map<string, IQueue> = new Map();

  static getQueue(name: string): IQueue {
    if (this.instances.has(name)) {
      return this.instances.get(name)!;
    }

    let queue: IQueue;

    if (QUEUE_MODE === 'production') {
      try {
        queue = new BullMQProvider(name);
        logger.info(`✅ Initialized Production Queue: ${name}`);
      } catch (err) {
        logger.error({ err, name }, "Failed to initialize BullMQ. Falling back to Mock.");
        queue = new MockQueueProvider(name);
      }
    } else {
      queue = new MockQueueProvider(name);
    }

    this.instances.set(name, queue);
    return queue;
  }

  static getMode(): 'production' | 'mock' {
    return QUEUE_MODE as 'production' | 'mock';
  }

  static getAllQueues(): IQueue[] {
    return Array.from(this.instances.values());
  }
}

export { QueueFactory };
