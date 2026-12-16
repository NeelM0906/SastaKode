# Sastakode

A macOS coding workspace, a companion CLI, and an optional local inference gateway. Version 0.3.0 adds a [private pilot](PILOT.md) with a hosted model gateway, invitation access and per-person allowances.

## Desktop quick start

Open **Sastakode** in Applications. The signed Apple silicon release includes its own Node.js runtime. The agent runs locally and communicates with the interface through a private pipe.

1. **Try offline demo** creates a temporary project and simulates the model. Review the addition fix, choose **Apply once**, then review the test command and choose **Run once**. Expand the command to see three test results. The edit and checks are real.
2. **Connect provider** opens Settings. Select Sastakode Pilot and paste your invitation, or enter any combination of OpenRouter, Vercel AI Gateway, DeepSeek API and custom endpoint credentials on one screen. Select a default provider and model, then save. Leave a saved key blank to keep it. The trash button stages removal until you save. Keys are scoped to endpoint URLs in macOS Keychain. The connection indicator shows local configuration. It cannot verify a provider account.
3. **Test model** opens a fresh temporary project with a prepared request. Check the model picker and click Send to use the configured provider. This can incur charges. The model must be able to call tools. Review each proposed change and command. An ordinary test should only touch `sum.cjs` and run `node test.cjs`.
4. **Open project** selects a trusted folder. Use Plan for inspection or Build with your chosen permissions. The Files panel lets you preview a file and attach its path to a prompt. Changes shows visible Git changes across the selected project or approved edits in non-Git folders. The command panel runs individual shell commands you enter directly.

| Action | Shortcut |
| --- | --- |
| Open folder / new session | ⌘O / ⌘N |
| Search session titles or folders | ⌘K |
| Toggle sidebar / commands | ⌘B / Control + backtick |
| Provider, appearance and session limit | ⌘, |
| Send / insert line break | Return / Shift + Return |
| Stop active task | Esc |

Sessions, tool results, prior file content for change previews and model context persist locally in `~/Library/Application Support/Sastakode/sessions.sqlite`. File contents may be sensitive. Removing a project removes local chat history and leaves project files alone. Drafts are held in memory during the current launch. Changing models or endpoints clears model context while keeping the visible transcript. One task runs per project at a time. Sessions can run concurrently across projects.

### Composer controls

- **Model** switches providers and searches by model name or ID. Arrow keys and Return select a result. The four presets appear first on OpenRouter and Vercel. The picker uses a bundled snapshot of public tool-capable models. Run `node scripts/catalog.mjs` before building to refresh it. Account access and availability may vary.
- **Thinking effort** starts on Auto to use the provider default. Choices follow the selected provider and model. Custom endpoints must support the requested `reasoning_effort` value.
- **Permissions** defaults to Ask first for edits and commands. Read only blocks both. Auto edits asks only for commands. Full access requires confirmation in an open session and lets the agent run commands as your Mac user outside the project. Leaving the session revokes further automatic command approvals. Plan always stays read only. The command panel for commands you type yourself works independently.
- **Context** shows the latest reported prompt and reply tokens against the selected model window, including cached tokens once. Click the ring for details and the separate history limit. Missing counts or limits are marked unknown.

The gauge shows provider-reported input, cached input, output and cost. Leave the session limit empty on providers without cost reporting. A nonzero budget stops further requests if a receipt omits cost. A request already in flight may exceed the limit. The optional subscription meter below only applies when routing through that gateway.

## Build and test the desktop app

Use macOS 13.5 or later, Xcode command line tools and Node.js 22.13 or newer at `/opt/homebrew/bin/node` or `/usr/local/bin/node`. Run the commands in this directory.

```sh
npm ci --ignore-scripts
npm test
./build.sh
open .build/Sastakode.app
```

The build uses local ad-hoc signing. These GUI tests use an isolated profile, in-memory fake credentials and no paid requests. The last one starts a loopback provider simulator and checks the normal chat path, streaming, file edits, approvals, command output, dollar accounting and diff.

```sh
./build.sh --smoke
.build/Smoke.app/Contents/MacOS/Sastakode --script native/ui-smoke.js
.build/Smoke.app/Contents/MacOS/Sastakode --script native/bridge-smoke.js
node native/provider-smoke.mjs
```

## Vercel AI Gateway

Choose **Settings → Providers → Vercel AI Gateway**, enter an [AI Gateway key](https://vercel.com/docs/ai-gateway/authentication-and-byok/api-keys), and save. Use **Test model** to prepare a fresh task. Sending it uses the configured account. All four presets are available. The two Qwen presets use the `alibaba/` namespace on Vercel. Search the composer picker for other models or use **Custom model ID** with an exact ID from the [Vercel catalog](https://ai-gateway.vercel.sh/v1/models).

The terminal supports `sastakode --provider vercel models` and `sastakode --provider vercel -m qwen4`. Set `AI_GATEWAY_API_KEY` through your shell’s secret manager. This provider uses [Vercel’s coding agent endpoint](https://vercel.com/docs/ai-gateway/coding-agents) directly. The separate local subscription gateway still uses OpenRouter. If a response lacks cost data, Sastakode flags the call as unpriced and a session budget blocks the next call.

## Terminal quick start

With Node.js 22.13 or newer, run `npm ci --ignore-scripts` in this directory. Use `./src/cli.js` directly or link it from a directory on your PATH. The local development installation uses a symlink in `~/.local/bin`.

```sh
sastakode demo
sastakode models
```

The offline demo creates a temporary project, repairs a broken addition function, and runs its test. The decisions are scripted and auto-approved only in the demo. The files remain in the printed temporary directory for inspection.

## Code with a model

Set `OPENROUTER_API_KEY` in your shell through your normal secret manager. From a trusted project, try the read-only mode first. Requests to a paid model incur charges.

```sh
sastakode --plan --budget 0.25 "Where are the main entry points? Cite file paths."
sastakode --model qwen4 --budget 1
```

The second command starts an interactive session. Ask for a change. Review the unified diff and type `y` to accept it. Every command also needs approval. Without an interactive terminal, real sessions are read-only. Answers go to stdout and activity goes to stderr.

| Command | Effect |
| --- | --- |
| `/plan` or `/build` | Switch between read-only and approval-based editing |
| `/model flash`, `/model qwen4`, `/model qwen38`, `/model inkling` | Select a model and clear its context |
| `/usage` | Show session tokens, cached input and reported provider spend |
| `/clear` | Clear conversation history and retain spend |
| `/quit` | End the session |

DeepSeek Flash 1214 is the default. Use `SASTAKODE_MODEL` or `--model` for another alias or an exact model ID. The CLI speaks streaming Chat Completions with function calls and requests usage in the final stream event. To use a compatible local server, change the example URL and ID to match the server.

```sh
SASTAKODE_BASE_URL=http://127.0.0.1:8080/v1 sastakode --model your-local-model
```

Custom endpoints use `SASTAKODE_API_KEY` and require HTTPS away from loopback. The CLI only uses `OPENROUTER_API_KEY` at the default OpenRouter endpoint. The budget is a session stop checked between requests. An individual request can overshoot. With a budget set, missing cost data prevents further calls.

## Optional gateway

Run on loopback for local development. In a server terminal with `OPENROUTER_API_KEY` set, issue a test account with a $5 monthly provider spend limit. Store the returned key securely. The database retains only its digest.

```sh
sastakode gateway issue 5
sastakode gateway serve
```

In a separate terminal, set `SASTAKODE_API_KEY` to the issued key, then run the following.

```sh
export SASTAKODE_BASE_URL=http://127.0.0.1:7341/v1
sastakode --plan "Summarize the project structure"
```

Bearer-authenticated routes are `GET /v1/models`, `GET /v1/usage` and `POST /v1/chat/completions`. Other clients can use this subset of Chat Completions with streaming or JSON. The gateway limits the model list and sorts upstream providers by price. It does not guarantee any particular supplier, latency or discount. The direct CLI bypasses gateway accounting.

### What gets metered

The local SQLite ledger uses UTC calendar months, one in-flight call per key, and two independent limits. The first tracks provider-reported cost before funding fees. The second tracks reference value separately for each model. The example rates below are USD per million tokens and are fixed for this experiment. They can drift from market prices.

| Alias | Monthly reference cap | Input | Cached input | Output |
| --- | ---: | ---: | ---: | ---: |
| [flash](https://api-docs.deepseek.com/quick_start/pricing/) | $60 | 0.15 | 0.003 | 0.60 |
| [qwen38](https://openrouter.ai/qwen/qwen3.8-27b) | $30 | 0.425 | 0.085 | 2.55 |
| [qwen4](https://docs.qwencloud.com/models/qwen4-35b-a3b) | $20 | 0.06 | 0.003 | 0.36 |
| [inkling](https://thinkingmachines.ai/tinker/pricing/) | $10 | 0.15 | 0.015 | 0.50 |

Reference rates use the December 15, 2026 comparison, including DeepSeek off-peak and Alibaba Cloud International via OpenRouter for Qwen3.8. The ledger rounds charges up to a microdollar per request. The provider limit may stop access well before $120 of reference value. Neither limit reserves the maximum cost of an upcoming generation. Configure a hard spend limit with the upstream provider before using paid inference.

The gateway stores counts, costs, timestamps, model aliases and generation IDs in `~/.sastakode/usage.sqlite` by default. Set `SASTAKODE_HOME` to choose another data directory. The CLI keeps its conversation in memory.

- Inspect an account with `sastakode gateway usage ACCOUNT_ID`. Revoke access with `sastakode gateway revoke ACCOUNT_ID`.
- A missing receipt or uncertain interruption leaves a pending call and blocks that key. Stop the gateway, verify the upstream charge and token counts, then use `sastakode gateway reconcile CALL_ID USD INPUT CACHED OUTPUT`. Input includes the cached portion. Restart the gateway after reconciling.

### Safety and limitations

Use a trusted checkout or an isolated development container. The model can read visible project files without confirmation, even in plan mode. Tool results and command output go to the chosen provider. Common credential filenames, dotfiles, symlinks and generated folders are skipped by file tools. These exclusions do not cover every secret or honor all ignore files. Approved shell commands run as your OS user and can access files outside the project, network services and credentials on disk. Inspect the code a test command will execute.

The gateway is a local prototype. Public deployment needs tenant isolation, hard reservations, provider agreements and retention review, rate and abuse controls, billing, monitoring and recovery. There is no checkout, hosted subscription, Anthropic Messages API or Responses API. No data here establishes a profitable $10 plan.

## Implementation and verification

The CLI uses an original small loop with [eventsource-parser](https://github.com/rexxars/eventsource-parser) for streaming and [jsdiff](https://github.com/kpdecker/jsdiff) for patch previews. Design references include [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), [Codex](https://github.com/openai/codex), [OpenCode](https://github.com/anomalyco/opencode), [Kimi Code](https://github.com/MoonshotAI/kimi-code) and [Claude Code](https://github.com/anthropics/claude-code). No third-party agent source was vendored.

The agent streams text, keeps tool definitions stable during tool rounds, batches up to four adjacent reads, orders edits and commands, and drops complete old turns to bound context. Plan and Build start with up to 23 tool rounds and a final handoff. In Build, a new successful save or a distinct approved command with successful nonempty output in rounds 20–23 can extend this once to 39 tool rounds plus a handoff. An output-limit failure before visible text or tool execution can use one recovery request within the same limits when usage is known. The budget and permission checks still apply. Failed commands receive recovery guidance. The agent identifies common local tooling from fixed project markers and executable names without running project scripts. History retains at most 12 completed turns and uses a model-specific budget of up to 1,100,000 serialized characters. An unknown model defaults to 360,000 characters. Character counts approximate token usage, so the provider may reject a request before this limit. The four presets include tool guidance for the model family. Reads default to 100 lines and accept an inclusive end line up to 250 lines per call. Literal search prioritizes implementation folders, accepts a filename suffix and optionally includes up to five adjacent lines per match. Long, recognizable test results are shortened for the model with omission markers. Test guidance is heuristic. Repeated reads run again, and the model gets a short reference if the same result is still in the current context. Shell commands time out after 60 seconds. The desktop app can resume completed turns. Interrupted work is marked for review. Multi-file edits are written individually and automatic rollback is unavailable.

Run `npm test` for the offline suite. It starts temporary loopback servers for a simulated provider, exercises streamed tool calls and verifies accounting. Run `node --test test/local.test.js` for the subset that requires no listener. Real provider quality, throughput, cache hit rate and billing still require live checks.

## Repository comparison

The [December 15 evaluation](benchmarks/repos/RESULTS.md) compares Sastakode with OpenCode on public JavaScript repositories and includes long conversations, matched repeats, limitations and a subscription simulation. Run `python3 benchmarks/repos/audit.py` for a local check of the exported receipts without API access.

The [OpenCode Bench study](benchmarks/real/RESULTS.md) uses production commits, includes individual patch hashes and three independent executable checks, and supersedes the earlier local task suite for the pilot decision. The search experiment did not qualify for release. The local 0.2.4 build retains 0.2.3 navigation and forwards explicit offline settings to approved shell commands. It allows only `true` or `1` for `CARGO_NET_OFFLINE`, `UV_OFFLINE`, `PIP_NO_INDEX` and `npm_config_offline`, plus `GOPROXY=off`. Package managers interpret those flags independently. The flags do not provide network isolation. Version 0.2.5 keeps those offline settings.

The [fresh issue comparison](benchmarks/issues/RESULTS.md) covers three upstream Python projects with independent test suites and repeat attempts. See the [evaluation protocol](benchmarks/issues/DELIVERY.md) for the eligibility checks, scoring and budget limits.

The [wider-limit comparison](benchmarks/forge/RESULTS.md) covers 64 new held-out issues and includes [Sastakode’s own engineering work](benchmarks/forge/README.md). Version 0.2.7 qualified locally with better repeat completion and lower cost. Its two-patch margin leaves the quality difference uncertain.

The [follow-up](benchmarks/range/RESULTS.md) tested a separate 0.2.8 prototype on 96 more held-out issues. It missed the development threshold and remains uninstalled. Run `python3 benchmarks/wider.py` against the archived 0.2.7 engine for both offline audits and [receipt-based costs](benchmarks/wider.json).
