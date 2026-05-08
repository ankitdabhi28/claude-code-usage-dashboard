import { useState, useEffect, useCallback, useRef } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import "./App.css";

const REFRESH_MS = 900000;
const THEME_STORAGE_KEY = "ccusage-dashboard-theme";
const THEME_OPTIONS = ["light", "dark", "system"];
const FILTER_STORAGE_KEY = "ccusage-dashboard-filters";
const BUDGET_STORAGE_KEY = "ccusage-dashboard-budget";

const CHART_COLORS = {
  input: "var(--accent-primary)",
  output: "var(--accent-indigo)",
  grid: "var(--chart-grid)",
  axis: "var(--chart-axis)",
  tooltipBg: "var(--tooltip-bg)",
  tooltipBorder: "var(--tooltip-border)",
  bar: "var(--accent-primary)",
};

const MODEL_COLORS = {
  opus: "var(--accent-primary)",
  sonnet: "var(--accent-teal)",
  haiku: "var(--accent-green)",
  other: "var(--text-muted)",
};

function getModelColor(model = "") {
  const m = model.toLowerCase();
  if (m.includes("opus")) return MODEL_COLORS.opus;
  if (m.includes("sonnet")) return MODEL_COLORS.sonnet;
  if (m.includes("haiku")) return MODEL_COLORS.haiku;
  return MODEL_COLORS.other;
}

function formatTokens(n) {
  if (!n && n !== 0) return "—";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
  return String(n);
}

function formatCost(n) {
  if (!n && n !== 0) return "—";
  return "$" + Number(n).toFixed(4);
}

function parseNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function coalesce(...values) {
  return values.find(
    (value) => value !== undefined && value !== null && value !== "",
  );
}

function firstNumber(...values) {
  const value = values.find(
    (item) => item !== undefined && item !== null && item !== "",
  );
  return parseNumber(value);
}

function getSessionRows(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.sessions)) return data.sessions;
  if (Array.isArray(data?.session)) return data.session;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function getSessionId(row, index) {
  return String(
    coalesce(
      row.sessionId,
      row.session_id,
      row.id,
      row.conversationId,
      row.conversation_id,
      row.chatId,
      row.chat_id,
      `session-${index + 1}`,
    ),
  );
}

function shortId(id) {
  if (!id) return "unknown";
  return id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id;
}

function formatDateTime(value) {
  if (!value) return "unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 19);
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getProjectLabel(row) {
  const project = coalesce(
    row.project,
    row.projectName,
    row.projectPath,
    row.cwd,
    row.directory,
    row.path,
  );
  if (!project) return "unknown";
  const parts = String(project).split("/").filter(Boolean);
  return parts[parts.length - 1] || String(project);
}

// Date utility functions for time filtering
function getDateRange(preset) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (preset) {
    case "last7days":
      return {
        type: "preset",
        preset: "last7days",
        startDate: new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000),
        endDate: new Date(today.getTime() + 24 * 60 * 60 * 1000 - 1),
        label: "Last 7 days",
      };
    case "lastMonth":
      const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return {
        type: "preset",
        preset: "lastMonth",
        startDate: lastMonth,
        endDate: new Date(
          now.getFullYear(),
          now.getMonth(),
          0,
          23,
          59,
          59,
          999,
        ),
        label: lastMonth.toLocaleString("default", {
          month: "long",
          year: "numeric",
        }),
      };
    case "thisMonth":
      const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      return {
        type: "preset",
        preset: "thisMonth",
        startDate: thisMonth,
        endDate: new Date(
          now.getFullYear(),
          now.getMonth() + 1,
          0,
          23,
          59,
          59,
          999,
        ),
        label: thisMonth.toLocaleString("default", {
          month: "long",
          year: "numeric",
        }),
      };
    case "overall":
      return {
        type: "preset",
        preset: "overall",
        startDate: new Date(0),
        endDate: new Date(now.getTime() + 24 * 60 * 60 * 1000 - 1),
        label: "All time",
      };
    default:
      return {
        type: "preset",
        preset: "overall",
        startDate: new Date(0),
        endDate: new Date(now.getTime() + 24 * 60 * 60 * 1000 - 1),
        label: "All time",
      };
  }
}

function filterByDateRange(data, startDate, endDate, dateKey = "date") {
  if (!data || !Array.isArray(data)) return [];
  const start = startDate ? new Date(startDate) : new Date(0);
  const end = endDate ? new Date(endDate) : new Date();

  return data.filter((item) => {
    const itemDate = new Date(
      item[dateKey] || item.activity || item.lastActivity,
    );
    if (Number.isNaN(itemDate.getTime())) return false;
    // Set end date to end of day for inclusive filtering
    const endOfDay = new Date(end);
    endOfDay.setHours(23, 59, 59, 999);
    return itemDate >= start && itemDate <= endOfDay;
  });
}

function formatDateForInput(date) {
  if (!date) return "";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().split("T")[0];
}

function getPreviousPeriodRange(currentStart, currentEnd) {
  const start = new Date(currentStart);
  const end = new Date(currentEnd);
  const duration = end.getTime() - start.getTime();

  return {
    startDate: new Date(start.getTime() - duration),
    endDate: start,
    label: "Previous period",
  };
}

function exportToCSV(data, filename) {
  if (!data || data.length === 0) return;

  const headers = Object.keys(data[0]);
  const csvContent = [
    headers.join(","),
    ...data.map((row) =>
      headers
        .map((header) => {
          const value = row[header];
          if (value === null || value === undefined) return "";
          if (typeof value === "object") return JSON.stringify(value);
          return String(value).replace(/"/g, '""');
        })
        .join(","),
    ),
  ].join("\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function getModelLabel(row) {
  const direct = coalesce(row.model, row.modelName, row.model_name);
  if (direct) return String(direct).replace("claude-", "");
  const breakdowns = Array.isArray(row.modelBreakdowns)
    ? row.modelBreakdowns
    : [];
  if (breakdowns.length === 0) return "unknown";
  return breakdowns
    .slice(0, 2)
    .map((model) =>
      String(coalesce(model.modelName, model.model, "unknown")).replace(
        "claude-",
        "",
      ),
    )
    .join(", ");
}

function getModelBreakdowns(row) {
  if (Array.isArray(row.modelBreakdowns)) return row.modelBreakdowns;
  if (Array.isArray(row.models)) return row.models;
  if (row.models && typeof row.models === "object") {
    return Object.entries(row.models).map(([model, value]) =>
      typeof value === "object"
        ? { modelName: model, ...value }
        : { modelName: model, totalTokens: value },
    );
  }
  return [];
}

function normalizeSession(row, index) {
  const tokenCounts = row.tokenCounts || row.tokens || {};
  const input = firstNumber(
    row.inputTokens,
    row.input_tokens,
    row.input,
    tokenCounts.inputTokens,
    tokenCounts.input_tokens,
    tokenCounts.input,
  );
  const output = firstNumber(
    row.outputTokens,
    row.output_tokens,
    row.output,
    tokenCounts.outputTokens,
    tokenCounts.output_tokens,
    tokenCounts.output,
  );
  const cacheCreation = firstNumber(
    row.cacheCreationTokens,
    row.cache_creation_tokens,
    tokenCounts.cacheCreationTokens,
    tokenCounts.cache_creation_tokens,
  );
  const cacheRead = firstNumber(
    row.cacheReadTokens,
    row.cache_read_tokens,
    row.cacheReads,
    tokenCounts.cacheReadTokens,
    tokenCounts.cache_read_tokens,
    tokenCounts.cacheReads,
  );
  const total =
    parseNumber(
      coalesce(
        row.totalTokens,
        row.total_tokens,
        row.totalTokenCount,
        tokenCounts.totalTokens,
        tokenCounts.total_tokens,
      ),
    ) || input + output + cacheCreation + cacheRead;
  const cost = parseNumber(
    coalesce(
      row.totalCost,
      row.total_cost,
      row.costUSD,
      row.cost_usd,
      row.cost,
    ),
  );
  const activity = coalesce(
    row.lastActivity,
    row.lastActivityAt,
    row.updatedAt,
    row.endTime,
    row.startTime,
    row.date,
    row.timestamp,
  );
  const id = getSessionId(row, index);

  return {
    id,
    displayId: shortId(id),
    activity,
    input,
    output,
    cacheCreation,
    cacheRead,
    total,
    cost,
    model: getModelLabel(row),
    project: getProjectLabel(row),
    messageCount: parseNumber(
      coalesce(
        row.messageCount,
        row.messagesCount,
        row.requestCount,
        row.requests,
      ),
    ),
    modelBreakdowns: getModelBreakdowns(row),
  };
}

function getChatRows(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.chats)) return data.chats;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function normalizeChat(row, index) {
  const sessionId = String(
    coalesce(row.sessionId, row.id, row.chatId, `chat-${index + 1}`),
  );
  const models = Array.isArray(row.models) ? row.models : [];
  const tools = Array.isArray(row.tools) ? row.tools : [];
  return {
    sessionId,
    displayId: coalesce(row.displayId, shortId(sessionId)),
    projectLabel: coalesce(row.projectLabel, getProjectLabel(row)),
    projectPath: coalesce(row.projectPath, row.cwd, row.path, "unknown"),
    firstActivity: coalesce(row.firstActivity, row.startTime, row.date),
    lastActivity: coalesce(
      row.lastActivity,
      row.updatedAt,
      row.endTime,
      row.timestamp,
    ),
    messageCount: parseNumber(row.messageCount),
    userMessages: parseNumber(row.userMessages),
    assistantMessages: parseNumber(row.assistantMessages),
    toolUseCount: parseNumber(row.toolUseCount),
    toolResultCount: parseNumber(row.toolResultCount),
    inputTokens: parseNumber(row.inputTokens),
    outputTokens: parseNumber(row.outputTokens),
    cacheCreationTokens: parseNumber(row.cacheCreationTokens),
    cacheReadTokens: parseNumber(row.cacheReadTokens),
    totalTokens: parseNumber(row.totalTokens),
    estimatedCost: parseNumber(row.estimatedCost),
    models,
    tools,
    sourceFiles: Array.isArray(row.sourceFiles) ? row.sourceFiles : [],
    isSubagent: Boolean(row.isSubagent),
  };
}

function matchesChatFilters(chat, filters) {
  const project = filters.project.toLowerCase();
  const model = filters.model.toLowerCase();
  const search = filters.search.toLowerCase();
  const activity = chat.lastActivity ? new Date(chat.lastActivity) : null;

  if (project && chat.projectLabel !== filters.project) return false;
  if (model && !chat.models.some((item) => item.toLowerCase() === model))
    return false;
  if (filters.from && activity && activity < new Date(filters.from))
    return false;
  if (filters.to && activity && activity > new Date(`${filters.to}T23:59:59`))
    return false;
  if (search) {
    const haystack = [
      chat.sessionId,
      chat.projectLabel,
      chat.projectPath,
      ...chat.models,
      ...chat.tools.map((tool) => tool.name),
      ...chat.sourceFiles,
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(search)) return false;
  }
  return true;
}

function getUniqueOptions(rows, getValues) {
  return Array.from(new Set(rows.flatMap(getValues).filter(Boolean))).sort(
    (a, b) => a.localeCompare(b),
  );
}

function DetailMetric({ label, value, accent }) {
  return (
    <div className="detail-metric">
      <span className="detail-label">{label}</span>
      <strong style={accent ? { color: accent } : {}}>{value}</strong>
    </div>
  );
}

function ChatDrawer({ chat, onClose }) {
  if (!chat) return null;
  const tokenTotal = chat.totalTokens || 1;
  const topTools = chat.tools.slice(0, 10);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="session-drawer"
        onClick={(event) => event.stopPropagation()}
        aria-label="Chat metadata details"
      >
        <div className="drawer-header">
          <div>
            <span className="stat-label">metadata-only chat</span>
            <h2 className="drawer-title">{chat.displayId}</h2>
          </div>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close chat metadata"
          >
            x
          </button>
        </div>

        <div className="privacy-note">
          Transcript content is not parsed into this view.
        </div>

        <div className="drawer-meta">
          <span>{formatDateTime(chat.firstActivity)}</span>
          <span>{formatDateTime(chat.lastActivity)}</span>
          <span>{chat.projectLabel}</span>
          {chat.isSubagent && <span>subagent</span>}
        </div>

        <div className="detail-grid">
          <DetailMetric
            label="messages"
            value={formatTokens(chat.messageCount)}
            accent="var(--accent-teal)"
          />
          <DetailMetric
            label="tool uses"
            value={formatTokens(chat.toolUseCount)}
            accent="var(--accent-indigo)"
          />
          <DetailMetric
            label="total tokens"
            value={formatTokens(chat.totalTokens)}
          />
          <DetailMetric
            label="est. cost"
            value={formatCost(chat.estimatedCost)}
            accent="var(--accent-amber)"
          />
        </div>

        <div className="token-stack" aria-label="Chat token composition">
          <span
            className="token-segment token-input"
            style={{
              width: `${Math.max((chat.inputTokens / tokenTotal) * 100, chat.inputTokens ? 3 : 0)}%`,
            }}
          />
          <span
            className="token-segment token-output"
            style={{
              width: `${Math.max((chat.outputTokens / tokenTotal) * 100, chat.outputTokens ? 3 : 0)}%`,
            }}
          />
          <span
            className="token-segment token-cache"
            style={{
              width: `${Math.max(((chat.cacheReadTokens + chat.cacheCreationTokens) / tokenTotal) * 100, chat.cacheReadTokens + chat.cacheCreationTokens ? 3 : 0)}%`,
            }}
          />
        </div>

        <div className="drawer-section">
          <h3>Message metadata</h3>
          <div className="detail-list">
            <span>
              User messages <strong>{formatTokens(chat.userMessages)}</strong>
            </span>
            <span>
              Assistant messages{" "}
              <strong>{formatTokens(chat.assistantMessages)}</strong>
            </span>
            <span>
              Tool results <strong>{formatTokens(chat.toolResultCount)}</strong>
            </span>
            <span>
              Models seen <strong>{chat.models.length || "unknown"}</strong>
            </span>
          </div>
        </div>

        <div className="drawer-section">
          <h3>Models</h3>
          {chat.models.length > 0 ? (
            <div className="model-breakdown-list">
              {chat.models.map((model) => (
                <span key={model}>
                  <i style={{ background: getModelColor(model) }} />
                  {model.replace("claude-", "")}
                </span>
              ))}
            </div>
          ) : (
            <p className="drawer-empty">No model metadata available.</p>
          )}
        </div>

        <div className="drawer-section">
          <h3>Tools</h3>
          {topTools.length > 0 ? (
            <div className="model-breakdown-list">
              {topTools.map((tool) => (
                <span key={tool.name}>
                  <i style={{ background: "var(--accent-teal)" }} />
                  {tool.name}
                  <strong>{formatTokens(tool.count)}</strong>
                </span>
              ))}
            </div>
          ) : (
            <p className="drawer-empty">No tool-use metadata available.</p>
          )}
        </div>

        <div className="drawer-section">
          <h3>Identifiers</h3>
          <div className="identifier-list">
            <span>session id</span>
            <code>{chat.sessionId}</code>
            <span>project</span>
            <code>{chat.projectPath}</code>
            <span>source</span>
            <code>{chat.sourceFiles[0] || "unknown"}</code>
          </div>
        </div>
      </aside>
    </div>
  );
}

function SessionDrawer({ session, onClose }) {
  if (!session) return null;
  const tokenTotal = session.total || 1;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="session-drawer"
        onClick={(event) => event.stopPropagation()}
        aria-label="Session details"
      >
        <div className="drawer-header">
          <div>
            <span className="stat-label">session details</span>
            <h2 className="drawer-title">{session.displayId}</h2>
          </div>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close session details"
          >
            x
          </button>
        </div>

        <div className="drawer-meta">
          <span>{formatDateTime(session.activity)}</span>
          <span>{session.project}</span>
          <span>{session.model}</span>
        </div>

        <div className="detail-grid">
          <DetailMetric
            label="total tokens"
            value={formatTokens(session.total)}
            accent="var(--accent-teal)"
          />
          <DetailMetric
            label="est. cost"
            value={formatCost(session.cost)}
            accent="var(--accent-amber)"
          />
          <DetailMetric
            label="messages"
            value={
              session.messageCount
                ? formatTokens(session.messageCount)
                : "unknown"
            }
          />
          <DetailMetric
            label="cache reads"
            value={formatTokens(session.cacheRead)}
            accent="var(--accent-green)"
          />
        </div>

        <div className="token-stack" aria-label="Token composition">
          <span
            className="token-segment token-input"
            style={{
              width: `${Math.max((session.input / tokenTotal) * 100, session.input ? 3 : 0)}%`,
            }}
          />
          <span
            className="token-segment token-output"
            style={{
              width: `${Math.max((session.output / tokenTotal) * 100, session.output ? 3 : 0)}%`,
            }}
          />
          <span
            className="token-segment token-cache"
            style={{
              width: `${Math.max(((session.cacheRead + session.cacheCreation) / tokenTotal) * 100, session.cacheRead + session.cacheCreation ? 3 : 0)}%`,
            }}
          />
        </div>

        <div className="drawer-section">
          <h3>Token composition</h3>
          <div className="detail-list">
            <span>
              Input <strong>{formatTokens(session.input)}</strong>
            </span>
            <span>
              Output <strong>{formatTokens(session.output)}</strong>
            </span>
            <span>
              Cache creation{" "}
              <strong>{formatTokens(session.cacheCreation)}</strong>
            </span>
            <span>
              Cache reads <strong>{formatTokens(session.cacheRead)}</strong>
            </span>
          </div>
        </div>

        <div className="drawer-section">
          <h3>Model breakdown</h3>
          {session.modelBreakdowns.length > 0 ? (
            <div className="model-breakdown-list">
              {session.modelBreakdowns.slice(0, 6).map((model, index) => {
                const name = coalesce(
                  model.modelName,
                  model.model,
                  `model-${index + 1}`,
                );
                const tokens =
                  parseNumber(
                    coalesce(model.totalTokens, model.total_tokens),
                  ) ||
                  parseNumber(model.inputTokens) +
                    parseNumber(model.outputTokens) +
                    parseNumber(model.cacheReadTokens);
                return (
                  <span key={`${name}-${index}`}>
                    <i style={{ background: getModelColor(name) }} />
                    {String(name).replace("claude-", "")}
                    <strong>{formatTokens(tokens)}</strong>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="drawer-empty">
              No per-model data available for this session.
            </p>
          )}
        </div>

        <div className="drawer-section">
          <h3>Identifiers</h3>
          <div className="identifier-list">
            <span>session id</span>
            <code>{session.id}</code>
            <span>project</span>
            <code>{session.project}</code>
          </div>
        </div>
      </aside>
    </div>
  );
}

function useInterval(fn, ms) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  }, [fn]);
  useEffect(() => {
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

function getSystemTheme() {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getStoredTheme() {
  if (typeof window === "undefined") return "light";
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return THEME_OPTIONS.includes(stored) ? stored : "light";
}

function useThemeMode() {
  const [themeMode, setThemeMode] = useState(getStoredTheme);
  const [systemTheme, setSystemTheme] = useState(getSystemTheme);
  const resolvedTheme = themeMode === "system" ? systemTheme : themeMode;

  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (event) =>
      setSystemTheme(event.matches ? "dark" : "light");
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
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
      <span className="stat-value" style={accent ? { color: accent } : {}}>
        {value}
      </span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

function Pulse({ active }) {
  return (
    <span className={`pulse-dot ${active ? "pulse-active" : "pulse-idle"}`} />
  );
}

function ThemeToggle({ value, onChange }) {
  return (
    <div className="theme-toggle" role="group" aria-label="Theme">
      {THEME_OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          className={`theme-option ${value === option ? "theme-option-active" : ""}`}
          onClick={() => onChange(option)}
          aria-pressed={value === option}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function TimeFilter({ value, onChange }) {
  const [showCustom, setShowCustom] = useState(value.type === "custom");

  const handlePresetChange = (preset) => {
    const range = getDateRange(preset);
    onChange({ type: "preset", preset, ...range });
    setShowCustom(false);
  };

  const handleCustomChange = (field, dateValue) => {
    const date = dateValue ? new Date(dateValue) : null;
    onChange({
      type: "custom",
      preset: "custom",
      startDate: field === "startDate" ? date : value.startDate,
      endDate: field === "endDate" ? date : value.endDate,
      label: "Custom range",
    });
  };

  return (
    <div className="time-filter">
      <select
        value={value.type === "custom" ? "custom" : value.preset}
        onChange={(e) =>
          e.target.value === "custom"
            ? setShowCustom(true)
            : handlePresetChange(e.target.value)
        }
        className="filter-select"
        aria-label="Time range filter"
      >
        <option value="last7days">Last 7 days</option>
        <option value="lastMonth">Last month</option>
        <option value="thisMonth">This month</option>
        <option value="overall">All time</option>
        <option value="custom">Custom range</option>
      </select>

      {showCustom && (
        <div className="custom-date-range">
          <input
            type="date"
            value={formatDateForInput(value.startDate)}
            onChange={(e) => handleCustomChange("startDate", e.target.value)}
            className="date-input"
            aria-label="Start date"
          />
          <span className="date-separator">to</span>
          <input
            type="date"
            value={formatDateForInput(value.endDate)}
            onChange={(e) => handleCustomChange("endDate", e.target.value)}
            className="date-input"
            aria-label="End date"
          />
        </div>
      )}
    </div>
  );
}

export default function App() {
  const { themeMode, setThemeMode } = useThemeMode();
  const [daily, setDaily] = useState(null);
  const [blocks, setBlocks] = useState(null);
  const [monthly, setMonthly] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [chats, setChats] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [countdown, setCountdown] = useState(REFRESH_MS / 1000);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [selectedChatId, setSelectedChatId] = useState(null);
  const [chatFilters, setChatFilters] = useState({
    search: "",
    project: "",
    model: "",
    from: "",
    to: "",
  });

  // Time filter state
  const [timeFilter, setTimeFilter] = useState(() => {
    const stored = localStorage.getItem(FILTER_STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        // Migrate old format (start/end) to new format (startDate/endDate)
        if (parsed.start && !parsed.startDate) {
          localStorage.removeItem(FILTER_STORAGE_KEY);
          return getDateRange("last7days");
        }
        // Ensure it has type and preset
        if (!parsed.type || !parsed.preset) {
          localStorage.removeItem(FILTER_STORAGE_KEY);
          return getDateRange("last7days");
        }
        return parsed;
      } catch (e) {
        return getDateRange("last7days");
      }
    }
    return getDateRange("last7days");
  });

  // Project filter state
  const [projectFilter, setProjectFilter] = useState("");

  // Budget state
  const [budget, setBudget] = useState(() => {
    const stored = localStorage.getItem(BUDGET_STORAGE_KEY);
    return stored ? parseFloat(stored) : 0;
  });

  // Compare mode state
  const [compareMode, setCompareMode] = useState(false);

  const fetchAll = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [d, b, m, s, c, h] = await Promise.all([
        fetch("/api/daily").then((r) => r.json()),
        fetch("/api/blocks").then((r) => r.json()),
        fetch("/api/monthly").then((r) => r.json()),
        fetch("/api/session")
          .then((r) => r.json())
          .catch((e) => ({ ok: false, error: e.message })),
        fetch("/api/chats")
          .then((r) => r.json())
          .catch((e) => ({ ok: false, error: e.message })),
        fetch("/api/health").then((r) => r.json()),
      ]);
      // ccusage returns { daily: [...], totals: {} }, { blocks: [...] }, { monthly: [...], totals: {} }
      if (d.ok) setDaily(d.data); // d.data = { daily: [], totals: {} }
      if (b.ok) setBlocks(b.data); // b.data = { blocks: [] }
      if (m.ok) setMonthly(m.data); // m.data = { monthly: [], totals: {} }
      setSessions(s.ok ? s.data : { sessions: [], error: s.error });
      setChats(c.ok ? c.data : { chats: [], error: c.error });
      if (h.ok) setHealth(h);
      setLastRefresh(new Date());
      setCountdown(REFRESH_MS / 1000);
    } catch (e) {
      setError(
        "Cannot reach the API server. Make sure it is running on port 3001.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);
  useInterval(fetchAll, REFRESH_MS);

  // Persist filters and budget to localStorage
  useEffect(() => {
    localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(timeFilter));
  }, [timeFilter]);

  useEffect(() => {
    localStorage.setItem(BUDGET_STORAGE_KEY, String(budget));
  }, [budget]);

  // Countdown timer
  useEffect(() => {
    const id = setInterval(() => {
      setCountdown((c) => (c <= 1 ? REFRESH_MS / 1000 : c - 1));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // --- Derived chart data ---

  // Daily area chart: filtered by time range
  // ccusage JSON shape: { daily: [{date, inputTokens, outputTokens, totalCost, ...}], totals: {} }
  const dailyChartData = (() => {
    const rows = daily?.daily;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return [];
    const filtered = filterByDateRange(
      rows,
      timeFilter.startDate,
      timeFilter.endDate,
      "date",
    );
    return filtered.map((d) => ({
      date: d.date ? String(d.date).slice(5) : "?",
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
    const filtered = filterByDateRange(
      rows,
      timeFilter.startDate,
      timeFilter.endDate,
      "date",
    );
    const totals = {};
    filtered.forEach((d) => {
      const breakdowns = d.modelBreakdowns;
      if (!Array.isArray(breakdowns)) return;
      breakdowns.forEach((b) => {
        const key = b.modelName || "unknown";
        const tokens = (b.inputTokens || 0) + (b.outputTokens || 0);
        totals[key] = (totals[key] || 0) + tokens;
      });
    });
    return Object.entries(totals)
      .map(([name, value]) => ({ name, value }))
      .filter((d) => d.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  })();

  // 5-hour blocks bar chart
  // ccusage shape: { blocks: [{startTime, endTime, isActive, tokenCounts: {inputTokens, outputTokens, ...}, totalTokens, costUSD}] }
  const blocksChartData = (() => {
    const rows = blocks?.blocks;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return [];
    const filtered = filterByDateRange(
      rows,
      timeFilter.startDate,
      timeFilter.endDate,
      "startTime",
    );
    return filtered
      .filter((b) => !b.isGap)
      .map((b, i) => ({
        block: b.startTime ? b.startTime.slice(11, 16) : `#${i + 1}`,
        tokens:
          b.totalTokens ||
          (b.tokenCounts
            ? (b.tokenCounts.inputTokens || 0) +
              (b.tokenCounts.outputTokens || 0)
            : 0),
        cost: parseFloat(b.costUSD || 0),
        active: b.isActive || false,
      }));
  })();

  // Summary stats — aggregated from filtered time range
  const filteredStats = (() => {
    const rows = daily?.daily;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return null;
    const filtered = filterByDateRange(
      rows,
      timeFilter.startDate,
      timeFilter.endDate,
      "date",
    );
    if (filtered.length === 0) return null;

    const input = filtered.reduce((sum, d) => sum + (d.inputTokens || 0), 0);
    const output = filtered.reduce((sum, d) => sum + (d.outputTokens || 0), 0);
    const cost = filtered.reduce(
      (sum, d) => sum + parseFloat(d.totalCost || 0),
      0,
    );
    const cache = filtered.reduce(
      (sum, d) => sum + (d.cacheReadTokens || 0),
      0,
    );

    return {
      input,
      output,
      cost,
      cache,
      label: timeFilter.label,
    };
  })();

  // Monthly stats — use totals object for current month summary
  const monthlyStats = (() => {
    if (!monthly) return null;
    // Use the totals object (sum of all months) or last month entry
    const totals = monthly.totals;
    if (totals) {
      return {
        total:
          totals.totalTokens ||
          (totals.inputTokens || 0) + (totals.outputTokens || 0),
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

  // Cost projection based on current month usage
  const costProjection = (() => {
    const rows = daily?.daily;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return null;

    const now = new Date();
    const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentMonthData = filterByDateRange(
      rows,
      currentMonthStart,
      new Date(),
      "date",
    );

    if (currentMonthData.length === 0) return null;

    const daysInMonth = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      0,
    ).getDate();
    const daysElapsed = now.getDate();
    const totalCost = currentMonthData.reduce(
      (sum, d) => sum + parseFloat(d.totalCost || 0),
      0,
    );
    const dailyAverage = totalCost / daysElapsed;
    const projectedCost = dailyAverage * daysInMonth;

    return {
      currentCost: totalCost,
      projectedCost,
      dailyAverage,
      daysElapsed,
      daysInMonth,
      isOverBudget: budget > 0 && projectedCost > budget,
      percentOfBudget: budget > 0 ? (projectedCost / budget) * 100 : null,
    };
  })();

  // Comparison period data
  const comparisonData = (() => {
    if (!compareMode || !timeFilter.startDate || !timeFilter.endDate)
      return null;

    const rows = daily?.daily;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return null;

    // Ensure dates are valid
    const currentStart = new Date(timeFilter.startDate);
    const currentEnd = new Date(timeFilter.endDate);
    if (isNaN(currentStart.getTime()) || isNaN(currentEnd.getTime()))
      return null;

    const previousRange = getPreviousPeriodRange(
      timeFilter.startDate,
      timeFilter.endDate,
    );

    const currentData = filterByDateRange(
      rows,
      timeFilter.startDate,
      timeFilter.endDate,
      "date",
    );
    const previousData = filterByDateRange(
      rows,
      previousRange.startDate,
      previousRange.endDate,
      "date",
    );

    // Allow comparison even if one period has no data (show 0 for that period)
    if (currentData.length === 0 && previousData.length === 0) return null;

    const currentInput = currentData.reduce(
      (sum, d) => sum + (d.inputTokens || 0),
      0,
    );
    const currentOutput = currentData.reduce(
      (sum, d) => sum + (d.outputTokens || 0),
      0,
    );
    const currentCost = currentData.reduce(
      (sum, d) => sum + parseFloat(d.totalCost || 0),
      0,
    );

    const previousInput = previousData.reduce(
      (sum, d) => sum + (d.inputTokens || 0),
      0,
    );
    const previousOutput = previousData.reduce(
      (sum, d) => sum + (d.outputTokens || 0),
      0,
    );
    const previousCost = previousData.reduce(
      (sum, d) => sum + parseFloat(d.totalCost || 0),
      0,
    );

    const inputChange =
      previousInput > 0
        ? ((currentInput - previousInput) / previousInput) * 100
        : 0;
    const outputChange =
      previousOutput > 0
        ? ((currentOutput - previousOutput) / previousOutput) * 100
        : 0;
    const costChange =
      previousCost > 0
        ? ((currentCost - previousCost) / previousCost) * 100
        : 0;

    return {
      current: {
        input: currentInput,
        output: currentOutput,
        cost: currentCost,
        days: currentData.length,
      },
      previous: {
        input: previousInput,
        output: previousOutput,
        cost: previousCost,
        days: previousData.length,
      },
      changes: {
        input: inputChange,
        output: outputChange,
        cost: costChange,
      },
      previousRange,
    };
  })();

  const sessionRows = (() => {
    return getSessionRows(sessions)
      .filter(Boolean)
      .map(normalizeSession)
      .filter(
        (session) => session.total > 0 || session.cost > 0 || session.activity,
      )
      .filter((session) => {
        if (!projectFilter) return true;
        return session.project === projectFilter;
      })
      .sort((a, b) => b.total - a.total);
  })();

  const sessionStats = (() => {
    if (sessionRows.length === 0) return null;
    const totalTokens = sessionRows.reduce(
      (sum, session) => sum + session.total,
      0,
    );
    const totalCost = sessionRows.reduce(
      (sum, session) => sum + session.cost,
      0,
    );
    const largest = sessionRows[0];
    return {
      count: sessionRows.length,
      largest,
      averageTokens: totalTokens / sessionRows.length,
      totalCost,
    };
  })();

  const visibleSessionRows = sessionRows.slice(0, 25);
  const selectedSession = sessionRows.find(
    (session) => session.id === selectedSessionId,
  );
  const chatRows = (() => {
    return getChatRows(chats)
      .filter(Boolean)
      .map(normalizeChat)
      .filter(
        (chat) =>
          chat.messageCount > 0 || chat.toolUseCount > 0 || chat.lastActivity,
      )
      .sort((a, b) =>
        String(b.lastActivity || "").localeCompare(
          String(a.lastActivity || ""),
        ),
      );
  })();
  const filteredChatRows = chatRows.filter((chat) =>
    matchesChatFilters(chat, chatFilters),
  );
  const visibleChatRows = filteredChatRows.slice(0, 50);
  const selectedChat = chatRows.find(
    (chat) => chat.sessionId === selectedChatId,
  );
  const projectOptions = getUniqueOptions(chatRows, (chat) => [
    chat.projectLabel,
  ]);
  const modelOptions = getUniqueOptions(chatRows, (chat) => chat.models);
  const chatStats = (() => {
    if (chatRows.length === 0) return null;
    return {
      count: chatRows.length,
      filtered: filteredChatRows.length,
      messages: filteredChatRows.reduce(
        (sum, chat) => sum + chat.messageCount,
        0,
      ),
      tools: filteredChatRows.reduce((sum, chat) => sum + chat.toolUseCount, 0),
      tokens: filteredChatRows.reduce((sum, chat) => sum + chat.totalTokens, 0),
    };
  })();

  // Extract project options from session and chat data
  const allProjectOptions = (() => {
    const projects = new Set();
    sessionRows.forEach((s) => {
      if (s.project) projects.add(s.project);
    });
    chatRows.forEach((c) => {
      if (c.projectLabel) projects.add(c.projectLabel);
    });
    return Array.from(projects).sort((a, b) => a.localeCompare(b));
  })();

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-left">
          <img src="/claude-logo.svg" alt="Claude" className="claude-logo" />
          <div>
            <h1 className="header-title">Claude Code Usage Dashboard</h1>
            <p className="header-sub">Claude Code · live token monitor</p>
          </div>
        </div>
        <div className="header-right">
          <TimeFilter value={timeFilter} onChange={setTimeFilter} />
          <button
            type="button"
            className={`compare-toggle ${compareMode ? "compare-active" : ""}`}
            onClick={() => setCompareMode(!compareMode)}
            aria-label="Toggle comparison mode"
          >
            {compareMode ? "comparing" : "compare"}
          </button>
          {allProjectOptions.length > 0 && (
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="filter-select"
              aria-label="Filter by project"
            >
              <option value="">All projects</option>
              {allProjectOptions.map((project) => (
                <option key={project} value={project}>
                  {project}
                </option>
              ))}
            </select>
          )}
          <ThemeToggle value={themeMode} onChange={setThemeMode} />
          <Pulse active={!error} />
          <span className="refresh-label">
            {error
              ? "disconnected"
              : refreshing
                ? "updating…"
                : `next in ${countdown}s`}
          </span>
          <button
            className="refresh-btn"
            onClick={fetchAll}
            disabled={refreshing}
          >
            {refreshing ? "↻" : "⟳"} refresh
          </button>
        </div>
      </header>

      {/* Health bar */}
      {health && (
        <div className="health-bar">
          <span className="health-item">
            <span
              className={`health-dot ${health.ok ? "health-dot-ok" : "health-dot-error"}`}
            />
            ccusage {health.version || "ready"}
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
          <img src="/claude-logo.svg" alt="Claude" className="loading-logo" />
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
              label={`${filteredStats?.label || "selected"} — input tokens`}
              value={formatTokens(filteredStats?.input)}
              sub="prompt + context"
              accent="var(--accent-teal)"
            />
            <StatCard
              label={`${filteredStats?.label || "selected"} — output tokens`}
              value={formatTokens(filteredStats?.output)}
              sub="generated text"
              accent="var(--accent-indigo)"
            />
            <StatCard
              label={`${filteredStats?.label || "selected"} — cache reads`}
              value={formatTokens(filteredStats?.cache)}
              sub="saved tokens"
              accent="var(--accent-green)"
            />
            <StatCard
              label={`${filteredStats?.label || "selected"} — est. cost`}
              value={formatCost(filteredStats?.cost)}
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

          {/* Cost projection */}
          {costProjection && (
            <section className="stat-row">
              <StatCard
                label="monthly cost projection"
                value={formatCost(costProjection.projectedCost)}
                sub={`$${costProjection.dailyAverage.toFixed(4)}/day avg`}
                accent={
                  costProjection.isOverBudget
                    ? "var(--accent-red)"
                    : "var(--accent-teal)"
                }
              />
              <StatCard
                label="current month cost"
                value={formatCost(costProjection.currentCost)}
                sub={`${costProjection.daysElapsed}/${costProjection.daysInMonth} days`}
              />
              {budget > 0 && (
                <StatCard
                  label="budget status"
                  value={`${costProjection.percentOfBudget?.toFixed(1) || 0}%`}
                  sub={costProjection.isOverBudget ? "over budget" : "on track"}
                  accent={
                    costProjection.isOverBudget
                      ? "var(--accent-red)"
                      : "var(--accent-green)"
                  }
                />
              )}
              <div
                style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
              >
                <input
                  type="number"
                  value={budget || ""}
                  onChange={(e) => setBudget(parseFloat(e.target.value) || 0)}
                  placeholder="Set budget ($)"
                  className="budget-input"
                  style={{
                    padding: "0.5rem",
                    borderRadius: "4px",
                    border: "1px solid var(--chart-axis)",
                    background: "var(--tooltip-bg)",
                    color: "var(--chart-axis)",
                    fontSize: "14px",
                  }}
                />
              </div>
            </section>
          )}

          {/* Comparison mode */}
          {comparisonData && (
            <section className="stat-row">
              <StatCard
                label={`input tokens ${comparisonData.changes.input >= 0 ? "↑" : "↓"}`}
                value={`${comparisonData.changes.input >= 0 ? "+" : ""}${comparisonData.changes.input.toFixed(1)}%`}
                sub={`${formatTokens(comparisonData.previous.input)} → ${formatTokens(comparisonData.current.input)}`}
                accent={
                  comparisonData.changes.input >= 0
                    ? "var(--accent-amber)"
                    : "var(--accent-green)"
                }
              />
              <StatCard
                label={`output tokens ${comparisonData.changes.output >= 0 ? "↑" : "↓"}`}
                value={`${comparisonData.changes.output >= 0 ? "+" : ""}${comparisonData.changes.output.toFixed(1)}%`}
                sub={`${formatTokens(comparisonData.previous.output)} → ${formatTokens(comparisonData.current.output)}`}
                accent={
                  comparisonData.changes.output >= 0
                    ? "var(--accent-amber)"
                    : "var(--accent-green)"
                }
              />
              <StatCard
                label={`cost ${comparisonData.changes.cost >= 0 ? "↑" : "↓"}`}
                value={`${comparisonData.changes.cost >= 0 ? "+" : ""}${comparisonData.changes.cost.toFixed(1)}%`}
                sub={`${formatCost(comparisonData.previous.cost)} → ${formatCost(comparisonData.current.cost)}`}
                accent={
                  comparisonData.changes.cost >= 0
                    ? "var(--accent-amber)"
                    : "var(--accent-green)"
                }
              />
              <StatCard
                label="comparison period"
                value={`${comparisonData.previous.days} → ${comparisonData.current.days} days`}
                sub="previous → current"
              />
            </section>
          )}

          {sessionStats && (
            <section className="stat-row session-stat-row">
              <StatCard
                label="sessions tracked"
                value={formatTokens(sessionStats.count)}
                sub="ccusage session rows"
                accent="var(--accent-teal)"
              />
              <StatCard
                label="largest session"
                value={formatTokens(sessionStats.largest.total)}
                sub={sessionStats.largest.displayId}
                accent="var(--accent-indigo)"
              />
              <StatCard
                label="avg. tokens / session"
                value={formatTokens(sessionStats.averageTokens)}
                sub="top-heavy usage signal"
              />
              <StatCard
                label="session est. cost"
                value={formatCost(sessionStats.totalCost)}
                sub="from session endpoint"
                accent="var(--accent-amber)"
              />
            </section>
          )}

          {/* Charts row 1 */}
          <section className="charts-row">
            <div className="chart-card wide">
              <div className="chart-header">
                <h2 className="chart-title">
                  daily token usage{" "}
                  <span className="chart-badge">{timeFilter.label}</span>
                </h2>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart
                  data={dailyChartData}
                  margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="gInput" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor={CHART_COLORS.input}
                        stopOpacity={0.28}
                      />
                      <stop
                        offset="95%"
                        stopColor={CHART_COLORS.input}
                        stopOpacity={0}
                      />
                    </linearGradient>
                    <linearGradient id="gOutput" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor={CHART_COLORS.output}
                        stopOpacity={0.25}
                      />
                      <stop
                        offset="95%"
                        stopColor={CHART_COLORS.output}
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={CHART_COLORS.grid}
                  />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatTokens}
                  />
                  <Tooltip
                    contentStyle={{
                      background: CHART_COLORS.tooltipBg,
                      border: `1px solid ${CHART_COLORS.tooltipBorder}`,
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: CHART_COLORS.axis }}
                    formatter={(v, n) => [formatTokens(v), n]}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="input"
                    name="input"
                    stroke={CHART_COLORS.input}
                    fill="url(#gInput)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="output"
                    name="output"
                    stroke={CHART_COLORS.output}
                    fill="url(#gOutput)"
                    strokeWidth={2}
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="chart-card">
              <div className="chart-header">
                <h2 className="chart-title">
                  model split{" "}
                  <span className="chart-badge">{timeFilter.label}</span>
                </h2>
              </div>
              {modelPieData.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={200}>
                    <PieChart>
                      <Pie
                        data={modelPieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {modelPieData.map((entry, i) => (
                          <Cell key={i} fill={getModelColor(entry.name)} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: CHART_COLORS.tooltipBg,
                          border: `1px solid ${CHART_COLORS.tooltipBorder}`,
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                        formatter={(v, n) => [formatTokens(v), n]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pie-legend">
                    {modelPieData.map((d, i) => (
                      <div key={i} className="pie-legend-item">
                        <span
                          className="pie-dot"
                          style={{ background: getModelColor(d.name) }}
                        />
                        <span className="pie-name">
                          {d.name.replace("claude-", "").slice(0, 18)}
                        </span>
                        <span className="pie-val">{formatTokens(d.value)}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="no-data">
                  no model breakdown data yet — run ccusage with --breakdown
                  flag
                </div>
              )}
            </div>
          </section>

          {/* 5-hour blocks chart */}
          <section className="charts-row">
            <div className="chart-card full">
              <div className="chart-header">
                <h2 className="chart-title">
                  5-hour billing blocks{" "}
                  <span className="chart-badge">{timeFilter.label}</span>
                </h2>
              </div>
              {blocksChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart
                    data={blocksChartData}
                    margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={CHART_COLORS.grid}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="block"
                      tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={formatTokens}
                    />
                    <Tooltip
                      contentStyle={{
                        background: CHART_COLORS.tooltipBg,
                        border: `1px solid ${CHART_COLORS.tooltipBorder}`,
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                      formatter={(v, n) => [
                        n === "tokens" ? formatTokens(v) : formatCost(v),
                        n,
                      ]}
                    />
                    <Bar
                      dataKey="tokens"
                      name="tokens"
                      fill={CHART_COLORS.bar}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="no-data">
                  no billing block data available yet
                </div>
              )}
            </div>
          </section>

          {/* Session analytics */}
          <section className="table-section session-section">
            <div className="section-header">
              <h2 className="chart-title">
                session breakdown <span className="chart-badge">top 25</span>
              </h2>
              <span className="section-note">
                click a row for token composition
              </span>
              <button
                type="button"
                className="export-btn"
                onClick={() => {
                  const exportData = visibleSessionRows.map((s) => ({
                    sessionId: s.id,
                    displayId: s.displayId,
                    activity: s.activity,
                    project: s.project,
                    model: s.model,
                    input: s.input,
                    output: s.output,
                    cacheRead: s.cacheRead,
                    cacheCreation: s.cacheCreation,
                    total: s.total,
                    cost: s.cost,
                    messageCount: s.messageCount,
                  }));
                  exportToCSV(
                    exportData,
                    `sessions-${new Date().toISOString().split("T")[0]}.csv`,
                  );
                }}
              >
                export csv
              </button>
            </div>
            {visibleSessionRows.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table session-table">
                  <thead>
                    <tr>
                      <th>session</th>
                      <th>last activity</th>
                      <th>project</th>
                      <th>model</th>
                      <th>input</th>
                      <th>output</th>
                      <th>cache reads</th>
                      <th>total tokens</th>
                      <th>est. cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSessionRows.map((session) => (
                      <tr
                        key={session.id}
                        className="session-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedSessionId(session.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setSelectedSessionId(session.id);
                          }
                        }}
                      >
                        <td className="date-cell">{session.displayId}</td>
                        <td>{formatDateTime(session.activity)}</td>
                        <td className="text-cell">{session.project}</td>
                        <td className="text-cell">{session.model}</td>
                        <td>{formatTokens(session.input)}</td>
                        <td>{formatTokens(session.output)}</td>
                        <td className="cache-cell">
                          {formatTokens(session.cacheRead)}
                        </td>
                        <td>
                          <strong>{formatTokens(session.total)}</strong>
                        </td>
                        <td className="cost-cell">
                          {formatCost(session.cost)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="no-data">
                {sessions?.error
                  ? `session data unavailable: ${sessions.error}`
                  : "no session data available yet"}
              </div>
            )}
          </section>

          {/* Metadata-only chat explorer */}
          <section className="table-section chat-section">
            <div className="section-header">
              <h2 className="chart-title">
                chat explorer <span className="chart-badge">metadata only</span>
              </h2>
              <span className="privacy-chip">no transcript text</span>
              <button
                type="button"
                className="export-btn"
                onClick={() => {
                  const exportData = filteredChatRows.map((c) => ({
                    sessionId: c.sessionId,
                    displayId: c.displayId,
                    projectLabel: c.projectLabel,
                    projectPath: c.projectPath,
                    firstActivity: c.firstActivity,
                    lastActivity: c.lastActivity,
                    messageCount: c.messageCount,
                    userMessages: c.userMessages,
                    assistantMessages: c.assistantMessages,
                    toolUseCount: c.toolUseCount,
                    toolResultCount: c.toolResultCount,
                    inputTokens: c.inputTokens,
                    outputTokens: c.outputTokens,
                    cacheCreationTokens: c.cacheCreationTokens,
                    cacheReadTokens: c.cacheReadTokens,
                    totalTokens: c.totalTokens,
                    estimatedCost: c.estimatedCost,
                    models: c.models.join(", "),
                    tools: c.tools
                      .map((t) => `${t.name} (${t.count})`)
                      .join(", "),
                    sourceFiles: c.sourceFiles.join(", "),
                    isSubagent: c.isSubagent,
                  }));
                  exportToCSV(
                    exportData,
                    `chats-${new Date().toISOString().split("T")[0]}.csv`,
                  );
                }}
              >
                export csv
              </button>
            </div>

            <div className="chat-filters">
              <input
                type="search"
                value={chatFilters.search}
                onChange={(event) =>
                  setChatFilters((filters) => ({
                    ...filters,
                    search: event.target.value,
                  }))
                }
                placeholder="Search id, project, model, tool, source path"
                aria-label="Search chat metadata"
              />
              <select
                value={chatFilters.project}
                onChange={(event) =>
                  setChatFilters((filters) => ({
                    ...filters,
                    project: event.target.value,
                  }))
                }
                aria-label="Filter by project"
              >
                <option value="">All projects</option>
                {projectOptions.map((project) => (
                  <option key={project} value={project}>
                    {project}
                  </option>
                ))}
              </select>
              <select
                value={chatFilters.model}
                onChange={(event) =>
                  setChatFilters((filters) => ({
                    ...filters,
                    model: event.target.value,
                  }))
                }
                aria-label="Filter by model"
              >
                <option value="">All models</option>
                {modelOptions.map((model) => (
                  <option key={model} value={model}>
                    {model.replace("claude-", "")}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={chatFilters.from}
                onChange={(event) =>
                  setChatFilters((filters) => ({
                    ...filters,
                    from: event.target.value,
                  }))
                }
                aria-label="Filter chats from date"
              />
              <input
                type="date"
                value={chatFilters.to}
                onChange={(event) =>
                  setChatFilters((filters) => ({
                    ...filters,
                    to: event.target.value,
                  }))
                }
                aria-label="Filter chats to date"
              />
              <button
                type="button"
                className="clear-filters-btn"
                onClick={() =>
                  setChatFilters({
                    search: "",
                    project: "",
                    model: "",
                    from: "",
                    to: "",
                  })
                }
              >
                clear
              </button>
            </div>

            {chatStats && (
              <div className="chat-summary-strip">
                <span>
                  <strong>{formatTokens(chatStats.filtered)}</strong> chats
                </span>
                <span>
                  <strong>{formatTokens(chatStats.messages)}</strong> messages
                </span>
                <span>
                  <strong>{formatTokens(chatStats.tools)}</strong> tool uses
                </span>
                <span>
                  <strong>{formatTokens(chatStats.tokens)}</strong> tokens
                </span>
              </div>
            )}

            {visibleChatRows.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table chat-table">
                  <thead>
                    <tr>
                      <th>chat</th>
                      <th>last activity</th>
                      <th>project</th>
                      <th>models</th>
                      <th>messages</th>
                      <th>tools</th>
                      <th>total tokens</th>
                      <th>source files</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleChatRows.map((chat) => (
                      <tr
                        key={chat.sessionId}
                        className="session-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedChatId(chat.sessionId)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setSelectedChatId(chat.sessionId);
                          }
                        }}
                      >
                        <td className="date-cell">{chat.displayId}</td>
                        <td>{formatDateTime(chat.lastActivity)}</td>
                        <td className="text-cell">{chat.projectLabel}</td>
                        <td className="text-cell">
                          {chat.models
                            .map((model) => model.replace("claude-", ""))
                            .join(", ") || "unknown"}
                        </td>
                        <td>{formatTokens(chat.messageCount)}</td>
                        <td>{formatTokens(chat.toolUseCount)}</td>
                        <td>
                          <strong>{formatTokens(chat.totalTokens)}</strong>
                        </td>
                        <td className="text-cell">
                          {formatTokens(chat.sourceFiles.length)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="no-data">
                {chats?.error
                  ? `chat metadata unavailable: ${chats.error}`
                  : "no chat metadata matches the current filters"}
              </div>
            )}
          </section>

          {/* Raw daily table */}
          {daily?.daily &&
            Array.isArray(daily.daily) &&
            daily.daily.length > 0 && (
              <section className="table-section">
                <div className="section-header">
                  <h2 className="chart-title">
                    daily breakdown{" "}
                    <span className="chart-badge">{timeFilter.label}</span>
                  </h2>
                  <button
                    type="button"
                    className="export-btn"
                    onClick={() => {
                      const filtered = filterByDateRange(
                        daily.daily,
                        timeFilter.startDate,
                        timeFilter.endDate,
                        "date",
                      );
                      const exportData = filtered.reverse().map((d) => ({
                        date: d.date,
                        input: d.inputTokens,
                        output: d.outputTokens,
                        cacheReads: d.cacheReadTokens || 0,
                        totalTokens:
                          d.totalTokens ||
                          (d.inputTokens || 0) + (d.outputTokens || 0),
                        cost: d.totalCost,
                      }));
                      exportToCSV(
                        exportData,
                        `daily-breakdown-${new Date().toISOString().split("T")[0]}.csv`,
                      );
                    }}
                  >
                    export csv
                  </button>
                </div>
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
                      {filterByDateRange(
                        daily.daily,
                        timeFilter.startDate,
                        timeFilter.endDate,
                        "date",
                      )
                        .reverse()
                        .map((d, i) => {
                          const total =
                            d.totalTokens ||
                            (d.inputTokens || 0) + (d.outputTokens || 0);
                          return (
                            <tr key={i}>
                              <td className="date-cell">{d.date || "—"}</td>
                              <td>{formatTokens(d.inputTokens)}</td>
                              <td>{formatTokens(d.outputTokens)}</td>
                              <td className="cache-cell">
                                {formatTokens(d.cacheReadTokens || 0)}
                              </td>
                              <td>
                                <strong>{formatTokens(total)}</strong>
                              </td>
                              <td className="cost-cell">
                                {formatCost(d.totalCost)}
                              </td>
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
        auto-refreshes every {REFRESH_MS / 1000}s · reads from
        ~/.claude/projects/ · est. costs use API pricing (not subscription
        billing)
      </footer>
      <SessionDrawer
        session={selectedSession}
        onClose={() => setSelectedSessionId(null)}
      />
      <ChatDrawer chat={selectedChat} onClose={() => setSelectedChatId(null)} />
    </div>
  );
}
