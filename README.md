# Sastakode

A macOS coding workspace and a companion CLI. Both use the hosted Sastakode service, so there is no account, key or endpoint to configure beyond an invitation. The [private pilot](PILOT.md) is experimental. Read the [model screening and coding results](benchmarks/free/RESULTS.md) before inviting anyone. Contributors can find direct model access and the local gateway in [dev](dev/README.md).

## Desktop quick start

Open **Sastakode** in Applications. The signed Apple silicon release includes its own Node.js runtime. The agent runs locally and communicates with the interface through a private pipe.

1. **Try offline demo** creates a temporary project and simulates the model. Review the addition fix, choose **Apply once**, then review the test command and choose **Run once**. Expand the command to see three test results. The edit and checks are real.
2. **Activate Sastakode** opens **Settings → Account**. Paste your invitation and save. Choose a default model under **General**. The invitation activates one Mac, and the resulting access token is kept in macOS Keychain. **Sign out** removes it when you save. You need a new invitation to activate again.
3. **Settings → General → Run test** opens a fresh temporary project with a prepared request. Check the model picker and click Send. This uses your allowance. Review each proposed change and command. An ordinary test should only touch `sum.cjs` and run `node test.cjs`.
4. **Open project** selects a trusted folder. Use Plan for inspection or Build with your chosen permissions. A new session is saved and listed after its first message. The Files panel lets you preview a file and attach its path to a prompt. Changes shows visible Git changes across the selected project or approved edits in non-Git folders. The command panel runs individual shell commands you enter directly.

| Action | Shortcut |
| --- | --- |
| Open folder / new session | ⌘O / ⌘N |
| Search session titles or folders | ⌘K |
| Add files | ⌘U |
| Toggle sidebar / commands | ⌘B / Control + backtick |
| Account, permissions and appearance | ⌘, |
| Send / insert line break | Return / Shift + Return |
| Stop active task | Esc |

Sessions, tool results, prior file content for change previews and model context persist locally in `~/Library/Application Support/Sastakode/sessions.sqlite`. File contents may be sensitive. Removing a project removes local chat history and leaves project files alone. Drafts are held in memory during the current launch. Changing models clears model context while keeping the visible transcript. One task runs per project at a time. Sessions can run concurrently across projects.

### Branches and worktrees

The branch button below the prompt lists local and remote branches. Pick one to switch, or type a new name to create it. Uncommitted work comes with you. If a file conflicts, Git switches nothing and the app names the file. The changed files button beside it opens the Changes panel.

Turn on **New worktree** and choose a starting branch to work in a separate copy. Sending the first message creates a `sasta/…` branch in `~/.sastakode/worktrees`. The session stays listed under its project and can run beside other sessions. Uncommitted project files are not copied. Dependencies such as `node_modules` need installing again. Deleting the session keeps the folder and branch. Remove them with `git worktree remove` when finished.

Git hooks do not run during these changes. Projects that define their own Git filters, such as a local Git LFS setup, do not show branch controls.

### Attachments and commands

The **+** menu adds files and folders, up to ten for each message. You can also drop files on the prompt. Text files can be up to 512 KB. Project files stay editable. Items from elsewhere are read only, and hidden files and secrets are excluded. Photos are not supported yet. Stored copies are removed with the session.

Type `/` for `/plan`, `/build`, `/model` and `/clear`.

### Composer controls

- **Model** lists the models your account can use. Arrow keys and Return select a result. A model labeled **Free** uses a shared daily allowance. When it runs out, the run stops until the allowance resets at midnight UTC.
- **Thinking effort** starts on Auto to use the model's default. Choices follow the selected model.
- **Permission mode** is in the **+** menu. It defaults to Ask first for edits and commands. Read only blocks both. Auto edits asks only for commands. Full access requires confirmation in an open session and lets the agent run commands as your Mac user outside the project. Leaving the session revokes further automatic command approvals. Plan always stays read only. The command panel for commands you type yourself works independently.

**Settings → Account** displays account status and optional feedback. Participant sessions do not show cost or token counts. The service enforces limits internally.

## Build and test the desktop app

Use macOS 13.5 or later, Xcode command line tools and Node.js 22.13 or newer at `/opt/homebrew/bin/node` or `/usr/local/bin/node`. Run the commands in this directory.

```sh
npm ci --ignore-scripts
npm test
./build.sh
open .build/Sastakode.app
```

The build uses local ad-hoc signing. It stops if a supplier name or address reaches the app, and `npm test` runs the same check. These GUI tests use an isolated profile, in-memory fake credentials and no paid requests. They start a loopback copy of the gateway with a scripted model and check activation, the normal chat path, streaming, file edits, approvals, command output, usage privacy and diff.

```sh
npm ci --ignore-scripts --prefix cloud
./build.sh --smoke
node native/smoke.mjs
```

## Terminal quick start

With Node.js 22.13 or newer, run `npm ci --ignore-scripts` in this directory. Use `./src/cli.js` directly or link it from a directory on your PATH. The local development installation uses a symlink in `~/.local/bin`.

```sh
sastakode demo
sastakode models
```

The offline demo creates a temporary project, repairs a broken addition function, and runs its test. The decisions are scripted and auto-approved only in the demo. The files remain in the printed temporary directory for inspection.

## Code with a model

Activate the terminal once with its own invitation, then open a trusted project. Try the read-only mode first.

```sh
sastakode login
```

```sh
sastakode --plan "Where are the main entry points? Cite file paths."
```

```sh
sastakode --model qwen4
```

The access token is saved in `~/.sastakode/account.json`, readable only by your user account. `sastakode status` checks the account and `sastakode logout` removes the token from this computer.

The last command starts an interactive session. Ask for a change. Review the unified diff and type `y` to accept it. Every command also needs approval. Without an interactive terminal, real sessions are read-only. Answers go to stdout and activity goes to stderr.

| Command | Effect |
| --- | --- |
| `/plan` or `/build` | Switch between read-only and approval-based editing |
| `/model flash`, `/model qwen4`, `/model qwen38`, `/model inkling`, `/model flint` | Select a model and clear its context |
| `/clear` | Clear conversation history |
| `/quit` | End the session |

DeepSeek V4.1 Flash is the default. Use `SASTAKODE_MODEL` or `--model` for another name from `sastakode models`.

### Safety and limitations

Use a trusted checkout or an isolated development container. The model can read visible project files without confirmation, even in plan mode. Tool results and command output go to the Sastakode service. Common credential filenames, dotfiles, symlinks and generated folders are skipped by file tools. These exclusions do not cover every secret or honor all ignore files. Approved shell commands run as your OS user and can access files outside the project, network services and credentials on disk. Inspect the code a test command will execute.

## Implementation and verification

The CLI uses an original small loop with [eventsource-parser](https://github.com/rexxars/eventsource-parser) for streaming and [jsdiff](https://github.com/kpdecker/jsdiff) for patch previews. Design references include [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), [Codex](https://github.com/openai/codex), [OpenCode](https://github.com/anomalyco/opencode), [Kimi Code](https://github.com/MoonshotAI/kimi-code) and [Claude Code](https://github.com/anthropics/claude-code). No third-party agent source was vendored.

The agent streams text, keeps tool definitions stable during tool rounds, batches up to four adjacent reads, orders edits and commands, and drops complete old turns to bound context. Plan and Build continue until the model finishes, you cancel, or a real session or service limit applies. A single model response can request multiple tools. Embedders can set a positive integer `maxSteps` to reserve the last model call for a text response. Responses are limited to 8,192 output tokens. See the [native comparison](benchmarks/native/RESULTS.md) for performance and pilot limitations. An output-limit failure before visible text or tool execution can use one recovery request within the same limits when usage is known. Permission checks still apply. Failed commands receive recovery guidance. The agent identifies common local tooling from fixed project markers and executable names without running project scripts. History retains at most 12 completed turns and uses a model-specific budget of up to 1,100,000 serialized characters. An unknown model defaults to 360,000 characters. Character counts approximate token usage, so the service may reject a request before this limit. Each model includes tool guidance for its family. Reads default to 100 lines and accept an inclusive end line up to 250 lines per call. Literal search prioritizes implementation folders, accepts a filename suffix and optionally includes up to five adjacent lines per match. Long, recognizable test results are shortened for the model with omission markers. Test guidance is heuristic. Repeated reads run again, and the model gets a short reference if the same result is still in the current context. Shell commands time out after 60 seconds. The desktop app can resume completed turns. Interrupted work is marked for review. Multi-file edits are written individually and automatic rollback is unavailable.

Run `npm test` for the offline suite. It starts temporary loopback servers, exercises streamed tool calls and verifies accounting. Run `node --test test/local.test.js` for the subset that requires no listener. Real model quality, throughput, cache hit rate and billing still require live checks.

## Repository comparison

The [December 15 evaluation](benchmarks/repos/RESULTS.md) compares Sastakode with OpenCode on public JavaScript repositories and includes long conversations, matched repeats, limitations and a subscription simulation. Run `python3 benchmarks/repos/audit.py` for a local check of the exported receipts without API access.

The [OpenCode Bench study](benchmarks/real/RESULTS.md) uses production commits, includes individual patch hashes and three independent executable checks, and supersedes the earlier local task suite for the pilot decision. The search experiment did not qualify for release. The local 0.2.4 build retains 0.2.3 navigation and forwards explicit offline settings to approved shell commands. It allows only `true` or `1` for `CARGO_NET_OFFLINE`, `UV_OFFLINE`, `PIP_NO_INDEX` and `npm_config_offline`, plus `GOPROXY=off`. Package managers interpret those flags independently. The flags do not provide network isolation. Version 0.2.5 keeps those offline settings.

The [fresh issue comparison](benchmarks/issues/RESULTS.md) covers three upstream Python projects with independent test suites and repeat attempts. See the [evaluation protocol](benchmarks/issues/DELIVERY.md) for the eligibility checks, scoring and budget limits.

The [wider-limit comparison](benchmarks/forge/RESULTS.md) covers 64 new held-out issues and includes [Sastakode’s own engineering work](benchmarks/forge/README.md). Version 0.2.7 qualified locally with better repeat completion and lower cost. Its two-patch margin leaves the quality difference uncertain.

The [follow-up](benchmarks/range/RESULTS.md) tested a separate 0.2.8 prototype on 96 more held-out issues. It missed the development threshold and remains uninstalled. Run `python3 benchmarks/wider.py` against the archived 0.2.7 engine for both offline audits and [receipt-based costs](benchmarks/wider.json).
