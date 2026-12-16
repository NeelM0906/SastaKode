# Sastakode paired coding pilot

This pilot compares two noninteractive agents using the same model and gateway. It does not access either competitor's subscription. Treat the six problems as diagnostic tests. Solving the same problem repeatedly on multiple routes does not create independent problems.

## Design

Each attempt starts with an empty history and a fresh copy of a synthetic JavaScript project. The participants are Sastakode 0.2.2's runTurn engine and OpenCode 1.19.6 in pure CLI mode with its OpenAI-compatible adapter. The executable is installed only in the ignored local build folder. Neither agent gets the paid keys. Each receives a different temporary token for a loopback proxy. Network access from the sandbox is restricted to that proxy and a single attempt is restricted to one model.

The assignments cross two gateways, two agents, six tasks and five models. Agent order alternates within a pair. At most five pairs can run concurrently per gateway in the corrected batch. This is a wall-clock throughput and task-latency check under modest concurrency. It includes client startup and API time but excludes the external grader. The proxy reads upstream events to completion before forwarding a response and records first upstream content, tool or reasoning delta separately. Providers may choose different backends and caches. No supplier was pinned. Repeated prefixes may benefit from previous requests. Cold and warm traffic are mixed.

The common request settings are low reasoning effort, 4,096 maximum output tokens per call, up to 12 calls, an 85,000 byte inbound request limit and a 160-second process timeout. The OpenRouter maximum price filters are $0.60/M input and $3/M output, with no per-request charge. Both agents have file tools and permission to run only the public test command. They retain their own prompts, schemas, tool choices and recovery strategies. These restrictions can disadvantage agents that normally use arbitrary shell commands.

## Checks

| Task | Expected behavior |
| --- | --- |
| money | Exact decimal handling and validation |
| paging | Cursor traversal, termination, cycle detection and upstream failures |
| migration | Coordinated reader and writer changes with backwards compatibility |
| coalesce | Promise sharing, independent keys and recovery after failed loads |
| csv | Delimiters, quoting, escaped content and rejection of invalid input |
| windows | Correct time boundaries and acceptable runtime on 100,000 events |

The public test is deliberately small. The independent grader copies only eligible files to a new sandbox, checks that the original public test is intact and runs both it and the held-out test without network access. The grader rejects extra files outside the permitted module format. The test-only score counts projects that pass both tests. Strict solves also require an uninterrupted agent exit with a final stop response. Use both scores to distinguish correct code from a clean finish. Errors reported by agents can include intended test failures, denied commands and failed edits, and their reporting conventions differ.

Cost per strict solve includes the price of failed attempts. Only completed matched pairs contribute to comparisons. Total spend includes setup, excluded runs and unmatched attempts. All provider costs are generation receipts before any credit purchase fees, overhead or taxes. The reference column replays the prototype's per-request accounting in USD. Flash 1017 has no prototype allowance and is excluded from that calculation. The prototype checks its provider limit between calls. These tests call the gateways through the pilot proxy and simulate that ledger separately.

## Reproducibility

Working directory is the Sastakode project root. Node.js 26.13.1, macOS arm64, ripgrep and the existing app dependencies were used. Running `node benchmarks/pilot/prepare.mjs` validates the broken and reference versions and generates the task tree and schedule under a fresh temporary directory without accessing any keys. The agent gets only its starter folder. The answer, private checks and task schedule must stay outside its workspace.

The local runtime folder is `.build/pilot`. It holds a copy of the generated starters, private checks and schedule, plus the raw append-only spend journal. The OpenCode executable lives at `.build/baseline/node_modules/opencode-darwin-arm64/bin/opencode`. The local proxy reads the saved keys through macOS Keychain on demand. Paid runs require an explicit stage and paid flag. The journal enforces cumulative separate budgets in this workspace, reserves $0.15 per active generation and stops the affected route if a price cannot be confirmed. This reserve is a conservative guard for the small bounded inputs, not a provider-side spending cap. Keep the journal intact. Use `node benchmarks/pilot/score.mjs` to inspect the local journal without generating traffic.

The initial four setup attempts and first batch were excluded. A mocked tool test showed OpenCode could not run ripgrep in the first sandbox. The corrected profile provides a local ripgrep executable and allows both clients to start Node. The corrected batch uses the same conditions for both tools and fresh project copies. The excluded charges remain in total spend.

## Decision criteria

Before promising a larger allowance, test unseen, multi-turn changes in realistic repositories. Include long investigations, returning to a task after a failure, a refactor spanning files and cancellation. Record user corrections, visible time to first useful action, command counts, cache misses, provider failures and ledger receipts. Use multiple independent tasks per category and group uncertainty by task. Compare actual plans separately with their own authorized accounts, recording the remaining allowance before and after each task. Simulate billing windows and automatically stop before any pay-as-you-go fallback.

The proposed hurdle for shipping a default is at least 20% lower cost per verified fix with comparable correctness and no deterioration in p90 completion time on new tasks. For a $10 subscription, $5 average inference spend is a proposed internal target. Its feasibility depends on real subscriber activity and route mix. Neither benchmark credits nor competitor list-price allowances measure a subscriber's willingness to pay or our paid cost.

## Secondary check and artifacts

After seeing four length-limited Qwen3.8 failures for Sastakode, we repeated all 12 Qwen3.8 pairs at the application's 8,192-token output limit with both agents. This is a post-hoc sensitivity check, recorded separately as `qwen8k`. It is included only in total spending and the secondary comparison. The primary data use `pilot`, `anchor` and `expansion`. The rows labeled `setup` and `excluded` are retained for cost reconciliation only.

With the private local journal present, `node benchmarks/pilot/score.mjs --write` regenerates the aggregate JSON and credential-free CSV. The CSV contains one row per attempt. Its final stop reason is the final upstream generation's finish reason. The reference column follows the local ledger's rounding. `node benchmarks/pilot/report.mjs` recreates the report from the JSON alone.

The common-model anchor was selected from [OpenCode Go](https://opencode.ai/console/go) and [OpenKodo Go](https://openkodo.ai/pricing). The [OpenCode limits](https://opencode.ai/docs/console/go/) and OpenKodo pricing page describe shared allowance mechanics. A plan replay would require each service's prices, cache billing, and window rules. The API routing and prices in this pilot are specific to the two BYOK gateways.
