const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3001;
const CLAUDE_PROJECTS_DIR = path.join(process.env.HOME || '', '.claude', 'projects');

app.use(cors());
app.use(express.json());

function runCcusage(command) {
  return new Promise((resolve, reject) => {
    exec(command, { timeout: 30000 }, (error, stdout, stderr) => {
      if (error && !stdout) {
        reject(new Error(stderr || error.message));
        return;
      }
      try {
        const data = JSON.parse(stdout);
        resolve(data);
      } catch (e) {
        reject(new Error('Failed to parse ccusage output: ' + stdout.slice(0, 200)));
      }
    });
  });
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function shortProjectLabel(projectPath = '') {
  const parts = String(projectPath).split(path.sep).filter(Boolean);
  return parts[parts.length - 1] || 'unknown';
}

function decodeProjectFolder(folder = '') {
  if (!folder.startsWith('-')) return folder || 'unknown';
  return '/' + folder.slice(1).split('-').filter(Boolean).join('/');
}

async function findJsonlFiles(dir) {
  const files = [];
  let entries = [];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return files;
    throw err;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await findJsonlFiles(fullPath);
      files.push(...nested);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push(fullPath);
    }
  }
  return files;
}

function createChatRecord(sessionId, filePath) {
  const relativePath = path.relative(CLAUDE_PROJECTS_DIR, filePath);
  const projectFolder = relativePath.split(path.sep)[0] || '';
  const fallbackProjectPath = decodeProjectFolder(projectFolder);
  return {
    sessionId,
    displayId: sessionId.length > 18 ? `${sessionId.slice(0, 8)}…${sessionId.slice(-6)}` : sessionId,
    projectPath: fallbackProjectPath,
    projectLabel: shortProjectLabel(fallbackProjectPath),
    firstActivity: null,
    lastActivity: null,
    messageCount: 0,
    userMessages: 0,
    assistantMessages: 0,
    toolUseCount: 0,
    toolResultCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheReadTokens: 0,
    totalTokens: 0,
    estimatedCost: 0,
    models: new Set(),
    tools: new Map(),
    sourceFiles: new Set([filePath]),
    isSubagent: filePath.includes(`${path.sep}subagents${path.sep}`),
  };
}

function addTimestamp(chat, timestamp) {
  if (!timestamp) return;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return;
  const time = date.toISOString();
  if (!chat.firstActivity || time < chat.firstActivity) chat.firstActivity = time;
  if (!chat.lastActivity || time > chat.lastActivity) chat.lastActivity = time;
}

function addTool(chat, name) {
  const safeName = String(name || 'unknown');
  chat.toolUseCount += 1;
  chat.tools.set(safeName, (chat.tools.get(safeName) || 0) + 1);
}

function collectToolsFromContent(chat, content) {
  if (!Array.isArray(content)) return;
  content.forEach(item => {
    if (!item || typeof item !== 'object') return;
    if (item.type === 'tool_use') addTool(chat, item.name);
    if (item.type === 'tool_result') chat.toolResultCount += 1;
  });
}

function addUsage(chat, usage = {}) {
  chat.inputTokens += toNumber(usage.input_tokens);
  chat.outputTokens += toNumber(usage.output_tokens);
  chat.cacheCreationTokens += toNumber(usage.cache_creation_input_tokens || usage.cache_creation);
  chat.cacheReadTokens += toNumber(usage.cache_read_input_tokens);
}

function applyLineToChat(chat, row) {
  if (row.cwd && typeof row.cwd === 'string') {
    chat.projectPath = row.cwd;
    chat.projectLabel = shortProjectLabel(row.cwd);
  }
  addTimestamp(chat, row.timestamp);

  const message = row.message && typeof row.message === 'object' ? row.message : null;
  const role = message?.role || row.type;
  if (role === 'user' || role === 'assistant') chat.messageCount += 1;
  if (role === 'user') chat.userMessages += 1;
  if (role === 'assistant') chat.assistantMessages += 1;
  if (message?.model) chat.models.add(String(message.model));
  if (message?.usage) addUsage(chat, message.usage);
  collectToolsFromContent(chat, message?.content);
}

async function readChatMetadata() {
  const files = await findJsonlFiles(CLAUDE_PROJECTS_DIR);
  const chats = new Map();
  let rowsParsed = 0;
  let rowsSkipped = 0;

  for (const filePath of files) {
    let text = '';
    try {
      text = await fs.promises.readFile(filePath, 'utf8');
    } catch (err) {
      rowsSkipped += 1;
      continue;
    }

    const fallbackSessionId = path.basename(filePath, '.jsonl');
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch (err) {
        rowsSkipped += 1;
        continue;
      }
      rowsParsed += 1;
      const sessionId = String(row.sessionId || fallbackSessionId);
      if (!chats.has(sessionId)) chats.set(sessionId, createChatRecord(sessionId, filePath));
      const chat = chats.get(sessionId);
      chat.sourceFiles.add(filePath);
      if (filePath.includes(`${path.sep}subagents${path.sep}`)) chat.isSubagent = true;
      applyLineToChat(chat, row);
    }
  }

  const items = Array.from(chats.values()).map(chat => {
    const totalTokens = chat.inputTokens + chat.outputTokens + chat.cacheCreationTokens + chat.cacheReadTokens;
    return {
      sessionId: chat.sessionId,
      displayId: chat.displayId,
      projectPath: chat.projectPath,
      projectLabel: chat.projectLabel,
      firstActivity: chat.firstActivity,
      lastActivity: chat.lastActivity,
      messageCount: chat.messageCount,
      userMessages: chat.userMessages,
      assistantMessages: chat.assistantMessages,
      toolUseCount: chat.toolUseCount,
      toolResultCount: chat.toolResultCount,
      inputTokens: chat.inputTokens,
      outputTokens: chat.outputTokens,
      cacheCreationTokens: chat.cacheCreationTokens,
      cacheReadTokens: chat.cacheReadTokens,
      totalTokens,
      estimatedCost: chat.estimatedCost,
      models: Array.from(chat.models).sort(),
      tools: Array.from(chat.tools.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      sourceFiles: Array.from(chat.sourceFiles).filter(Boolean).sort(),
      isSubagent: chat.isSubagent,
    };
  }).sort((a, b) => String(b.lastActivity || '').localeCompare(String(a.lastActivity || '')));

  return { items, filesScanned: files.length, rowsParsed, rowsSkipped };
}

function applyChatFilters(chats, query) {
  const project = String(query.project || '').toLowerCase();
  const model = String(query.model || '').toLowerCase();
  const q = String(query.q || '').toLowerCase();
  const from = query.from ? new Date(query.from) : null;
  const to = query.to ? new Date(query.to) : null;

  return chats.filter(chat => {
    const activity = chat.lastActivity ? new Date(chat.lastActivity) : null;
    if (project && !String(chat.projectLabel).toLowerCase().includes(project) && !String(chat.projectPath).toLowerCase().includes(project)) return false;
    if (model && !chat.models.some(item => item.toLowerCase().includes(model))) return false;
    if (from && activity && activity < from) return false;
    if (to && activity && activity > to) return false;
    if (q) {
      const haystack = [
        chat.sessionId,
        chat.projectLabel,
        chat.projectPath,
        ...chat.models,
        ...chat.tools.map(tool => tool.name),
        ...chat.sourceFiles,
      ].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function buildChatFacets(chats) {
  const projects = new Map();
  const models = new Map();
  chats.forEach(chat => {
    projects.set(chat.projectLabel, (projects.get(chat.projectLabel) || 0) + 1);
    chat.models.forEach(model => models.set(model, (models.get(model) || 0) + 1));
  });
  const toFacet = ([name, count]) => ({ name, count });
  return {
    projects: Array.from(projects.entries()).map(toFacet).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    models: Array.from(models.entries()).map(toFacet).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

// Daily breakdown — per model token usage
app.get('/api/daily', async (req, res) => {
  try {
    const data = await runCcusage('npx ccusage@latest daily --breakdown --json');
    res.json({ ok: true, data, timestamp: Date.now() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Monthly summary
app.get('/api/monthly', async (req, res) => {
  try {
    const data = await runCcusage('npx ccusage@latest monthly --json');
    res.json({ ok: true, data, timestamp: Date.now() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 5-hour billing blocks
app.get('/api/blocks', async (req, res) => {
  try {
    const data = await runCcusage('npx ccusage@latest blocks --json');
    res.json({ ok: true, data, timestamp: Date.now() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Session breakdown
app.get('/api/session', async (req, res) => {
  try {
    const data = await runCcusage('npx ccusage@latest session --json');
    res.json({ ok: true, data, timestamp: Date.now() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Metadata-only chat explorer. This endpoint intentionally never returns prompt,
// assistant, summary, snapshot, tool input, or raw JSONL content.
app.get('/api/chats', async (req, res) => {
  try {
    const metadata = await readChatMetadata();
    const filtered = applyChatFilters(metadata.items, req.query);
    res.json({
      ok: true,
      data: {
        chats: filtered,
        total: metadata.items.length,
        returned: filtered.length,
        filesScanned: metadata.filesScanned,
        rowsParsed: metadata.rowsParsed,
        rowsSkipped: metadata.rowsSkipped,
        facets: buildChatFacets(metadata.items),
        privacy: 'metadata-only',
      },
      timestamp: Date.now()
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Health check — verify ccusage is available
app.get('/api/health', (req, res) => {
  exec('npx ccusage@latest --version', (err, stdout) => {
    res.json({
      ok: !err,
      version: stdout.trim(),
      logsPath: process.env.HOME + '/.claude/projects/'
    });
  });
});

app.listen(PORT, () => {
  console.log(`ccusage API server running at http://localhost:${PORT}`);
});
