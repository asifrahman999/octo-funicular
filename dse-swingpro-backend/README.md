# DSE SwingPro API

Real-time backend for the **DSE SwingPro** swing trading app.
Scrapes live data from [dsebd.org](https://www.dsebd.org) and serves clean JSON with technical indicators.

---

## API Endpoints

| Method | Endpoint | Description | Cache TTL |
|--------|----------|-------------|-----------|
| GET | `/` | Health check + endpoint list | — |
| GET | `/api/market/summary` | DSEX/DS30/DSES index values, turnover | 60s |
| GET | `/api/stocks/all` | All DSE-listed stocks (price, volume, change) | 120s |
| GET | `/api/stocks/gainers` | Top gaining stocks today | 120s |
| GET | `/api/stocks/losers` | Top losing stocks today | 120s |
| GET | `/api/stocks/signals` | RSI<40 + MACD crossover swing signals | 180s |
| GET | `/api/stock/:symbol` | Full detail for one stock + indicators | 120s |
| GET | `/api/stock/:symbol/history?days=30` | Price history + RSI + MACD | 300s |
| GET | `/api/sectors` | Sector rotation heatmap data | 180s |

### Example responses

**`GET /api/stocks/signals`**
```json
{
  "count": 12,
  "signals": [
    {
      "symbol": "BRACBANK",
      "ltp": 48.2,
      "changePct": -1.4,
      "rsi": 32.1,
      "macdSignal": "Bullish Cross",
      "category": "low_risk",
      "categoryLabel": "Low Risk (Blue-chip)",
      "pattern": "Hammer",
      "supportLevel": 47.5,
      "signalStrength": "strong",
      "lowLiquidity": false
    }
  ]
}
```

**`GET /api/stock/SQURPHARMA`**
```json
{
  "symbol": "SQURPHARMA",
  "name": "Square Pharmaceuticals Ltd.",
  "ltp": 224.5,
  "high": 228.0,
  "low": 221.0,
  "high52": 280.0,
  "low52": 180.0,
  "pe": 18.4,
  "eps": 12.2,
  "rsi": 38.7,
  "macd": { "macd": 0.42, "signal": 0.38, "bullishCross": true },
  "patterns": [{ "pattern": "Hammer", "signal": "Bullish", ... }],
  "priceHistory": [...]
}
```

---

## Deploy in One Click

### Option A — Railway (Recommended, Free tier)

1. Push this folder to a GitHub repo
2. Go to [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub**
3. Select your repo — Railway auto-detects Node.js and deploys
4. Your API URL: `https://your-app.railway.app`

[![Deploy on Railway](https://railway.app/button.svg)](https://railway.app/new)

### Option B — Render.com (Free tier, Singapore region)

1. Push to GitHub
2. Go to [render.com](https://render.com) → **New** → **Web Service**
3. Connect your repo — `render.yaml` handles everything automatically
4. Your API URL: `https://dse-swingpro-api.onrender.com`

> ⚠️ Render free tier sleeps after 15 min of inactivity. Use [UptimeRobot](https://uptimerobot.com) (free) to ping `/` every 5 minutes to keep it awake.

### Option C — Local development

```bash
git clone <your-repo>
cd dse-swingpro-backend
npm install
npm run dev        # starts with nodemon hot-reload
# API available at http://localhost:3000
```

---

## Connect to DSE SwingPro Frontend

After deploying, update the frontend app to use your live API URL.

In the DSE SwingPro HTML app, find and replace:

```js
// OLD — simulated data
const DSE_STOCKS = [ ... ];

// NEW — live data from your API
const API_BASE = 'https://your-app.railway.app';

async function loadStocks() {
  const res = await fetch(`${API_BASE}/api/stocks/all`);
  const { stocks } = await res.json();
  return stocks;
}

async function loadSignals() {
  const res = await fetch(`${API_BASE}/api/stocks/signals`);
  const { signals } = await res.json();
  return signals;
}

async function loadSectors() {
  const res = await fetch(`${API_BASE}/api/sectors`);
  const { sectors } = await res.json();
  return sectors;
}
```

---

## Architecture

```
Browser (DSE SwingPro App)
        │
        │  fetch() – CORS-enabled JSON
        ▼
  Your API Server (Railway/Render)
  ┌─────────────────────────────┐
  │  Express + Rate Limiter     │
  │  In-memory TTL Cache        │
  │  ┌─────────────────────┐   │
  │  │ Scraper (Cheerio)   │   │
  │  │ indicators.js       │   │
  │  └──────────┬──────────┘   │
  └─────────────┼───────────────┘
                │  HTTP + User-Agent spoofing
                ▼
          dsebd.org (HTML pages)
```

---

## Rate Limits & Ethics

- This API caches all DSE responses (60–300 seconds) to minimize load on dsebd.org
- Rate limited to 60 requests/minute per IP
- For production use, consider purchasing official DSE data access from [dse.com.bd](https://www.dse.com.bd)

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| Empty stock list | DSE may have changed their HTML structure. Check `/api/stocks/all` and compare with `dsebd.org` source |
| CORS error | Ensure your frontend domain is in the `cors()` config in `server.js` |
| Render sleeps | Add a free UptimeRobot monitor to ping your `/` endpoint every 5 min |
| DSE is offline | dsebd.org is down or under maintenance (common on weekends/holidays) |

---

## DSE Trading Hours

| Session | Time (BST / UTC+6) |
|---------|-------------------|
| Pre-open | 09:30 – 10:00 |
| Main session | 10:00 – 14:30 |
| Closing | 14:30 – 15:00 |
| Off-market | 15:00 – 09:30 next day |

Data is only live during trading hours. After hours, DSE serves the last closing prices.
