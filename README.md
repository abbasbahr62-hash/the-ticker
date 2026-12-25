# The Ticker

Live dashboard for Gold, the Nasdaq 100 and the FTSE 100: charts, a technical score, news lean,
support and resistance levels, and sector heat maps.

All prices come from Yahoo Finance through the site's own small price service
(`netlify/functions/yf.mjs`). No API keys, no accounts, no daily limit.

## Put it online (about 10 minutes, free)

The price service only runs on Netlify, so the site has to be deployed from GitHub.
Dragging the folder onto Netlify Drop will show the page but no prices.

1. On github.com, click **New repository**, name it `the-ticker`, keep it Public or Private, and create it.
2. On the new repository page, click **uploading an existing file** and drag in everything from this
   folder: `index.html`, `netlify.toml`, `README.md` and the whole `netlify` folder. Click **Commit changes**.
   (Check that the file `netlify/functions/yf.mjs` appears in the repository.)
3. On app.netlify.com, click **Add new site**, then **Import an existing project**, then **GitHub**,
   and pick `the-ticker`. Leave every build setting as it is and click **Deploy**.
4. When it says Published, open the site address (something like `your-name.netlify.app`).
   The status pill at the top should say **Live**.

To change the site later, edit or re-upload files in the GitHub repository. Netlify redeploys by itself.

## Good to know

- Opening `index.html` straight from your computer will not load prices. Use the Netlify address.
- Index prices from Yahoo run about 15 minutes behind. Stock prices are close to live.
- Gold uses COMEX gold futures (GC=F), which sit a little above spot XAU/USD.
- Yahoo Finance does not officially offer this data feed, so it can change or slow down without notice.
  If prices stop loading, check `https://YOUR-SITE.netlify.app/api/yf?type=quotes&symbols=AAPL`.
- Heat map square sizes are fixed weights from fund holdings (QQQ on 23 December 2026, iShares FTSE 100
  on 8 December 2026). Update `HNQ` and `HFT` in `index.html` after each index review.
- Not financial advice.
