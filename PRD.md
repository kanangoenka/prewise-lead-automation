# Lead triage mini PRD

## Users and goal

The owner of a small technology services firm wants timely responses to enquiries across two channels. The sales reviewer needs one record per prospect, the reasoning behind the score and a clear queue for exceptional cases. The lead needs an honest next step without repeated contact.

## Scope

1. Capture website forms and simulated Instagram DMs through webhooks and use stable source event IDs.
2. Extract qualification fields, assign a deterministic score, and persist a history in SQLite.
3. Give high-intent prospects a path to request a consultation. Ask interested leads for missing budget or timing, and park out-of-scope enquiries.
4. Assign low-confidence, sensitive, conflicting-identity and failed-delivery items to sales review. Record decisions and opt-outs.

The sales reviewer owns judgment calls and booking confirmation when no scheduling page is configured. The MVP exposes the handover through CRM status and owner fields. An actual messaging provider, shared CRM access and calendar authentication are deployment work.

## Pilot measures

| Metric | Definition | Initial target |
| --- | --- | --- |
| Speed to lead | Median time from accepted event to outbound or assignment | Under one minute |
| Hot recall | Qualified Hot opportunities correctly labelled among reviewer-labelled Hot leads | At least 90% |
| Handover acceptance | Review items acknowledged within one business day | At least 90% |
| Duplicate outbound | Duplicate delivery on the same event and route | 0 in pilot |
| Opt-out suppression | Automated messages dispatched after a recorded opt-out | 0 in pilot |

Collect review outcomes alongside workflow timestamps. Evaluate on a holdout with fresh phrasing, materially different buying situations and channel mixes. Measure queue volume as well as recall to catch review overload.

## Risks

Missed alias matches create separate leads. Shared or conflicting identifiers can mix conversations, so send ambiguous conflicts for review. Model output can be plausible and wrong. Strict schemas, a deterministic rubric and a review path reduce the impact. The pilot uses synthetic data and logging that excludes raw contact and message text. Deployment requires authenticated endpoints, data retention rules and a restricted CRM.
