/**
 * DSE Scraper
 * Scrapes real data from dsebd.org using axios + cheerio.
 * All functions are async and return plain JS objects/arrays.
 *
 * DSE pages used:
 *   /latest_share_price_scroll_by_value.php  – all current prices (main board)
 *   /dseX_share_price.php                    – DSEX index stocks
 *   /top_gainer.php                          – top gainers
 *   /top_loser.php                           – top losers
 *   /displayCompany.php?name=SYMBOL          – individual company page
 *   /ajax_topgainer_loser.php               – AJAX endpoint for gainers/losers
 */

const axios = require('axios');
const cheerio = require('cheerio');

const BASE_URL = 'https://www.dsebd.org';

// Sector mapping based on DSE category codes
const SECTOR_MAP = {
  'A': 'Banking', 'B': 'Mutual Fund', 'C': 'Debenture', 'D': 'Bond',
  'E': 'Cement', 'F': 'Ceramics', 'G': 'Chemicals & Pharma', 'H': 'Engineering',
  'I': 'Financial Institutions', 'J': 'Food & Allied', 'K': 'Fuel & Power',
  'L': 'IT Sector', 'M': 'Insurance', 'N': 'Jute', 'O': 'Miscellaneous',
  'P': 'Paper & Printing', 'Q': 'Services & Real Estate', 'R': 'Tannery',
  'S': 'Telecom', 'T': 'Textile', 'U': 'Travel & Leisure', 'V': 'Pharma & Chemicals',
  'Z': 'Closed-End Fund'
};

// Known sector assignments for major DSE stocks
const KNOWN_SECTORS = {
  SQURPHARMA: 'Pharma & Chemicals', RENATA: 'Pharma & Chemicals', GLAXOSMITH: 'Pharma & Chemicals',
  BEXIMCO: 'Pharma & Chemicals', ACI: 'Pharma & Chemicals', IBN SINA: 'Pharma & Chemicals',
  BATBC: 'Food & Allied', OLYMPIC: 'Food & Allied', MARICO: 'Food & Allied',
  BRACBANK: 'Banking', DUTCHBANGL: 'Banking', CITYBANK: 'Banking', PUBALIBANK: 'Banking',
  ISLAMIBANK: 'Banking', NCCBANK: 'Banking', EXIM: 'Banking', PADMABANK: 'Banking',
  GRAMEENPH: 'Telecom', BSCCL: 'Telecom',
  LHBL: 'Cement', MEGHNACEM: 'Cement', PREMIUMCEM: 'Cement',
  UPGDCL: 'Fuel & Power', POWERGRID: 'Fuel & Power',
  NATIONALLT: 'Insurance', DELTALIFEINS: 'Insurance',
  AAMRANET: 'IT Sector', SSLWIRELESS: 'IT Sector', GENEXIL: 'IT Sector',
  BERGERPBL: 'Chemicals & Pharma',
};

/**
 * Shared axios instance with browser-like headers to avoid blocks
 */
const http = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.5',
    'Accept-Encoding': 'gzip, deflate, br',
    'Connection': 'keep-alive',
    'Referer': 'https://www.dsebd.org/',
  }
});

/**
 * Parse a price string like "1,234.56" → 1234.56
 */
function parseNum(str) {
  if (!str) return 0;
  const cleaned = String(str).replace(/,/g, '').trim();
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

/**
 * Scrape all current share prices from the main price scroll page.
 * Returns array of stock objects.
 */
async function scrapeAllStocks() {
  const response = await http.get('/latest_share_price_scroll_by_value.php');
  const $ = cheerio.load(response.data);
  const stocks = [];

  // Main price table rows
  $('table.table tbody tr').each((i, row) => {
    const cells = $(row).find('td');
    if (cells.length < 9) return;

    const sym = $(cells[0]).text().trim();
    if (!sym || sym === '#') return;

    const ltp    = parseNum($(cells[1]).text());
    const high   = parseNum($(cells[2]).text());
    const low    = parseNum($(cells[3]).text());
    const close  = parseNum($(cells[4]).text());
    const ycp    = parseNum($(cells[5]).text()); // yesterday closing price
    const change = parseNum($(cells[6]).text());
    const trades = parseNum($(cells[7]).text());
    const value  = parseNum($(cells[8]).text()); // value in mn BDT

    if (!ltp && !close) return; // skip blank rows

    const changePct = ycp > 0 ? parseFloat(((change / ycp) * 100).toFixed(2)) : 0;

    stocks.push({
      symbol: sym,
      ltp,
      high,
      low,
      close,
      ycp,
      change,
      changePct,
      trades: parseInt(trades),
      value,
      sector: KNOWN_SECTORS[sym] || 'Miscellaneous',
      // RSI placeholder – computed in /signals endpoint using history
      rsi: null,
    });
  });

  return stocks;
}

/**
 * Scrape market summary (DSEX index value, total turnover, etc.)
 */
async function scrapeMarketSummary() {
  const response = await http.get('/');
  const $ = cheerio.load(response.data);

  // DSE publishes index info in the top header section
  const summary = {
    dsex: { value: 0, change: 0, changePct: 0 },
    ds30: { value: 0, change: 0, changePct: 0 },
    dses: { value: 0, change: 0, changePct: 0 },
    totalTurnoverMn: 0,
    totalTrades: 0,
    totalVolume: 0,
    advances: 0,
    declines: 0,
    unchanged: 0,
    fetchedAt: new Date().toISOString()
  };

  // Try to find index values – DSE uses class-based selectors for indices
  try {
    $('[id*="dsex"], .dsex-value, .index-value').first().each((i, el) => {
      summary.dsex.value = parseNum($(el).text());
    });

    // Attempt structured scrape of the index table
    $('table').each((i, tbl) => {
      const headers = $(tbl).find('th').map((j, th) => $(th).text().trim().toLowerCase()).get();
      if (headers.some(h => h.includes('dsex') || h.includes('index'))) {
        $(tbl).find('tbody tr').each((j, row) => {
          const cells = $(row).find('td');
          const label = $(cells[0]).text().trim().toLowerCase();
          const val   = parseNum($(cells[1]).text());
          const chg   = parseNum($(cells[2]).text());
          if (label.includes('dsex')) { summary.dsex.value = val; summary.dsex.change = chg; }
          else if (label.includes('ds30') || label.includes('ds-30')) { summary.ds30.value = val; summary.ds30.change = chg; }
          else if (label.includes('dses')) { summary.dses.value = val; summary.dses.change = chg; }
        });
      }
    });
  } catch (e) {
    console.warn('Index parse warning:', e.message);
  }

  return summary;
}

/**
 * Scrape top gainers page
 */
async function scrapeTopGainers() {
  const response = await http.get('/top_gainer.php');
  const $ = cheerio.load(response.data);
  const gainers = [];

  $('table.table tbody tr').each((i, row) => {
    const cells = $(row).find('td');
    if (cells.length < 5) return;
    const sym = $(cells[0]).text().trim();
    if (!sym || sym === '#') return;
    gainers.push({
      symbol: sym,
      ltp: parseNum($(cells[1]).text()),
      ycp: parseNum($(cells[2]).text()),
      change: parseNum($(cells[3]).text()),
      changePct: parseNum($(cells[4]).text()),
      sector: KNOWN_SECTORS[sym] || 'Miscellaneous'
    });
  });

  return { count: gainers.length, gainers, fetchedAt: new Date().toISOString() };
}

/**
 * Scrape top losers page
 */
async function scrapeTopLosers() {
  const response = await http.get('/top_loser.php');
  const $ = cheerio.load(response.data);
  const losers = [];

  $('table.table tbody tr').each((i, row) => {
    const cells = $(row).find('td');
    if (cells.length < 5) return;
    const sym = $(cells[0]).text().trim();
    if (!sym || sym === '#') return;
    losers.push({
      symbol: sym,
      ltp: parseNum($(cells[1]).text()),
      ycp: parseNum($(cells[2]).text()),
      change: parseNum($(cells[3]).text()),
      changePct: parseNum($(cells[4]).text()),
      sector: KNOWN_SECTORS[sym] || 'Miscellaneous'
    });
  });

  return { count: losers.length, losers, fetchedAt: new Date().toISOString() };
}

/**
 * Scrape individual stock detail page including price history.
 * DSE individual company page: /displayCompany.php?name=SYMBOL
 * Historical data: /hist_price.php?startDate=...&endDate=...&inst=SYMBOL&...
 */
async function scrapeStockDetails(symbol) {
  // Fetch company overview
  let companyData = { symbol, name: '', sector: KNOWN_SECTORS[symbol] || 'Miscellaneous' };

  try {
    const overview = await http.get(`/displayCompany.php?name=${encodeURIComponent(symbol)}`);
    const $c = cheerio.load(overview.data);

    // Extract company name
    companyData.name = $c('h1, .company-name, title').first().text().replace('DSE', '').trim() || symbol;

    // Extract current price info from the table
    $c('table.table').first().find('tr').each((i, row) => {
      const label = $c(row).find('td').first().text().trim().toLowerCase();
      const val   = $c(row).find('td').last().text().trim();
      if (label.includes('last trade')) companyData.ltp = parseNum(val);
      else if (label.includes('closing')) companyData.close = parseNum(val);
      else if (label.includes('opening')) companyData.open = parseNum(val);
      else if (label.includes('day\'s range') || label.includes('day range')) {
        const parts = val.split('-');
        companyData.low  = parseNum(parts[0]);
        companyData.high = parseNum(parts[1]);
      }
      else if (label.includes('52 week')) {
        const parts = val.split('-');
        companyData.low52  = parseNum(parts[0]);
        companyData.high52 = parseNum(parts[1]);
      }
      else if (label.includes('volume') || label.includes('total volume')) companyData.volume = parseInt(parseNum(val));
      else if (label.includes('total trade')) companyData.totalTrades = parseInt(parseNum(val));
      else if (label.includes('total value')) companyData.totalValue = parseNum(val);
      else if (label.includes('market cap')) companyData.marketCap = parseNum(val);
      else if (label.includes('p/e')) companyData.pe = parseNum(val);
      else if (label.includes('eps')) companyData.eps = parseNum(val);
    });
  } catch (e) {
    console.warn(`Company overview fetch failed for ${symbol}:`, e.message);
  }

  // Fetch 90 days price history for RSI/MACD calculation
  try {
    const endDate   = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 90);

    const fmt = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

    const histUrl = `/hist_price.php?startDate=${fmt(startDate)}&endDate=${fmt(endDate)}&inst=${encodeURIComponent(symbol)}&archive=data`;
    const histResp = await http.get(histUrl);
    const $h = cheerio.load(histResp.data);

    const history = [];
    $h('table.table tbody tr').each((i, row) => {
      const cells = $h(row).find('td');
      if (cells.length < 7) return;
      const date  = $h(cells[0]).text().trim();
      const open  = parseNum($h(cells[1]).text());
      const high  = parseNum($h(cells[2]).text());
      const low   = parseNum($h(cells[3]).text());
      const close = parseNum($h(cells[4]).text());
      const vol   = parseInt(parseNum($h(cells[5]).text()));
      if (!close) return;
      history.unshift({ date, open, high, low, close, volume: vol }); // oldest first
    });

    companyData.priceHistory = history;
  } catch (e) {
    console.warn(`History fetch failed for ${symbol}:`, e.message);
    companyData.priceHistory = [];
  }

  return companyData;
}

module.exports = { scrapeAllStocks, scrapeMarketSummary, scrapeTopGainers, scrapeTopLosers, scrapeStockDetails };
