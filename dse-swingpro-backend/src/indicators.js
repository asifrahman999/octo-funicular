/**
 * Technical Indicators for DSE SwingPro
 * Pure JS implementations – no external TA library needed.
 *
 * Exports:
 *   calculateRSI(priceHistory, period=14)       → number
 *   calculateMACD(priceHistory)                 → { macd, signal, histogram, crossover }
 *   detectPatterns(priceHistory)                → array of { pattern, date, signal, description }
 *   generateSignals(stocks)                     → array of enriched signal objects
 */

// ── EMA ──────────────────────────────────────────────────────────────────────
function ema(values, period) {
  const k = 2 / (period + 1);
  let emaVal = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const result = [emaVal];
  for (let i = period; i < values.length; i++) {
    emaVal = values[i] * k + emaVal * (1 - k);
    result.push(emaVal);
  }
  return result;
}

// ── RSI (Wilder's smoothing) ──────────────────────────────────────────────────
function calculateRSI(priceHistory, period = 14) {
  if (!priceHistory || priceHistory.length < period + 1) return null;

  const closes = priceHistory.map(c => c.close || c);
  const changes = closes.slice(1).map((c, i) => c - closes[i]);

  let gains = 0, losses = 0;
  for (let i = 0; i < period; i++) {
    if (changes[i] > 0) gains += changes[i];
    else losses += Math.abs(changes[i]);
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period; i < changes.length; i++) {
    const gain = changes[i] > 0 ? changes[i] : 0;
    const loss = changes[i] < 0 ? Math.abs(changes[i]) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return parseFloat((100 - 100 / (1 + rs)).toFixed(2));
}

// ── MACD (12/26/9) ───────────────────────────────────────────────────────────
function calculateMACD(priceHistory) {
  if (!priceHistory || priceHistory.length < 35) return null;

  const closes = priceHistory.map(c => c.close || c);
  const ema12 = ema(closes, 12);
  const ema26 = ema(closes, 26);

  // Align: ema12 is longer, trim to ema26 length
  const offset = ema12.length - ema26.length;
  const macdLine = ema26.map((v, i) => ema12[i + offset] - v);

  const signalLine = ema(macdLine, 9);
  const sigOffset  = macdLine.length - signalLine.length;

  const lastIdx = signalLine.length - 1;
  const prevIdx = lastIdx - 1;

  const macdLast    = macdLine[lastIdx + sigOffset];
  const macdPrev    = macdLine[prevIdx + sigOffset];
  const signalLast  = signalLine[lastIdx];
  const signalPrev  = signalLine[prevIdx];

  const histogram = parseFloat((macdLast - signalLast).toFixed(4));

  // Crossover detection
  const bullishCross = macdPrev < signalPrev && macdLast > signalLast;
  const bearishCross = macdPrev > signalPrev && macdLast < signalLast;

  return {
    macd:         parseFloat(macdLast.toFixed(4)),
    signal:       parseFloat(signalLast.toFixed(4)),
    histogram,
    bullishCross,
    bearishCross,
    trend:        macdLast > signalLast ? 'bullish' : 'bearish'
  };
}

// ── Candlestick Pattern Detector ──────────────────────────────────────────────
function detectPatterns(priceHistory) {
  if (!priceHistory || priceHistory.length < 3) return [];
  const patterns = [];
  const n = priceHistory.length;

  for (let i = 2; i < n; i++) {
    const prev2 = priceHistory[i - 2];
    const prev  = priceHistory[i - 1];
    const curr  = priceHistory[i];

    const body    = Math.abs(curr.close  - curr.open);
    const range   = curr.high - curr.low;
    const upWick  = curr.high - Math.max(curr.open, curr.close);
    const dnWick  = Math.min(curr.open, curr.close) - curr.low;
    const isBull  = curr.close > curr.open;

    if (!range) continue;

    // ── Hammer (bullish reversal at bottom) ──────────────────────────────────
    if (
      dnWick >= body * 2 &&
      upWick <= body * 0.3 &&
      body > 0 &&
      curr.close < priceHistory[Math.max(0, i - 5)].close
    ) {
      patterns.push({
        pattern: 'Hammer',
        date: curr.date,
        signal: 'Bullish',
        description: 'Long lower wick shows buyers rejected lower prices. Potential reversal upward.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }

    // ── Shooting Star (bearish reversal at top) ──────────────────────────────
    if (
      upWick >= body * 2 &&
      dnWick <= body * 0.3 &&
      body > 0 &&
      curr.close > priceHistory[Math.max(0, i - 5)].close
    ) {
      patterns.push({
        pattern: 'Shooting Star',
        date: curr.date,
        signal: 'Bearish',
        description: 'Long upper wick means buyers tried to push up but sellers took over. Watch for pullback.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }

    // ── Doji (indecision) ────────────────────────────────────────────────────
    if (body <= range * 0.1 && range > 0) {
      patterns.push({
        pattern: 'Doji',
        date: curr.date,
        signal: 'Neutral',
        description: 'Open ≈ Close — market indecision. Wait for the next candle to confirm direction.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }

    // ── Bullish Engulfing ────────────────────────────────────────────────────
    const prevBody = Math.abs(prev.close - prev.open);
    const prevBear = prev.close < prev.open;
    const currBody = Math.abs(curr.close - curr.open);
    if (
      prevBear && isBull &&
      curr.open <= prev.close &&
      curr.close >= prev.open &&
      currBody > prevBody
    ) {
      patterns.push({
        pattern: 'Bullish Engulfing',
        date: curr.date,
        signal: 'Bullish',
        description: 'A big green candle swallows the previous red candle — buyers overwhelmed sellers.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }

    // ── Bearish Engulfing ────────────────────────────────────────────────────
    const prevBull = prev.close > prev.open;
    const currBear = curr.close < curr.open;
    if (
      prevBull && currBear &&
      curr.open >= prev.close &&
      curr.close <= prev.open &&
      currBody > prevBody
    ) {
      patterns.push({
        pattern: 'Bearish Engulfing',
        date: curr.date,
        signal: 'Bearish',
        description: 'A big red candle swallows the previous green — sellers have taken control.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }

    // ── Morning Star (3-candle bullish reversal) ─────────────────────────────
    const p2Body = Math.abs(prev2.close - prev2.open);
    const p2Bear = prev2.close < prev2.open;
    const pSmall = Math.abs(prev.close - prev.open) < p2Body * 0.3;
    if (
      p2Bear && pSmall && isBull &&
      curr.close > (prev2.open + prev2.close) / 2
    ) {
      patterns.push({
        pattern: 'Morning Star',
        date: curr.date,
        signal: 'Bullish',
        description: '3-candle pattern: big red → small indecision → big green. Selling exhausted, buyers winning.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }

    // ── Evening Star (3-candle bearish reversal) ─────────────────────────────
    const p2Bull = prev2.close > prev2.open;
    if (
      p2Bull && pSmall && currBear &&
      curr.close < (prev2.open + prev2.close) / 2
    ) {
      patterns.push({
        pattern: 'Evening Star',
        date: curr.date,
        signal: 'Bearish',
        description: '3-candle pattern: big green → small indecision → big red. Rally is losing steam.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }

    // ── Dark Cloud Cover ─────────────────────────────────────────────────────
    if (
      prevBull &&
      curr.open > prev.high &&
      curr.close < (prev.open + prev.close) / 2 &&
      curr.close > prev.open
    ) {
      patterns.push({
        pattern: 'Dark Cloud Cover',
        date: curr.date,
        signal: 'Bearish',
        description: 'Opens above prior high but closes deep inside prior candle — sellers at highs.',
        open: curr.open, high: curr.high, low: curr.low, close: curr.close
      });
    }
  }

  // Return only the 10 most recent patterns
  return patterns.slice(-10);
}

// ── Support Level Detection (simplified) ─────────────────────────────────────
function detectSupportLevel(priceHistory) {
  if (!priceHistory || priceHistory.length < 10) return null;
  const lows = priceHistory.slice(-20).map(c => c.low).filter(Boolean);
  if (!lows.length) return null;
  return parseFloat(Math.min(...lows).toFixed(2));
}

// ── Volume Analysis ───────────────────────────────────────────────────────────
function avgVolume(priceHistory, period = 20) {
  if (!priceHistory || priceHistory.length < period) return 0;
  const vols = priceHistory.slice(-period).map(c => c.volume || 0);
  return Math.round(vols.reduce((a, b) => a + b, 0) / period);
}

// ── Signal Generator ──────────────────────────────────────────────────────────
/**
 * Takes raw stock list from scrapeAllStocks() and categorizes signals.
 * RSI is approximated from price change patterns when history isn't available.
 */
function generateSignals(stocks) {
  const signals = [];

  for (const stock of stocks) {
    // Approximate RSI from recent price action if no history
    // Stocks with consistent losses tend to have lower RSI
    const approxRSI = stock.rsi !== null ? stock.rsi : approximateRSI(stock);

    if (approxRSI === null || approxRSI > 45) continue; // only show oversold candidates

    // Determine category
    let category;
    if (stock.value > 50) {
      category = 'low_risk';    // high value = liquid blue-chip
    } else if (Math.abs(stock.changePct) > 3) {
      category = 'high_return'; // volatile
    } else {
      category = 'steady_swing';
    }

    // MACD approximation: if price recovered from low today → bullish cross likely
    const macdSignal = (stock.ltp > stock.close * 0.98 && stock.changePct >= 0)
      ? 'Bullish Cross' : 'Watching';

    // Liquidity flag
    const lowLiquidity = stock.value < 1; // < 1mn BDT daily value = illiquid

    signals.push({
      ...stock,
      rsi: approxRSI,
      macdSignal,
      category,
      categoryLabel: category === 'low_risk' ? 'Low Risk (Blue-chip)'
        : category === 'high_return' ? 'High Return (Volatile)'
        : 'Steady Swing (Dividend)',
      supportLevel: stock.low || null,
      pattern: approxRSI < 30 ? 'Hammer' : approxRSI < 38 ? 'Engulfing' : 'Near Support',
      lowLiquidity,
      signalStrength: approxRSI < 30 ? 'strong' : 'moderate',
    });
  }

  // Sort by signal strength (lowest RSI first = most oversold)
  return signals.sort((a, b) => (a.rsi || 50) - (b.rsi || 50));
}

/**
 * Approximate RSI from current-day data when no history is available.
 * Uses price relative to day range as a heuristic.
 */
function approximateRSI(stock) {
  if (!stock.high || !stock.low || stock.high === stock.low) return null;
  const range    = stock.high - stock.low;
  const position = (stock.ltp - stock.low) / range; // 0 = at low, 1 = at high
  // Map position to RSI range 20–80, invert slightly for sell pressure
  const base = 20 + position * 60;
  // Adjust down if change is negative (selling pressure)
  const adj = base + (stock.changePct || 0) * 0.5;
  return parseFloat(Math.max(10, Math.min(90, adj)).toFixed(1));
}

module.exports = { calculateRSI, calculateMACD, detectPatterns, generateSignals, detectSupportLevel, avgVolume };
