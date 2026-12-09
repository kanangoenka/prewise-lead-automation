import { createServer } from 'node:http';
import { Workflow, normalize } from './workflow.mjs';
import { cases } from './fixtures.mjs';

const workflow = new Workflow({ path: process.env.LEAD_DB || 'leads.sqlite' });
let work = Promise.resolve();

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body, null, 2));
}

createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    return send(res, 200, {
      service: 'Prewise lead automation',
      mode: 'Synthetic leads only',
      samples: '/samples',
      webhooks: ['POST /webhooks/website', 'POST /webhooks/instagram']
    });
  }
  if (req.method === 'GET' && req.url === '/samples') {
    return send(res, 200, Object.fromEntries(cases.slice(0, 25).map(([name, input]) => [name, input])));
  }
  const match = req.url?.match(/^\/webhooks\/(website|instagram)$/);
  if (req.method !== 'POST' || !match) return send(res, 404, { error: 'Use GET /samples or POST /webhooks/{website,instagram}' });
  const chunks = [];
  let bytes = 0;
  try {
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 24_000) {
        send(res, 413, { error: 'Payload too large' });
        return;
      }
      chunks.push(chunk);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    normalize(match[1], payload);
    const job = work.then(() => workflow.ingest(match[1], payload));
    work = job.catch(() => {});
    try {
      const result = await job;
      const { qualification, ...response } = result;
      return send(res, 200, { ...response, model: qualification.model, version: qualification.version });
    } catch {
      return send(res, 503, { error: 'Processing unavailable. Retry with the same event ID.' });
    }
  } catch {
    return send(res, 400, { error: 'Invalid JSON or lead fields' });
  }
}).listen(Number(process.env.PORT || 3000), process.env.LEAD_HOST || '127.0.0.1');
