const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');

const app = express();
const PORT = 3001;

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
