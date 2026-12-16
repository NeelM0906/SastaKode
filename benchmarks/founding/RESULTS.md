# Private pilot qualification · December 15, 2026

Sastakode 0.3.0 adds pilot access to the 0.2.7 engine. The separate 0.2.8 experiment remains excluded. The wider study still checks its exact original source hashes using the archived engine in ../forge/frozen. Neither the pilot changes nor these checks constitute a fresh comparison with OpenCode.

## What was tested

- Sastakode wrote initial code and tests for accounts, limits, request validation, model metrics, feedback, receipt validation and the desktop pilot client in isolated checkouts. The original output is in patches. Those changes were reviewed and adapted during integration. The production deployment, dashboards, native integration and packaging involved additional engineering.
- 101 desktop and 40 cloud tests passed. Local HTTP fixtures exercised 100 separate users, 100 simultaneous reads, a race with only one affordable request, interrupted streams, recovery, invitation reuse, expiry and revocation. Native WebKit smoke checks passed for settings, tools, permissions, profile isolation, model selection and a loopback provider. A browser test exercised operator login, wave configuration, enrollment, revocation, pause and lock against a local test store.
- The hosted QA deployment used separate private state and a $1.50 maximum. All 100 test seats activated, including one isolated native app profile that displayed usage, submitted feedback and saw four models. Seat 101 was refused. The other 99 completed concurrent authenticated allowance reads with 99 correct distinct IDs, no rejections, in about 1.2 seconds including the final status read. All test seats were revoked, the ledger paused and zero holds remained. These tests did not simulate 100 simultaneous generations, 100 physical Macs or a month of organic traffic.
- A live browser downloaded the private archive using an invitation, verified the parts and matched the full local SHA-256. A fresh extraction passed signature and Gatekeeper checks. The app is signed, notarized and stapled. Only the host Mac was tested. Production publication reverified all 20 parts without starting the real cohort. Anonymous release, usage, chat and operator status calls returned 401. The live landing page, dashboard and scripts matched local files.
- Production was handed off paused, with Vercel available, zero budget, no users, no invites, and the first 10 seats selected. The operator can select 30 or 100. See [operations](../../PILOT.md).

## Failures and costs

| Model API activity | Calls | USD |
| --- | ---: | ---: |
| OpenRouter engineering tasks | 66 | 0.02265928632 |
| Local gateway with OpenRouter and public npm files | 6 | 0.00831560994 |
| Hosted gateway with Vercel project identity | 52 | 0.116204635 |
| Total | 124 | 0.14717953126 |

Each of the four models returned a completed review on both routes. Reviews are suggestions and can contain errors. One claimed the desktop did not persist activeId even though select writes it. Do not treat response completion as correctness.

The first live Flash review left a hold when a compressed storage read returned a weak version tag. The gateway now checks byte identity before using a strong version for conditional updates and writes binary content. The two calls at that point cost $0.000652176 in Vercel project usage. Subtracting the first $0.0002754 receipt yielded $0.000376776 for the second. After the five-minute delay this was manually settled at 377 microdollars. The model breakdown therefore covers 51 calls. The provider total includes all 52. Rounding each reservation settlement up to a microdollar produced $0.116228 in the test ledger.

Qwen3.8 stopped once at a soft $0.08 review budget after 14 calls. An additional run with a $0.20 soft limit finished in four calls. Two public dependency reviews by Flash reached output caps of 2,048 and 8,192 tokens. Both failures are charged here. A smaller public input finished. An optional request to send internal pilot modules to OpenRouter was denied by automatic approval review. The substitute checks used only public package code downloaded directly from unpkg.

Run python3 benchmarks/founding/audit.py for the offline model-cost reconciliation. The project billing snapshot is in gateway-costs.json. The receipts directory contains reduced records without prompts, secrets or member tokens. The earlier conservative commitment was $61.05334048450288, leaving $38.79947998423712 of the original $100 after these tests. That is a testing authorization calculation, separate from provider credit balances, hosting, bandwidth or a participant budget.

Release archive SHA-256 is 25e159b7852c5d4bc81868a1d6af2abf24d3427d17b31571b9e37103c9ca5abc.
