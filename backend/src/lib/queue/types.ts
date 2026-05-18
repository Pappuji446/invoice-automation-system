
export interface QueueJob {
  id: string;
  name: string;
  data: any;
}

export interface QueueOptions {
  attempts?: number;
  backoff?: {
    type: string;
    delay: number;
  };
  removeOnComplete?: boolean | number;
  delay?: number;
}

export interface IQueue {
  add(name: string, data: any, opts?: QueueOptions): Promise<QueueJob>;
  getWaitingCount(): Promise<number>;
  getActiveCount(): Promise<number>;
  getCompletedCount(): Promise<number>;
  getFailedCount(): Promise<number>;
  getDelayedCount(): Promise<number>;
  close(): Promise<void>;
  getName(): string;
  isMock(): boolean;
}

export interface QueueStatus {
  mode: 'production' | 'mock';
  isRedisAvailable: boolean;
  queues: {
    name: string;
    waiting: number;
    active: number;
    completed: number;
    failed: number;
    delayed: number;
  }[];
}
