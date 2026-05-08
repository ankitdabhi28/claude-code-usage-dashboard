# Claude Code Usage Dashboard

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

## Project Structure

```
ccusage-dashboard/
├── public/
│   ├── index.html          # HTML template with favicon
│   └── claude-logo.svg    # Claude logo SVG
├── server/
│   └── index.js           # Express API server (port 3001)
├── src/
│   ├── App.js             # Main React application
│   └── App.css            # Theme styles and component styles
├── package.json           # Dependencies and scripts
└── README.md              # This file
```

## How it works

| Part | What it does |
|------|-------------|
| `server/index.js` | Express server on port 3001 — runs `npx ccusage@latest ... --json` and serves the output as REST endpoints |
| `src/App.js` | React frontend — polls the API every 15 minutes, renders charts, tables, and filters |

## Features

### Time Filtering
- **Presets**: Last 7 days, Last month, This month, All time
- **Custom range**: Pick specific start/end dates
- **Calendar months**: Uses actual calendar months (not rolling periods)
- **Local timezone**: All dates displayed in your local timezone

### Data Export
- Export daily breakdown, sessions, and chats to CSV
- Exports respect current time filters

### Project Filtering
- Filter data by specific Claude projects
- Combines with time filters for precise analysis

### Cost Projection & Budget Tracking
- Monthly cost projection based on current usage rate
- Budget input with visual status indicators
- Alerts when projected costs exceed budget

### Period Comparison
- Compare current time period with previous equal-length period
- Shows percentage changes for input/output tokens and cost
- Color-coded indicators for increases/decreases

## Endpoints (port 3001)

- `GET /api/daily` — daily token breakdown
- `GET /api/blocks` — 5-hour billing window blocks
- `GET /api/monthly` — monthly aggregated totals
- `GET /api/session` — per-session breakdown
- `GET /api/chats` — metadata-only Claude Code chat/session explorer
- `GET /api/health` — ccusage version check

`/api/chats` reads local Claude Code JSONL logs for metadata only. It does not
return prompt text, assistant replies, summaries, snapshots, tool inputs, or raw
JSONL rows.

## Refresh interval

Default is 15 minutes. To change, edit `REFRESH_MS` at the top of `src/App.js`:

```js
const REFRESH_MS = 900000; // 15 minutes
```

## Theme

The dashboard includes light and dark themes inspired by Claude Code's aesthetic:
- **Light theme**: Clean whites, soft grays, warm amber accents
- **Dark theme**: Deep navy backgrounds, subtle purples, warm amber accents
- Toggle theme using the button in the header

## Notes

- Cost figures shown use Anthropic API pricing, NOT your Max subscription billing.
  They're useful for tracking relative token consumption, not your actual bill.
- First load may take a few seconds while `npx ccusage@latest` downloads.
- Use `npm install -g ccusage` to avoid the download delay on each request.
