'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { loadConfig, publicConfigSummary } = require('./src/config');
const { createAgentRegistry } = require('./src/agent-registry');
const { createSkillLoader } = require('./src/skill-loader');
const { createKnowledgeStore } = require('./src/knowledge-store');
const { createAgentRunner } = require('./src/agent-runner');

const MAX_BODY = 512 * 1024;

const config = loadConfig();
const agentsDir = path.join(config.root, 'agents');
const skillsDir = path.join(config.root, 'skills');

const agentRegistry = createAgentRegistry(agentsDir);
const skillLoader = createSkillLoader(skillsDir);
const knowledgeStore = createKnowledgeStore(config);
const agentRunner = createAgentRunner({
  config,
  agentRegistry,
  skillLoader,
  knowledgeStore,
});

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function ok(data) {
  return { ok: true, data };
}

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

function requireInternalToken(req) {
  const header = req.headers['x-agent-service-workbuddy-token'];
  const expected = config.serviceToken;
  if (!expected || !config.hasServiceToken) {
    return { ok: false, status: 503, code: 'token_not_configured', message: 'Service token not configured' };
  }
  if (typeof header !== 'string' || !header) {
    return { ok: false, status: 401, code: 'unauthorized', message: 'Missing service token' };
  }
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    return { ok: false, status: 401, code: 'unauthorized', message: 'Invalid service token' };
  }
  if (!crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, code: 'unauthorized', message: 'Invalid service token' };
  }
  return { ok: true };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Request body too large'), { code: 'payload_too_large', status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${config.host}:${config.port}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      const summary = publicConfigSummary(config);
      const knowledge = knowledgeStore.status();
      return sendJson(res, 200, ok({
        service: 'agent-service-workbuddy',
        ...summary,
        agentCount: agentRegistry.size(),
        skillCount: skillLoader.size(),
        knowledgeSources: [knowledge],
      }));
    }

    if (req.method === 'GET' && url.pathname === '/v1/agents') {
      const auth = requireInternalToken(req);
      if (!auth.ok) return sendJson(res, auth.status, fail(auth.code, auth.message));
      return sendJson(res, 200, ok({ agents: agentRegistry.listPublic() }));
    }

    if (req.method === 'GET' && url.pathname === '/v1/skills') {
      const auth = requireInternalToken(req);
      if (!auth.ok) return sendJson(res, auth.status, fail(auth.code, auth.message));
      return sendJson(res, 200, ok({ skills: skillLoader.listPublic() }));
    }

    if (req.method === 'POST' && url.pathname === '/v1/runs') {
      const auth = requireInternalToken(req);
      if (!auth.ok) return sendJson(res, auth.status, fail(auth.code, auth.message));

      let raw;
      try {
        raw = await readBody(req);
      } catch (err) {
        return sendJson(res, err.status || 400, fail(err.code || 'bad_request', err.message));
      }

      let body;
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return sendJson(res, 400, fail('invalid_json', 'Request body must be JSON'));
      }

      try {
        const result = await agentRunner.run(body);
        return sendJson(res, 200, ok(result));
      } catch (err) {
        const status = err.code === 'agent_not_found' || err.code === 'skill_not_found' ? 404
          : err.code === 'invalid_request' ? 400
            : err.code === 'skill_not_allowed' ? 403
              : 400;
        return sendJson(res, status, fail(err.code || 'run_failed', err.message || 'run failed'));
      }
    }

    if (req.method === 'POST' && url.pathname === '/v1/knowledge/search') {
      const auth = requireInternalToken(req);
      if (!auth.ok) return sendJson(res, auth.status, fail(auth.code, auth.message));

      let raw;
      try {
        raw = await readBody(req);
      } catch (err) {
        return sendJson(res, err.status || 400, fail(err.code || 'bad_request', err.message));
      }

      let body;
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return sendJson(res, 400, fail('invalid_json', 'Request body must be JSON'));
      }

      const query = String(body.query || '').trim();
      if (!query) return sendJson(res, 400, fail('invalid_request', 'query is required'));

      try {
        const allowed = Array.isArray(body.sources) ? body.sources.map(String) : undefined;
        const result = await knowledgeStore.search(query, allowed);
        return sendJson(res, 200, ok({
          citations: result.citations || [],
          warnings: result.warnings || [],
          status: knowledgeStore.status(),
        }));
      } catch (err) {
        return sendJson(res, err.status || 502, fail(err.code || 'knowledge_error', err.message || 'knowledge search failed'));
      }
    }

    return sendJson(res, 404, fail('not_found', 'Not found'));
  } catch (err) {
    return sendJson(res, 500, fail('internal_error', 'Internal error'));
  }
});

server.listen(config.port, config.host, () => {
  // eslint-disable-next-line no-console
  console.log(`agent-service-workbuddy listening on http://${config.host}:${config.port}`);
});

module.exports = {
  server,
  config,
  agentRegistry,
  skillLoader,
  knowledgeStore,
  agentRunner,
};
