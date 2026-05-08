# ccusage dashboard

A live React dashboard that polls `ccusage` every 10 seconds and displays
token usage charts for your Claude Code Max plan.

## Requirements

- Node.js 18+ (check: `node --version`)
- npm or yarn
- Claude Code installed and used at least once (logs at `~/.claude/projects/`)

## Setup

```bash
# 1. Go into the project
cd ccusage-dashboard

# 2. Install dependencies
npm install
# or: yarn install

# 3. Start both the API server + React app together
npm start
# or: yarn start
```

Then open http://localhost:3000 in your browser.

## How it works

| Part | What it does |
|------|-------------|
| `server/index.js` | Express server on port 3001 — runs `npx ccusage@latest ... --json` and serves the output as REST endpoints |
| `src/App.js` | React frontend — polls the API every 10 seconds, renders area charts, pie chart, bar chart, and a daily table |

## Endpoints (port 3001)

- `GET /api/daily` — daily token breakdown (last 14 days)
- `GET /api/blocks` — 5-hour billing window blocks
- `GET /api/monthly` — monthly aggregated totals
- `GET /api/session` — per-session breakdown
- `GET /api/health` — ccusage version check

## Refresh interval

Default is 10 seconds. To change, edit `REFRESH_MS` at the top of `src/App.js`:

```js
const REFRESH_MS = 10000; // 10 seconds
```

## Notes

- Cost figures shown use Anthropic API pricing, NOT your Max subscription billing.
  They're useful for tracking relative token consumption, not your actual bill.
- First load may take a few seconds while `npx ccusage@latest` downloads.
- Use `npm install -g ccusage` to avoid the download delay on each request.
