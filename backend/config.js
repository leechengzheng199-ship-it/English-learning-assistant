'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function loadDotEnv(filePath = path.join(ROOT, '.env')) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

function loadConfig() {
  loadDotEnv();
  const port = Number(process.env.PORT || 3100);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid PORT');
  }
  const timeoutMs = Number(process.env.AGENT_SERVICE_TIMEOUT_MS || 60000);
  return {
    root: ROOT,
    host: '127.0.0.1',
    port,
    nodeEnv: process.env.NODE_ENV || 'development',
    isProd: process.env.NODE_ENV === 'production',
    agentServiceUrl: (process.env.AGENT_SERVICE_URL || 'http://127.0.0.1:3200').replace(/\/$/, ''),
    agentServiceToken: (process.env.AGENT_SERVICE_TOKEN || '').trim(),
    agentProjectId: process.env.AGENT_PROJECT_ID || 'english-web-workbuddy',
    agentId: process.env.AGENT_ID || 'english-learning-assistant',
    agentTimeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 60000,
    sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 14),
    dataDir: path.join(ROOT, 'data'),
    dbPath: path.join(ROOT, 'data', 'local-db.json'),
    wordsPath: path.join(ROOT, 'data', 'words.json'),
    banksDir: path.join(ROOT, 'data', 'banks'),
    publicDir: path.join(ROOT, 'public'),
  };
}

module.exports = { loadConfig, ROOT };
