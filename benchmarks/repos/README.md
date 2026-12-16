# Replication notes

Use the Sastakode project root. All projects are temporary checkouts of tagged GitHub archives. The feature requests and seeded regressions were written for this study, and are not upstream bug claims. The results do not measure all tasks in the upstream test suites. The repository snapshots have no Git history. Symlinks are omitted equally. Dependency installers do not run inside the projects.

## Data

| Role | Upstream | Cases |
| --- | --- | --- |
| Development | [vercel/ms 2.1.3](https://github.com/vercel/ms/tree/2.1.3) | Support another unit and repair rounding |
| Scored | [npm/node-semver v7.7.2](https://github.com/npm/node-semver/tree/v7.7.2) | Build ordering, right-to-left coercion, range filtering |
| Scored | [tj/commander.js v12.1.0](https://github.com/tj/commander.js/tree/v12.1.0) | Option and value-source inheritance, fluent option key with TypeScript declaration |
| Scored | [jashkenas/underscore 1.13.7](https://github.com/jashkenas/underscore/tree/1.13.7) | Boundary regression, two new collection functions and exports |
| Long conversations | [lodash/lodash 4.17.21](https://github.com/lodash/lodash/tree/4.17.21) | Ten successive turns of code review and integration work with a late requirement change |

The [protocol](DESIGN.md) fixes the targets, [archive checksums](archives.sha256) identify the upstream data, and [hashes](frozen.sha256) cover the engine and scoring inputs. [Long-track inputs](context.sha256) were frozen separately. The test author knew the task specifications. During development only ms was used for feedback. The resulting test is a fixed, author-designed suite, not an independent third-party audit.

All agents receive identical prompts per pair. The old engine is run once on each assignment, the candidate and OpenCode twice in alternating order. The provider is balanced across tasks and models, with the same provider on both repeats. Different suppliers may serve successive requests, particularly on OpenRouter. Cache state is uncontrolled, and the first attempt for one model can warm the following agent. Cache fractions include reads within a single attempt. Repeat comparisons are descriptive, not causal estimates of cross-session cache reuse.

The sandbox runs on macOS arm64, Node.js 26.13.1, OpenCode 1.19.6 in pure CLI mode with a custom OpenAI-compatible route. It allows built-in inspection, scoped editing and the exact public check command. No unrestricted shell access. This excludes typical interactive workflows and may affect the harnesses differently. The proxy uses low reasoning effort and OpenRouter maximum prices of $0.60/M input and $3/M output, no per-request fee. The engine and CLI keep their own prompts and tools. The proxy buffers each reply through the last upstream event before relaying it. Task times include client startup and exclude independent grading. First delta is measured upstream and may be reasoning or tool arguments. Cold servers, local load and simultaneous inference can move latency substantially. The proxy routes no original user files or saved credentials into either workspace.

The grader copies the candidate's permitted source changes into a new network-disabled sandbox using a fresh source snapshot. The agent cannot see the held-out grader during inference. The change must pass the hidden test to completion and the public test. No model votes or scores for plausible explanations. A public check intentionally tests only part of the required contract. The check on the TypeScript declaration is textual, not a full typecheck. A pass does not guarantee production readiness. The graders are written for ordinary software changes and are not formal proofs against malicious patches.

## Outputs and replay

Raw journal and workspaces live under the ignored .build/repos directory. Candidate workspaces are deleted after grading. The reduced CSVs omit provider generation IDs and credentials. The analysis requires no paid requests. With the local journal intact, run the following.

```sh
node benchmarks/repos/analyse.mjs --write
node benchmarks/repos/confidence.mjs
node benchmarks/repos/months.mjs
node benchmarks/repos/verify-adapters.mjs
```

The score is pooled across all matched attempts, including the full spend on failures. Reliability counts exact task-model assignments completed both times. The descriptive 95% intervals resample eight task clusters with replacement 10,000 times, keeping every model and repeat within each task together. They do not account for task selection, correlations among tasks from one project or future price changes.

Subscriber projections simulate 5,000 months per profile with a fixed seed. Each active day draws observed short repository attempts with replacement, using the same draws for both agents. Longer conversations are evenly spaced through the month. Model and gateway mix is determined by the balanced test design, not actual customers. Cash demand uses recorded prices rounded up to microdollars per generation. The conditional $5 plan simulation applies the prototype reference caps per model and cash ceiling between calls, including partial work and the last generation that can cross the cap. A projected month does not include payments, funding fees, hosting, support or taxes. OpenCode figures here describe equivalent self-funded API traffic, not subscription balances.

## Adapters

[Hugging Face's harness-adapter research](https://huggingface.co/blog/harness-adapters-at-scale) concerns learned weight deltas. The three [pinned candidates](adapter-lock.json) are local safetensors files under .build/repos/adapters, with checked config, base ID, rank and SHA-256. None were trained on Sastakode. The Qwen3.8 super-adapter combines other harnesses, the Inkling weights target OpenCode, and the Qwen4 adapter targets Pi. No matching DeepSeek Flash 1214 adapter was verified. The hosted calls used standard public model IDs. Testing these weights requires a compatible endpoint serving the correct base checkpoint, tokenizer and adapter, and a separate base-versus-adapter trial. No GPU job was purchased. The shipped model guidance is ordinary runtime code, not trained weights.

## Audit trail

The [results](RESULTS.md) distinguish the prespecified short and long comparisons from the four supplemental 0.2.2 long conversations added after the main test. The supplemental script used the same long runner, replacing only the cohort label and schedule with control rows. The earlier engine source in .build/repos/control matches the retained 0.2.2 app. The old and new binaries use the same local Node runtime. The CLI harness comparison excludes desktop rendering time.

After scoring, a fallback bug for model names outside the tested set was fixed in src/profiles.js. The original [scored file](scored-profiles.js.txt) is preserved. The following offline commands verify the exported summaries and, with this Mac's local staging data present, verify both frozen manifests without overwriting the released source.

```sh
python3 benchmarks/repos/audit.py
sed 's|  src/profiles.js$|  benchmarks/repos/scored-profiles.js.txt|' benchmarks/repos/frozen.sha256 | shasum -a 256 -c -
shasum -a 256 -c benchmarks/repos/context.sha256
```

The redacted audit checks pair completeness, receipt totals, token counts, per-solve costs and timings. It cannot regrade deleted patches. The protected journal retains generation IDs. The scripts for a fresh paid study assume the specific macOS sandbox, local OpenCode installation, pinned repository extractions, control source, Keychain and staging paths. The paid runners use a shared ledger and lock. Keep the original journal intact. Raw copies of prompts, upstream code, model weights and API authentication material are excluded from the exported data.
