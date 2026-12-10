# ReachInbox – Full-stack Email Scheduler

A TypeScript monorepo starter implementation for the ReachInbox hiring assignment.

## Stack
- Frontend: React, Vite, TypeScript, Tailwind CSS
- API/worker: Express, TypeScript, BullMQ, Redis, PostgreSQL (Prisma)
- SMTP: Ethereal Email
- Search: Elasticsearch
- Queue UI: Bull Board
- Auth: Google OAuth (Passport)
- Slack: OAuth v2 + chat.postMessage

## Important setup notes
This repository contains real integration code, but credentials and provider-side OAuth configuration must be supplied by you. The Figma URL/design was not included in the assignment text, so the dashboard uses a clean SaaS layout rather than claiming pixel-perfect Figma matching.

### Requirements
Node.js 20+, Docker Desktop, Google OAuth credentials, Slack app credentials.

### 1. Configure environment
Copy `backend/.env.example` to `backend/.env` and fill in:
- `DATABASE_URL`
- `REDIS_URL`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`
- `SESSION_SECRET`
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI`
- `FRONTEND_URL`, `API_URL`
- `ELASTICSEARCH_URL`
- `MAX_EMAILS_PER_HOUR_PER_SENDER` (default 200)
- `WORKER_CONCURRENCY` (default 5)
- `MIN_SEND_INTERVAL_MS` (default 2000)

Ethereal credentials are generated at runtime if `ETHEREAL_USER` and `ETHEREAL_PASS` are omitted. The API prints the Ethereal preview URL after a successful send.

### 2. Start infrastructure
From repository root:
```bash
docker compose up -d
```

### 3. Install and initialize
```bash
npm install
npm run db:generate
npm run db:migrate
```

### 4. Run API + worker
```bash
npm run dev:backend
```
The API and worker are started together for local development. For separate processes use `npm run dev:api` and `npm run dev:worker`.

### 5. Run frontend
```bash
npm run dev:frontend
```
Open http://localhost:5173. Configure Google OAuth redirect URI as:
`http://localhost:4000/auth/google/callback`
and Slack redirect URI as:
`http://localhost:4000/auth/slack/callback`.

## Architecture
1. The API validates a request, writes each recipient email to PostgreSQL, and enqueues a BullMQ delayed job with a deterministic job ID.
2. Redis persists BullMQ jobs. PostgreSQL is the durable business record. On restart, BullMQ restores delayed jobs from Redis; a reconciliation routine re-enqueues pending DB rows if a Redis job is missing.
3. Each email row has a unique idempotency key. The worker atomically claims a row before sending. A job that has already been claimed/sent is not sent again.
4. Worker concurrency is configurable using `WORKER_CONCURRENCY`.
5. A Redis Lua script reserves a per-sender hourly slot atomically across workers/instances. When the window is full, the job is rescheduled to the next available window, not failed or dropped.
6. A separate Redis global send gate enforces `MIN_SEND_INTERVAL_MS` between SMTP send starts. This gate is atomic across workers.
7. When a sender hits the hourly cap, the API looks up the tenant's stored Slack OAuth token and sends a real Slack `chat.postMessage`. If no Slack connection exists, it safely skips notification.
8. Elasticsearch indexes email records for search. PostgreSQL remains the source of truth.
9. Bull Board is mounted at `/admin/queues` (protect this route before deploying publicly).

## Rate-limit behavior and trade-offs
- Default: 200 emails per sender per UTC hour; configurable with `MAX_EMAILS_PER_HOUR_PER_SENDER`.
- Default minimum interval: 2 seconds between sends globally; configurable with `MIN_SEND_INTERVAL_MS`.
- Hourly reservation uses a Redis sorted-set + Lua script keyed by sender and UTC hour. It is shared by all workers.
- A job over the limit is moved to the next UTC hour boundary, preserving its relative order as far as possible.
- The global minimum interval is a shared Redis gate. It may reduce throughput when many senders are active, but makes provider throttling predictable.
- SMTP is not a transactional system. A process can crash after the SMTP provider accepts a message but before PostgreSQL is updated. Exactly-once delivery cannot be guaranteed by SMTP alone; this implementation uses deterministic queue IDs, DB claims, and status checks to minimize duplicates. A production provider with idempotency support is preferable.

## API
- `GET /health`
- `GET /auth/google`
- `GET /auth/me`
- `POST /auth/logout`
- `GET /auth/slack`
- `GET /auth/slack/status`
- `POST /auth/slack/disconnect`
- `POST /api/emails/schedule`
- `GET /api/emails?status=scheduled|sent|failed&q=...`
- `GET /admin/queues`

Schedule body:
```json
{
  "subject": "Hello",
  "body": "A personalized message",
  "startAt": "2026-12-20T10:00:00.000Z",
  "delayBetweenEmailsMs": 2000,
  "hourlyLimit": 200,
  "recipients": ["person@example.com"],
  "senderEmail": "sender@example.com"
}
```
`hourlyLimit` is accepted as a requested cap but is clamped to the server-configured maximum so a client cannot raise the global policy. For multi-tenant deployments, configure per-tenant policy in the database rather than trusting the browser.

## Demo checklist
1. Sign in using Google OAuth.
2. Upload a CSV with an `email` column, compose a message, and schedule.
3. Show Scheduled Emails.
4. Wait for a due email and show Sent Emails; open the Ethereal preview URL printed by the API.
5. Schedule a future email, stop the API/worker, restart, and verify it remains queued and sends at its scheduled time.
6. To demonstrate throttling, temporarily set `MAX_EMAILS_PER_HOUR_PER_SENDER=2` and `MIN_SEND_INTERVAL_MS=2000`, schedule 3+ recipients, and observe delayed jobs and Slack notification.

## Assumptions
- One Google-authenticated user is treated as one tenant in this starter.
- Sender identities are logical sender addresses; Ethereal provides the SMTP transport for the demo.
- Slack OAuth uses the bot token and posts to the channel selected during Slack installation.
- Elasticsearch is used as a searchable index, while PostgreSQL is authoritative.
- The assignment's Figma URL was missing; adjust CSS after receiving the actual design.
