import "dotenv/config";
import Redis from "ioredis";

const QUEUE_MODE = process.env.QUEUE_MODE || 'mock';
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

let connection: any;

if (QUEUE_MODE === 'production') {
  console.log(`🔌 REDIS ATTEMPTING CONNECTION: ${REDIS_URL}`);
  connection = new Redis(REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });

  connection.on('error', (err: any) => {
    console.error('❌ REDIS ERROR:', err.message);
  });
} else {
  console.log("⚠️ REDIS SYSTEM OFFLINE: Using Pure In-Memory Mock");
  connection = {
    on: () => {},
    add: async () => ({ id: 'mock-job-' + Math.random() }),
    onWaiting: () => {},
    status: 'ready',
    options: {},
    defineCommand: () => {},
    quit: async () => {},
    disconnect: () => {},
    ping: async () => 'PONG',
  };
}

export { connection };
export default connection;
