# Sastakode vs OpenCode · December 15, 2026

## Head-to-head results

60 matched pairs across six synthetic JavaScript tasks. This compares paid inference through the same two gateways. No competitor plan was purchased or queried.

| Agent | Tests passed | Clean solves | Total API cost | API cost / clean solve | Median | p90 | Median first delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sastakode | 45/60 | 45/60 | $0.20332 | $0.004518 | 9.06s | 23.69s | 419.5 ms |
| OpenCode | 49/60 | 49/60 | $0.29779 | $0.006077 | 10.32s | 28.13s | 563.5 ms |

Both solved 40 pairs cleanly. Only Sastakode solved 5, only OpenCode solved 9 and neither solved 6. Sastakode was cheaper on 53 and faster on 43 of 60 attempts. Costs include failed work. First delta is measured upstream and can include reasoning or a tool call.

| Agent | Model requests | Tool calls | Input | Cached | Uncached | Output | Cache share |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sastakode | 396 | 440 | 770,525 | 481,709 | 288,816 | 131,109 | 62.5% |
| OpenCode | 417 | 466 | 3,062,508 | 2,086,752 | 975,756 | 118,954 | 68.1% |

## Model and route details

| Model | Route | Agent | Clean solves | Cost / clean solve | Median | p90 | Input | Output |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Flash 1214 | OpenRouter | Sastakode | 6/6 | $0.000507 | 6.4s | 10.2s | 62,485 | 8,456 |
| Flash 1214 | OpenRouter | OpenCode | 6/6 | $0.000895 | 8.3s | 9.8s | 236,934 | 6,493 |
| Flash 1214 | Vercel | Sastakode | 5/6 | $0.002124 | 5.9s | 7.6s | 59,130 | 7,816 |
| Flash 1214 | Vercel | OpenCode | 6/6 | $0.002423 | 7.7s | 8.3s | 229,203 | 6,171 |
| Qwen4 35B A3B | OpenRouter | Sastakode | 5/6 | $0.001703 | 13.7s | 42.0s | 96,411 | 16,942 |
| Qwen4 35B A3B | OpenRouter | OpenCode | 5/6 | $0.002733 | 21.5s | 27.5s | 325,560 | 15,333 |
| Qwen4 35B A3B | Vercel | Sastakode | 4/6 | $0.001042 | 21.1s | 26.7s | 62,080 | 8,889 |
| Qwen4 35B A3B | Vercel | OpenCode | 4/6 | $0.002476 | 33.6s | 44.7s | 234,518 | 17,450 |
| Qwen3.8 27B | OpenRouter | Sastakode | 3/6 | $0.014811 | 12.9s | 21.4s | 61,557 | 20,854 |
| Qwen3.8 27B | OpenRouter | OpenCode | 3/6 | $0.025004 | 17.1s | 26.8s | 290,880 | 24,625 |
| Qwen3.8 27B | Vercel | Sastakode | 2/6 | $0.048898 | 8.2s | 11.3s | 87,503 | 25,934 |
| Qwen3.8 27B | Vercel | OpenCode | 6/6 | $0.017263 | 8.2s | 10.9s | 281,752 | 17,631 |
| Inkling 2 Mini | OpenRouter | Sastakode | 4/6 | $0.001863 | 12.1s | 21.6s | 91,870 | 13,260 |
| Inkling 2 Mini | OpenRouter | OpenCode | 5/6 | $0.004430 | 13.4s | 21.6s | 448,482 | 10,013 |
| Inkling 2 Mini | Vercel | Sastakode | 5/6 | $0.001678 | 10.5s | 11.6s | 120,571 | 10,780 |
| Inkling 2 Mini | Vercel | OpenCode | 2/6 | $0.012072 | 11.1s | 13.2s | 521,286 | 7,297 |
| Flash 1017 | OpenRouter | Sastakode | 5/6 | $0.000695 | 6.9s | 8.9s | 55,907 | 7,822 |
| Flash 1017 | OpenRouter | OpenCode | 6/6 | $0.001300 | 8.9s | 11.3s | 257,959 | 7,460 |
| Flash 1017 | Vercel | Sastakode | 6/6 | $0.002571 | 7.8s | 12.1s | 73,011 | 10,356 |
| Flash 1017 | Vercel | OpenCode | 6/6 | $0.003604 | 8.0s | 8.9s | 235,934 | 6,481 |

## Where the agents struggled

| Problem | Sastakode clean solves | OpenCode clean solves |
| --- | ---: | ---: |
| money | 9/10 | 9/10 |
| paging | 8/10 | 9/10 |
| migration | 5/10 | 6/10 |
| coalesce | 8/10 | 8/10 |
| csv | 7/10 | 9/10 |
| windows | 8/10 | 8/10 |

## Qwen3.8 output limit check

After reviewing the first results, we repeated just the Qwen3.8 pairs with an 8,192-token output limit. This secondary check is excluded from the primary comparison and plan projections. Variation across generations and routing can affect the result.

| Limit per call | Agent | Clean solves | Final response hit limit | Total cost | Cost per clean solve | Median |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 4,096 | Sastakode | 5/12 | 4 | $0.14223 | $0.028446 | 9.9s |
| 4,096 | OpenCode | 9/12 | 2 | $0.17859 | $0.019843 | 11.9s |
| 8,192 | Sastakode | 10/12 | 0 | $0.16461 | $0.016461 | 9.8s |
| 8,192 | OpenCode | 11/12 | 0 | $0.21050 | $0.019137 | 14.2s |

Across the remaining models at the original limit, Sastakode solved 40/48 for $0.06109 and OpenCode solved 40/48 for $0.11920. This breakdown is exploratory.

## Subscription stress test

The prototype meters four separate model caps. For each model and gateway, multiply its cap by actual API spend divided by the same requests at the prototype reference rates. Add the four values and vary the fraction used. This holds the observed workload and cache mix fixed and assumes equal utilization of the four buckets. Flash 1017 is excluded. The separate $5 provider ceiling is hypothetical and would truncate the nominal allowance.

| Model | Reference cap | Cost via OpenRouter at full use | Cost via Vercel at full use |
| --- | ---: | ---: | ---: |
| Flash 1214 | $60 | $20.71 | $98.57 |
| Qwen3.8 27B | $30 | $19.81 | $35.29 |
| Qwen4 35B A3B | $20 | $17.71 | $19.91 |
| Inkling 2 Mini | $10 | $5.43 | $5.68 |
| All four | $120 | $63.66 | $159.46 |

| Scenario | OpenRouter | Vercel |
| --- | ---: | ---: |
| API spend at 15% use | $9.55 | $23.92 |
| Share funded by $5 | 7.9% | 3.1% |
| Reference usage funded by $5 | $9.43 | $3.76 |

The 15% assumption is a scenario. No monthly user behavior has been measured. Serving all $120 from $5 requires an average acquisition cost of 4.17 cents per reference dollar. Costs can change dramatically on longer tasks. No payment fees, credit acquisition fees, infrastructure, support or profit are included.

## Spending reconciliation

OpenRouter $0.347246 of $6 and Vercel $0.630717 of $4. Total including setup and exclusions was $0.977963. Unsettled requests at close were 0.

See [methodology](README.md), [all attempts](attempts.csv) and [aggregates](summary.json). API receipts are the source for spend. No comparison to live OpenCode Go or OpenKodo subscriptions is implied.
