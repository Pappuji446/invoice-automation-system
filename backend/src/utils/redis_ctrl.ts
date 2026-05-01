import Redis from "ioredis";

export const redis = process.env.REDIS_URL 
  ? new Redis(process.env.REDIS_URL) 
  : new Redis({
      host: process.env.REDIS_HOST || "redis",
      port: parseInt(process.env.REDIS_PORT || "6379"),
    });

const CB_LUA_SCRIPT = `
local failures_key = KEYS[1]
local state_key = KEYS[2]
local report_failure = ARGV[1]
local threshold = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])

-- 1. Check if circuit is already OPEN
local is_open = redis.call("EXISTS", state_key)
if is_open == 1 then
  return "OPEN"
end

-- 2. If CLOSED and a failure is reported, increment counter
if report_failure == "1" then
  local current_failures = redis.call("INCR", failures_key)
  if current_failures >= threshold then
    -- 3. Transition to OPEN atomically with TTL
    redis.call("SET", state_key, "open", "EX", ttl)
    return "OPENED"
  end
end

return "CLOSED"
`;

// Register the Lua script with ioredis
redis.defineCommand("checkCircuit", {
  numberOfKeys: 2,
  lua: CB_LUA_SCRIPT,
});

export async function getCircuitStatus(reportFailure = false): Promise<string> {
  const failuresKey = "invoice:cb:failures";
  const stateKey = "invoice:cb:state";
  const threshold = 5;
  const ttl = 300; // 5 minutes

  // @ts-ignore - custom command
  return await redis.checkCircuit(
    failuresKey,
    stateKey,
    reportFailure ? "1" : "0",
    threshold,
    ttl
  );
}

export async function resetCircuit(): Promise<void> {
  const failuresKey = "invoice:cb:failures";
  const stateKey = "invoice:cb:state";
  
  await redis.del(failuresKey, stateKey);
  console.log(JSON.stringify({ stage: "cb_reset", message: "Circuit breaker reset to CLOSED" }));
}
