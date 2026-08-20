'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('./backend/config');
const { createStore } = require('./backend/store');
const { createAuth } = require('./backend/auth');
const { createAgentClient } = require('./backend/agent-client');
const { createLearningService } = require('./backend/learning-service');
const { createBankService } = require('./backend/bank-service');

const config = loadConfig();
const store = createStore({ dbPath: config.dbPath });
store.cleanup(config.sessionTtlDays);
const auth = createAuth({ store, config });
const agentClient = createAgentClient(config);
const banksDir = path.join(config.dataDir, 'banks');
const bankService = createBankService({
  banksDir,
  catalogPath: path.join(banksDir, 'catalog.json'),
  store,
});
const learning = createLearningService({
  store,
  agentClient,
  getBankContext(session) {
    const resolved = bankService.resolveWordBank(session.user.id);
    return { bankId: resolved.bankId, wordBank: resolved.wordBank };
  },
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

function ok(data) {
  return { ok: true, data };
}

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

function readBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Body too large'), { status: 413, code: 'payload_too_large' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isInside(root, candidate) {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.resolve(config.publicDir, `.${rel}`);
  if (!isInside(config.publicDir, filePath)) {
    sendJson(res, 403, fail('forbidden', 'Forbidden'));
    return;
  }
  // SPA fallback: client routes like /today resolve to index.html
  const hasExt = path.extname(filePath) !== '';
  const resolved = (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) && !hasExt
    ? path.resolve(config.publicDir, 'index.html')
    : filePath;
  if (!isInside(config.publicDir, resolved) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    sendJson(res, 404, fail('not_found', 'Not found'));
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const body = fs.readFileSync(resolved);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300',
  });
  res.end(body);
}

async function parseJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON');
    err.code = 'invalid_json';
    err.status = 400;
    throw err;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${config.host}:${config.port}`);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      const agent = await agentClient.health();
      return sendJson(res, 200, ok({
        service: 'english-web-workbuddy',
        agentOnline: agent.online,
        agent: agent.data ? {
          mode: agent.data.mode,
          agentCount: agent.data.agentCount,
          skillCount: agent.data.skillCount,
          knowledgeSources: agent.data.knowledgeSources,
          hasServiceToken: agent.data.hasServiceToken,
        } : null,
        banks: bankService.listCatalog(),
      }));
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/register') {
      const body = await parseJson(req);
      const result = auth.register(body);
      return sendJson(res, 201, ok({
        user: result.user,
        tenant: result.tenant,
        application: result.application,
      }), { 'Set-Cookie': auth.cookieHeader(result.token) });
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/login') {
      const body = await parseJson(req);
      const result = auth.login(body);
      return sendJson(res, 200, ok({
        user: result.user,
        tenant: result.tenant,
        application: result.application,
      }), { 'Set-Cookie': auth.cookieHeader(result.token) });
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
      auth.logout(req);
      return sendJson(res, 200, ok({ loggedOut: true }), { 'Set-Cookie': auth.clearCookieHeader() });
    }

    if (req.method === 'GET' && url.pathname === '/api/auth/me') {
      try {
        const session = auth.requireAuth(req);
        return sendJson(res, 200, ok(session));
      } catch (err) {
        return sendJson(res, 401, fail('unauthorized', err.message));
      }
    }

    // Protected API routes
    if (url.pathname.startsWith('/api/')) {
      let session;
      try {
        session = auth.requireAuth(req);
      } catch (err) {
        return sendJson(res, 401, fail('unauthorized', err.message));
      }

      if (req.method === 'GET' && url.pathname === '/api/banks') {
        const banks = bankService.publicBanksForUser(session.user.id);
        const pref = bankService.getUserPref(session.user.id);
        return sendJson(res, 200, ok({
          banks,
          selectedBankId: pref.bankId,
        }));
      }

      if (req.method === 'POST' && url.pathname === '/api/banks/select') {
        const body = await parseJson(req);
        const bankId = String(body.bankId || '').trim();
        try {
          const pref = bankService.selectBank(session.user.id, bankId);
          return sendJson(res, 200, ok({ selectedBankId: pref.bankId }));
        } catch (err) {
          return sendJson(res, err.status || 400, fail(err.code || 'error', err.message));
        }
      }

      if (req.method === 'POST' && /^\/api\/banks\/[^/]+\/import$/.test(url.pathname)) {
        const bankId = url.pathname.split('/')[3];
        let body;
        try {
          // Allow larger word-list uploads (default parseJson uses 512KB)
          const raw = await readBody(req, 2 * 1024 * 1024);
          body = raw ? JSON.parse(raw) : {};
        } catch (err) {
          if (err instanceof SyntaxError) {
            return sendJson(res, 400, fail('invalid_json', 'Invalid JSON'));
          }
          return sendJson(res, err.status || 400, fail(err.code || 'error', err.message));
        }
        try {
          const result = bankService.importBank(session.user.id, bankId, {
            words: body.words,
            content: body.content,
            fileName: body.fileName,
          });
          return sendJson(res, 200, ok(result));
        } catch (err) {
          return sendJson(res, err.status || 400, fail(err.code || 'error', err.message));
        }
      }

      if (req.method === 'GET' && url.pathname === '/api/words') {
        const { bankId, wordBank } = bankService.resolveWordBank(session.user.id);
        const words = wordBank.list({
          q: url.searchParams.get('q') || '',
          level: url.searchParams.get('level') || '',
        });
        return sendJson(res, 200, ok({ bankId, words }));
      }

      if (req.method === 'GET' && url.pathname === '/api/dashboard') {
        const data = await learning.dashboard(session);
        return sendJson(res, 200, ok(data));
      }

      if (req.method === 'GET' && url.pathname === '/api/progress') {
        const data = await learning.progress(session);
        return sendJson(res, 200, ok(data));
      }

      if (req.method === 'GET' && url.pathname === '/api/review/wrong') {
        try {
          const data = await learning.wrongList(session);
          return sendJson(res, 200, ok(data));
        } catch (err) {
          return sendJson(res, err.status || 503, fail(err.code || 'error', err.message));
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/study/sessions') {
        const body = await parseJson(req);
        try {
          const data = await learning.createSession(session, { mode: body.mode || 'daily' });
          return sendJson(res, 201, ok(data));
        } catch (err) {
          return sendJson(res, err.status || 503, fail(err.code || 'error', err.message));
        }
      }

      if (req.method === 'GET' && url.pathname.startsWith('/api/study/sessions/')) {
        const id = url.pathname.split('/').pop();
        try {
          const data = learning.getSession(session, id);
          return sendJson(res, 200, ok(data));
        } catch (err) {
          return sendJson(res, err.status || 404, fail(err.code || 'error', err.message));
        }
      }

      if (req.method === 'POST' && /\/api\/study\/sessions\/[^/]+\/answer$/.test(url.pathname)) {
        const id = url.pathname.split('/')[4];
        const body = await parseJson(req);
        try {
          const data = await learning.answer(session, id, body.optionIndex);
          return sendJson(res, 200, ok(data));
        } catch (err) {
          return sendJson(res, err.status || 400, fail(err.code || 'error', err.message));
        }
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/status') {
        const agent = await agentClient.health();
        return sendJson(res, 200, ok({ online: agent.online, agent: agent.data }));
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/ask') {
        const body = await parseJson(req);
        const question = String(body.question || body.input || '').trim();
        if (!question) return sendJson(res, 400, fail('invalid_input', 'question is required'));
        if (question.length > 6000) return sendJson(res, 400, fail('invalid_input', 'question too long'));

        const history = Array.isArray(body.history) ? body.history.slice(-8).map((h) => ({
          role: h.role === 'assistant' ? 'assistant' : 'user',
          content: String(h.content || '').slice(0, 2000),
        })) : [];

        let context = {};
        try {
          const dash = await learning.dashboard(session);
          context = {
            stats: dash.stats,
            hardWords: dash.stats?.hardWords || [],
            wrongWords: (dash.wrongWords || []).slice(0, 8),
          };
        } catch {
          context = {};
        }

        // Attach local word hits so coach can answer without a configured LLM
        const { wordBank } = bankService.resolveWordBank(session.user.id);
        const qLower = question.toLowerCase();
        const matched = [];
        for (const w of wordBank.words) {
          const token = w.word.toLowerCase();
          if (!token) continue;
          const re = new RegExp(`(?:^|[^a-zA-Z])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^a-zA-Z]|$)`, 'i');
          if (re.test(question) || qLower.includes(token)) {
            matched.push(wordBank.publicWord(w));
          }
        }
        if (!matched.length) {
          matched.push(...wordBank.list({ q: question }).slice(0, 5));
        }
        context.wordHits = matched.slice(0, 5);

        try {
          const result = await agentClient.ask({ input: question, history, context });
          return sendJson(res, 200, ok({
            answer: result.output,
            runId: result.runId,
            citations: (result.citations || []).map((c) => ({ title: c.title, source: c.source })),
            skillsUsed: result.skillsUsed || [],
            mode: result.mode,
            warning: result.warning || null,
          }));
        } catch (err) {
          return sendJson(res, err.status || 503, fail(err.code || 'agent_error', err.message));
        }
      }

      return sendJson(res, 404, fail('not_found', 'API not found'));
    }

    return serveStatic(req, res, url);
  } catch (err) {
    return sendJson(res, err.status || 500, fail(err.code || 'internal_error', err.message || 'Internal error'));
  }
});

server.listen(config.port, config.host, () => {
  // eslint-disable-next-line no-console
  console.log(`english-web-workbuddy listening on http://${config.host}:${config.port}`);
});

module.exports = { server, config, store, auth, bankService, agentClient, learning };
