import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { localQualification, provider, retry, sensitivePattern, injectionPattern, optOutPattern } from './qualification.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const json = JSON.stringify;
const now = () => new Date().toISOString();
const transitions = {
  New: ['Qualifying'], Qualifying: ['Scored'], Scored: ['Handed Over', 'Opted-out', 'Parked', 'Queued'],
  Queued: ['Follow-up Sent', 'Awaiting Reply', 'Handed Over', 'Opted-out', 'New'],
  'Follow-up Sent': ['New'], 'Awaiting Reply': ['New'], 'Handed Over': ['New'],
  Parked: ['New'], 'Opted-out': ['New']
};

function clean(value, limit) {
  if (typeof value !== 'string') return null;
  return value.trim().slice(0, limit) || null;
}

export function normalize(source, payload) {
  if (!['instagram', 'website'].includes(source) || !payload || typeof payload !== 'object') throw Error('Invalid payload');
  const instagram = source === 'instagram';
  const message = clean(instagram ? payload.text : payload.message, 4000);
  if (!message) throw Error('Message is required');
  const candidate = clean(instagram ? payload.contact?.email : payload.email, 254)?.toLowerCase();
  const email = candidate && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : null;
  const sender = instagram ? clean(payload.sender_id, 128) : null;
  const eventId = clean(instagram ? payload.message_id : payload.submission_id, 128);
  const contact = { email, sender };
  return { source, message, contact, event: source + ':' + (eventId || digest(json([contact, message]))) };
}

export function score(data, contact, risky = false) {
  const signals = {
    fit: data.fit === 'yes' ? 35 : 0,
    budget: data.budgetUsd >= 1500 ? 25 : 0,
    timeline: data.days !== null && data.days <= 30 ? 25 : 0,
    authority: data.decisionMaker ? 15 : 0
  };
  const points = Object.values(signals).reduce((sum, value) => sum + value, 0);
  const label = data.fit === 'no' ? 'Cold' : data.fit === 'yes' && points >= 85 ? 'Hot' : data.fit === 'yes' ? 'Warm' : 'Cold';
  const confidence = risky || (!contact.email && !contact.sender) ? 0.25 : data.fit === 'unknown' ? 0.45 : label === 'Warm' ? 0.75 : 0.95;
  const reason = data.fit === 'no' ? 'Out-of-scope evidence' : data.fit === 'unknown' ? 'Service fit could not be established'
    : Object.entries(signals).filter(([, weight]) => weight).map(([signal]) => signal).join(', ') + ' supported (' + points + ' points)';
  return { label, confidence, reason, signals };
}

const templates = {
  booking: 'Thanks for reaching out. You can request a consultation using our scheduling page: ',
  follow_up: 'Would you share a short description of the outcome you need?',
  clarify: 'Thanks for reaching out. ',
  booking_request: 'Thanks. What time zone and time windows work for a Google Meet consultation? Our team will confirm.'
};
const projectLabels = { website: 'your website', app: 'your app', redesign: 'your redesign',
  automation: 'your automation project', integration: 'your integration' };

export class Workflow {
  constructor({ path = ':memory:', version = 'v2', qualify = provider(version),
    deliver = async () => {}, bookingUrl = process.env.BOOKING_URL } = {}) {
    this.db = new DatabaseSync(path);
    this.version = version;
    this.qualify = qualify;
    this.deliver = deliver;
    this.bookingUrl = bookingUrl && new URL(bookingUrl).protocol === 'https:' ? bookingUrl : null;
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, source TEXT, contact TEXT, qualification TEXT,
        score TEXT, reason TEXT, confidence REAL, status TEXT, owner TEXT, created TEXT, updated TEXT, opted_out INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS identities (key TEXT PRIMARY KEY, lead_id TEXT REFERENCES leads(id));
      CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, lead_id TEXT REFERENCES leads(id), result TEXT);
      CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, lead_id TEXT, at TEXT, kind TEXT, details TEXT);
      CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, lead_id TEXT REFERENCES leads(id), type TEXT, body TEXT, state TEXT);
      CREATE TABLE IF NOT EXISTS errors (event_key TEXT, stage TEXT, at TEXT);
    `);
  }

  audit(id, kind, details) {
    this.db.prepare('INSERT INTO activity(lead_id, at, kind, details) VALUES (?, ?, ?, ?)').run(id, now(), kind, json(details));
  }

  error(event, stage) {
    this.db.prepare('INSERT INTO errors VALUES (?, ?, ?)').run(digest(event), stage, now());
  }

  transaction(action) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  transition(id, from, to) {
    if (!transitions[from]?.includes(to)) throw Error('Invalid transition');
    const result = this.db.prepare('UPDATE leads SET status = ?, updated = ? WHERE id = ? AND status = ?').run(to, now(), id, from);
    if (!result.changes) throw Error('Stale status');
    this.audit(id, 'status', { from, to });
  }

  persist(input, qualification, decision, flags) {
    return this.transaction(() => {
      const previous = this.db.prepare('SELECT lead_id, result FROM events WHERE id = ?').get(input.event);
      if (previous) return { ...JSON.parse(previous.result), replay: true };
      const keys = Object.entries(input.contact).filter(([, value]) => value).map(([key, value]) => digest(key + ':' + value));
      const matches = [...new Set(keys.map(key => this.db.prepare('SELECT lead_id FROM identities WHERE key = ?').get(key)?.lead_id).filter(Boolean))];
      const existing = matches.length > 0;
      const conflict = matches.length > 1;
      const id = matches[0] || randomUUID();
      const before = this.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
      const oldContact = before ? JSON.parse(before.contact) : {};
      const contact = { email: input.contact.email || oldContact.email || null, sender: input.contact.sender || oldContact.sender || null };
      if (!existing) this.db.prepare('INSERT INTO leads (id, source, contact, status, owner, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, input.source, json(contact), 'New', 'automation', now(), now());
      if (!conflict) for (const key of keys) this.db.prepare('INSERT OR IGNORE INTO identities VALUES (?, ?)').run(key, id);
      if (before && before.status !== 'New') this.transition(id, before.status, 'New');
      this.transition(id, 'New', 'Qualifying');
      const data = qualification.data;
      if (before?.qualification && !conflict && !flags.risky && !flags.optOut && !qualification.failed
          && before.status === 'Awaiting Reply' && data.fit !== 'no' && !data.sensitive) {
        const prior = JSON.parse(before.qualification);
        for (const field of ['need', 'budgetUsd', 'days', 'decisionMaker', 'company', 'location']) {
          data[field] ??= prior[field];
        }
        if (data.fit === 'unknown') data.fit = prior.fit;
        decision = score(data, contact);
      }
      this.db.prepare('UPDATE leads SET contact = ?, qualification = ?, score = ?, reason = ?, confidence = ? WHERE id = ?')
        .run(conflict ? before.contact : json(contact), json(data), decision.label, decision.reason, decision.confidence, id);
      this.audit(id, 'qualification', { source: input.source, inputHash: digest(input.message), chars: input.message.length,
        extracted: { fit: data.fit, budgetUsd: data.budgetUsd, days: data.days, decisionMaker: data.decisionMaker,
          hasNeed: !!data.need, hasCompany: !!data.company, hasLocation: !!data.location, sensitive: data.sensitive },
        model: qualification.model, version: qualification.version, attempts: qualification.attempts, decision });
      this.transition(id, 'Qualifying', 'Scored');
      const sent = this.db.prepare('SELECT COUNT(*) AS count FROM outbox WHERE lead_id = ?').get(id).count;
      const alreadyClarified = !!this.db.prepare("SELECT 1 FROM outbox WHERE lead_id = ? AND type = 'clarify'").get(id);
      const optedOut = flags.optOut || before?.opted_out;
      const questions = [];
      if (data.fit === 'unknown') questions.push('What technology service are you looking for?');
      if (data.budgetUsd === null && data.fit === 'yes') questions.push('Do you have a budget range in mind?');
      if (data.days === null && data.fit === 'yes') questions.push('When do you need the project delivered?');
      let action;
      let status;
      if (optedOut) {
        action = 'opt_out';
        status = 'Opted-out';
        const suppress = this.db.prepare("UPDATE leads SET opted_out = 1, status = 'Opted-out', updated = ? WHERE id = ?");
        const cancel = this.db.prepare("UPDATE outbox SET state = 'cancelled' WHERE lead_id = ? AND state = 'pending'");
        for (const matched of matches.filter(value => value !== id)) {
          suppress.run(now(), matched);
          cancel.run(matched);
          this.audit(matched, 'opt_out', { identityConflict: true });
        }
        this.db.prepare('UPDATE leads SET opted_out = 1 WHERE id = ?').run(id);
        cancel.run(id);
      } else if (conflict || flags.risky || qualification.failed || data.sensitive || decision.confidence < 0.5) {
        action = 'handover';
        status = 'Handed Over';
      } else if (decision.label === 'Cold' || sent >= 2) {
        action = 'park';
        status = 'Parked';
      } else {
        action = decision.label === 'Hot' ? (this.bookingUrl ? 'booking' : 'booking_request')
          : questions.length && !alreadyClarified ? 'clarify' : 'follow_up';
        status = 'Queued';
        const topic = Object.hasOwn(projectLabels, data.need) ? projectLabels[data.need] : 'your project';
        const body = action === 'follow_up' ? 'Thanks for contacting us about ' + topic + '. ' + templates.follow_up
          : action === 'booking' ? templates.booking + this.bookingUrl
          : action === 'clarify' ? templates.clarify + questions.slice(0, 2).join(' ') : templates[action];
        this.db.prepare('INSERT INTO outbox VALUES (?, ?, ?, ?, ?)').run(input.event, id, action, body, 'pending');
      }
      if (qualification.failed) this.error(input.event, 'qualification');
      this.db.prepare('UPDATE leads SET owner = ? WHERE id = ?').run(status === 'Handed Over' ? 'sales-review' : 'automation', id);
      this.transition(id, 'Scored', status);
      this.audit(id, 'route', { action, conflict });
      const result = { id, existing, action, status, decision, qualification };
      this.db.prepare('INSERT INTO events VALUES (?, ?, ?)').run(input.event, id, json(result));
      return result;
    });
  }

  async ingest(source, payload) {
    const input = normalize(source, payload);
    const seen = this.db.prepare('SELECT result FROM events WHERE id = ?').get(input.event);
    if (seen) {
      const saved = JSON.parse(seen.result);
      const pending = this.db.prepare("SELECT 1 FROM outbox WHERE id = ? AND state = 'pending'").get(input.event);
      const result = pending ? await this.dispatch(input.event, saved) : saved;
      return { ...result, replay: true };
    }
    const flags = { optOut: optOutPattern.test(input.message), risky: injectionPattern.test(input.message) || sensitivePattern.test(input.message) };
    const qualification = flags.risky || flags.optOut
      ? { data: localQualification(''), model: 'guardrail', version: this.version, attempts: 0, inputTokens: 0, outputTokens: 0 }
      : await this.qualify(input.message);
    const decision = score(qualification.data, input.contact, flags.risky || qualification.failed || qualification.data.sensitive);
    let result;
    try {
      result = await retry(() => this.persist(input, qualification, decision, flags));
    } catch {
      try { this.error(input.event, 'storage'); } catch {
        // The HTTP caller retains the original event when SQLite is unavailable.
      }
      throw Error('Storage unavailable; retry original event');
    }
    if (result.status === 'Queued' && !result.replay) return this.dispatch(input.event, result);
    return result;
  }

  async dispatch(event, result) {
    const claim = this.db.prepare("UPDATE outbox SET state = 'sending' WHERE id = ? AND state = 'pending'").run(event);
    if (!claim.changes) return result;
    const message = this.db.prepare('SELECT * FROM outbox WHERE id = ?').get(event);
    let failed = false;
    let suppressed = false;
    try {
      await retry(async () => {
        const lead = this.db.prepare('SELECT opted_out, status FROM leads WHERE id = ?').get(result.id);
        if (lead.opted_out || lead.status !== 'Queued') {
          suppressed = true;
          return;
        }
        await this.deliver({ idempotencyKey: event, type: message.type, body: message.body });
      });
    } catch { failed = true; }
    return retry(() => this.transaction(() => {
      const current = this.db.prepare('SELECT status FROM leads WHERE id = ?').get(result.id).status;
      const status = current !== 'Queued' ? current : suppressed ? current : failed ? 'Handed Over' : message.type === 'clarify' ? 'Awaiting Reply' : 'Follow-up Sent';
      if (failed) this.error(event, 'delivery');
      this.db.prepare('UPDATE outbox SET state = ? WHERE id = ?').run(suppressed ? 'cancelled' : failed ? 'failed' : 'sent', event);
      if (current === 'Queued' && status !== current) {
        this.transition(result.id, current, status);
        if (failed) this.db.prepare("UPDATE leads SET owner = 'sales-review' WHERE id = ?").run(result.id);
      }
      this.audit(result.id, 'delivery', { state: suppressed ? 'cancelled' : failed ? 'failed' : 'simulated' });
      const final = { ...result, status, action: failed ? 'handover' : result.action };
      this.db.prepare('UPDATE events SET result = ? WHERE id = ?').run(json(final), event);
      return final;
    }));
  }
}
