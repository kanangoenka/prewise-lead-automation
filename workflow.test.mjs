import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from './fixtures.mjs';
import { Workflow } from './workflow.mjs';
import { retry, validate } from './qualification.mjs';

const sample = cases[0][1];
test('replay keeps one lead and does not deliver twice', async () => {
  let deliveries = 0;
  const flow = new Workflow({ deliver: async () => { deliveries++; } });
  const first = await flow.ingest(sample.source, sample.payload);
  const replay = await flow.ingest(sample.source, sample.payload);
  assert.equal(first.id, replay.id);
  assert.equal(replay.replay, true);
  assert.equal(deliveries, 1);
  flow.db.close();
});

test('delivery error exhausts retries and creates a handover', async () => {
  let attempts = 0;
  const flow = new Workflow({ deliver: async () => { attempts++; throw Error('transport'); } });
  const result = await flow.ingest(sample.source, sample.payload);
  assert.equal(attempts, 3);
  assert.equal(result.status, 'Handed Over');
  assert.equal(flow.db.prepare('SELECT stage FROM errors').get().stage, 'delivery');
  flow.db.close();
});

test('invalid qualification output retries before accepting repaired fields', async () => {
  const fixed = { need: 'app', fit: 'yes', budgetUsd: null, days: null,
    decisionMaker: null, company: null, location: null, sensitive: false };
  assert.deepEqual(await retry(attempt => validate(attempt ? fixed : { ...fixed, days: -1 })), fixed);
});

test('a clarification reply can qualify an existing Warm lead as Hot', async () => {
  const flow = new Workflow();
  const { source, payload } = cases.find(([name]) => name === 'warm-1')[1];
  const first = await flow.ingest(source, payload);
  const reply = await flow.ingest(source, { ...payload, message_id: 'w1-reply', text: 'I approve USD 3000 within 10 days.' });
  assert.equal(first.status, 'Awaiting Reply');
  assert.equal(reply.id, first.id);
  assert.equal(reply.decision.label, 'Hot');
  assert.equal(reply.action, 'booking_request');
  flow.db.close();
});

test('a sensitive qualification suppresses delivery even with Hot buying signals', async () => {
  const flow = new Workflow({ qualify: async () => ({
    data: { fit: 'yes', need: 'website', budgetUsd: 4000, days: 14, decisionMaker: true,
      company: null, location: null, sensitive: true },
    model: 'test-model', version: 'v2', attempts: 1
  }) });
  const result = await flow.ingest(sample.source, sample.payload);
  assert.equal(result.decision.label, 'Hot');
  assert.equal(result.decision.confidence, 0.25);
  assert.equal(result.status, 'Handed Over');
  assert.equal(flow.db.prepare('SELECT COUNT(*) AS count FROM outbox').get().count, 0);
  flow.db.close();
});
