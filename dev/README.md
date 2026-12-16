# Developer tools

Nothing in this folder ships. The app and the `sastakode` command use the hosted service only, and `build.sh` rejects a release that contains a supplier name or address. Use these tools for benchmarks and local development with an account you pay for.

| File | Purpose |
| --- | --- |
| `direct.js` | Supplier connections for benchmarks and the developer CLI |
| `cli.js` | The terminal agent against a supplier account |
| `gateway.js` | Local metered gateway |
| `desktop.js` | Desktop engine for the `--smoke` build. It can point at a loopback server |
| `bench.mjs` | Loader that lets recorded benchmark scripts run unmodified |
| `leaks.mjs` | The check that keeps supplier details out of the app |

The supplier list itself lives in [cloud/lib/provider.js](../cloud/lib/provider.js).

## Direct access

Set `OPENROUTER_API_KEY`, or `AI_GATEWAY_API_KEY` for Vercel, through your shell's secret manager. Paid models incur charges. `--budget` stops a session between requests once the limit is reached or a receipt is missing.

```sh
node dev/cli.js --provider openrouter --model flash --budget 1
```

Use a compatible local server with its own model ID. Other custom endpoints use `SASTAKODE_API_KEY` and require HTTPS away from loopback.

```sh
SASTAKODE_BASE_URL=http://127.0.0.1:8080/v1 node dev/cli.js --model your-local-model
```

## Benchmarks

The scripts in `benchmarks/` are recorded evidence with checksums, so they keep their original imports. Run them through the loader.

```sh
node --import ./dev/bench.mjs benchmarks/native/run.mjs --free
```

Some of them read a supplier key from the Keychain entry that app versions up to 0.4.1 created. The current app deletes that entry at first launch. Keep a copy of the key elsewhere before updating.

## Local gateway

Run on loopback for local development. In a server terminal with `OPENROUTER_API_KEY` set, issue a test account with a $5 monthly provider spend limit. Store the returned key securely. The database retains only its digest.

```sh
node dev/cli.js gateway issue 5
node dev/cli.js gateway serve
```

In a separate terminal, set `SASTAKODE_API_KEY` to the issued key, then run the following.

```sh
export SASTAKODE_BASE_URL=http://127.0.0.1:7341/v1
node dev/cli.js --plan "Summarize the project structure"
```

Bearer-authenticated routes are `GET /v1/models` and `POST /v1/chat/completions`. Only operators can inspect the ledger. Other clients can use this subset of Chat Completions with streaming or JSON. The gateway limits the model list and sorts upstream providers by price. It does not guarantee any particular supplier, latency or discount. The direct CLI bypasses gateway accounting.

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

- Inspect an account with `node dev/cli.js gateway usage ACCOUNT_ID`. Revoke access with `node dev/cli.js gateway revoke ACCOUNT_ID`.
- A missing receipt or uncertain interruption leaves a pending call and blocks that key. Stop the gateway, verify the upstream charge and token counts, then use `node dev/cli.js gateway reconcile CALL_ID USD INPUT CACHED OUTPUT`. Input includes the cached portion. Restart the gateway after reconciling.

The gateway is a local prototype. Public deployment needs tenant isolation, hard reservations, provider agreements and retention review, rate and abuse controls, billing, monitoring and recovery. There is no checkout, hosted subscription, Anthropic Messages API or Responses API. No data here establishes a profitable $10 plan.
