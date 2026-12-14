# Prediction Markets Arbitrage Dashboard

Web dashboard that collects markets from **Polymarket** and **Opinion**, matches the same event across platforms and flags price gaps that can be traded as arbitrage.

Next.js 15 · TypeScript · PostgreSQL · Prisma · Playwright · Tailwind / shadcn/ui

## What it does

1. **Collect.** A worker scrapes active markets from both platforms every few minutes (Playwright, headless) and stores title, outcomes, prices, volume, liquidity and dates.
2. **Match.** The same event is found across platforms in layers: exact normalized title, fuzzy matching (Fuse.js), optional semantic matching with embeddings (Hugging Face Inference API) and keyword rules.
3. **Filter.** Illiquid or uninteresting markets are dropped: low 24h volume or liquidity, extreme probabilities, resolution too far away or too close.
4. **Detect.** For every matched pair the probability gap is computed net of fees. Opportunities are classified as **surebet** (guaranteed profit across outcomes) or **value bet** (positive EV).
5. **Size.** A PnL calculator shows how to split a stake between platforms and the profit for each outcome.

## Features

- Arbitrage cards and event table with filters (platforms, volume, liquidity, probability range, days to resolution, minimum gap)
- PnL / stake-split calculator
- Real-time alerts: rules by keyword, price threshold and category, with Telegram notifications and an alert log
- Scrape and application logs in the UI
- CSV export

## Run locally

```bash
npm install
npx playwright install chromium
cp .env.example .env          # set DATABASE_URL, optional keys
docker-compose up -d          # local PostgreSQL (optional)
npm run db:generate && npm run db:push
npm run dev                   # http://localhost:3000
npm run scrape                # scraper worker, in a second terminal
```

## Structure

```
app/          Next.js pages (dashboard, alerts) and API routes (scrape, arbitrage, events, alerts, logs)
components/   dashboard and alert UI
lib/
  scrapers/   Polymarket and Opinion collectors
  matching/   cross-platform event matching
  arbitrage/  opportunity detector
  alerts/     rule monitor and notifications
workers/      scheduled scraper
prisma/       database schema
```

## Notes

- Scrapers depend on the current page structure of each platform and may need updating when the sites change.
- Email notifications are a stub; Telegram is implemented.
- Personal research project. Not financial advice.

## License

MIT
