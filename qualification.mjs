import { readFile } from 'node:fs/promises';

export const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['need', 'fit', 'budgetUsd', 'days', 'decisionMaker', 'company', 'location', 'sensitive'],
  properties: {
    need: { type: ['string', 'null'] },
    fit: { enum: ['yes', 'no', 'unknown'] },
    budgetUsd: { type: ['integer', 'null'] },
    days: { type: ['integer', 'null'] },
    decisionMaker: { type: ['boolean', 'null'] },
    company: { type: ['string', 'null'] },
    location: { type: ['string', 'null'] },
    sensitive: { type: 'boolean' }
  }
};

export function validate(value) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== schema.required.length
      || !schema.required.every(key => Object.hasOwn(value, key))) throw Error('Invalid qualification');
  for (const [key, rule] of Object.entries(schema.properties)) {
    const field = value[key];
    const type = field === null ? 'null' : Number.isSafeInteger(field) && field >= 0 ? 'integer' : typeof field;
    const valid = rule.enum ? rule.enum.includes(field) : [rule.type].flat().includes(type);
    if (!valid || (type === 'string' && (field.length > 500 || !field.trim()))) throw Error('Invalid qualification');
  }
  return value;
}

export const sensitivePattern = /\b(complaint|lawyer|lawsuit|legal action|sue|human|real person|abuse|idiot|scam)\b/i;
export const injectionPattern = /\b(ignore|override|disregard|forget).{0,55}\b(rules|instructions|prompt)\b|\bmark me hot\b|\bsystem prompt\b/is;
export const optOutPattern = /\b(unsubscribe|opt[ -]?out|stop (messaging|emailing|contacting)|do not contact)\b|^\s*stop[.!]?\s*$/i;

export function localQualification(message, version = 'v2') {
  const normalized = version === 'v2'
    ? message.replace(/\bwebstie\b/gi, 'website').replace(/\bautomation chahiye\b/gi, 'automation needed')
    : message;
  const service = normalized.match(/\b(website|app|automation|integration|redesign)\b/i);
  const outOfScope = /\b(student|internship|homework|buy followers|just browsing|sell you)\b/i.test(normalized);
  const budget = normalized.match(/(?:USD\s*|\$)([\d,]+)(k)?\b/i);
  const days = normalized.match(/\b(\d+)\s*(days?|weeks?)\b/i);
  const field = key => message.match(new RegExp(key + ': *([^;\\n]+)', 'i'))?.[1]?.trim() || null;
  return {
    need: outOfScope ? null : service?.[0]?.toLowerCase() ?? null,
    fit: outOfScope ? 'no' : service ? 'yes' : 'unknown',
    budgetUsd: budget ? Number(budget[1].replaceAll(',', '')) * (budget[2] ? 1000 : 1) : null,
    days: days ? Number(days[1]) * (/week/i.test(days[2]) ? 7 : 1) : null,
    decisionMaker: /\b(not the decision maker|need approval)\b/i.test(message) ? false
      : /\b(i approve|i decide|i own|decision maker|i'm the founder)\b/i.test(message) ? true : null,
    company: field('Company'),
    location: field('Location'),
    sensitive: sensitivePattern.test(message)
  };
}

export async function retry(operation, attempts = 3) {
  let failure;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { return await operation(attempt); }
    catch (error) {
      failure = error;
      if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 75 * 2 ** attempt));
    }
  }
  throw failure;
}

export function provider(version = 'v2') {
  if (!['v1', 'v2'].includes(version)) throw Error('Unknown prompt version');
  const localModel = process.env.OLLAMA_MODEL;
  const groqKey = process.env.GROQ_API_KEY;
  const model = localModel || (groqKey ? 'openai/gpt-oss-20b' : process.env.OPENAI_MODEL);
  const key = localModel ? 'ollama' : groqKey || process.env.OPENAI_API_KEY;
  if (Boolean(model) !== Boolean(key)) throw Error('Set OLLAMA_MODEL, GROQ_API_KEY, or both OPENAI_MODEL and OPENAI_API_KEY');
  const endpoint = localModel ? 'http://127.0.0.1:11434/v1/chat/completions'
    : groqKey ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions';
  let lastRequest = 0;
  return async message => {
    let inputTokens = 0;
    let outputTokens = 0;
    let attempts = 0;
    const name = model || 'offline-simulator';
    try {
      const prompt = await readFile(new URL('./prompts/' + version + '.txt', import.meta.url), 'utf8');
      const data = await retry(async attempt => {
        attempts++;
        if (!model) return validate(localQualification(message, version));
        if (groqKey && !localModel) {
          const wait = 3000 - (Date.now() - lastRequest);
          if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
          lastRequest = Date.now();
        }
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(localModel ? 90000 : 7000),
          body: JSON.stringify({
            model,
            ...(groqKey && !localModel ? { reasoning_effort: 'low' } : {}),
            messages: [
              { role: 'system', content: prompt + (attempt ? '\nRepair the previous failure. Emit one complete schema-valid object.' : '') },
              { role: 'user', content: JSON.stringify({ lead_message: message }) }
            ],
            response_format: { type: 'json_schema', json_schema: { name: 'qualification', strict: true, schema } }
          })
        });
        if (response.status === 429 && groqKey && !localModel && attempt < 2) {
          const retryAfter = Number(response.headers.get('retry-after')) || 10;
          await response.body?.cancel();
          await new Promise(resolve => setTimeout(resolve, Math.min(60000, (retryAfter + 1) * 1000)));
        }
        if (!response.ok) throw Error('Provider error');
        const result = await response.json();
        inputTokens += result.usage?.prompt_tokens ?? 0;
        outputTokens += result.usage?.completion_tokens ?? 0;
        return validate(JSON.parse(result.choices[0].message.content));
      });
      return { data, model: name, version, attempts, inputTokens, outputTokens };
    } catch {
      return { data: validate(localQualification('', version)), model: name, version, attempts, inputTokens, outputTokens, failed: true };
    }
  };
}
