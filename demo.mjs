import { cases } from './fixtures.mjs';
import { Workflow } from './workflow.mjs';

const workflow = new Workflow({
  bookingUrl: 'https://example.test/consult',
  deliver: async message => console.log('Simulated outbound:', message.body)
});
for (const name of ['hot-1', 'warm-1', 'cold-1', 'adversarial-1']) {
  const [, { source, payload }] = cases.find(([id]) => id === name);
  console.log('\n' + name, source, payload.message || payload.text);
  const result = await workflow.ingest(source, payload);
  const { data, model, version } = result.qualification;
  console.log(JSON.stringify({ extracted: data, model, version, score: result.decision,
    action: result.action, status: result.status }, null, 2));
}
console.table(workflow.db.prepare('SELECT source, score, status, owner FROM leads').all());
console.table(workflow.db.prepare('SELECT type, state FROM outbox').all());
workflow.db.close();
