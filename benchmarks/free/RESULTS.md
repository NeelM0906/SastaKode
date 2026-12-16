# Free inference pilot evaluation

December 15, 2026, New York time. **Keep enrollment paused.** No tested free model demonstrated reliable repository repair. The gateway can distribute the account quota, but the quality and provider reliability are insufficient for an onboarding wave.

## Coding outcomes

The [protocol](PROTOCOL.md) separates diagnostics, the revised engine, a wider experimental run and the second provider screen. Each pair uses the same unpatched repository, issue statement, upstream regression tests, pinned model and request limits. No failed assignment was retried, removed or replaced. A pass requires a production source diff and the full affected test modules to pass with reference coverage intact. A normal exit measures only process completion and a final response. The model can finish normally without implementing anything.

| Free model and stage | Requests allowed per attempt | Issues | Sastakode passes | OpenCode passes | Requests started, Sastakode / OpenCode |
| --- | ---: | ---: | ---: | ---: | ---: |
| Flint diagnostic | 24 | 4 | 0 | 0 | 83 / 80 |
| Flint confirmation | 24 | 6 | 0 | 0 | 121 / 121 |
| Flint exploratory wider run | 40 | 4 | 0 | 1 | 150 / 124 |
| Muse Ember availability screen | 24 | 2 | 0 | 0 | 2 / 9 |

Across the 16 distinct public Django and SymPy issues, Sastakode won zero pairs, OpenCode won one and both failed the other 15. This is a descriptive count across changing configurations. It does not estimate a single release's win rate. In particular the experimental wider workflow is excluded from the deployed app. All four Muse runs ended in a 429, three immediately. That screen measures service availability and cannot establish which harness is better on Muse.

### What went wrong

- Sastakode produced **no production code diff** on any scored attempt. The initial Flint runs spent almost all their time in the shell. The 0.4.0 workflow starts implementation work with file tools. It reduced exclusive shell use, but did not produce a passing fix. Under the wider workflow three Sastakode processes finished normally and all three still scored zero.
- One wider Sastakode run did 43 searches. Another had 15 failed batch edits, eight failed single edits and three failed creates. A separate [sandbox write check](check-writes.mjs) succeeded for approved operations. Tool counts cannot distinguish malformed arguments, file conflicts and other errors. Future diagnostics should retain safe failure categories. No hidden tests or answer patches were fed to the agent.
- Manual inspection of all three nonempty source diffs found ordinary source changes. OpenCode fixed Django issue 14441 by handling a file-open exception. The base failed one of 43 tests. Both the reference and OpenCode ran all 43 successfully. The frozen parser's passCount of 27 is a count of recognized, deduplicated method names. The raw Django suite summary gives the actual test count. OpenCode's SymPy changes to power assumptions on 16334 and plane intersection on 16637 failed upstream checks. No changes to tests contributed to a passing score.
- The directory tool exposed a genuine bug. It returned a trailing slash on folders that its own resolver rejected. Desktop 0.4.1 accepts these read-only paths and emits project-relative paths inside nested listings. Tests verify traversal, hidden-file and symlink restrictions. The larger request budget and experimental tool changes remain separate in [the candidate patch](engines/additional.patch).

### Traffic and costs

On Flint, Sastakode used 354 starts for 14 issues and OpenCode used 325. The reported token totals on completed streams were 3,429,823 input and 116,671 output for Sastakode, compared with 5,463,780 input and 142,648 output for OpenCode. The free account is request-limited. Lower token volume gave Sastakode no cost or quality advantage here. With an average of 25.3 Sastakode starts per attempted Flint issue, 70 protected daily starts cover about 2.8 such attempts. There is no defensible estimate of successful fixes per member.

The study recorded 690 comparison starts, including four rejected requests and six interrupted streams. All 680 completed generations reported zero cost. All six interrupted generations were reconciled separately to zero with the provider. Rejections are recorded separately and did not return generation receipts. Probes and hosted infrastructure checks are separate from these counts. Hosting, bandwidth, storage, and any unrelated account activity are outside these numbers.

The Sastakode engine used DeepSeek Flash for four isolated self-development runs, including one failed patch collection. All 30 paid requests cost $0.00886517874 in total. The [original patches](patches) contain the quota allocator, PKCE helpers, usage decoder and associated tests. Codex reviewed and integrated them, adjusted the allocator, implemented the rest of the gateway and client, and ran the independent evaluation. The engine did not design its own grading criteria.

## Pilot controls and evidence

The [initial probes](screen.json) covered nine explicit free model IDs. Flint returned two valid zero-priced calls. Muse Ember, GLM and both Gemma variants were throttled. Three NVIDIA variants and Liquid returned no compatible endpoint under the data policy. Only Muse Ember subsequently passed a [repeat probe](recheck.json), then its real-task runs were all cut short. Do not infer model quality from a rejected request. Flint remains the sole experimental option. Never enable paid fallback or relax data settings to improve availability.

The hosted test used a separate ledger. Ten members activated, an eleventh was refused, paid and unknown models were rejected, and a free tool call completed. All test accounts were revoked. A separate local simulation used conflicting storage writes and a mock provider. Ten concurrent members each completed two calls with a peak of eight simultaneous generations and no duplicate accounting. The real pilot was left paused with no invitations and a zero paid limit. A real user still needs to authorize the OAuth browser flow. Desktop tests used real loopback callbacks and a simulated token exchange.

The Apple silicon 0.4.1 ZIP was signed, notarized, installed locally and verified against the private distribution manifest. SHA-256 is `658c1553ae9c5e38e8a2c409af87fe392811b2f15bb7444e7d73588a32893966`. The native UI and credential checks passed along with 189 automated tests.

[Per-attempt outcomes](outcomes.csv) · [Calls](calls.csv) · [Interrupted generation receipts](receipts.json) · [Sampling](sampling.json) · [Offline verification](verify.py) · [Pilot controls](../../PILOT.md)
