import { useState, useEffect, useCallback, useRef } from 'react';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend, PieChart, Pie, Cell
} from 'recharts';
import './App.css';

const REFRESH_MS = 900000;
const THEME_STORAGE_KEY = 'ccusage-dashboard-theme';
const THEME_OPTIONS = ['light', 'dark', 'system'];

const CHART_COLORS = {
  input: 'var(--accent-teal)',
  output: 'var(--accent-indigo)',
  grid: 'var(--chart-grid)',
  axis: 'var(--chart-axis)',
  tooltipBg: 'var(--tooltip-bg)',
  tooltipBorder: 'var(--tooltip-border)',
  bar: 'var(--accent-teal)',
};

const MODEL_COLORS = {
  opus: 'var(--accent-indigo)',
  sonnet: 'var(--accent-teal)',
  haiku: 'var(--accent-green)',
  other: 'var(--text-muted)',
};

function getModelColor(model = '') {
  const m = model.toLowerCase();
  if (m.includes('opus')) return MODEL_COLORS.opus;
  if (m.includes('sonnet')) return MODEL_COLORS.sonnet;
  if (m.includes('haiku')) return MODEL_COLORS.haiku;
  return MODEL_COLORS.other;
}

function formatTokens(n) {
  if (!n && n !== 0) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

function formatCost(n) {
  if (!n && n !== 0) return '—';
  return '$' + Number(n).toFixed(4);
}

function useInterval(fn, ms) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; }, [fn]);
  useEffect(() => {
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredTheme() {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return THEME_OPTIONS.includes(stored) ? stored : 'light';
}

function useThemeMode() {
  const [themeMode, setThemeMode] = useState(getStoredTheme);
  const [systemTheme, setSystemTheme] = useState(getSystemTheme);
  const resolvedTheme = themeMode === 'system' ? systemTheme : themeMode;

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = event => setSystemTheme(event.matches ? 'dark' : 'light');
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
  }, [resolvedTheme, themeMode]);

  return { themeMode, setThemeMode };
}

function StatCard({ label, value, sub, accent }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <span className="stat-value" style={accent ? { color: accent } : {}}>{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

function Pulse({ active }) {
  return (
    <span className={`pulse-dot ${active ? 'pulse-active' : 'pulse-idle'}`} />
  );
}

function ThemeToggle({ value, onChange }) {
  return (
    <div className="theme-toggle" role="group" aria-label="Theme">
      {THEME_OPTIONS.map(option => (
        <button
          key={option}
          type="button"
          className={`theme-option ${value === option ? 'theme-option-active' : ''}`}
          onClick={() => onChange(option)}
          aria-pressed={value === option}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const { themeMode, setThemeMode } = useThemeMode();
  const [daily, setDaily] = useState(null);
  const [blocks, setBlocks] = useState(null);
  const [monthly, setMonthly] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [countdown, setCountdown] = useState(REFRESH_MS / 1000);

  const fetchAll = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [d, b, m, h] = await Promise.all([
        fetch('/api/daily').then(r => r.json()),
        fetch('/api/blocks').then(r => r.json()),
        fetch('/api/monthly').then(r => r.json()),
        fetch('/api/health').then(r => r.json()),
      ]);
      // ccusage returns { daily: [...], totals: {} }, { blocks: [...] }, { monthly: [...], totals: {} }
      if (d.ok) setDaily(d.data);          // d.data = { daily: [], totals: {} }
      if (b.ok) setBlocks(b.data);         // b.data = { blocks: [] }
      if (m.ok) setMonthly(m.data);        // m.data = { monthly: [], totals: {} }
      if (h.ok) setHealth(h);
      setLastRefresh(new Date());
      setCountdown(REFRESH_MS / 1000);
    } catch (e) {
      setError('Cannot reach the API server. Make sure it is running on port 3001.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);
  useInterval(fetchAll, REFRESH_MS);

  // Countdown timer
  useEffect(() => {
    const id = setInterval(() => {
      setCountdown(c => (c <= 1 ? REFRESH_MS / 1000 : c - 1));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // --- Derived chart data ---

  // Daily area chart: last 14 days tokens
  // ccusage JSON shape: { daily: [{date, inputTokens, outputTokens, totalCost, ...}], totals: {} }
  const dailyChartData = (() => {
    const rows = daily?.daily;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return [];
    return rows.slice(-14).map(d => ({
      date: d.date ? String(d.date).slice(5) : '?',
      input: d.inputTokens || 0,
      output: d.outputTokens || 0,
      cost: parseFloat(d.totalCost || 0),
    }));
  })();

  // Model breakdown pie
  // ccusage shape: each daily row has modelBreakdowns: [{modelName, inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, cost}]
  const modelPieData = (() => {
    const rows = daily?.daily;
    if (!rows || !Array.isArray(rows)) return [];
    const totals = {};
    rows.forEach(d => {
      const breakdowns = d.modelBreakdowns;
      if (!Array.isArray(breakdowns)) return;
      breakdowns.forEach(b => {
        const key = b.modelName || 'unknown';
        const tokens = (b.inputTokens || 0) + (b.outputTokens || 0);
        totals[key] = (totals[key] || 0) + tokens;
      });
    });
    return Object.entries(totals)
      .map(([name, value]) => ({ name, value }))
      .filter(d => d.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  })();

  // 5-hour blocks bar chart
  // ccusage shape: { blocks: [{startTime, endTime, isActive, tokenCounts: {inputTokens, outputTokens, ...}, totalTokens, costUSD}] }
  const blocksChartData = (() => {
    const rows = blocks?.blocks;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return [];
    return rows.filter(b => !b.isGap).slice(-10).map((b, i) => ({
      block: b.startTime ? b.startTime.slice(11, 16) : `#${i + 1}`,
      tokens: b.totalTokens || (b.tokenCounts ? (b.tokenCounts.inputTokens || 0) + (b.tokenCounts.outputTokens || 0) : 0),
      cost: parseFloat(b.costUSD || 0),
      active: b.isActive || false,
    }));
  })();

  // Summary stats — today = last entry in daily.daily array
  const todayStats = (() => {
    const rows = daily?.daily;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return null;
    const today = rows[rows.length - 1];
    return {
      input: today.inputTokens || 0,
      output: today.outputTokens || 0,
      cost: parseFloat(today.totalCost || 0),
      cache: today.cacheReadTokens || 0,
    };
  })();

  // Monthly stats — use totals object for current month summary
  const monthlyStats = (() => {
    if (!monthly) return null;
    // Use the totals object (sum of all months) or last month entry
    const totals = monthly.totals;
    if (totals) {
      return {
        total: totals.totalTokens || (totals.inputTokens || 0) + (totals.outputTokens || 0),
        cost: parseFloat(totals.totalCost || 0),
      };
    }
    const rows = monthly.monthly;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return null;
    const m = rows[rows.length - 1];
    return {
      total: m.totalTokens || (m.inputTokens || 0) + (m.outputTokens || 0),
      cost: parseFloat(m.totalCost || 0),
    };
  })();

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-left">
          <span className="logo-mark">◈</span>
          <div>
            <h1 className="header-title">ccusage dashboard</h1>
            <p className="header-sub">Claude Code · live token monitor</p>
          </div>
        </div>
        <div className="header-right">
          <ThemeToggle value={themeMode} onChange={setThemeMode} />
          <Pulse active={!error} />
          <span className="refresh-label">
            {error ? 'disconnected' : refreshing ? 'updating…' : `next in ${countdown}s`}
          </span>
          <button className="refresh-btn" onClick={fetchAll} disabled={refreshing}>
            {refreshing ? '↻' : '⟳'} refresh
          </button>
        </div>
      </header>

      {/* Health bar */}
      {health && (
        <div className="health-bar">
          <span className="health-item">
            <span className={`health-dot ${health.ok ? 'health-dot-ok' : 'health-dot-error'}`} />
            ccusage {health.version || 'ready'}
          </span>
          <span className="health-item">
            <span className="health-dot health-dot-info" />
            logs: {health.logsPath}
          </span>
          {lastRefresh && (
            <span className="health-item muted">
              last updated {lastRefresh.toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      {loading && (
        <div className="loading-screen">
          <div className="spinner" />
          <p>running ccusage… first load may take a few seconds</p>
        </div>
      )}

      {error && (
        <div className="error-box">
          <strong>⚠ API server unreachable</strong>
          <p>{error}</p>
          <code>node server/index.js</code>
        </div>
      )}

      {!loading && !error && (
        <main className="main">
          {/* Stat cards */}
          <section className="stat-row">
            <StatCard
              label="today — input tokens"
              value={formatTokens(todayStats?.input)}
              sub="prompt + context"
              accent="var(--accent-teal)"
            />
            <StatCard
              label="today — output tokens"
              value={formatTokens(todayStats?.output)}
              sub="generated text"
              accent="var(--accent-indigo)"
            />
            <StatCard
              label="today — cache reads"
              value={formatTokens(todayStats?.cache)}
              sub="saved tokens"
              accent="var(--accent-green)"
            />
            <StatCard
              label="today — est. cost"
              value={formatCost(todayStats?.cost)}
              sub="API pricing reference"
              accent="var(--accent-amber)"
            />
            <StatCard
              label="this month — total tokens"
              value={formatTokens(monthlyStats?.total)}
              sub="all models combined"
            />
            <StatCard
              label="this month — est. cost"
              value={formatCost(monthlyStats?.cost)}
              sub="API pricing reference"
            />
          </section>

          {/* Charts row 1 */}
          <section className="charts-row">
            <div className="chart-card wide">
              <div className="chart-header">
                <h2 className="chart-title">daily token usage <span className="chart-badge">14 days</span></h2>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={dailyChartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gInput" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART_COLORS.input} stopOpacity={0.28} />
                      <stop offset="95%" stopColor={CHART_COLORS.input} stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gOutput" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART_COLORS.output} stopOpacity={0.25} />
                      <stop offset="95%" stopColor={CHART_COLORS.output} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: CHART_COLORS.axis }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: CHART_COLORS.axis }} axisLine={false} tickLine={false} tickFormatter={formatTokens} />
                  <Tooltip
                    contentStyle={{ background: CHART_COLORS.tooltipBg, border: `1px solid ${CHART_COLORS.tooltipBorder}`, borderRadius: 8, fontSize: 12 }}
                    labelStyle={{ color: CHART_COLORS.axis }}
                    formatter={(v, n) => [formatTokens(v), n]}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="input" name="input" stroke={CHART_COLORS.input} fill="url(#gInput)" strokeWidth={2} dot={false} />
                  <Area type="monotone" dataKey="output" name="output" stroke={CHART_COLORS.output} fill="url(#gOutput)" strokeWidth={2} dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="chart-card">
              <div className="chart-header">
                <h2 className="chart-title">model split <span className="chart-badge">all time</span></h2>
              </div>
              {modelPieData.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={200}>
                    <PieChart>
                      <Pie
                        data={modelPieData}
                        cx="50%" cy="50%"
                        innerRadius={55} outerRadius={85}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {modelPieData.map((entry, i) => (
                          <Cell key={i} fill={getModelColor(entry.name)} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ background: CHART_COLORS.tooltipBg, border: `1px solid ${CHART_COLORS.tooltipBorder}`, borderRadius: 8, fontSize: 12 }}
                        formatter={(v, n) => [formatTokens(v), n]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pie-legend">
                    {modelPieData.map((d, i) => (
                      <div key={i} className="pie-legend-item">
                        <span className="pie-dot" style={{ background: getModelColor(d.name) }} />
                        <span className="pie-name">{d.name.replace('claude-', '').slice(0, 18)}</span>
                        <span className="pie-val">{formatTokens(d.value)}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="no-data">no model breakdown data yet — run ccusage with --breakdown flag</div>
              )}
            </div>
          </section>

          {/* 5-hour blocks chart */}
          <section className="charts-row">
            <div className="chart-card full">
              <div className="chart-header">
                <h2 className="chart-title">5-hour billing blocks <span className="chart-badge">recent 10</span></h2>
              </div>
              {blocksChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={blocksChartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
                    <XAxis dataKey="block" tick={{ fontSize: 11, fill: CHART_COLORS.axis }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: CHART_COLORS.axis }} axisLine={false} tickLine={false} tickFormatter={formatTokens} />
                    <Tooltip
                      contentStyle={{ background: CHART_COLORS.tooltipBg, border: `1px solid ${CHART_COLORS.tooltipBorder}`, borderRadius: 8, fontSize: 12 }}
                      formatter={(v, n) => [n === 'tokens' ? formatTokens(v) : formatCost(v), n]}
                    />
                    <Bar dataKey="tokens" name="tokens" fill={CHART_COLORS.bar} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="no-data">no billing block data available yet</div>
              )}
            </div>
          </section>

          {/* Raw daily table */}
          {daily?.daily && Array.isArray(daily.daily) && daily.daily.length > 0 && (
            <section className="table-section">
              <h2 className="chart-title" style={{ marginBottom: '1rem' }}>daily breakdown <span className="chart-badge">last 7 days</span></h2>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>date</th>
                      <th>input</th>
                      <th>output</th>
                      <th>cache reads</th>
                      <th>total tokens</th>
                      <th>est. cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.daily.slice(-7).reverse().map((d, i) => {
                      const total = d.totalTokens || (d.inputTokens || 0) + (d.outputTokens || 0);
                      return (
                        <tr key={i}>
                          <td className="date-cell">{d.date || '—'}</td>
                          <td>{formatTokens(d.inputTokens)}</td>
                          <td>{formatTokens(d.outputTokens)}</td>
                          <td className="cache-cell">{formatTokens(d.cacheReadTokens || 0)}</td>
                          <td><strong>{formatTokens(total)}</strong></td>
                          <td className="cost-cell">{formatCost(d.totalCost)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </main>
      )}

      <footer className="footer">
        auto-refreshes every {REFRESH_MS / 1000}s · reads from ~/.claude/projects/ · est. costs use API pricing (not subscription billing)
      </footer>
    </div>
  );
}
