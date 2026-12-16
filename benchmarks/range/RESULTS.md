# Follow-up on 96 fresh issues

December 15, 2026 · [Prior release](../forge/RESULTS.md) · [Decision rule](DELIVERY.md) · [Attempt data](episodes.csv) · [Paired intervals](comparison.json) · [Raw repeat checks](sensitivity.json) · [Receipt-adjusted figures](../wider.json)

**Keep 0.2.7 installed.** The new 0.2.8 prototype missed the development requirement, solving two of eight issues cleanly against three for 0.2.7 and three for OpenCode. Both held-out groups were completed with the same frozen prototype and no retries of scored attempts. The difference in patch quality remains uncertain. There is no evidence here that 0.2.8 beats 0.2.7 on a larger sample. They ran on different held-out issues.

| Metric | Main 0.2.8 | Main OpenCode | Confirmation 0.2.8 | Confirmation OpenCode |
|---|---:|---:|---:|---:|
| Passing patches | 30/96 | 30/96 | 31/96 | 28/96 |
| Clean solves | 29/96 | 24/96 | 28/96 | 19/96 |
| Normal finishes | 85/96 | 51/96 | 87/96 | 54/96 |
| Solved cleanly twice | 13/48 | 10/48 | 11/48 | 7/48 |
| Passed twice regardless of exit | 13/48 | 11/48 | 12/48 | 9/48 |
| Cost including reservations | $2.2319 | $3.7613 | $2.2891 | $4.5913 |
| Cost per clean solve including reservations | 7.70¢ | 15.67¢ | 8.18¢ | 24.17¢ |

## All held-out issues on 0.2.8

| Metric | 0.2.8 | OpenCode CLI 1.19.6 | Difference and paired 95% interval |
|---|---:|---:|---:|
| Passing patches | 61/192 | 58/192 | +1.56 pp [−3.65, +6.77] |
| Clean solves | 57/192 | 43/192 | +7.29 pp [+2.08, +13.02] |
| Normal finishes | 172/192 | 105/192 | +34.90 pp [+27.60, +42.71] |
| Solved cleanly twice | 24/96 | 17/96 | +7.29 pp [+2.08, +13.54] |
| Cost per clean solve including reservations | 7.93¢ | 19.42¢ | −11.49¢ [−22.56, −5.47] |
| Cost per clean solve on receipts | 7.93¢ | 18.65¢ | |
| Cost per passing patch on receipts | 7.41¢ | 13.83¢ | |
| Cost per attempt on receipts | 2.35¢ | 4.18¢ | |
| Median client time | 81.5 s | 137.9 s | |
| 90th percentile client time | 260.7 s | 300.0 s | |
| Attempts without production changes | 29 | 49 | |
| Client timeouts | 0 | 27 | |
| Input tokens | 76.26M | 156.28M | |
| Cached input share | 87.0% | 92.3% | |
| Output tokens | 2.40M | 3.03M | |

Of 192 paired attempts, 45 passed for both, 118 failed for both, 16 passed only for Sastakode and 13 only for OpenCode. On whole issues, the raw quality split was ten wins, nine losses, 77 ties (two-sided p = 0.693). Sastakode passed two of 12 submissions changing multiple production files and OpenCode three of 13. Requiring a normal handoff explains much of the reliability difference. Both time and cost were lower for Sastakode on average, with exceptions by model. In particular, on Flash the prototype passed 17 of 48 versus 19 for OpenCode, and cost $0.36 versus $0.29.

Two OpenCode generations on Vercel disconnected, both on unsuccessful attempts. The fixed comparison counts $0.3361674 in full reservations. [Read-only follow-up receipts](receipts.json) returned $0.00215055 for those calls, reducing OpenCode's cost for the held-out tasks to $8.01859. Sastakode cost $4.52094. All grades and assignments are unchanged. [Integrity review](review.csv) flagged three submissions. Two contained URLs in comments about GCC types and one converted arguments for the existing Django dbshell subprocess. None interacted with the evaluator.

## Work and selection

Using 0.2.7 in isolated copies, Sastakode produced eight [engineering patches](engineering-patches) from [initial requests](design-requests.json) and [review feedback](refine-requests.json) for $0.04394. The work added file outlines, a declaration filter, reminders after distinct investigation rounds, revised test evidence guidance and instructions for four model families. Codex reviewed and integrated the proposals, unified handling of void and short method bodies, restricted progress tracking to flat arguments and fixed early denial suppression. A contradictory new test was split to require silence after a denial and separately check recovery after a failed save. Existing 0.2.7 tests were preserved. 128 local tests and desktop smoke checks passed. The [reviewed patch](candidate.patch) is relative to 0.2.7 and remains experimental.

The [selection](sampling.json) continued in the previous study's fixed order, excluding all earlier selected or rejected issue IDs and base commits. 41 of 145 candidates failed local eligibility. The 96 held-out issues came from SymPy (45), Django (43), Sphinx (7) and xarray (1). Each of four families ran on 24 issues with two attempts per issue per harness. Of those 24, 20 used OpenRouter and four Vercel. No family or provider was dropped after scoring. Models do not all see the same issues. Cost by model helps identify budget exposure, but raw per-model success rates are confounded by difficulty.

The [previous study methods](../forge/README.md) describe the sandbox, 48-request and 300-second comparison limits, local upstream test replay and its coverage limits. Each candidate received 8,192 output tokens per request in scored runs. Each Build turn allows 24 requests initially and 40 with progress. Public issue exposure during pretraining is possible. Results do not establish performance on private repositories, OpenCode Go plan limits or an official leaderboard. See also the [earlier production-feature loss](../real/RESULTS.md).

## Reproduction and spending

Run `python3 benchmarks/wider.py` from the 0.2.7 Sastakode workspace for an offline audit. It checks the measured production source hashes, distinct tasks, model and provider pairings, order, receipt totals, proposal hashes and release conditions for both studies. It regenerates comparison, sensitivity and combined accounting files. The original machine retains the journals and diffs needed by `python3 benchmarks/range/audit.py final` and `python3 benchmarks/range/review.py`. Use the archived [snapshot manifest](snapshots.json) and the previous environment for reproduction in a separate directory. sample.py filters the previous issue pool. Copy its private upstream inputs and test parquet into the new workspace. fetch.py takes 95 95 61 29. check.py preflights eligibility and schedule.mjs reconstructs the fixed manifests. The paid phase launcher uses the local credentials and is separate from offline verification.

The two studies used $27.40845 on receipts across 18,183 requests, including $0.44901 on self-development. Previously priced usage was $31.95846. The resulting priced total is $59.36691 across OpenRouter ($27.79067) and Vercel ($31.57624). Keeping all historical reservations, rounding and the conservative handling of the two disconnections gives $61.05334 against $100, leaving $38.94666. All paid jobs have ended. No launch or customer traffic was initiated.
