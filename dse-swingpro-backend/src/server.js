const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { scrapeAllStocks, scrapeMarketSummary, scrapeTopGainers, scrapeTopLosers, scrapeStockDetails } = require('./scraper');
const { calculateRSI, calculateMACD, detectPatterns, generateSignals } = require('./indicators');
const cache = require('./cache');

const app = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: '*' })); // restrict to your frontend domain in production
app.use(express.json());

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { error: 'Too many requests, please slow down.' }
});
app.use(limiter);

// ── Health check ────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    name: 'DSE SwingPro API',
    version: '1.0.0',
    status: 'live',
    endpoints: [
      'GET /api/market/summary',
      'GET /api/stocks/all',
      'GET /api/stocks/gainers',
      'GET /api/stocks/losers',
      'GET /api/stocks/signals',
      'GET /api/stock/:symbol',
      'GET /api/stock/:symbol/history',
      'GET /api/sectors',
    ]
  });
});

// ── Market Summary ──────────────────────────────────────────────────────────
app.get('/api/market/summary', async (req, res) => {
  try {
    const cached = cache.get('market_summary');
    if (cached) return res.json(cached);

    const data = await scrapeMarketSummary();
    cache.set('market_summary', data, 60); // cache 60s
    res.json(data);
  } catch (err) {
    console.error('Market summary error:', err.message);
    res.status(500).json({ error: 'Failed to fetch market summary', details: err.message });
  }
});

// ── All Stocks ───────────────────────────────────────────────────────────────
app.get('/api/stocks/all', async (req, res) => {
  try {
    const cached = cache.get('all_stocks');
    if (cached) return res.json(cached);

    const stocks = await scrapeAllStocks();
    cache.set('all_stocks', stocks, 120); // cache 2 min
    res.json({ count: stocks.length, stocks, fetchedAt: new Date().toISOString() });
  } catch (err) {
    console.error('All stocks error:', err.message);
    res.status(500).json({ error: 'Failed to fetch stocks', details: err.message });
  }
});

// ── Top Gainers ──────────────────────────────────────────────────────────────
app.get('/api/stocks/gainers', async (req, res) => {
  try {
    const cached = cache.get('gainers');
    if (cached) return res.json(cached);

    const data = await scrapeTopGainers();
    cache.set('gainers', data, 120);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch gainers', details: err.message });
  }
});

// ── Top Losers ───────────────────────────────────────────────────────────────
app.get('/api/stocks/losers', async (req, res) => {
  try {
    const cached = cache.get('losers');
    if (cached) return res.json(cached);

    const data = await scrapeTopLosers();
    cache.set('losers', data, 120);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch losers', details: err.message });
  }
});

// ── Swing Signals (RSI < 40 + MACD crossover) ───────────────────────────────
app.get('/api/stocks/signals', async (req, res) => {
  try {
    const cached = cache.get('signals');
    if (cached) return res.json(cached);

    const stocks = await scrapeAllStocks();
    const signals = generateSignals(stocks);
    cache.set('signals', signals, 180); // cache 3 min
    res.json({ count: signals.length, signals, fetchedAt: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate signals', details: err.message });
  }
});

// ── Single Stock Detail ──────────────────────────────────────────────────────
app.get('/api/stock/:symbol', async (req, res) => {
  const symbol = req.params.symbol.toUpperCase().trim();
  try {
    const cacheKey = `stock_${symbol}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const data = await scrapeStockDetails(symbol);
    if (!data) return res.status(404).json({ error: `Stock ${symbol} not found` });

    // attach indicators
    if (data.priceHistory && data.priceHistory.length >= 14) {
      data.rsi = calculateRSI(data.priceHistory);
      data.macd = calculateMACD(data.priceHistory);
      data.patterns = detectPatterns(data.priceHistory);
    }

    cache.set(cacheKey, data, 120);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch ${symbol}`, details: err.message });
  }
});

// ── Stock Price History ──────────────────────────────────────────────────────
app.get('/api/stock/:symbol/history', async (req, res) => {
  const symbol = req.params.symbol.toUpperCase().trim();
  const days = Math.min(parseInt(req.query.days) || 30, 365);
  try {
    const cacheKey = `history_${symbol}_${days}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const data = await scrapeStockDetails(symbol);
    if (!data) return res.status(404).json({ error: `Stock ${symbol} not found` });

    const history = (data.priceHistory || []).slice(-days);
    const result = {
      symbol,
      days,
      history,
      rsi: history.length >= 14 ? calculateRSI(history) : null,
      macd: history.length >= 26 ? calculateMACD(history) : null,
    };
    cache.set(cacheKey, result, 300); // 5 min cache for history
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch history for ${symbol}`, details: err.message });
  }
});

// ── Sector Summary ───────────────────────────────────────────────────────────
app.get('/api/sectors', async (req, res) => {
  try {
    const cached = cache.get('sectors');
    if (cached) return res.json(cached);

    const stocks = await scrapeAllStocks();

    // Group by sector and compute aggregate stats
    const sectorMap = {};
    for (const s of stocks) {
      const sec = s.sector || 'Unknown';
      if (!sectorMap[sec]) sectorMap[sec] = { name: sec, stocks: [], totalValue: 0, totalTrades: 0, advances: 0, declines: 0 };
      sectorMap[sec].stocks.push(s);
      sectorMap[sec].totalValue += parseFloat(s.value) || 0;
      sectorMap[sec].totalTrades += parseInt(s.trades) || 0;
      if ((parseFloat(s.change) || 0) >= 0) sectorMap[sec].advances++;
      else sectorMap[sec].declines++;
    }

    const sectors = Object.values(sectorMap).map(sec => {
      const changes = sec.stocks.map(s => parseFloat(s.change) || 0).filter(Boolean);
      const avgChange = changes.length ? (changes.reduce((a, b) => a + b, 0) / changes.length) : 0;
      return {
        name: sec.name,
        stockCount: sec.stocks.length,
        avgChange: parseFloat(avgChange.toFixed(2)),
        totalValueMn: parseFloat(sec.totalValue.toFixed(2)),
        totalTrades: sec.totalTrades,
        advances: sec.advances,
        declines: sec.declines,
        sentiment: avgChange > 1 ? 'strong_inflow' : avgChange > 0 ? 'inflow' : avgChange < -1 ? 'strong_outflow' : 'outflow'
      };
    }).sort((a, b) => b.totalValueMn - a.totalValueMn);

    cache.set('sectors', { sectors, fetchedAt: new Date().toISOString() }, 180);
    res.json({ sectors, fetchedAt: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch sector data', details: err.message });
  }
});

// ── 404 handler ──────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// ── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅ DSE SwingPro API running on port ${PORT}`);
  console.log(`   http://localhost:${PORT}`);
});

module.exports = app;
