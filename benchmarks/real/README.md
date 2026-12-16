# Reproducing the OpenCode comparison

Start in the Sastakode project root. Read [the frozen design](DESIGN.md), [supplement](supplement.md), [tool-access check](environment-study.md) and [delivery record](DELIVERY.md) before interpreting the results. This is a local comparison using the OpenCode CLI with matching API access. It does not measure subscription quota or OpenKodo.

## Sources and independence

The [OpenCode Bench task registry](https://github.com/anomalyco/opencode-bench/tree/49f0f70d30e6aa2acf64abf416bce1a58c42a362/src/tasks) defines seven tasks on DataDog, HelixDB, Sentry and OpenCode itself. Its [workflow](https://github.com/anomalyco/opencode-bench/blob/49f0f70d30e6aa2acf64abf416bce1a58c42a362/.github/workflows/run-benchmark.yml) uses three episodes. The [archived prompts](https://github.com/anomalyco/opencode-bench/tree/8398a0438b4b3e19c691c52c9d1425016b3c4727/prompts) are from Course Fizzi Next and Algorithm Visualizer. These are original benchmark instructions built around production commits. They are not captured subscriber conversations. The two former tasks are split into seven linked changes for a secondary diagnostic. Their prompt ordering did not always follow first-parent history.

[Task metadata](tasks.json) lists the starting and target commits, unnormalized weights for the four scored dimensions and hashes of the exact prompt and reference. [Tree IDs](trees.txt) refer to the local regular-file mirrors built by init.py. The inference client sees a temporary copy with no remote, one baseline commit and no answer key. User credentials are looked up by the host process and never handed to the agent. The API token inside a workspace works only for its episode on the localhost proxy. The proxy streams from the provider and buffers until the receipt arrives before replying to the client. Client time estimates include that behavior. No acceptance test results are fed back into the run.

## Offline verification

No credentials, model calls or external packages are needed to recompute the tables from the exported data.

```sh
python3 benchmarks/real/audit.py
python3 benchmarks/real/pilot.py
shasum -a 256 -c benchmarks/real/outputs.sha256
```

The [receipt export](receipts.csv) includes every client and grading charge, even invalid grading responses. Generation IDs are hashed. The [episode export](episodes.csv) includes failed runs, their expenses, patch hashes and judge vectors. [Acceptance results](executable.csv) include the original and reference controls. The [unresolved reservation list](unresolved.json) records the maximum exposure for three OpenRouter connection resets. Their requests are absent from the priced CSV. The interrupted episodes count as failures. Both per-client bounds retain those costs in the worst case. Running export.py again requires this machine's ignored .build/real directory and will recheck local diffs, reservations and full schedule membership. The raw diffs are in .build/real/diffs. Each filename is the pair ID, a hyphen, the client name and .diff. Neither private receipt IDs nor raw candidate code is required for the numerical audit. The CSV audit verifies consistency of exports, not provider invoices or patch semantics.

Scores use the four reference comparisons from [OpenCode's metrics](https://github.com/anomalyco/opencode-bench/tree/49f0f70d30e6aa2acf64abf416bce1a58c42a362/src/metrics). The score is a weighted average of binary judge ratings minus half the weighted population variance between judges, using the [upstream aggregation](https://github.com/anomalyco/opencode-bench/blob/49f0f70d30e6aa2acf64abf416bce1a58c42a362/src/eval.ts). We divide each weight by their four-weight sum. The extra checks criterion is excluded everywhere and reported independently. Judges see four rubrics together. They receive no agent names or prices. Identical diffs on the same task receive one assessment to avoid spending money to rescore the same patch. Every attempt retains its own cost and outcome. Incomplete runs, over-limit runs and empty patches get zero. A nonzero score can reflect small similarities such as unchanged API behavior or a lack of new tests. A score is not a probability that code works.

The cost per point divides total generation spend by the sum of scores. All inference for an agent counts, including failed work. No ongoing customer traffic would need this study's model judges. Task-cluster confidence intervals resample entire tasks with all paired runs retained. The interval calculation uses 10,000 resamples with a fixed seed. Seven task clusters on four projects can easily miss important failure modes. Agent timeouts are not discarded. A 300-second cutoff limits the observed tail and may affect clients differently. All bootstrap calculations are descriptive.

## Environment and limitations

The [initial tool probe](environment.json) found failures for Git, Python, pytest, Bun and npm in the agent sandbox. The dedicated offline grading sandbox was validated independently. [The second probe](restored.json) passed all nine development commands in the revised sandbox. The supplementary Flash episodes use the same contexts and call limits. The runtime is still network restricted and a full build of every project is not guaranteed. Sentry's own target tests use its pinned Node 22.16.0 runtime, pnpm 10.10.0 lockfiles and isolated dependency directories with lifecycle scripts disabled. DataDog uses a Python 3.12 environment from the declared development dependencies. The entire DataDog suite had 16 failures on both the baseline and upstream change in this environment. Those include network and package metadata issues. Both Helix snapshots and both upstream fixes already failed the installed formatter. None of these baseline failures received credit in scoring.

The public upstream implementation also uses a different runtime, [judge panel](https://github.com/anomalyco/opencode-bench/blob/49f0f70d30e6aa2acf64abf416bce1a58c42a362/src/judges.ts), timeout and tool access. The aggregate presented here is not an official leaderboard result. Recreating paid runs requires the pinned archive extractions, model access, keychain entries, setup scripts, a macOS sandbox and the original binaries. The source scripts are included for inspection. Do not mix new runs with this study's local journals.

## Pilot economics

The [scenario file](pilot.json) uses the current seven tasks only. It resamples observed episode costs with replacement, including failure, in 5,000 simulated user-months for each fixed volume. The cohort averages are arithmetic expectations. They describe inference exposure at those volumes. They omit grading, onboarding, idle users, payment fees, retries beyond measured episodes, long-running sessions, support and infrastructure. They cannot forecast beta demand, shared plan utilization or profit.
