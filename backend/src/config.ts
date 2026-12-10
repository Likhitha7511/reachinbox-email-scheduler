import 'dotenv/config';
export const config = {
  port: Number(process.env.PORT || 4000),
  apiUrl: process.env.API_URL || 'http://localhost:4000',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  elasticUrl: process.env.ELASTICSEARCH_URL || 'http://localhost:9200',
  concurrency: Number(process.env.WORKER_CONCURRENCY || 5),
  minInterval: Number(process.env.MIN_SEND_INTERVAL_MS || 2000),
  hourlyLimit: Number(process.env.MAX_EMAILS_PER_HOUR_PER_SENDER || 200),
};
