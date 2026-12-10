import { prisma } from './db.js';
export async function notifyRateLimit(userId:string, sender:string, nextAt:Date) {
  const user = await prisma.user.findUnique({ where:{id:userId} });
  if (!user?.slackAccessToken || !user.slackChannelId) return;
  const response = await fetch('https://slack.com/api/chat.postMessage', {
    method:'POST',
    headers:{ Authorization:`Bearer ${user.slackAccessToken}`, 'Content-Type':'application/json; charset=utf-8' },
    body:JSON.stringify({ channel:user.slackChannelId, text:`ReachInbox rate limit reached for ${sender}. Emails are queued for the next available window (${nextAt.toISOString()}).` })
  });
  const data = await response.json() as {ok:boolean;error?:string};
  if (!data.ok) console.error('Slack notification failed:', data.error);
}
