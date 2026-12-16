# Wider-limit comparison and self-development

[Release criteria](DELIVERY.md) · [Results](RESULTS.md) · [Self-development outputs](engineering.csv) · [Proposed changes](engineering-patches) · [Reviewed patch](candidate.patch) · [All attempts](episodes.csv) · [Request receipts](calls.csv)

## Verify locally without paid requests

From the Sastakode root run these after both groups finish.

```sh
python3 benchmarks/forge/compare.py
python3 benchmarks/forge/verify.py
```

The first command rebuilds the comparison from the CSV. The second checks the assignments, repeats, route balance, earlier snapshot exclusions, file hashes, costs, token counts, engineering patches and numerical gates. The exported call IDs identify local reservations. The exports omit gateway generation IDs and provider keys. A costless rejection has a numeric zero. An unpriced request has a blank cost and counts at the full reservation.

The original machine retains the ledger, private upstream tests, agent diffs and test logs in `.build/forge`. Run `python3 benchmarks/forge/audit.py final` followed by `python3 benchmarks/forge/review.py` there before rebuilding the comparison. Review every flag in `review.csv` against the submitted diff. These checks can find many forms of leakage and lost regression coverage. They cannot guarantee a correct implementation of every user requirement.

## How Sastakode contributed

The production turn loop received engineering tickets from [self.mjs](self.mjs), [build.mjs](build.mjs), [revise](revise-requests.json), [repair](repair-requests.json) and [integration](integrate-requests.json). Each ticket ran on a disposable copy of the source, tests and local dependencies without the evaluation directory. The model got an isolated shell, local tools and an expiring loopback credential. A separate process holds the upstream keys. No ticket can update the running harness, grader, membership of the sample or the user's installation.

17 assignments produced ten nonempty patches. The four initial Flash attempts with 8,192 output tokens ran out of output without delivering a patch. Subsequent engineering attempts had 16,384 output tokens. All scored attempts had 8,192. Preserve the failed assignments and count the engineering spend separately from benchmark inference.

* Search and navigation tests came from build-search and repair-nav.
* The initial test output condenser and tests came from build-compact. integrate-diagnostics rewrote the window handling.
* revise-profile updated the four family instructions. revise-checks and repair-checks built conservative runner classification. integrate-workflow connected this to model-facing feedback.
* revise-runway and integrate-agent added conditional extra work in Build mode, with one final handoff request and separate progress tracking.

Codex reviewed the proposals, integrated the earlier 0.2.6 output recovery, tightened the test evidence and step hints, corrected test fixtures and temporary-path handling, added independent regression checks and formatted the changes. The cumulative source and test delta against 0.2.5 is candidate.patch. Apply it once in a separate unmodified 0.2.5 source directory with `git apply --no-index benchmarks/forge/candidate.patch`. The version metadata is separate. Reviewing individual proposals alone will miss integration changes. Do not apply all raw proposals in sequence.

## Reproducing the cohort

The pinned [SWE-bench test data](https://huggingface.co/datasets/princeton-nlp/SWE-bench/tree/e48e2bd1e9fecd5bbd641e9414ac59da9f2e69f6) contains 2,294 public issues. In a separate macOS replica, use the same Python 3.11 environment with [pinned dependencies](requirements.txt), Apple silicon OpenCode CLI 1.19.6, ripgrep, Xcode tools, Node 22.13 or later and the project lockfile. The compatible backend buffers streamed chunks until it can record cost. This affects wall times in both arms. The engine and CLI both run with automatic approval for local project work and sandbox restrictions. OpenCode uses its built-in tools with the pure flag. The comparison concerns the harness on the specified backend.

Keep the previous Verified parquet and previous snapshot manifest in the locations used by sample.py. In the replica put the full split in `.build/forge/test.parquet` and a virtual environment in `.build/forge/runtime`. Create empty private, validation, grades, diffs, sources and tar directories beneath `.build/forge`. Run sample.py in an environment with PyArrow, then fetch.py with arguments 51 51 47 28, check.py and finally schedule.mjs with Node. Use Python 3.12 or later for the archive extraction scripts. The fetcher checks archive commit metadata and builds a fresh Git tree of ordinary files. Restore from the compressed archives on this machine where available. Confirm sample and manifest hashes before comparing. Differences in runtime or dependency availability can alter eligibility.

No offline audit launches paid inference. The original runner requires a named manifest, explicit paid mode and Keychain credentials. phase.sh starts paid requests. Keep the historical ledger intact. The cumulative budget starts at the previous conservative total and rises in $5 increments with a hard $100 ceiling. A new empty ledger would lose that history. Never use these historical starting amounts as a live balance for later work.

## Limits on interpretation

This is a local upstream-test replay. It covers runnable Python issues and the touched test modules, with SQLite for Django. Django method names and pytest short IDs may collide. Full repository suites, grading of explanations, all platform configurations and hidden user requirements are outside the measurement. Only production-package changes are submitted. A normal exit by itself earns no solve credit. Public issues might appear in a model's training data.

The same issue has two independent workspaces per harness. Provider-side caching, queueing and machine load can correlate attempts. Bootstrap resampling keeps both attempts and both agents for each issue together. The 10,000 paired draws give marginal 95% percentile intervals, without multiplicity adjustment. Exact two-sided randomization tests swap whole issues. All token and cache counts are provider-reported. Costs exclude subscription fees, infrastructure, payment processing and support. The figures cannot establish the capacity of a commercial plan.
