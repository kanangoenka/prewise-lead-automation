# Prewise AI Engineer assignment — Lead automation

## Submission deliverables

| Deliverable | Where to find it |
| --- | --- |
| **Source code** | [Webhook server](server.mjs), [lead workflow](workflow.mjs), and [LLM qualification](qualification.mjs). Setup and architecture are below. |
| **Live deployment** | [Render webhook API](https://prewise-lead-automation-e2dh.onrender.com/). The root URL returns JSON with the sample and webhook paths. |
| **Demo video · 3:30** | [Download the captioned walkthrough](../../releases/download/assignment-demo/prewise-lead-automation-demo.webm). It covers Hot, Warm, Cold, an adversarial lead, and webhook replay. [GitHub release](../../releases/tag/assignment-demo). |
| **Evaluation report** | [Live Groq prompt comparison](EVALUATION.md), [machine-readable results](evaluation.json), and [synthetic evaluation fixtures](fixtures.mjs). |
| **Supporting documents** | [Prompt pack](prompts/README.md), [scoring rubric](SCORING.md), [mini PRD](PRD.md), and [reflection](REFLECTION.md). |

This project captures simulated Instagram DMs and website enquiries, qualifies them, saves the CRM record in SQLite, scores the opportunity, and routes it to a simulated follow-up or a sales review queue.

## Run locally

Use Node.js 22.13 or later with bundled SQLite. No package installation is required.

```powershell
npm test
npm run demo
npm run eval
npm start
```

The server listens on localhost port 3000. Replay a sample from another PowerShell window while it is running.

```powershell
$samples = Invoke-RestMethod http://127.0.0.1:3000/samples
$lead = $samples.'hot-1'
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3000/webhooks/$($lead.source)" -ContentType application/json -Body ($lead.payload | ConvertTo-Json -Depth 8)
```

| Source | Input fields |
| --- | --- |
| Instagram | `message_id`, `sender_id`, `text`, optional `contact.email` |
| Website | `submission_id`, `message`, optional `email` |

Set `LEAD_DB` to override `leads.sqlite`. Send a second event with a new event ID and the same identity to simulate a clarification reply. Inspect history, sales review and failed tasks in SQLite via `activity`, `leads` and `errors`.

## Try the live deployment

This is a backend API. Opening its root URL in a browser displays a JSON status response. Run the following PowerShell commands to send a synthetic Instagram lead and see its score and route.

```powershell
$base = 'https://prewise-lead-automation-e2dh.onrender.com'
$samples = Invoke-RestMethod "$base/samples"
$lead = $samples.'warm-1'
Invoke-RestMethod -Method Post -Uri "$base/webhooks/$($lead.source)" -ContentType application/json -Body ($lead.payload | ConvertTo-Json -Depth 8)
```

## Deploy the demo on Render

Connect this repository in Render as a Blueprint and deploy the free service defined in `render.yaml`. Open the generated HTTPS URL to confirm the service is up and use `/samples` for synthetic webhook payloads.

The public demo defaults to offline extraction and uses simulated delivery. Free Render storage is ephemeral, so SQLite records can reset when the service restarts or spins down.

## Run the model and compare prompts

To run the same comparison with Groq's hosted GPT-OSS 20B, put `GROQ_API_KEY` in the Git-ignored `.env` file and run `node --env-file=.env eval.mjs`. The harness spaces requests to stay within typical free-tier request limits. Verify nonzero token counts in `evaluation.json` before interpreting the results.

The keyless default uses two offline extraction variants for deterministic evaluation. Set `OPENAI_API_KEY` and `OPENAI_MODEL` to a model that supports strict structured responses, then run `npm run eval`. The harness runs both prompts using the same model and regenerates the JSON and Markdown reports. To include model cost, supply the model's input and output rates as `INPUT_USD_PER_MILLION` and `OUTPUT_USD_PER_MILLION`. Each provider call has a seven-second timeout with up to three attempts. Invalid JSON, schema errors and timeouts trigger retries. Exhaustion sends the lead to review and writes an error record.

Only use synthetic data. Set `BOOKING_URL` to the team's HTTPS scheduling page configured for Google Meet or Teams. When the URL is absent, the booking template asks for a time zone and preferred windows. The simulation records the outbound message in the outbox and shows it in the CLI demo. Calendar confirmation and external delivery require integrations.

## Workflow

```mermaid
flowchart TD
    I[Instagram payload] --> C[Normalize capture]
    W[Website form] --> C
    C --> G[Opt-out and message guardrails]
    G --> Q[Qualification with versioned schema and retry]
    Q --> S[SQLite CRM and identity resolution]
    S --> D[Weighted scoring and routing]
    D --> H[Hot consultation conversation]
    D --> F[Warm clarification or follow-up]
    D --> P[Cold parked]
    D --> R[Sales review queue]
    D --> O[Opt-out suppresses delivery]
    H --> B[Simulated outbox]
    F --> B
    B -->|Delivery retries exhausted| E[Error queue]
    Q -->|Extraction retries exhausted| E
    S -->|Storage retries exhausted| X[503 for source replay]
    E --> R
    F -->|Inbound reply| C
```

## Design assumptions

- Node and SQLite keep the project runnable with one local dependency. The model extracts facts. Code enforces scoring, status changes, send limits and templates.
- Shared normalized email joins the two channels. Instagram sender ID joins Instagram replies. When strong identities disagree, a human reviews the conflict. Unlinked identities stay separate.
- Repeated source event IDs return the saved decision. If an ID is absent, the fallback hashes normalized contact and message, so intentionally repeated identical text requires a new explicit ID.
- A lead can reserve up to two outbound messages. The first Warm message requests one or two critical missing facts or asks about the desired outcome. An unanswered clarification leaves the existing conservative score in place. The simulation sends only on inbound events.
- CRM transitions and outbox reservation are atomic. The localhost server serializes jobs. If an event is replayed after a commit and before dispatch starts, a pending outbox row can be sent. Recovery of a process interruption mid-send requires reconciliation of the `sending` row against a real provider using the event idempotency key. For a full database outage the caller receives 503 and retains the payload for replay.
- CRM contact fields store the minimum information needed for matching and routing. Activity logs contain the input hash and length, structured non-contact signals, model and prompt version, decision and action. The CRM is local demo storage.
- Confidence is a routing heuristic. The rubric explains why low confidence, opt-out and sensitive inputs take precedence over automatic contact.

[Scoring rubric](SCORING.md) · [Prompt pack](prompts/README.md) · [Evaluation](EVALUATION.md) · [Mini PRD](PRD.md) · [Reflection](REFLECTION.md) · [Demo script](DEMO.md)

Codex helped scaffold the workflow, synthetic fixtures, tests and documentation. Review the implementation and rerun the verification before presenting it as part of the assignment.
