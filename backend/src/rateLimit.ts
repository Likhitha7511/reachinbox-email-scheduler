import { redis } from './redis.js';
import { config } from './config.js';

// Atomic shared per-sender hourly slot reservation. Returns 0 if reserved, otherwise next UTC hour.
const reserveScript = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local cap = tonumber(ARGV[2])
local member = ARGV[3]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - 3600000)
local count = redis.call('ZCARD', key)
if count < cap then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, 7200000)
  return 0
end
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local nextAt = now + 3600000
if oldest[2] then nextAt = tonumber(oldest[2]) + 3600000 end
return nextAt
`;
export async function reserveHourlySlot(sender:string, emailId:string, cap:number) {
  const now = Date.now();
  const hourKey = `hourly:${sender}:${new Date(now).toISOString().slice(0,13)}`;
  const result = Number(await redis.eval(reserveScript, 1, hourKey, now, Math.min(cap, config.hourlyLimit), emailId));
  return result;
}

// Shared minimum interval gate: atomically reserves a send-start timestamp.
const gateScript = `
local key=KEYS[1]
local now=tonumber(ARGV[1])
local interval=tonumber(ARGV[2])
local next=tonumber(redis.call('GET',key) or '0')
local slot=math.max(now,next)
redis.call('SET',key,slot+interval,'PX',interval*3)
return slot
`;
export async function reserveGlobalSendTime() {
  return Number(await redis.eval(gateScript, 1, 'global:send-gate', Date.now(), config.minInterval));
}
