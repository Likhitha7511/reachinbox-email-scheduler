import express from 'express';
import cors from 'cors';
import session from 'express-session';
import passport from './auth.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { emailQueue } from './queue.js';
import { enqueueEmail } from './queue.js';
import { indexEmail, searchEmails } from './search.js';
import { Queue } from 'bullmq';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';

const app=express();
app.use(cors({origin:config.frontendUrl,credentials:true}));
app.use(express.json({limit:'10mb'}));
app.use(session({secret:process.env.SESSION_SECRET || 'dev-only-change-me',resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax'}}));
app.use(passport.initialize()); app.use(passport.session());
const requireAuth=(req:any,res:any,next:any)=>req.user?next():res.status(401).json({error:'Authentication required'});
app.get('/health',(_req,res)=>res.json({ok:true}));
app.get('/auth/google',passport.authenticate('google',{scope:['profile','email']}));
app.get('/auth/google/callback',passport.authenticate('google',{failureRedirect:`${config.frontendUrl}/?login=failed`}),(_req,res)=>res.redirect(config.frontendUrl));
app.get('/auth/me',(req:any,res)=>res.json({user:req.user||null}));
app.post('/auth/logout',(req:any,res)=>req.logout(()=>req.session.destroy(()=>res.json({ok:true}))));
app.get('/auth/slack',requireAuth,(req:any,res)=>{
  const state=Buffer.from(JSON.stringify({userId:req.user.id,nonce:crypto.randomUUID()})).toString('base64url');
  const url=new URL('https://slack.com/oauth/v2/authorize');
  url.searchParams.set('client_id',process.env.SLACK_CLIENT_ID||'');
  url.searchParams.set('scope','chat:write');
  url.searchParams.set('redirect_uri',process.env.SLACK_REDIRECT_URI||`${config.apiUrl}/auth/slack/callback`);
  url.searchParams.set('state',state); res.redirect(url.toString());
});
app.get('/auth/slack/callback',async(req:any,res)=>{
  try {
    const state=JSON.parse(Buffer.from(String(req.query.state),'base64url').toString());
    const tokenRes=await fetch('https://slack.com/api/oauth.v2.access',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:String(req.query.code),client_id:process.env.SLACK_CLIENT_ID||'',client_secret:process.env.SLACK_CLIENT_SECRET||'',redirect_uri:process.env.SLACK_REDIRECT_URI||`${config.apiUrl}/auth/slack/callback`})});
    const token=await tokenRes.json() as any;
    if(!token.ok) throw new Error(token.error||'Slack OAuth failed');
    await prisma.user.update({where:{id:state.userId},data:{slackAccessToken:token.access_token,slackChannelId:token.incoming_webhook?.channel_id||token.team?.id}});
    res.redirect(`${config.frontendUrl}/?slack=connected`);
  } catch(e) { console.error(e); res.redirect(`${config.frontendUrl}/?slack=failed`); }
});
app.get('/auth/slack/status',requireAuth,async(req:any,res)=>{const u=await prisma.user.findUnique({where:{id:req.user.id}});res.json({connected:!!u?.slackAccessToken});});
app.post('/auth/slack/disconnect',requireAuth,async(req:any,res)=>{await prisma.user.update({where:{id:req.user.id},data:{slackAccessToken:null,slackChannelId:null}});res.json({ok:true});});

app.post('/api/emails/schedule',requireAuth,async(req:any,res)=>{
  const {subject,body,startAt,delayBetweenEmailsMs=2000,recipients,senderEmail}=req.body;
  if(!subject||!body||!startAt||!Array.isArray(recipients)||!recipients.length) return res.status(400).json({error:'subject, body, startAt and recipients are required'});
  const start=new Date(startAt); if(Number.isNaN(start.getTime())) return res.status(400).json({error:'Invalid startAt'});
  const clean=recipients.map((x:string)=>String(x).trim().toLowerCase()).filter((x:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  if(!clean.length) return res.status(400).json({error:'No valid recipient email addresses'});
  const rows=[];
  for(let i=0;i<clean.length;i++){
    const idempotencyKey=`${req.user.id}:${clean[i]}:${start.toISOString()}:${subject}`;
    const row=await prisma.email.upsert({where:{idempotencyKey},update:{},create:{
      userId:req.user.id,recipient:clean[i],senderEmail:senderEmail||req.user.email,subject,body,
      scheduledAt:new Date(start.getTime()+i*Math.max(0,Number(delayBetweenEmailsMs))),idempotencyKey
    }});
    await enqueueEmail(row.id,row.scheduledAt); await indexEmail(row); rows.push(row);
  }
  res.status(202).json({scheduled:rows.length,emails:rows});
});
app.get('/api/emails',requireAuth,async(req:any,res)=>{
  const status=String(req.query.status||'');
  const q=String(req.query.q||'');
  if(q){const hits=await searchEmails(req.user.id,q);return res.json({emails:hits});}
  const where:any={userId:req.user.id};
  if(status==='scheduled') where.status={in:['scheduled','processing']};
  else if(status==='sent'||status==='failed') where.status=status;
  const emails=await prisma.email.findMany({where,orderBy:{scheduledAt:'desc'},take:500});
  res.json({emails});
});
const serverAdapter=new ExpressAdapter(); serverAdapter.setBasePath('/admin/queues');
createBullBoard({queues:[new BullMQAdapter(emailQueue)],serverAdapter});
app.use('/admin/queues',serverAdapter.getRouter());
app.listen(config.port,()=>console.log(`API listening at ${config.apiUrl}`));
