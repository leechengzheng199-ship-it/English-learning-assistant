'use strict';

/**
 * Desensitized config flag check. Never prints secrets.
 * Usage: node scripts/config-check.js
 */
const path = require('node:path');
const { loadConfig, configFlags, publicConfigSummary } = require('../src/config');

const config = loadConfig({ envPath: path.join(__dirname, '..', '.env') });
const flags = configFlags(config);
const summary = publicConfigSummary(config);

console.log(JSON.stringify({ flags, summary }, null, 2));

const requiredOk =
  flags.hasModelBaseUrl &&
  flags.hasModelName &&
  flags.hasModelApiKey &&
  flags.hasServiceToken;

if (!requiredOk) {
  console.log('\nNote: model/token placeholders may still be empty. Fill .env locally when ready.');
  process.exitCode = 0;
}
