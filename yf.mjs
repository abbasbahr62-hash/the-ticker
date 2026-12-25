// The Ticker price service. Runs on Netlify and fetches market data from Yahoo Finance,
// so the page itself never has to contact another website.
// Routes (all GET /api/yf):
//   ?type=chart&symbol=^NDX&interval=5m&range=5d   candles
//   ?type=quotes&symbols=AAPL,MSFT,HSBA.L          last price and change today, up to 120 symbols
//   ?type=news&q=gold%20price                      latest headlines

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const SYM = /^[A-Za-z0-9.\-=^]{1,15}$/;
const INTERVALS = new Set(['5m', '15m', '30m', '1h', '1d', '1wk']);
const RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y']);

const memo = new Map(); // survives between calls while the function stays warm
async function cached(key, ttl, fn) {
  const c = memo.get(key);
  if (c && Date.now() - c.at < ttl) return c.v;
  const v = await fn();
  memo.set(key, { at: Date.now(), v });
  if (memo.size > 600) memo.delete(memo.keys().next().value);
  return v;
}

async function yget(path) {
  let last;
  for (const h of HOSTS) {
    try {
      const r = await fetch(h + path, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
      if (r.ok) return await r.json();
      last = new Error(`Yahoo answered ${r.status}`);
    } catch (e) { last = e; }
  }
  throw last || new Error('Yahoo did not answer');
}

async function chart(symbol, interval, range) {
  const j = await yget(`/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}&includePrePost=false`);
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r) throw new Error((j && j.chart && j.chart.error && j.chart.error.description) || `No data for ${symbol}`);
  const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
  const m = r.meta || {};
  return {
    meta: {
      symbol: m.symbol, name: m.shortName || m.longName || '', currency: m.currency || '',
      price: m.regularMarketPrice,
      time: m.regularMarketTime, tz: m.exchangeTimezoneName || '',
    },
    t: r.timestamp || [], o: q.open || [], h: q.high || [], l: q.low || [], c: q.close || [], v: q.volume || [],
  };
}

async function quote(symbol) {
  const d = await chart(symbol, '1d', '5d');
  const m = d.meta, idx = d.c.map((x, i) => x != null ? i : -1).filter(i => i >= 0);
  const c = idx.map(i => d.c[i]), lastT = idx.length ? d.t[idx[idx.length - 1]] : 0;
  // the last daily bar is the current (or latest) session; change is measured against the session before it,
  // unless Yahoo's latest price is newer than that bar, in which case the bar itself is the previous close
  const newer = m.time && lastT && m.time - lastT > 86400;
  const prev = newer ? c[c.length - 1] : (c.length > 1 ? c[c.length - 2] : null);
  const p = m.price ?? c[c.length - 1];
  return { s: symbol, n: m.name, cur: m.currency, p, ch: prev ? p - prev : null, pc: prev ? (p - prev) / prev * 100 : null, at: m.time };
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i
