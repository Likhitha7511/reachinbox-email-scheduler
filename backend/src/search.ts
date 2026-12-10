import { Client } from '@elastic/elasticsearch';
import { config } from './config.js';
const es = new Client({ node: config.elasticUrl });
export async function indexEmail(doc: { id:string; userId:string; recipient:string; subject:string; status:string; scheduledAt:Date; sentAt?:Date|null }) {
  try {
    await es.index({ index:'emails', id:doc.id, document: { ...doc, scheduledAt:doc.scheduledAt.toISOString(), sentAt:doc.sentAt?.toISOString() ?? null } });
  } catch (e) { console.error('Elasticsearch indexing failed:', e); }
}
export async function searchEmails(userId:string, q:string) {
  try {
    const result = await es.search({ index:'emails', query:{ bool:{ filter:[{term:{userId}}], must:q ? [{multi_match:{query:q,fields:['recipient','subject','status']}}] : [{match_all:{}}] } } });
    return result.hits.hits.map(h => h._source);
  } catch { return []; }
}
