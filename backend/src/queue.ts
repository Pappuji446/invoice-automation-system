
import { QueueFactory } from "./lib/queue/factory";

// The main application queues
export const invoiceQueue = QueueFactory.getQueue("invoice-queue");
export const poSyncQueue = QueueFactory.getQueue("po-sync-queue");

// Export the factory for status/metrics usage
export { QueueFactory };
