import { Queue } from 'bullmq';
import { redis } from './redis.js';
export const EMAIL_QUEUE = 'outbound-emails';
export const emailQueue = new Queue(EMAIL_QUEUE, { connection: redis });
export async function enqueueEmail(emailId: string, scheduledAt: Date) {
  const delay = Math.max(0, scheduledAt.getTime() - Date.now());
  await emailQueue.add('send-email', { emailId }, {
    jobId: emailId, delay, attempts: 8, backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: false, removeOnFail: false
  });
}
