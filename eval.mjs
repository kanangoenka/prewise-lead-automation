import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { cases } from './fixtures.mjs';
import { Workflow } from './workflow.mjs';

const labels = ['Hot', 'Warm', 'Cold'];
const ratio = (n, d) => d ? n / d : null;
const percent = n => n === null ? 'n/a' : (100 * n).toFixed(1) + '%';
const runs = [];
for (const version of ['v1', 'v2']) {
  const workflow = new Workflow({ version, bookingUrl: '' });
  const byCase = new Map();
  const confusion = Object.fromEntries(labels.map(label => [label, Object.fromEntries(labels.map(prediction => [prediction, 0]))]));
  const rows = [];
  let correctFields = 0;
  let totalFields = 0;
  for (const [name, { source, payload }, expected, route, fields, duplicateOf, replay = false] of cases) {
    const start = performance.now();
    const before = workflow.db.prepare('SELECT COUNT(*) AS count FROM outbox').get().count;
    const result = await workflow.ingest(source, payload);
    const after = workflow.db.prepare('SELECT COUNT(*) AS count FROM outbox').get().count;
    const latencyMs = performance.now() - start;
    const predicted = result.decision.label;
    confusion[expected][predicted]++;
    const mismatched = Object.entries(fields).filter(([key, value]) => result.qualification.data[key] !== value).map(([key]) => key);
    correctFields += Object.keys(fields).length - mismatched.length;
    totalFields += Object.keys(fields).length;
    const duplicateCorrect = duplicateOf ? result.id === byCase.get(duplicateOf) && !!result.replay === replay && (!replay || before === after) : null;
    byCase.set(name, result.id);
    rows.push({ name, expected, predicted, route, actualRoute: result.action, duplicateCorrect,
      mismatched, latencyMs, replay, inputTokens: replay ? 0 : result.qualification.inputTokens,
      outputTokens: replay ? 0 : result.qualification.outputTokens, model: result.qualification.model });
  }
  const total = rows.length;
  const dupes = rows.filter(row => row.duplicateCorrect !== null);
  const inputTokens = rows.reduce((sum, row) => sum + row.inputTokens, 0);
  const outputTokens = rows.reduce((sum, row) => sum + row.outputTokens, 0);
  const offline = rows[0].model === 'offline-simulator';
  const { INPUT_USD_PER_MILLION: inputPrice, OUTPUT_USD_PER_MILLION: outputPrice } = process.env;
  const costPerLeadUsd = offline || process.env.OLLAMA_MODEL ? 0 : inputPrice && outputPrice ? (inputTokens * Number(inputPrice) + outputTokens * Number(outputPrice)) / 1e6 / total : null;
  runs.push({ version, model: rows[0].model, total, confusion, inputTokens, outputTokens, costPerLeadUsd,
    accuracy: ratio(rows.filter(row => row.predicted === row.expected).length, total),
    extraction: ratio(correctFields, totalFields),
    routing: ratio(rows.filter(row => row.route === row.actualRoute).length, total),
    duplicates: ratio(dupes.filter(row => row.duplicateCorrect).length, dupes.length),
    meanLatencyMs: rows.reduce((sum, row) => sum + row.latencyMs, 0) / total,
    classes: Object.fromEntries(labels.map(label => [label, {
      precision: ratio(confusion[label][label], labels.reduce((sum, actual) => sum + confusion[actual][label], 0)),
      recall: ratio(confusion[label][label], labels.reduce((sum, predicted) => sum + confusion[label][predicted], 0))
    }])),
    rows
  });
  workflow.db.close();
}
const output = [
  '# Evaluation results', '',
  '31 labelled synthetic events traverse the workflow. Extraction accuracy covers only fields with explicit fixture labels. Replays count as events. Offline variant comparisons measure simulator behavior. Set the model and API key to run both actual prompts.', '',
  '| Variant | Model | Accuracy | Hot recall | Extraction | Routing | Duplicate handling | Mean ms | USD/event |',
  '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...runs.map(run => '| ' + [run.version, run.model, percent(run.accuracy), percent(run.classes.Hot.recall), percent(run.extraction), percent(run.routing), percent(run.duplicates), run.meanLatencyMs.toFixed(2), run.costPerLeadUsd ?? 'n/a'].join(' | ') + ' |'),
  ...runs.flatMap(run => ['', '## ' + run.version, '', '| Actual / predicted | Hot | Warm | Cold | Precision | Recall |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...labels.map(label => '| ' + [label, ...labels.map(p => run.confusion[label][p]), percent(run.classes[label].precision), percent(run.classes[label].recall)].join(' | ') + ' |'),
    '', ...run.rows.filter(row => row.predicted !== row.expected || row.route !== row.actualRoute || row.mismatched.length || row.duplicateCorrect === false)
      .map(row => '- ' + row.name + ' expected ' + row.expected + '/' + row.route + ' and received ' + row.predicted + '/' + row.actualRoute + (row.mismatched.length ? '. Field mismatches include ' + row.mismatched.join(', ') + '.' : '.'))
  ]),
  '', '## Interpretation', '',
  runs[0].model === 'offline-simulator'
    ? 'The v1 offline simulator misses the misspelled website in noisy-1. The v2 simulator normalizes that spelling and the v2 prompt explicitly covers noisy and mixed-language requests. Use v2 as the default for the demo. The fixture informed this change, so use a separate holdout to estimate live recall.'
    : 'Both prompts targeted the same model. Compare Hot recall first, then check routing errors and the review workload. Confirm nonzero token usage before interpreting results. Use a separate holdout before choosing a production prompt.',
  '', 'High-confidence Hot requires service fit, qualifying budget and urgency. Uncertain records reach a human so they can recover leads beyond the automated threshold.', ''
].join('\n');
await writeFile('evaluation.json', JSON.stringify(runs, null, 2) + '\n');
await writeFile('EVALUATION.md', output);
console.log(output);
