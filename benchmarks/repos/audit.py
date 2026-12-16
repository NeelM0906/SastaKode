"""Check the redacted public artifacts offline, with Python 3.10+."""
import csv
import json
import statistics
from collections import defaultdict
from decimal import Decimal as D
from pathlib import Path

here = Path(__file__).parent


def rows(name):
    with (here / name).open(newline="", encoding="utf8") as f:
        return list(csv.DictReader(f))


attempts = rows("attempts.csv")
receipts = rows("calls.csv")
summary = json.loads((here / "summary.json").read_text(), parse_float=D)
events = defaultdict(list)
for c in receipts:
    assert c["status"] == "200" and D(c["cost"]) >= 0
    events[c["phase"], c["pair"], c["agent"]].append(c)

assert len(attempts) == len(events) == 196
assert len(receipts) == summary["requests"]
money = defaultdict(lambda: D(0))
pairs = defaultdict(dict)
for x in attempts:
    long = x["phase"] in ("long", "control-long")
    task = "long" if long else x["task"] + "-" + x["model"]
    pair = "-".join([task, x["provider"], x["repeat"]])
    calls = events.pop((x["phase"], pair, x["agent"]))
    assert [int(c["seq"]) for c in calls] == list(range(1, int(x["calls"]) + 1))
    for k in ("input", "cached", "output"):
        assert sum(int(c[k]) for c in calls) == int(x[k])
    cost = sum(D(c["cost"]) for c in calls)
    assert abs(cost - D(x["usd"])) <= D("0.000000000001")
    money[x["provider"]] += cost
    assert max(int(c["input"]) for c in calls) == int(x["peak"])
    if x["solved"] == "1":
        assert x["tests"] == "1" and x["status"] == "ok" and calls[-1]["finish"] == "stop"
    if x["phase"] == "test":
        pairs[pair][x["agent"]] = x

assert not events and len(pairs) == 64
for group in pairs.values():
    expected = {"sastakode", "opencode"}
    if group["sastakode"]["repeat"] == "1":
        expected.add("control")
    assert set(group) == expected
for agent, target in summary["primary"].items():
    records = [p[agent] for p in pairs.values()]
    solved = sum(int(x["solved"]) for x in records)
    cost = sum(D(x["usd"]) for x in records)
    times = [int(x["wall"]) for x in records]
    assert solved == target["solved"] and len(times) == target["n"]
    assert abs(cost / solved - target["perSolve"]) <= D("0.000000005")
    assert statistics.median(times) == target["medianMs"]
    assert statistics.quantiles(times, n=10, method="inclusive")[-1] == float(target["p90Ms"])
    print(agent, solved, "solved from", len(records), "attempts, USD per solve", round(cost / solved, 8))
for provider in money:
    assert abs(money[provider] - summary["spent"][provider]) < D("0.000000001")
    money[provider] += summary["prior"][provider]
    print(provider, "including earlier pilot", money[provider])
assert sum(money.values()) <= 100 and summary["open"] == 0
print("All calls matched. Total USD", sum(money.values()))
