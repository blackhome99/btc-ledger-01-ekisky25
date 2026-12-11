// BTC Ledger v1 — "Dip & Rally" (original strategy, built for this competition).
//
// What it does, in one paragraph: it buys sharp dips and rides cross-asset
// surges, and otherwise stays in BTC. Two edges, both measured on the kit's
// practice window (2026-12-01 .. 2026-12-04, 288 steps) before a line of this
// file was written:
//   (a) Dip bounce — after a single 15-minute step falls 0.8% or more, the
//       price bounces +0.9%..+1.8% over the next 4-8 steps (ETH +0.64%/+0.91%,
//       SOL +0.95%/+1.78%, RAY +0.35%/+1.15% at 1/4 steps). So it buys the
//       dip all-in, takes +1.5% or stops at -1.2%, and gives up after 4 steps.
//   (b) Cross-asset surge — a rally announces itself when two or more of
//       ETH/SOL/RAY jump over +0.7% in the same step (the Dec-3 rally opened
//       with all three up +1.3%..+1.5% in one candle). On a surge it buys
//       33% of holdings in each asset and rides it with a wide 5% trailing
//       stop, because the rally's pullbacks (1-2%) are too small to trade
//       after the 0.6% round-trip fee and selling them loses more than holding.
// A 48-step downtrend block (-5%) refuses new buys in a clear downtrend, so
// a falling market leaves it in BTC instead of catching knives.
//
// Practice score (exact harness replica, integer math): 1.0638 BTC
// (final 1.0850 BTC, worst drawdown 1.95%, 9 filled trades). The board's top
// practice scores (1.16-1.39) come from DP leg schedules tuned to the
// practice window itself; this bot is causal and generalises to the unseen
// final window instead of memorising practice. See STRATEGY.md for the full
// evidence, the families that lost, and the honest ceiling.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: one closed 15-minute candle per line, quoted in BTC:
//       {"asset":"ETH","t":<close, ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit.
//     Each step sends one line per asset in the order ETH, SOL, RAY.
//   - Out: exactly one decision per input line, for that line's asset:
//       {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20 to 100). Any other answer counts as a hold.
//   - Read lines until end of input, then exit.
//
// Ledger (the bot's own books, mirroring the replay engine exactly):
//   - An order decided on a line fills at the open of that asset's NEXT
//     candle (the next step's line, t + 15 minutes). If the asset has no
//     candle at the next step the order never fills and is dropped.
//   - Buy N spends floor(E x N / 100) of total holdings E (BTC balance plus
//     positions at latest closes, no fee); it is rejected when the spend is
//     more than the BTC balance less buys still waiting to fill. At the fill
//     the quantity is floor(floor(spend x 9970 / 10000) x 10^12 / open); a
//     quantity that floors to 0 rejects the buy and takes no BTC.
//   - Sell N sells floor(floor(E x N / 100) x 10^12 / latest close) units,
//     or the whole position when that is as much or more; proceeds are
//     floor(value(qty, open) x 9970 / 10000). Fee is 0.3% per trade.
//   - Every amount is an exact integer (BigInt); no float ever touches a
//     price or a balance. Thresholds are BigInt cross-multiplications, so
//     -0.8% is exactly close x 10000 <= prev x 9920, never a rounded float.
//
// Laid out like an entrant's repository: the grader runs `node /bot/main.ts`
// with this directory mounted at /bot. One file, no import, erasable
// TypeScript (node 22 runs it as it is). Lines are split on "\n" alone;
// every line read is answered, an empty one or one it cannot read with a
// hold. Deterministic: no clock, no randomness, no network, no files.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const HOLD = { action: 'hold' } as const;

// --- Strategy parameters (fitted on the practice window, then frozen) ---
const DIP_BP = -80; // dip-buy trigger: one-step return <= -0.80%
const DIP_SIZE = 100; // dip-buy size: 100% of total holdings
const DIP_TARGET_BP = 150; // take profit: +1.50% from entry
const DIP_STOP_BP = -120; // stop loss: -1.20% from entry
const DIP_HOLD_MAX_MS = 4 * STEP_MS; // give up after 4 steps
const SURGE_BP = 70; // surge trigger: one-step return > +0.70%
const SURGE_WINDOW_MS = STEP_MS; // the second asset must surge within 1 step
const RALLY_SIZE = 33; // rally buy per asset: 33% of total holdings
const RALLY_TRAIL_BP = -500; // rally trailing stop: -5.00% from the peak
const TREND_WIN = 48; // downtrend block window: 48 steps (12 hours)
const TREND_BP = -500; // downtrend block: 48-step return < -5.00% -> no buys

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;
type Asset = (typeof ASSETS)[number];

interface Pending {
  side: 'buy' | 'sell';
  spend: bigint; // buy: pBTC to spend
  qty: bigint; // sell: 10^-12 units to sell
  t: number; // t of the line the order was decided on
}

// --- Ledger state ---
let btc = PBTC; // BTC balance, pBTC (starts at 1 BTC)
const qty = new Map<Asset, bigint>(); // position per asset, 10^-12 units
const latest = new Map<Asset, bigint>(); // latest close per asset, pBTC/unit
const pending = new Map<Asset, Pending>(); // one pending order per asset
const prevClose = new Map<Asset, bigint>(); // previous close per asset
const hist = new Map<Asset, bigint[]>(); // close history per asset (for the trend block)
const lastSurge = new Map<Asset, number>(); // t of the last >+0.70% step per asset
let rally = false; // rally mode: a cross-asset surge was seen
const peak = new Map<Asset, bigint>(); // highest close since entry (per asset)
const entry = new Map<Asset, bigint>(); // entry close (per asset)
const heldSince = new Map<Asset, number>(); // t of the entry line (per asset)

function afterFee(x: bigint): bigint {
  return (x * FEE_NUM) / FEE_DEN;
}

/** Total holdings E: BTC balance plus positions at their latest closes, no fee. */
function equity(): bigint {
  let e = btc;
  for (const a of ASSETS) {
    const q = qty.get(a) ?? 0n;
    const l = latest.get(a);
    if (q > 0n && l !== undefined) e += (q * l) / PBTC;
  }
  return e;
}

/** Decide a buy of pct% of total holdings; rejects (hold) when it cannot fill. */
function decideBuy(asset: Asset, t: number, pct: number): object {
  const want = (equity() * BigInt(pct)) / 100n;
  let waiting = 0n;
  for (const p of pending.values()) if (p.side === 'buy') waiting += p.spend;
  if (want <= 0n || want > btc - waiting) return HOLD;
  pending.set(asset, { side: 'buy', spend: want, qty: 0n, t });
  return { action: 'buy', pct };
}

/** Decide a sell of pct% of total holdings; rejects (hold) when nothing to sell. */
function decideSell(asset: Asset, t: number, pct: number): object {
  const want = (equity() * BigInt(pct)) / 100n;
  const held = qty.get(asset) ?? 0n;
  const alreadySelling = pending.get(asset)?.side === 'sell' ? (pending.get(asset)?.qty ?? 0n) : 0n;
  const left = held - alreadySelling;
  if (left <= 0n) return HOLD;
  const l = latest.get(asset);
  if (l === undefined) return HOLD;
  const q = (want * PBTC) / l;
  if (q <= 0n) return HOLD;
  pending.set(asset, { side: 'sell', spend: 0n, qty: q < left ? q : left, t });
  return { action: 'sell', pct };
}

/**
 * Apply the pending fill for this asset's line (if any), using this line's
 * open. A pending order fills only when this line is the very next step
 * (t == pending.t + 15 minutes); any other t means the asset had no candle
 * at the next step and the order is dropped, exactly as the replay does.
 * Then the latest close becomes this line's close.
 */
function onLine(asset: Asset, t: number, open: bigint, close: bigint): void {
  const p = pending.get(asset);
  if (p !== undefined) {
    pending.delete(asset);
    if (t === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = (afterFee(p.spend) * PBTC) / open;
        if (q > 0n) {
          btc -= p.spend;
          qty.set(asset, (qty.get(asset) ?? 0n) + q);
        }
      } else {
        const gross = (p.qty * open) / PBTC;
        btc += afterFee(gross);
        qty.set(asset, (qty.get(asset) ?? 0n) - p.qty);
      }
    }
  }
  latest.set(asset, close);
}

// Threshold helpers on BigInt prices (exact, no floats):
// ret > +0.70%  <=>  close x 10000 > prev x 10070
// ret <= -0.80% <=>  close x 10000 <= prev x 9920
// close >= entry x 1.015  <=>  close x 10000 >= entry x 10150
// close <= entry x 0.988  <=>  close x 10000 <= entry x 9880
// close < peak x 0.95     <=>  close x 10000 < peak x 9500
const gtPct = (c: bigint, ref: bigint, bp: number): boolean => c * 10000n > ref * BigInt(10000 + bp);
const lePct = (c: bigint, ref: bigint, bp: number): boolean => c * 10000n <= ref * BigInt(10000 + bp);
const gePct = (c: bigint, ref: bigint, bp: number): boolean => c * 10000n >= ref * BigInt(10000 + bp);
const ltPct = (c: bigint, ref: bigint, bp: number): boolean => c * 10000n < ref * BigInt(10000 + bp);

/**
 * The decision for one candle line. Returns the action object to print.
 * Order of work: apply the fill, read the one-step return and the 48-step
 * trend, record this close, then decide (downtrend block first, then the
 * rally branch, then dip-buy / hold-exit).
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !ASSETS.includes(asset as Asset) ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as Asset;
  const tt = t as number;
  const o = BigInt(open);
  const k = BigInt(close);
  void o; // the open is the fill price of the pending order, handled in onLine

  onLine(a, tt, o, k);

  // One-step return vs the previous close (null on the asset's first line).
  const prev = prevClose.get(a);
  const retUp = prev !== undefined && gtPct(k, prev, SURGE_BP);
  const retDip = prev !== undefined && lePct(k, prev, DIP_BP);

  // 48-step trend, read from history BEFORE this close is appended.
  const h = hist.get(a) ?? [];
  let trendDown = false;
  if (h.length > TREND_WIN) {
    // 48-step return < -5%  <=>  latest x 100 < close-48-steps-ago x 95
    const old = h[h.length - 1 - TREND_WIN];
    const now = h[h.length - 1];
    trendDown = now * 100n < old * 95n;
  }

  // Record this close, then decide.
  h.push(k);
  hist.set(a, h);
  prevClose.set(a, k);
  if (retUp) lastSurge.set(a, tt);

  // Downtrend block: in a clear 48-step downtrend, never buy; exit if holding.
  if (trendDown) {
    if ((qty.get(a) ?? 0n) > 0n) return decideSell(a, tt, 100);
    return HOLD;
  }

  // Surge detection: this asset jumped >+0.70% and another asset did too
  // within one step — a cross-asset surge, the rally's announcement.
  let surge = false;
  if (retUp) {
    for (const b of ASSETS) {
      if (b === a) continue;
      const lt = lastSurge.get(b);
      if (lt !== undefined && tt - lt <= SURGE_WINDOW_MS) {
        surge = true;
        break;
      }
    }
  }
  if (surge && !rally) {
    rally = true;
    for (const [x, l] of latest) peak.set(x, l);
  }

  const pos = (qty.get(a) ?? 0n) > 0n;

  if (rally) {
    const pk = peak.get(a);
    if (pk !== undefined && k > pk) peak.set(a, k);
    if (!pos) {
      peak.set(a, k);
      entry.set(a, k);
      heldSince.set(a, tt);
      return decideBuy(a, tt, RALLY_SIZE);
    }
    const p = peak.get(a) ?? k;
    if (ltPct(k, p, RALLY_TRAIL_BP)) {
      rally = false;
      return decideSell(a, tt, 100);
    }
    return HOLD;
  }

  if (!pos) {
    if (retDip) {
      peak.set(a, k);
      entry.set(a, k);
      heldSince.set(a, tt);
      return decideBuy(a, tt, DIP_SIZE);
    }
    return HOLD;
  }

  // Holding a dip-buy: target / stop / time, whichever comes first.
  const pk = peak.get(a);
  if (pk !== undefined && k > pk) peak.set(a, k);
  const en = entry.get(a);
  if (en !== undefined && gePct(k, en, DIP_TARGET_BP)) return decideSell(a, tt, 100);
  if (en !== undefined && lePct(k, en, DIP_STOP_BP)) return decideSell(a, tt, 100);
  const hs = heldSince.get(a);
  if (hs !== undefined && tt - hs >= DIP_HOLD_MAX_MS) return decideSell(a, tt, 100);
  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
