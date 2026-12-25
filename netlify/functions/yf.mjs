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
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = { s: items[k], err: String(e.message || e) }; } }
  }));
  return out;
}

async function news(q) {
  const j = await yget(`/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=40&enableFuzzyQuery=false`);
  return (j.news || []).map(n => ({ title: n.title, src: n.publisher, link: n.link, t: n.providerPublishTime }));
}

function json(body, status = 200, ttl = 0) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': ttl ? `public, max-age=${Math.min(ttl, 30)}, s-maxage=${ttl}` : 'no-store',
    },
  });
}

export default async (req) => {
  const u = new URL(req.url), p = u.searchParams, type = p.get('type');
  try {
    if (type === 'chart') {
      const s = p.get('symbol') || '', iv = p.get('interval') || '1d', rg = p.get('range') || '1y';
      if (!SYM.test(s) || !INTERVALS.has(iv) || !RANGES.has(rg)) return json({ error: 'Bad chart request' }, 400);
      const ttl = iv === '5m' ? 30 : iv === '15m' || iv === '30m' ? 60 : iv === '1h' ? 300 : 600;
      return json(await cached(`c:${s}:${iv}:${rg}`, ttl * 1000, () => chart(s, iv, rg)), 200, ttl);
    }
    if (type === 'quotes') {
      const list = [...new Set((p.get('symbols') || '').split(',').map(x => x.trim()).filter(Boolean))];
      if (!list.length || list.length > 120 || !list.every(x => SYM.test(x))) return json({ error: 'Bad symbols' }, 400);
      const rows = await pool(list, 12, s => cached(`q:${s}`, 25000, () => quote(s)));
      return json({ at: Math.floor(Date.now() / 1000), rows }, 200, 30);
    }
    if (type === 'news') {
      const q = (p.get('q') || '').slice(0, 60);
      if (!q) return json({ error: 'Bad news request' }, 400);
      return json({ items: await cached(`n:${q}`, 300000, () => news(q)) }, 200, 300);
    }
    return json({ error: 'Unknown type' }, 400);
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
};

export const config = { path: '/api/yf' };
