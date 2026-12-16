# OpenCode Bench replication and pilot decision

15 December 2026 · [Data and methods](README.md) · [Study plan](DESIGN.md) · [All episodes](episodes.csv) · [Priced requests](receipts.csv) · [Full statistics](summary.json)

**Hold the 100-person launch.** On the current public tasks the Sastakode search candidate finished less work and had a much slower tail. It cost less per quality point. Neither the OpenCode comparison nor the upgrade over Sastakode 0.2.3 met its decision rule. The earlier result on local tasks did not carry over to these production changes.

The primary comparison uses every task in [OpenCode Bench's public registry](https://github.com/anomalyco/opencode-bench/tree/49f0f70d30e6aa2acf64abf416bce1a58c42a362/src/tasks) at the pinned revision. These are seven production changes across four projects, with the original benchmark prompts. The two harnesses received the same starting code, prompt, model, gateway, effort, 24-call limit, 8,192 output tokens per call and five-minute deadline. Four models, two gateways and three fresh attempts yield 168 pairs. Repeats do not turn seven tasks into 168 independent problems.

## Primary comparison

| Observation | Sastakode candidate | OpenCode CLI 1.19.6 |
| --- | ---: | ---: |
| Mean panel score, 0–100 | 29.08 | 36.38 |
| Normal completion with a patch | 67/168 | 85/168 |
| Majority on all four criteria | 63/168 | 67/168 |
| Majority on all criteria in all three repeats | 12/56 | 15/56 |
| Timeouts | 21 | 4 |
| Median client time | 28.2 s | 28.2 s |
| 90th percentile client time | 300.0 s | 126.9 s |
| Input tokens, cached included | 38.90M | 84.53M |
| Cached input share | 85.8% | 88.5% |
| Output tokens | 766,160 | 1,063,894 |
| API calls with receipts | 3,103 | 2,981 |
| Inference receipts | $2.521 | $4.635 |
| Maximum with outstanding reservations | $2.671 | $5.063 |
| Receipt cost per full quality point | $0.0516 | $0.0758 |

A full quality point is the sum of fractional scores reaching one. It is not a solved task. Each score uses the four upstream diff criteria, normalized weights and a judge disagreement penalty. An early stop or empty patch scores zero. Original tests are assessed separately. The candidate scored higher in 22 pairs, lower in 46 and tied in 100. It was faster in 104 pairs and cheaper on recorded receipts in 139.

The observed difference was −7.30 points. A descriptive task-cluster 95% interval spans −20.88 to +2.27 points. The cost per quality point was 32.0% lower on priced calls. The analogous interval spans 33.9% higher to 50.8% lower. Accounting for the unknown charges alone puts the savings between 27.9% and 37.7%. Both the quality and p90 requirements failed. The cost threshold is sensitive to unresolved charges. No statistically robust general advantage follows from this sample.

### Production tests as an independent check

For DataDog and both Sentry tasks, the validation runner took the actual tests introduced in the upstream commit, excluded agent-authored test changes and ran the proposed production changes in fresh offline projects. The DataDog base lacks the newly imported symbol. Its upstream fix passes all nine selected tests. The Sentry baselines passed 18/19 and 11/14, respectively. Their reference changes pass 19/19 and 14/14. See the [per-patch test results](executable.csv).

| Task | Sastakode finished and passed | OpenCode finished and passed |
| --- | ---: | ---: |
| DataDog Lambda batch failures | 2/24 | 4/24 |
| Sentry product trial banner | 5/24 | 6/24 |
| Sentry uptime detector | 2/24 | 5/24 |
| **Total across eligible episodes** | **9/72** | **15/72** |

A patch can work even if the agent never finishes. The captured code passed in 36/72 Sastakode attempts and 37/72 OpenCode attempts before requiring a clean finish. Under the prespecified rule, 27 Sastakode and 22 OpenCode patch passes were lost to incomplete runs. This is a substantial product issue. The other four tasks have panel assessments only. Even a panel majority across every dimension does not guarantee correct behavior.

### Model breakdown

| Model | Sastakode score | OpenCode score | Sastakode receipts | OpenCode receipts |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek V4.1 Flash 1214 | 45.4 | 68.1 | $0.334 | $0.392 |
| Qwen4 35B A3B | 30.3 | 23.3 | $0.174 | $0.360 |
| Qwen3.8 27B | 22.3 | 30.0 | $1.715 | $3.399 |
| Inkling 2 Mini | 18.3 | 24.1 | $0.297 | $0.484 |

Each cell covers 42 attempts. Flash led both agents. Only Qwen4 showed a higher candidate score. All four remain in the aggregate. Three judge models assessed each distinct eligible patch without client labels or prices. Sonnet 4.5, GPT-5 Codex and Gemini 2.5 Flash Lite each gave a lower unpenalized mean score to Sastakode. At least one rubric vote differed for 64 of 67 eligible Sastakode patches and 85 of 85 OpenCode patches. This is a noisy panel. During calibration one judge even credited logic on an unrelated comparison. The two retired prompt sets are reported separately below.

## What the engineering work established

On the shared 28 current assignments, 0.2.3 scored 33.25 against the candidate's 28.88. The candidate cost 22.5% more per quality point. Recursive filename search, broader content search and shorter instructions were tested together. On a separate [navigation diagnostic](navigation.json), the candidate found three of four sampled Sentry source lines against one for the old engine, with a much slower scan. The bundle did not qualify. No benchmark task was rerun to select a better score.

All 21 primary Sastakode timeouts came from one Helix CLI repair. The offline policy was lost between the agent and its shell. An isolated reproduction on that repository shows why an unavailable dependency could stall verification. The command cannot build without the dependencies. A separate local developer build preserves explicit offline settings and keeps 0.2.3 navigation. This narrow fix has no end-to-end agent score. Neither this reproduction nor the observed timeout concentration proves that every timeout had the same cause.

## Retired tasks

Seven historical changes from two [older OpenCode Bench projects](https://github.com/anomalyco/opencode-bench/tree/8398a0438b4b3e19c691c52c9d1425016b3c4727/prompts) were replayed individually from the commits' actual parents. Across 56 pairs, Sastakode scored 71.21 vs 70.44, with 29.7% lower cost per point and p90 of 57.3 s vs 82.4 s. This also missed the 30% cost target. The uplift was only 0.77 points with a cluster interval of −3.03 to +4.78. These linked commits have different difficulty and are never pooled into the main score.

## Tool-access sensitivity

The [first sandbox probe](environment.json) showed that Git and Python could not resolve their paths, and Bun and npm were unavailable. The [restored probe](restored.json) passed all nine commands. This affects the interpretation of the original tests. Offline graders used their own validated environments.

The separate run repeated the same first-round Flash assignments for all seven tasks on both gateways. These 14 pairs were specified before looking at the comparative scores and used unchanged agents. The table compares them with their matched original Flash assignments. Do not add them to the headline sample.

| Flash environment | Sastakode score | OpenCode score | Sastakode finished and passed | OpenCode finished and passed |
| --- | ---: | ---: | ---: | ---: |
| Original | 44.11 | 66.95 | 2/6 | 5/6 |
| Restored | 47.90 | 53.79 | 4/6 | 2/6 |

Both environments had two Sastakode timeouts among 14 attempts. The restored panel gap narrowed to 5.89 points. The executable subset reversed direction, but it contains only six attempts per agent across three tasks. Cache state, stochastic variation and task mix limit any causal claim.

## Narrow engineering follow-up

The [offline Cargo reproduction](cargo.json) ran the same command on the real pinned Helix repository in three fresh pairs. With the stock engine, the attempt to terminate the command after 60 seconds hit a sandbox signal permission error in all three runs. The patched engine honored the inherited offline flag and returned Cargo's missing-dependency error in 212–221 ms. That is a faster error report, not a successful build. Process termination under this sandbox can still fail for unrelated commands. No full benchmark score is attributed to this fix.

The local 0.2.4 developer build excludes the unsuccessful navigation changes. It passed 45 automated tests, WebKit and provider smoke checks, and code-signature validation. The installed application remains 0.2.3. The failed search candidate, the frozen engine hashes and the unmodified control remain available for audit.

## What a 100-person pilot would cost

These are inference-only estimates for fixed monthly volumes drawn from this study's current task mix. They include failures. The ranges reflect only unresolved charges, not uncertainty in future usage. The installed control uses a smaller, 28-episode sample. The local 0.2.4 follow-up has no measured subscription cost yet.

| Monthly attempts per person | Installed 0.2.3 | Search candidate | OpenCode CLI |
| --- | ---: | ---: | ---: |
| 50 | $68 | $75–79 | $138–151 |
| 200 | $271 | $300–318 | $552–603 |
| 500 | $677 | $750–795 | $1,379–1,507 |

[Scenario details](pilot.json) include the workload assumptions and distribution of simulated user costs. A customer can finish useful work well before the agent stops, or request retries after failures. Fixed attempt counts do not predict either behavior. There is no evidence here for guaranteeing $120 of usage per $10 subscription.

Before expanding to 100 users, validate a policy for stopping after completed work and detecting unavailable checks. Use new unseen production issues for that decision. Track actual time to a passing patch, time until the agent stops, retry rate, changes accepted by developers, reverted edits, cost per accepted change and interrupted sessions. Compare against a fixed control. Start with a small opt-in cohort only after per-user and aggregate spending reservations, revocation and private handling of user code have been checked.

## Reconciliation

532 episodes comprise 336 primary runs, 112 historical runs, 56 controls and 28 tool-access checks. All 9,145 priced calls were matched with unique hashed generation IDs. No captured eligible patch is missing a panel rating or an applicable executable check. Client inference was $9.2413, calibration $0.2103 and blind grading $7.0717. The present study totals $16.5233 on receipts.

Including the earlier experiments, the ledger shows $9.3687 on OpenRouter and $10.6007 on Vercel, totaling $19.9694. Three OpenRouter resets had no final receipts. Their full $0.577769 in [reserved costs](unresolved.json) remains charged against the budget. Cumulative exposure is therefore at most $20.55 of $100 under the recorded limits. A daily key-level reading did not reconcile to individual requests. The upper bound is a budget provision, not an invoice. All three interruptions were failures and no attempted episode was restarted.
