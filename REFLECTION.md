# Reflection

Keeping the model focused on extracting evidence made it possible to explain why a lead received a score. A deterministic rubric also lets the team change what counts as urgent or commercially viable without changing its prompt. The synthetic model comparison caught a missed Hot case due to a typo. Since that fixture informed the improved extractor, the score is a regression result and needs an independent holdout before it can represent expected live quality.

SQLite keeps testing and debugging fast. The offline run incurs zero hosted-model fees. Hosted latency depends on the selected model and can increase with retries. The harness counts input and output tokens and computes cost from configured rates. Spending should be measured against consultations booked and review time saved.

The next pass would collect a reviewed holdout, add a handover inbox and integrate a provider with durable idempotency keys. I would reconcile interrupted sends, measure response times on a live pilot and use reviewer outcomes to tune scores and confidence thresholds. Real handling of personal information would also require retention controls and access restrictions.
