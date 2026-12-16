# Sastakode 0.2.3 vs OpenCode 1.19.6

December 15, 2026 · macOS arm64 · [Protocol](DESIGN.md) · [Methods](README.md) · [Attempts](attempts.csv) · [Calls](calls.csv)

**The candidate met all three preselected thresholds.** It tied on completed work, cost 43.2% less per solve and cut p90 time by 54.9%. The study establishes an efficiency advantage on this workload. Correctness and repeat reliability remain open questions.

## Matched repository work

| Measure | Sastakode | OpenCode |
| --- | ---: | ---: |
| Multi-file feature implementations | 28/32 | 28/32 |
| Seeded regression repairs | 28/32 | 28/32 |
| Total clean solves | 56/64 | 56/64 |
| Solved on both attempts | 26/32 | 27/32 |
| Solved on just one attempt | 4/32 | 2/32 |
| Total API cost, failures included | $0.49567 | $0.87259 |
| Cost per clean solve | $0.00885 | $0.01558 |
| Median elapsed | 12.3 s | 19.0 s |
| 90th percentile elapsed | 33.2 s | 73.6 s |
| Model requests | 701 | 790 |
| Input tokens including cached | 3,622,207 | 13,625,271 |
| Output tokens | 182,431 | 253,581 |
| Input served from cache | 73.7% | 78.5% |

There were eight unique tasks, four models and two repeats. Sastakode was cheaper in 61 of 64 pairs and faster in 51. Each harness solved seven attempts the other missed. Both passed 49 and both failed one. Two Sastakode attempts passed the code checks but exhausted a limit before finishing normally. They count as failures. The other six failed private checks. All eight OpenCode failures failed private checks.

The [task-cluster bootstrap](intervals.json) gives a descriptive 95% interval of −10.9 to +12.5 percentage points for the solve-rate difference, and 25.7% to 60.1% for cost savings. The observed savings exceed the 30% target, while the lower end of the interval falls below it. Eight author-designed JavaScript tasks on three libraries cannot establish broad superiority. The defects were introduced for the experiment. Neither harness was tuned on the scored outcomes. Every scored attempt is included.

### Which model to use

| Model | Sastakode solves | OpenCode solves | Sastakode $/solve | OpenCode $/solve |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek V4.1 Flash 1214 | 16/16 | 16/16 | 0.00247 | 0.00436 |
| Qwen4 35B A3B | 14/16 | 16/16 | 0.00205 | 0.00593 |
| Inkling 2 Mini | 14/16 | 9/16 | 0.00319 | 0.01808 |
| Qwen3.8 27B | 12/16 | 15/16 | 0.03189 | 0.03636 |

Flash is the strongest default in this sample. Inkling accounts for all five net extra Sastakode solves outside the Qwen families. OpenCode recovered those five across Qwen4 and Qwen3.8. Qwen3.8 took 77% of Sastakode's short-task spend. Equal weighting matters to this result. The headline includes all four models.

On OpenRouter the score was 27–29 and on Vercel 29–27, Sastakode first. Each gateway received a different balanced subset of task-model pairs. These splits cannot isolate a provider effect.

### Repeats and the previous engine

| Engine | First pass | Second pass | First cache fraction | Second cache fraction | First spend | Second spend |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sastakode 0.2.2 | 30/32 | — | 77.8% | — | $0.2021 | — |
| Sastakode candidate | 29/32 | 27/32 | 72.2% | 75.1% | $0.2509 | $0.2448 |
| OpenCode | 28/32 | 28/32 | 77.1% | 80.1% | $0.4517 | $0.4209 |

The prior engine beat the candidate on their shared short-task pass, including p90 time of 19.3 s versus 34.3 s. The new prompt guidance and tools were tested as a bundle. The comparison provides no evidence that those changes improved short tasks. The larger improvement is in retaining lengthy conversations. A future experiment should isolate the prompt overhead on fresh tasks with both engines using the same context handling.

Sessions started with empty local state. Provider caches were shared and unobserved beyond reported token counts. Repeated input within each attempt can hit cache too. The data cannot identify how many tokens were reused specifically across attempts. The largest observable savings came from sending much less input overall.

## Ten-turn Lodash review

Both agents received successive excerpts of the real Lodash implementation and tests. Earlier decisions had to survive a changed page size and a late filtering rule, followed by a new CommonJS implementation. Each gateway ran twice on Flash. All eight primary sessions first passed 50K, 100K and 200K upstream input tokens on requests 3, 5 and 9. [Turn summaries](review.json) include truncated answers. Only the final implementation and normal completion were scored.

| Engine | Passed | Peak input | Cached | Mean API cost | Median time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sastakode candidate | 4/4 | 229,291 | 87.2% | $0.0465 | 26.3 s |
| OpenCode | 4/4 | 242,090 | 90.1% | $0.0607 | 39.5 s |
| Sastakode 0.2.2, supplemental | 0/4 | 95,961 | 50.8% | $0.0865 | 35.4 s |

The prior engine comparison was added after the short-task results and used the same frozen long task. Its 360,000-character history budget dropped early turns. All four old-engine sessions finished but failed the hidden checks. The candidate and OpenCode tied on this single repeated integration. Sastakode's mean cost was 23.4% lower overall. It cost slightly more on OpenRouter ($0.0295 vs $0.0280 per session) and less on Vercel ($0.0636 vs $0.0935). The four long conversations per engine should carry little weight in a price forecast.

## Should we sell a $10 subscription?

[5,000 simulated months per profile](months.json) replay matched traces, including failed attempts. Each long item represents one complete ten-turn conversation. The figures exclude payment fees, infrastructure, support, taxes and safety margin. All dollar figures here are estimates of inference cost using these receipts.

| Monthly workload | Sastakode mean | Sastakode p90 | OpenCode mean | Sastakode solved under $5 | Work blocked or interrupted under $5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Light, 44 short + 1 long | $0.39 | $0.51 | $0.66 | 39 | 0 |
| Regular, 220 short + 4 long | $1.89 | $2.17 | $3.24 | 197 | 0 |
| Heavy, 910 short + 20 long | $7.98 | $8.53 | $13.62 | 516 | 342 |

The first three cost columns assume uncapped usage. A heavy Sastakode subscriber left about $2.02 before overhead on average. All simulated heavy months hit the $5 prototype ceiling. Without the cap, about 816 attempts succeeded. With the cap, OpenCode completed about 303 successfully on the same simulated work. The ceiling checks between generations, so the last call can overshoot. Real subscriber demand, cache reuse, longer sessions and retry behavior could differ significantly.

**Do not promise $120 of redeemable usage for $10.** The prototype assigns reference amounts of $60 Flash, $30 Qwen3.8, $20 Qwen4 and $10 Inkling. For each model, multiply the allowance by observed cash cost divided by metered reference value. Full redemption extrapolates to about $110.93 pooled, $78.33 using the OpenRouter subset alone and $134.44 using Vercel alone. These are stress scenarios from small samples, especially the repeated long Flash task. Achieving $5 cost for the full pooled allowance would require around 22 times better unit economics. Lower token usage helps customers finish more work per dollar. It cannot finance a fixed dollar liability by itself.

A sensible first offer is a metered $10 beta with a clearly disclosed spend limit, a usage gauge and an option to continue with a personal key. Validate actual customer usage and reserve the maximum next-call cost before selling it. The current local subscription prototype routes only through OpenRouter, while the comparison and simulation use both gateways.

The benchmark used the OpenCode CLI with the same paid APIs as Sastakode. [OpenCode Go](https://opencode.ai/docs/console/go/) specifies a shared allowance across models and five-hour and weekly limits. [OpenKodo](https://github.com/OpenKodo/openkodo) exposes usage windows through its subscription. No subscription account was benchmarked. This experiment establishes neither competitor's actual monthly capacity.

## Audit and delivery

The repository experiment used 2,188 priced generations across 196 attempts, including development, controls, both long-context groups and all failures. The total was $2.46819. Including the earlier $0.97796 pilot, spend reached **$3.44615** ($1.02864 OpenRouter and $2.41751 Vercel) of $100 authorized. There were zero unresolved reservations. These are provider response receipts, not an independent account statement.

Run `python3 benchmarks/repos/audit.py` to check the exported numbers without keys. See [methods](README.md) for the full replay, [summary](summary.json) for all groups and [adapter manifest](adapter-lock.json) for the locally verified weights. No LoRA was loaded on either hosted service. The release includes model-specific guidance, selective reads, file search, clearer tool feedback and a larger model-aware history budget. The only scored engine change after the freeze was a fallback correction for unrecognized model IDs. It does not affect these model IDs. The signed local build passed 44 unit tests and the WebKit, credential bridge and provider smoke checks.
