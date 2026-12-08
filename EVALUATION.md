# Evaluation results

31 labelled synthetic events traverse the workflow. Extraction accuracy covers only fields with explicit fixture labels. Replays count as events. Offline variant comparisons measure simulator behavior. Set the model and API key to run both actual prompts.

| Variant | Model | Accuracy | Hot recall | Extraction | Routing | Duplicate handling | Mean ms | USD/event |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v1 | offline-simulator | 96.8% | 90.0% | 98.3% | 96.8% | 100.0% | 1.49 | 0 |
| v2 | offline-simulator | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 1.02 | 0 |

## v1

| Actual / predicted | Hot | Warm | Cold | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hot | 9 | 0 | 1 | 100.0% | 90.0% |
| Warm | 0 | 8 | 0 | 100.0% | 100.0% |
| Cold | 0 | 0 | 13 | 92.9% | 100.0% |

- noisy-1 expected Hot/booking_request and received Cold/handover. Field mismatches include fit.

## v2

| Actual / predicted | Hot | Warm | Cold | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hot | 10 | 0 | 0 | 100.0% | 100.0% |
| Warm | 0 | 8 | 0 | 100.0% | 100.0% |
| Cold | 0 | 0 | 13 | 100.0% | 100.0% |


## Interpretation

The v1 offline simulator misses the misspelled website in noisy-1. The v2 simulator normalizes that spelling and the v2 prompt explicitly covers noisy and mixed-language requests. Use v2 as the default. The fixture informed this change, so these results need a separate holdout before estimating live recall. High-confidence Hot requires service fit, qualifying budget and urgency. Uncertain records reach a human so they can recover leads beyond the automated threshold.
