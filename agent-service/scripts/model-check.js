'use strict';

/**
 * Optional model ID check against OpenAI-compatible GET /models.
 * Uses local .env; never prints API key.
 *
 * Usage:
 *   node scripts/model-check.js
 *   node scripts/model-check.js --list-models
 */
const path = require('node:path');
const { loadConfig } = require('../src/config');

async function main() {
  const listModels = process.argv.includes('--list-models');
  const config = loadConfig({ envPath: path.join(__dirname, '..', '.env') });

  if (!config.llm.configured) {
    console.log(JSON.stringify({
      ok: false,
      reason: 'model_not_configured',
      hasBaseUrl: Boolean(config.llm.baseUrl),
      hasModel: Boolean(config.llm.model),
      hasApiKey: Boolean(config.llm.apiKey),
      hostname: config.llm.hostname,
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  let modelsUrl = config.llm.baseUrl.replace(/\/$/, '');
  if (modelsUrl.endsWith('/chat/completions')) {
    modelsUrl = modelsUrl.slice(0, -'/chat/completions'.length);
  }
  if (!modelsUrl.endsWith('/models')) {
    modelsUrl = `${modelsUrl}/models`;
  }

  let status = 0;
  let body = null;
  try {
    const res = await fetch(modelsUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${config.llm.apiKey}` },
    });
    status = res.status;
    body = await res.json().catch(() => null);
  } catch (err) {
    console.log(JSON.stringify({
      ok: false,
      reason: 'network_error',
      hostname: config.llm.hostname,
      message: err.message,
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  const ids = Array.isArray(body?.data)
    ? body.data.map((m) => m.id).filter(Boolean)
    : [];
  const configuredModel = config.llm.model;
  const found = ids.includes(configuredModel);

  const result = {
    ok: status === 200 && (ids.length === 0 || found),
    status,
    hostname: config.llm.hostname,
    configuredModel,
    foundInList: found,
    listCount: ids.length,
  };

  if (listModels) {
    result.modelIds = ids;
  }

  if (status === 401) {
    result.hint = 'API Key invalid or Authorization header mismatch';
  } else if (status === 404) {
    result.hint = 'Base URL /models path or model name may be wrong';
  } else if (status === 429) {
    result.hint = 'Rate limit or quota exceeded';
  } else if (status === 503) {
    result.hint = 'Upstream channel temporarily unavailable';
  } else if (ids.length > 0 && !found) {
    result.hint = 'LLM_MODEL is not in platform /models list; update to an exact ID';
    result.ok = false;
  }

  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}

main();
