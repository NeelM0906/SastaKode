# Sastakode 0.2.5 compared with OpenCode CLI 1.19.6

December 15, 2026 · [Design](DELIVERY.md) · [Reproduction and limitations](README.md) · [Outcomes](episodes.csv) · [Request costs](calls.csv) · [Intervals](comparison.json) · [Integrity checks](review.csv)

**Sastakode led on patch quality, repeat reliability and inference cost under the matched 24-call limit.** The confirmation group repeated the direction of all three differences. The claim covers this Python issue sample and the tested versions. The [earlier production feature benchmark](../real/RESULTS.md) favored OpenCode on quality and remains separate.

## What was measured

The two groups contain 48 previously unused [SWE-bench Verified](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified) issues from Django, SymPy and Sphinx. Each issue had two fresh attempts per harness. The prompt, base commit, local environment, provider, model, low reasoning effort, 8,192 output tokens per request and five-minute wall limit were matched within each pair. Four models and two gateways contributed six issues per combination. The starting order switched between attempts. Production changes were replayed on clean copies with upstream tests unavailable during inference. A passing patch counts even if the CLI stopped early. A clean solve also requires a normal finish and a nonempty response. Repeat success requires two clean solves on the same issue. Every failed attempt contributes to cost.

| Metric | Main Sastakode | Main OpenCode | Confirmation Sastakode | Confirmation OpenCode |
|---|---:|---:|---:|---:|
| Patches passing checks | 37/48 | 27/48 | 28/48 | 23/48 |
| Normal finishes | 43/48 | 19/48 | 44/48 | 17/48 |
| Clean solves | 34/48 | 19/48 | 28/48 | 15/48 |
| Issues solved cleanly twice | 14/24 | 7/24 | 13/24 | 7/24 |
| Inference spend | $1.0211 | $1.3131 | $1.1045 | $1.5187 |
| Cost per clean solve | 3.00¢ | 6.91¢ | 3.95¢ | 10.12¢ |

## Same build across both groups

| Metric | Sastakode | OpenCode | Paired difference and 95% interval |
|---|---:|---:|---:|
| Patches passing checks | 65/96 | 50/96 | +15.6 points [+5.2, +26.0] |
| Normal finishes | 87/96 | 36/96 | +53.1 points [+39.6, +65.6] |
| Clean solves | 62/96 | 34/96 | +29.2 points [+17.7, +41.7] |
| Issues solved cleanly twice | 27/48 | 14/48 | +27.1 points [+12.5, +41.7] |
| Cost per attempt | 2.21¢ | 2.95¢ | −0.74¢ [−1.42, −0.17] |
| Cost per clean solve | 3.43¢ | 8.33¢ | −4.90¢ [−10.62, −2.13] |
| Median time | 60.1 s | 88.7 s | |
| 90th percentile time | 175.8 s | 210.8 s | |
| Mean calls per attempt | 19.93 | 18.85 | |
| Input tokens | 24.72M | 40.36M | |
| Cached share of input | 83.3% | 88.4% | |
| Output tokens | 918,778 | 949,185 | |

Resampling kept both products and repeats together by issue. There were 11 issues with more passing attempts for Sastakode, 2 with more for OpenCode and 35 ties. The two-sided paired randomization p-values were 0.0085 for passing patches and 0.0010 for repeat success. These descriptive tests use 48 issue clusters. Separate uncertainty intervals are in [comparison.json](comparison.json). The smaller confirmation sample alone has considerable uncertainty.

The raw passing advantage came mainly from SymPy (32/44 vs 20/44). Django was 28/42 vs 25/42 and Sphinx tied at 5/10. Average calls were higher for Sastakode. Its lower cost coincided with smaller input volume. Repeats alone did not produce a clear cache advantage. The second Sastakode run across all issues cost $1.068 versus $1.058 on the first, with 29 versus 33 clean solves. Shared providers, overlapping trials and cache effects limit attribution.

## What the result means for a pilot

| Model | Sastakode clean / 24 | OpenCode clean / 24 | Sastakode spend | OpenCode spend |
|---|---:|---:|---:|---:|
| DeepSeek Flash | 24 | 20 | $0.237 | $0.185 |
| Inkling 2 Mini | 12 | 9 | $0.172 | $0.271 |
| Qwen 3.8 | 12 | 4 | $1.519 | $2.175 |
| Qwen 4 | 14 | 1 | $0.198 | $0.200 |

Models had different issue assignments. This table cannot establish which model is best. Qwen 3.8 accounted for about 71% of Sastakode spend on a quarter of attempts. The 24-call ceiling mattered. Sastakode reached it on 46 attempts and OpenCode on 51. Sastakode reserves its last call for a summary. A summary alone never earns a solve.

A 100-person cohort at $10/month would generate $1,000 gross before fees. With the same model mix and inference costs, 50, 200 and 500 attempts per person would cost about $111, $443 and $1,107 respectively. These scenarios assume that each person uses the same mix as the evaluation. They exclude infrastructure, support, payment costs and longer sessions. No measured result substantiates a promise of $120 in monthly API usage. A private pilot should monitor cost per person and per accepted change, test failures, repeat edits, latency and abandoned work with explicit spending controls. No customers have been enrolled.

## Development and limitations

The eight diagnostic issues were excluded. Their 0.2.4 control, first development engine and OpenCode scored 8, 7 and 7 passing patches and 4, 7 and 4 clean solves. The final build is different from both Sastakode versions in that small set. There is no controlled estimate of the contribution of each engineering change. Unknown training exposure, a subset of public Python issues, local module-level grading, shared-provider conditions and a fixed time limit constrain generalization. No model judge, best-of selection, discarded scored failures or test-file modifications contributed to the scores. The comparison does not establish subscription value against OpenCode Go or OpenKodo.

## Separate 48-call sensitivity check

Another 24 fresh issues had a 48-request allowance on each side. Sastakode kept its internal limit of 24. Full [extension design](EXTENSION.md) and [assignments](wide-assignments.json) are available.

| Metric | Sastakode 0.2.5 | OpenCode | Paired difference and 95% interval |
|---|---:|---:|---:|
| Patches passing checks | 31/48 | 32/48 | −2.1 points [−6.3, 0.0] |
| Normal finishes | 42/48 | 33/48 | +18.8 points [+6.3, +31.3] |
| Clean solves | 30/48 | 28/48 | +4.2 points [−4.2, +12.5] |
| Issues solved cleanly twice | 14/24 | 12/24 | +8.3 points [−8.3, +25.0] |
| Cost per attempt | 1.65¢ | 3.22¢ | −1.57¢ [−2.91, −0.53] |
| Cost per clean solve | 2.64¢ | 5.51¢ | −2.88¢ [−6.02, −1.02] |
| Mean calls | 17.42 | 23.19 | |
| Median time | 46.1 s | 99.5 s | |
| 90th percentile time | 190.8 s | 300.0 s | |

OpenCode produced one more passing patch. Sastakode cost substantially less. Quality and repeat success were too close for a strong conclusion. Only one issue contributed to the raw pass gap, making the bootstrap interval especially fragile. These are separate samples and the difference between groups cannot be attributed entirely to the call limit.

The integrity scan flagged three patches for Django issue 13837. The original request concerns reloading a package launched through Python's -m switch. Manual inspection found code reading the main module launch metadata and arguments, plus a Python documentation link. These were legitimate changes, so the flags remain visible and no score changed. Two local watchers overlapped briefly after the diagnostic stage. Three unmodified patches received duplicate identical test verdicts and were counted once. No inference attempt was repeated.

## Recovery follow-up and release decision

The [fixed follow-up](RECOVERY.md) compared both builds and OpenCode on 23 Django and nine SymPy issues at a 48-call external limit. The [recovery candidate](frozen/recovery.patch) discards a confirmed truncated response and can spend one remaining step asking for a smaller action. It also adjusts mid-turn verification reminders and Qwen 4 guidance. In the exported recovery rows, sastakode is the 0.2.6 experiment and previous is 0.2.5. Each column contains 64 fresh attempts. This group is separate from the earlier studies.

| Outcome | 0.2.6 recovery | 0.2.5 | OpenCode |
|---|---:|---:|---:|
| Passing patches | 38 | 34 | 37 |
| Clean solves | 38 | 33 | 35 |
| Normal finishes | 60 | 58 | 51 |
| Issues solved cleanly twice / 32 | 18 | 13 | 17 |
| Mean calls | 17.95 | 18.28 | 23.98 |
| Median seconds | 37.1 | 34.7 | 84.9 |
| p90 seconds | 111.2 | 160.5 | 231.1 |
| Cost with receipts | $1.0492 | $0.9430 | $2.2665 |
| Unpriced reserves | $0.3000 | $0.1500 | $0.3238 |
| Receipt cost per clean solve | 2.76¢ | 2.86¢ | 6.48¢ |
| Cost per clean solve including reserves | 3.55¢ | 3.31¢ | 7.40¢ |

Recovery led OpenCode by one passing attempt and one repeat success. The paired intervals span zero for both differences (−7.8 to +9.4 and −6.3 to +12.5 percentage points). The cost difference including reserves was −3.85¢ per clean solve [−7.89, −1.60]. Only two recovery responses hit the generation limit. One continued and passed, and one stopped. This small count cannot establish how much of the change came from truncation handling. Both controls remain in the results.

**Keep 0.2.5 as the default.** The 0.2.6 build improved clean solves over 0.2.5 but missed the predeclared cost condition when reservations are included. Based on receipts alone it would have passed. Both signed local builds passed the desktop, provider and bridge exercises, and the engine files in the packages match the tested versions. The 0.2.5 suite passed 52 tests. The recovery suite passed 58. The older 0.2.3 app is backed up locally. The 0.2.6 experiment stays available separately.

Four additional integrity flags involved Django 14315, which explicitly asks for preserving environment variables when starting a database client subprocess. The flagged lines did exactly that. All four patches failed their checks and remain failures.

## Final accounting

The journal contains 504 unique starts, results and verdicts on 112 distinct public issues, including the eight diagnostic issues. The 9,961 priced requests cost $11.98905 across OpenRouter ($4.88892) and Vercel ($7.10013). Five Vercel Qwen 4 streams on SymPy 21379 stopped without individual receipts. The [aggregate check](vercel-window.json) for 17:22:50–17:25:20 UTC matched the 61 priced Qwen 4 requests in that window to the last reported decimal. No extra billed spend was visible. Without generation identifiers, individual [Vercel lookups](https://vercel.com/docs/ai-gateway/observability-and-spend/usage) could not substantiate zero cost. All five reservations remain in the conservative totals. No interrupted agent attempt was rerun.

Earlier priced spend was $19.96941 with up to $0.57777 reserved. Adding this study gives $31.95846 in priced usage. The rounded cumulative ledger including all reserves holds $33.31087 against the original $100 limit, leaving $66.68913. All inference jobs are closed.

**Decision for the 100-person pilot.** The 24-call comparison supports a limited, metered pilot. The wider-limit evidence supports lower cost, with inconclusive differences in patch quality and repeated success. Avoid a general superiority claim. Keep pilot spending capped, track accepted changes and reversions separately from CLI exits and stop before heavy use consumes the subscription margin. No billing limits were changed and no invitations were sent.
