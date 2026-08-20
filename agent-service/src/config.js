'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

function parseBool(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  const s = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  throw new Error(`Invalid boolean value: ${value}`);
}

function parsePort(value, defaultPort) {
  const raw = value === undefined || value === '' ? defaultPort : value;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`Invalid AGENT_PORT: ${value}`);
  }
  return n;
}

function parsePositiveInt(value, defaultValue, name) {
  const raw = value === undefined || value === '' ? defaultValue : value;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`Invalid ${name}: ${value}`);
  }
  return n;
}

/**
 * Load .env file into process.env without overriding existing values.
 */
function loadDotEnv(filePath = path.join(ROOT, '.env')) {
  if (!fs.existsSync(filePath)) return { loaded: false, path: filePath };
  const text = fs.readFileSync(filePath, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
  return { loaded: true, path: filePath };
}

function parseImaSources(env) {
  const sources = [];
  const multi = (env.IMA_KNOWLEDGE_SOURCES || '').trim();
  if (multi) {
    let parsed;
    try {
      parsed = JSON.parse(multi);
    } catch (err) {
      throw new Error(`IMA_KNOWLEDGE_SOURCES must be valid JSON: ${err.message}`);
    }
    if (!Array.isArray(parsed)) {
      throw new Error('IMA_KNOWLEDGE_SOURCES must be a JSON array');
    }
    for (const item of parsed) {
      if (!item || typeof item !== 'object') {
        throw new Error('IMA_KNOWLEDGE_SOURCES items must be objects');
      }
      const id = item.id;
      const knowledgeBaseId = item.knowledgeBaseId;
      if (!id || !knowledgeBaseId) {
        throw new Error('IMA_KNOWLEDGE_SOURCES items require id and knowledgeBaseId');
      }
      sources.push({ id: String(id), knowledgeBaseId: String(knowledgeBaseId) });
    }
  }

  const singleId = (env.IMA_KNOWLEDGE_SOURCE_ID || '').trim();
  const singleKb = (env.IMA_KNOWLEDGE_BASE_ID || '').trim();
  if (singleId && singleKb) {
    if (!sources.some((s) => s.id === singleId)) {
      sources.push({ id: singleId, knowledgeBaseId: singleKb });
    }
  }

  return sources;
}

function hostnameOf(urlString) {
  if (!urlString) return null;
  try {
    return new URL(urlString).hostname;
  } catch {
    return null;
  }
}

const PLACEHOLDER_RE = /^(replace|your-|changeme|todo|xxx|example\.|placeholder)/i;

function isRealSecret(value) {
  if (!value || typeof value !== 'string') return false;
  const v = value.trim();
  if (!v) return false;
  if (PLACEHOLDER_RE.test(v)) return false;
  if (v.includes('example.com') || v.includes('.example')) return false;
  return true;
}

function loadConfig(options = {}) {
  if (!options.skipDotEnv) {
    loadDotEnv(options.envPath || path.join(ROOT, '.env'));
  }
  const env = options.env || process.env;

  const port = parsePort(env.AGENT_PORT, 3200);
  const serviceToken = (env.AGENT_SERVICE_TOKEN || '').trim();
  const llmBaseUrl = (env.LLM_BASE_URL || '').trim();
  const llmModel = (env.LLM_MODEL || '').trim();
  const llmApiKey = (env.LLM_API_KEY || '').trim();

  const imaEnabled = parseBool(env.IMA_ENABLED, false);
  const imaClientId = (env.IMA_CLIENT_ID || '').trim();
  const imaApiKey = (env.IMA_API_KEY || '').trim();
  const imaSources = parseImaSources(env);
  const imaTimeoutMs = parsePositiveInt(env.IMA_KNOWLEDGE_TIMEOUT_MS, 12000, 'IMA_KNOWLEDGE_TIMEOUT_MS');
  const imaExcerptChars = parsePositiveInt(env.IMA_KNOWLEDGE_EXCERPT_CHARS, 3200, 'IMA_KNOWLEDGE_EXCERPT_CHARS');

  const hasModel = isRealSecret(llmBaseUrl) && isRealSecret(llmModel) && isRealSecret(llmApiKey)
    && !llmModel.startsWith('your-');
  const realImaSources = imaSources.filter((s) => isRealSecret(s.knowledgeBaseId) && !String(s.knowledgeBaseId).startsWith('your-'));
  const imaConfigured = Boolean(
    isRealSecret(imaClientId) && isRealSecret(imaApiKey) && realImaSources.length > 0
  );

  return {
    root: ROOT,
    host: '127.0.0.1',
    port,
    serviceToken,
    hasServiceToken: isRealSecret(serviceToken),
    llm: {
      baseUrl: llmBaseUrl,
      model: llmModel,
      apiKey: llmApiKey,
      configured: hasModel,
      hostname: hostnameOf(llmBaseUrl),
    },
    ima: {
      enabled: imaEnabled,
      clientId: imaClientId,
      apiKey: imaApiKey,
      sources: imaSources,
      timeoutMs: imaTimeoutMs,
      excerptChars: imaExcerptChars,
      configured: imaConfigured,
      // active becomes true when provider is ready (task 5)
      active: false,
    },
    mode: hasModel ? 'model-ready' : 'local-preview',
  };
}

/** Desensitized summary safe for /health and logs. */
function publicConfigSummary(config) {
  return {
    mode: config.mode,
    host: config.host,
    port: config.port,
    hasServiceToken: config.hasServiceToken,
    model: {
      configured: config.llm.configured,
      hostname: config.llm.configured ? config.llm.hostname : (config.llm.hostname && !String(config.llm.hostname).includes('example') ? config.llm.hostname : null),
      model: config.llm.configured ? config.llm.model : null,
      hasApiKey: isRealSecret(config.llm.apiKey),
    },
    knowledgeSources: [
      {
        type: 'ima',
        enabled: config.ima.enabled,
        configured: config.ima.configured,
        active: config.ima.active,
        sources: config.ima.sources.map((s) => ({ id: s.id })),
      },
    ],
  };
}

function configFlags(config) {
  return {
    hasModelBaseUrl: isRealSecret(config.llm.baseUrl),
    hasModelName: isRealSecret(config.llm.model) && !String(config.llm.model).startsWith('your-'),
    hasModelApiKey: isRealSecret(config.llm.apiKey),
    imaEnabled: config.ima.enabled,
    hasImaClientId: isRealSecret(config.ima.clientId),
    hasImaApiKey: isRealSecret(config.ima.apiKey),
    imaSourceCount: config.ima.sources.filter((s) => isRealSecret(s.knowledgeBaseId)).length,
    hasServiceToken: config.hasServiceToken,
  };
}

module.exports = {
  ROOT,
  loadDotEnv,
  loadConfig,
  publicConfigSummary,
  configFlags,
  parseBool,
  parsePort,
  parseImaSources,
  isRealSecret,
};
