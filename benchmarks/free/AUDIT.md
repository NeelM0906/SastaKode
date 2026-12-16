# What the free comparison measures

This was a test of a capped, shared OpenRouter configuration with two coding clients. The 32 attempts were spread across different builds and budgets. They cannot establish general coding ability, the performance of the installed 0.4.1 app on Flint, or the quality of [OpenCode Go](https://opencode.ai/docs/console/go/).

## What happened to the 16 OpenCode runs

| Observation | Attempts | Passing patches |
|---|---:|---:|
| Flint reached the 24-call cap | 7 | 0 |
| Flint reached the 40-call cap | 2 | 0 |
| Flint stream interrupted before the cap | 4 | 0 |
| Flint normal finish before the cap | 1 | 1 |
| Muse hit HTTP 429 | 2 | 0 |

All nine capped OpenCode runs ended their last completed model call with a tool request. One was also stopped by the wall clock. Counting the cap first avoids double counting. There were 320 tool-call finishes and one stop across 321 complete Flint responses for OpenCode. Sastakode saw 349 tool-call finishes and three stops on Flint. The failure pattern is real under these limits. The data cannot say how many of the unfinished runs would eventually pass. Scoring only normal exits would severely bias the result.

The [runner](confirm.mjs) paced requests globally at one start per 3.2 seconds and buffered each full stream before returning it. A 150-second provider timeout or an HTTP rejection became a terminal HTTP 400 at the client. The 12-way confirmation wave shared the same account. In the four 24-call OpenCode confirmation attempts, wall time outside completed upstream calls ranged from 431 to 512 seconds. That includes queueing, tool execution, client work and process overhead. It is not a measurement of queueing alone. The request cap was separate from the wall clock.

The [launcher](confirm-isolated.mjs) used OpenCode CLI 1.19.6 in pure mode via a custom OpenAI-compatible provider. It restricted network access and user configuration. It did not use the Go service. The [model publisher](https://huggingface.co/RecursiveSI/flint-v1.1) reports its SWE-bench results with mini-swe-agent, different sampling and task methodology. We did not reproduce that experiment.

## Offline checks

- The [control test](audit-controls.py) applied each original upstream fix to an isolated checkout and passed it through the exact production-only diff collector and grader. [All 16 unmodified bases failed, and all 16 extracted fixes passed](audit-controls.json). This checks the known fixes. It does not rule out missed valid alternatives.
- The [local transport check](audit-transport.mjs) exercised both real clients with invented response markers and an actual README read. [Both returned the file contents on the next request](audit-transport.json). OpenCode advertised seven tools including edit, write, read and bash. The clients serialized the supplied state fields differently. This check is excluded from scoring and does not demonstrate the exact historical wire data, which was not retained.
- In the [earlier paid study](../range/RESULTS.md) the same CLI and tool permissions produced 58 passing patches in 192 held-out attempts on 96 issues with a 48-request cap. Of those 58 attempts, 23 used over 24 requests. The patch might have been written earlier. Model, tasks, budgets and traffic changed, so this is a sanity check, not a causal comparison.

## Next experiment

Use fresh tasks with a failing base and passing reference, run one agent at a time, randomize order, and use the same model, service and enforced budget within pairs. Check the native provider integration against the proxy first. Record time to first production edit, time spent queued, provider failures, rejected tool arguments by category, and the reason each run stopped. Retain all attempts in end-to-end success. A separate live Go comparison requires its own authenticated service and should be reported separately.
