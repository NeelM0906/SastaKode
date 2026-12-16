# Sastakode 0.2.7 and OpenCode CLI 1.19.6 at 48 requests

December 15, 2026 · [Criteria set before comparison](DELIVERY.md) · [Method and verification](README.md) · [Per-attempt outcomes](episodes.csv) · [Uncertainty](comparison.json) · [Secondary checks](sensitivity.json)

**0.2.7 qualifies for local use. The evidence for a patch quality advantage is inconclusive.** The first group tied and the second had a two-patch lead. Clean repeat reliability and cost favored Sastakode in both groups. A large part of the benefit came from bringing the session to a normal finish with working code. Raw repeat passes differed by only one issue.

The subjects were 64 previously unused [SWE-bench](https://huggingface.co/datasets/princeton-nlp/SWE-bench/tree/e48e2bd1e9fecd5bbd641e9414ac59da9f2e69f6) issues across Django (21), SymPy (17), Sphinx (8) and xarray (18). The fixed order reached 72 eligible issues, including eight for development, after 101 candidates. 28 failed local eligibility checks and one reused a snapshot. Verified issues and their base commits were excluded. Each issue had two fresh attempts per harness. Both got the same model, gateway, prompt, working environment, 300 seconds, 8,192 completion tokens per request and up to 48 requests. The Sastakode engine itself stops at 24 requests or extends once to 40 given recent progress. The CLI limit and controller limits are distinct. No real subscriber accounts or OpenCode Go entitlements were tested.

| Observed outcome | Main Sastakode | Main OpenCode | Confirmation Sastakode | Confirmation OpenCode |
|---|---:|---:|---:|---:|
| Passing patches | 32/64 | 32/64 | 17/64 | 15/64 |
| Normal finishes | 60/64 | 36/64 | 57/64 | 26/64 |
| Clean solves | 32/64 | 20/64 | 17/64 | 8/64 |
| Solved cleanly twice | 14/32 | 8/32 | 6/32 | 3/32 |
| Passed twice regardless of exit | 14/32 | 13/32 | 6/32 | 6/32 |
| Inference cost | $1.9320 | $4.6795 | $2.2691 | $3.6324 |
| Cost per clean solve | 6.04¢ | 23.40¢ | 13.35¢ | 45.41¢ |

## Same build on both groups

| Outcome | Sastakode | OpenCode | Paired difference and 95% interval |
|---|---:|---:|---:|
| Passing patches | 49/128 | 47/128 | +1.6 pp [−6.3, +9.4] |
| Clean solves | 49/128 | 28/128 | +16.4 pp [+7.8, +25.0] |
| Normal finishes | 117/128 | 62/128 | +43.0 pp [+32.0, +53.9] |
| Solved cleanly twice | 20/64 | 11/64 | +14.1 pp [+3.1, +25.0] |
| Cost per attempt | 3.28¢ | 6.49¢ | −3.21¢ [−5.04, −1.68] |
| Cost per clean solve | 8.57¢ | 29.69¢ | −21.11¢ [−46.76, −9.65] |
| Cost per passing patch | 8.57¢ | 17.68¢ | |
| Median wall time | 95.5 s | 154.2 s | |
| 90th percentile | 206.1 s | 300.0 s | |
| Mean requests | 26.52 | 29.81 | |
| Input tokens | 57.73M | 124.27M | |
| Cached share | 89.3% | 92.2% | |
| Output tokens | 1.64M | 2.25M | |

Patches receive full credit after abnormal exits. A clean solve additionally requires an error-free process, nonempty answer, normal final generation stop and complete receipts. The 128 paired attempts included 36 joint passes, 68 joint failures, 13 Sastakode-only passes and 11 OpenCode-only passes. Across 64 paired issues, patch wins and losses split 7–7 with 50 ties (two-sided paired p = 0.848). Both products passed three out of nine submitted multi-file patches. 21 Sastakode passes came from attempts that used over 24 requests. This does not tell us what would have passed with a shorter budget.

All ten [integrity flags](review.csv) were inspected. Four were genuine command-line forwarding in Django autoreload, four were URLs in code comments and two involved a variable named test_elements in array membership code. No scores changed. The [local test protocol](README.md) checks affected modules and named regressions. It has partial coverage and does not establish official leaderboard performance. Model pretraining may include public issues. The earlier [production task comparison](../real/RESULTS.md) and [wider limit results](../issues/RESULTS.md) still stand.

## Release and cost

The eight development issues yielded three clean solves for 0.2.7, one for 0.2.5 and two for OpenCode. Raw passes were 3, 3 and 4 respectively. The candidate passed 93 local tests, desktop UI, credential bridge and provider smoke exercises, signature verification and a source comparison between the app and the measured engine. [Sastakode's own work](engineering.csv) cost $0.4051 across 17 paid assignments, including seven without a patch. It contributed search, test feedback, compact diagnostics, step extension and model instructions. Codex reviewed, integrated, corrected and tested those changes. The [combined source patch](candidate.patch) includes those corrections.

The [ledger](summary.json) reconciled 7,999 requests across 297 starts, with $3.85645 on OpenRouter and $9.86548 on Vercel. No new unresolved reservations remained. Including the previous $33.31087 conservative exposure gives $47.03280 cumulatively at this point. At the observed average price, 100 users making 50, 200 or 500 such attempts per month would consume about $164, $656 or $1,641 respectively before non-inference costs. These are load scenarios, not usage forecasts. The follow-up study has a different model-route mix and a new build. Its scores must stay separate.
