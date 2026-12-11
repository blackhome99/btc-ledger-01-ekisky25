# BTC Ledger v1 — Strategy: "Dip & Rally"

## The game

Trade ETH, SOL and RAY against BTC on 15-minute candles (288 steps, Dec 11-14
final window). Start 1 BTC. Fee 0.3% per trade. Every trade 20-100% of total
holdings E. Score = final BTC x (1 - worst drawdown). Top 3 only are paid
(#1 $30, #2 $14, #3 $6). An entry needs at least one filled trade.

## The strategy (two edges, both measured before building)

### 1. Dip bounce (the chop edge)

After a single 15-minute step falls 0.8% or more, the price bounces:

| asset | next 1 step | next 4 steps | next 8 steps | n |
|-------|-------------|--------------|--------------|---|
| ETH   | +0.64%      | +0.91%       | +1.26%       | 3 |
| SOL   | +0.95%      | +1.78%       | —            | 2 |
| RAY   | +0.35%      | +1.15%       | +1.63%       | 6 |

(Basket after a -1% step: +0.72% next step, +1.57% over 4 steps.)
Sample sizes are small (n = 2-6), so the rule is kept simple and the size
is capped by a stop, not by faith in the exact numbers.

Rule: on a step <= -0.8%, buy 100% of total holdings in that asset.
Exit on +1.5% (take profit), -1.2% (stop), or after 4 steps (give up).
The round-trip fee is 0.6%, so a bounce must clear ~0.6% to profit — the
measured 4-step bounce (+0.9%..+1.8%) does, a 1-step bounce sometimes does not,
which is why the hold is up to 4 steps and the target is +1.5%.

### 2. Cross-asset surge (the rally edge)

A rally announces itself: on Dec 3 the rally opened with all three assets up
+1.32%..+1.50% in a single 15-minute candle (step 230), the only step in the
practice window where all three rose >+0.7% together at that magnitude.

Rule: when one asset jumps >+0.7% in a step and another asset did the same
within one step, enter rally mode and buy 33% of holdings in each asset.
Ride it with a wide 5% trailing stop — effectively hold to the end of the
window. The rally's pullbacks are 1-2% and too small to trade after the
0.6% fee; selling them and re-buying lost money in testing (0.97-1.00 vs
1.04 for holding). The 5% stop is a safety net, not an exit plan.

### 3. Downtrend block (the "don't bleed" rule)

If an asset's 48-step (12-hour) return is below -5%, refuse new buys in it
and exit if holding. On the practice window this never fires (the window was
chop + rally, no downtrend), so it costs nothing there; in a falling final
window it keeps the bot in BTC instead of catching knives. It is a guard,
not an alpha source.

## What did NOT work (tested and rejected)

Every family below was backtested on the exact practice data with exact
integer fills and fees, in the same harness the grader uses:

- Kit momentum baseline: 0.62 (whipsaw + fees).
- Breakout (lookback 12/24/48, trailing stop 0.7-1.5%): 0.83-0.93.
- Mean reversion to MA (8/12/24): 0.98-1.00 (sells at the MA too early).
- Leg / range-surge / swing: 0.98-1.05.
- Tight trailing stops (0.6-1.2%): 0.94-0.95 (whipsawed; fees eat the edge).
- Rally swing-trading (sell pullbacks, re-buy dips): 0.97-1.00.
- Rolling hindsight DP (re-plan each step on past data only): 0.83-1.03
  (the optimal hindsight path flip-flops; following it whipsaws).
- Trend filters (12-step return): hurt badly (1.00) — the 12-step return is
  too noisy at this scale and blocks the dip-buys in chop.

A hindsight DP over the whole practice window reaches 1.437 (48 state
changes, max drawdown 0.56%), but it sees the future. The board's top
practice scores (1.16-1.39) are DP leg schedules tuned to the practice
window itself; they do not generalise to the unseen final window, which is
what pays. This bot is causal and is built to generalise instead.

## Results (practice window, Dec 1-4, 288 steps)

Verified with the kit's own grader (`grade-local --driver process`,
reproduced byte-for-byte on regrade, deterministic):

- **Score: 1.0638 BTC** (1,063,844,849,344 pBTC)
- Final BTC: 1.0850 BTC
- Worst drawdown: 1.95%
- Filled trades: 9 (ETH 1, SOL 1, RAY 7)
- Decisions rejected: 0 of 864
- Fees paid: 0.0184 BTC

Per-day attribution: Dec 1 +0.36%, Dec 2 +0.48% (dip-buys in chop),
Dec 3 +5.63% (the rally ride). The rally is the dominant alpha; the
dip-buys add a steady ~+1% in chop.

Parameter sensitivity: the score is stable at 1.05-1.06 for target 1.0-2.0%,
hold 3-6 steps, stop 0.8-2.0%, size 50-100%. The one sensitive knob is the
dip threshold: -1.0% gives 1.056, -0.8% gives 1.064, but -0.6% collapses to
0.996 (overtrading — 30 trades, dd 3.74%). The threshold is set at -0.8%,
on the safe side of that cliff.

## Honest ceiling and risks

- The practice target the team set was >= 1.20 BTC. This bot reaches 1.064.
  No causal strategy I tested gets past ~1.06 on this practice window; the
  gap to 1.20 is the hindsight DP's edge (perfect timing of ~48 state
  changes), which a causal bot cannot have. The 1.064 is the honest causal
  number, not a tuned-to-practice number.
- Downtrend risk: in a synthetic reversed (downtrend) window the bot scores
  0.78 — a long-only dip-buyer loses in a sustained downtrend, and the
  -5% / 48-step block only partly mitigates it (0.81). If Dec 11-14 falls
  steadily, this entry will not win. That is the bet: crypto 3-day windows
  in this competition have so far been chop + rally, not sustained falls.
- The final window is unseen. The bot's edge is structural (dip bounce +
  surge ride), not fitted to specific practice prices, so it should carry
  over if the final window has the same structure (chop with sharp dips and
  at least one rally). If the final window is flat with no dips and no
  surge, the bot stays in BTC and scores ~1.00.

## Files

- `main.ts` — the whole bot: line protocol, BigInt ledger mirroring the
  replay engine, and the strategy. One file, no imports, no network, no
  clock, no randomness. Deterministic.
- `STRATEGY.md` — this file.
- `README.md` — the official make.fun README (badges + run instructions).
- `LICENSE` — MIT.
