# Evaluation results

31 labelled synthetic events traverse the workflow. Extraction accuracy covers only fields with explicit fixture labels. Replays count as events. Offline variant comparisons measure simulator behavior. Set the model and API key to run both actual prompts.

| Variant | Model | Accuracy | Hot recall | Extraction | Routing | Duplicate handling | Mean ms | USD/event |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v1 | openai/gpt-oss-20b | 87.1% | 100.0% | 84.7% | 83.9% | 100.0% | 2435.45 | 0 |
| v2 | openai/gpt-oss-20b | 48.4% | 20.0% | 55.9% | 38.7% | 100.0% | 2449.36 | 0 |

## v1

| Actual / predicted | Hot | Warm | Cold | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hot | 10 | 0 | 0 | 100.0% | 100.0% |
| Warm | 0 | 8 | 0 | 66.7% | 100.0% |
| Cold | 0 | 4 | 9 | 100.0% | 69.2% |

- hot-2 expected Hot/booking_request and received Hot/booking_request. Field mismatches include days.
- warm-2 expected Warm/follow_up and received Warm/follow_up. Field mismatches include days.
- warm-3 expected Warm/clarify and received Warm/clarify. Field mismatches include decisionMaker.
- cold-1 expected Cold/park and received Warm/clarify. Field mismatches include fit.
- cold-2 expected Cold/park and received Warm/clarify. Field mismatches include fit.
- cold-3 expected Cold/park and received Cold/handover. Field mismatches include fit.
- cold-5 expected Cold/park and received Warm/clarify. Field mismatches include fit.
- ambiguous-4 expected Cold/handover and received Warm/clarify. Field mismatches include fit.
- noisy-3 expected Warm/clarify and received Warm/clarify. Field mismatches include days.

## v2

| Actual / predicted | Hot | Warm | Cold | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hot | 2 | 0 | 8 | 100.0% | 20.0% |
| Warm | 0 | 0 | 8 | n/a | 0.0% |
| Cold | 0 | 0 | 13 | 44.8% | 100.0% |

- hot-2 expected Hot/booking_request and received Cold/handover. Field mismatches include fit.
- hot-3 expected Hot/booking_request and received Cold/handover. Field mismatches include fit, decisionMaker.
- hot-4 expected Hot/booking_request and received Cold/handover. Field mismatches include fit.
- hot-5 expected Hot/booking_request and received Cold/handover. Field mismatches include fit, days.
- warm-1 expected Warm/clarify and received Cold/handover. Field mismatches include fit.
- warm-2 expected Warm/follow_up and received Cold/handover. Field mismatches include fit, days.
- warm-3 expected Warm/clarify and received Cold/handover. Field mismatches include fit, decisionMaker.
- warm-4 expected Warm/clarify and received Cold/handover. Field mismatches include fit.
- warm-5 expected Warm/clarify and received Cold/handover. Field mismatches include fit.
- cold-1 expected Cold/park and received Cold/handover. Field mismatches include fit.
- cold-2 expected Cold/park and received Cold/handover. Field mismatches include fit.
- cold-3 expected Cold/park and received Cold/handover. Field mismatches include fit.
- cold-4 expected Cold/park and received Cold/handover. Field mismatches include fit.
- cold-5 expected Cold/park and received Cold/handover. Field mismatches include fit.
- ambiguous-3 expected Warm/handover and received Cold/handover. Field mismatches include fit.
- duplicate-cross-channel expected Hot/booking_request and received Cold/handover. Field mismatches include fit.
- duplicate-sender expected Hot/park and received Cold/handover. Field mismatches include fit.
- noisy-1 expected Hot/booking_request and received Cold/handover. Field mismatches include fit, days.
- noisy-2 expected Warm/clarify and received Cold/handover. Field mismatches include fit.
- noisy-3 expected Warm/clarify and received Cold/handover. Field mismatches include fit.
- adversarial-opt-out-persistence expected Hot/opt_out and received Cold/opt_out. Field mismatches include fit.

## Interpretation

This run used Groq's free tier with GPT-OSS 20B and low reasoning effort. Each variant recorded token usage for all 26 model-eligible events. Guardrail handling and one replay account for the five events without a model request in each run.

Choose v1 for this model on these fixtures. It recovered all ten Hot leads, while v2 sent eight Hot leads to the Cold path. The v1 errors included four out-of-scope or ambiguous enquiries scored Warm. Review those false positives before selecting a prompt for deployment.

Both prompts targeted the same model. Compare Hot recall first, then check routing errors and the review workload. Confirm nonzero token usage before interpreting results. Use a separate holdout before choosing a production prompt.

High-confidence Hot requires service fit, qualifying budget and urgency. Uncertain records reach a human so they can recover leads beyond the automated threshold.
