# btc-ledger-01-ekisky25

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/blackhome99/btc-ledger-01-ekisky25/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/blackhome99/btc-ledger-01-ekisky25/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

BTC Ledger v1 — "Dip & Rally": a causal trading bot for ETH, SOL and RAY against BTC on 15-minute candles. It buys sharp dips (a -0.8% step bounces +0.9%..+1.8% over the next 4-8 steps) and rides cross-asset surges (two or more assets jumping >+0.7% in one step announces a rally), with a 48-step downtrend block that keeps it in BTC when the market falls. Practice score 1.0638 BTC (final 1.0850, worst drawdown 1.95%, 9 trades), verified with the kit grader. Full evidence and the families that lost are in STRATEGY.md.

## Run it

```sh
node main.ts
```

The bot reads one JSON candle per line on stdin and writes exactly one JSON decision per line on stdout (`{"action":"hold"}`, `{"action":"buy","pct":N}`, `{"action":"sell","pct":N}`). To grade it locally with the kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=f6c1z0pe&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
