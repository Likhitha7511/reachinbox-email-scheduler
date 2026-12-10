import { Worker } from 'bullmq';
import { redis } from './redis.js';
import { prisma } from './db.js';
import { config } from './config.js';
import { EMAIL_QUEUE, enqueueEmail } from './queue.js';
import { reserveHourlySlot, reserveGlobalSendTime } from './rateLimit.js';
import { notifyRateLimit } from './slack.js';
import { sendMail } from './mailer.js';
import { indexEmail } from './search.js';

const worker = new Worker(EMAIL_QUEUE, async job => {
  const email = await prisma.email.findUnique({ where:{id:job.data.emailId} });
  if (!email || email.status === 'sent' || email.status === 'failed') return;
  const claim = await prisma.email.updateMany({ where:{id:email.id,status:'scheduled'}, data:{status:'processing'} });
  if (claim.count === 0) return;

  const reserved = await reserveHourlySlot(email.senderEmail, email.id, config.hourlyLimit);
  if (reserved > 0) {
    await prisma.email.update({ where:{id:email.id}, data:{status:'scheduled',scheduledAt:new Date(reserved)} });
    await notifyRateLimit(email.userId, email.senderEmail, new Date(reserved));
    await enqueueEmail(email.id, new Date(reserved));
    return;
  }

  const sendAt = await reserveGlobalSendTime();
  if (sendAt > Date.now()) await new Promise(resolve => setTimeout(resolve, sendAt - Date.now()));

  try {
    const previewUrl = await sendMail(email.recipient,email.senderEmail,email.subject,email.body);
    const updated = await prisma.email.update({ where:{id:email.id}, data:{status:'sent',sentAt:new Date(),previewUrl} });
    await indexEmail(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown SMTP error';
    const updated = await prisma.email.update({ where:{id:email.id}, data:{status:'failed',error:message} });
    await indexEmail(updated);
    throw err;
  }
}, { connection:redis, concurrency:config.concurrency });

worker.on('failed',(job,err) => console.error('Email job failed',job?.id,err));
console.log(`Email worker online (concurrency=${config.concurrency})`);

// Reconcile pending DB records after restart; deterministic BullMQ job IDs prevent duplicate queue entries.
async function reconcile() {
  const pending = await prisma.email.findMany({ where:{status:'scheduled'} });
  for (const email of pending) await enqueueEmail(email.id,email.scheduledAt);
}
reconcile().catch(console.error);
