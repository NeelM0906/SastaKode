# Sastakode and OpenCode on native OpenRouter

December 15–16, 2026, New York time. [Frozen protocol](PROTOCOL.md) · [Assignments and prompt hashes](assignments.json) · [Attempt data](outcomes.csv) · [Requests](calls.csv) · [Paired results](summary.json) · [Independent recount](verification.json)

**The old comparison understated what both clients could do.** Both solved the two free-model issues. Sastakode solved one more paid issue, while OpenCode finished every session normally. The sample is too small to establish a durable advantage. The clients used native OpenRouter integrations. OpenCode Go and the deployed Sastakode shared gateway were outside the experiment.

## Scores

A pass means the production patch passed the hidden regression checks. A normal finish requires a successful client exit with a final answer and a completed stop response. A clean solve requires both. All starts count, including broken streams.

| Model | Client | Patch passes | Normal finishes | Clean solves | Requests | Median wall time | USD | USD per clean solve |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Flint 1.1 free | Sastakode | 2/2 | 1/2 | 1/2 | 117 | 25m 58s | 0 | 0 |
| Flint 1.1 free | OpenCode | 2/2 | 2/2 | 2/2 | 117 | 25m 47s | 0 | 0 |
| DeepSeek V4.1 Flash 1214 | Sastakode | 6/8 | 7/8 | 6/8 | 176 | 60.7s | 0.07112 | 0.01185 |
| DeepSeek V4.1 Flash 1214 | OpenCode | 5/8 | 8/8 | 5/8 | 155 | 68.4s | 0.07505 | 0.01501 |

All four Flint attempts and all sixteen Flash attempts ran once. The first two issues appear in both cohorts. Eight issues were fresh in this study. Counting ten independent issues would overstate the sample. Excluding every pair with a stream incident leaves one Flint pair, solved by both, and seven Flash pairs with 6/7 versus 5/7 passes. That sensitivity check is subject to selection bias. It cannot recover the interrupted model outputs.

### Per issue

Each cell shows the grade, model requests and elapsed seconds. An asterisk indicates a broken stream. A dash means the issue was assigned only to Flash.

| SWE-bench issue | Flint Sastakode | Flint OpenCode | Flash Sastakode | Flash OpenCode |
|---|---|---|---|---|
| sympy-15678 | Pass* · 45 · 2595s | Pass · 21 · 423s | Pass · 18 · 76s | Pass · 14 · 50s |
| django-14733 | Pass · 72 · 522s | Pass · 96 · 2672s | Pass · 17 · 47s | Pass · 11 · 29s |
| sympy-21171 | — | — | Fail* · 4 · 8s | Fail · 9 · 30s |
| django-15433 | — | — | Pass · 37 · 92s | Pass · 40 · 143s |
| sympy-22840 | — | — | Fail · 22 · 65s | Fail · 23 · 92s |
| django-13484 | — | — | Pass · 40 · 125s | Pass · 30 · 87s |
| sympy-22706 | — | — | Pass · 18 · 52s | Pass · 10 · 30s |
| django-14751 | — | — | Pass · 20 · 56s | Fail · 18 · 200s |

- On Flint, the Sastakode SymPy patch survived an incomplete final stream after 954 seconds on that request alone. The provider returned HTTP 200 and an error finish without a complete stream. On Django the agents generated identical production patches. OpenCode needed 96 requests and 108 individual tools. Its first observed package write came about 23 minutes into the session. Sastakode's came after 95 seconds.
- On Flash both passed five issues and both failed two. Only django-14751 separated them. Sastakode added the scriptable option and preserved normal output behavior, passing the affected 115-test module. OpenCode's patch changed output but left the option unknown. It recorded 26 failures and two errors. The exact paired two-sided test gives p = 1.00 with one discordant pair. Removing that pair as a sensitivity check yields 5/7 each and reverses the cost order ($0.06173 versus $0.05716).
- On sympy-21171 a transport interruption left Sastakode without a patch. OpenCode completed but missed a regression. Both missed the multidimensional code generation regression on sympy-22840. These failures remained in the denominator. No attempt was repeated.

## What changed

[OpenCode 1.19.6](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/session/prompt.ts#L1116-L1117) defaults to unlimited model steps when the agent has no configured step limit. [Claude Code print mode](https://code.claude.com/docs/en/cli-reference) and [Gemini CLI](https://geminicli.com/docs/reference/configuration/) also document unlimited defaults. Model steps and individual tools differ. Sastakode's default Plan and Build loops now run to a natural stop, cancellation or applicable spending or provider limit. Callers can request a finite step count. The runner has no per-task request count or wall-clock deadline. Tool execution and the independent test grader retain their normal safety deadlines.

OpenCode used its [native adapter](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/provider/provider.ts#L147), the build agent and a clean configuration with a pinned model. Sastakode used its production runTurn and OpenRouter client with the shipped Flint workflow. Its adapter initially favors structured tools over shell. Both received the same issue text, repository and local sandbox permissions for edits and checks. A loopback relay kept the real key outside both sandboxes, enforced identical model and routing policies, and forwarded native streaming payloads and HTTP statuses. The [local probe](transport.json) confirmed state and tool result round trips in both clients. Probe data is excluded from scores.

Both models used 32,000 maximum output tokens per request. A [snapshot manifest](engine.json) and [source delta](scored-engine.patch) record the tested build. During the experiment the working source also dropped its separate 24-tool **single response** parser check, scoped larger outputs to the tested models, aligned Personal Free for Flint and fixed continuation tracking in the cloud code. Those edits stayed out of the frozen trials. No attempt terminated with a tool batch rejection. These scores describe the frozen direct clients. The installed app and live gateway were unchanged.

## Cost, reliability and capacity

OpenRouter billed **$0.14617039** for the study. All 234 Flint and 331 Flash requests have prices. One missing Flash receipt was recovered by generation ID ($0.00043179). Token counts omit that request because the stream ended before usage arrived. Flash Sastakode used 4.62M reported input tokens (4.32M cached) and 93,035 output tokens. OpenCode used 4.21M (3.89M cached) and 80,885 output tokens. Sastakode's observed cost per clean solve was 21% lower despite higher token use. Default OpenRouter routing selected different upstream providers and cache conditions. This result does not demonstrate a lasting token efficiency gain. Median time includes an eight-second failed Sastakode run. Its median among normal Flash exits was 65.4 seconds.

| Model | Sastakode tool errors / calls | OpenCode tool errors / calls |
|---|---:|---:|
| Flint | 8/122 | 3/128 |
| Flash | 18/285 | 3/189 |

Tool errors are client-reported. Sastakode counts nonzero shell exits, including expected failing checks. OpenCode exposes its own tool state. Comparing those counts as equivalent errors would be misleading. [Attempt data](outcomes.csv) includes ordered tool names, flagged failures, coarse event labels, termination cause and first observed write under the production package. File notifications can include temporary writes. Only the final production diff determines scoring.

Peak concurrency was one agent and one upstream request. Peak free traffic was 17 requests per rolling minute. Total recorded admission wait across both free clients was 4 ms. The [OpenRouter quota](https://openrouter.ai/docs/api_reference/limits) reported 310 free requests left at launch. Zero-dollar usage still consumed 117 starts per client. Ten members each reproducing the Sastakode pair in one day would need 1,170 starts against 1,000 available. That is a capacity illustration, not a demand forecast. Django alone used 72 Sastakode starts against 70 protected per member.

**Keep shared enrollment paused pending a hosted run.** Seven Flint responses took longer than the [gateway's 125-second deadline](../../cloud/lib/gateway.js), including six completed tool responses. One completed response used 8,273 output tokens, above the [hosted 8,192 limit](../../cloud/lib/envelope.js). The [function duration](../../cloud/vercel.json) is 240 seconds. Simply lifting a client timeout cannot make a 314-second stream complete through that deployment. A separately authenticated user-owned route can avoid the shared account bottleneck. No hosting, quota, account or distribution changes were deployed.

## Audit and reproduction

The [sampling code](sample.py) continues the existing seeded [SWE-bench full test split](https://huggingface.co/datasets/princeton-nlp/SWE-bench/tree/e48e2bd1e9fecd5bbd641e9414ac59da9f2e69f6) order while excluding earlier study issues and commits. Among 16 candidates, 14 qualified. The first four eligible issues per repository were used for Flash and the first one per repository for Flint. Agent order alternated from a seeded initial choice. No code-generation tuning used scored results.

[All eight bases failed and all eight collected upstream fixes passed](audit-controls.json). Agent edits to tests were excluded. Grading applied a production patch to a fresh base and ran the affected modules with upstream tests. The [independent recount](verification.json) matched all 20 outcomes against the test identities in the reference logs. Manual review found no test tampering or issue-specific grader shortcuts in the submitted production diffs. This is a local focused regression evaluation, not an official full-suite SWE-bench score.

On the original project data, rerun `python3 benchmarks/native/report.py` and `python3 benchmarks/native/verify.py` to regenerate and audit results offline. The local ledger, repository snapshots, environments and hidden tests stay under the ignored .build directory. Recreating the experiment requires the existing Forge and Range data, macOS sandbox-exec, the pinned OpenCode binary, and the scored engine snapshot. Apply scored-engine.patch to a disposable copy of src only and compare it to engine.json. The runner uses a lock, refuses mismatched assignments and skips any job with a recorded start. The live flags --free and --control consume account quota or paid credits.
