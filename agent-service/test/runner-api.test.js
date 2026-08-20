'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { loadConfig } = require('../src/config');
const { createAgentRegistry } = require('../src/agent-registry');
const { createSkillLoader } = require('../src/skill-loader');
const { createKnowledgeStore } = require('../src/knowledge-store');
const { createAgentRunner, assertModelUrl } = require('../src/agent-runner');

const ROOT = path.join(__dirname, '..');

function testConfig(overrides = {}) {
  return loadConfig({
    skipDotEnv: true,
    env: {
      AGENT_PORT: '3200',
      AGENT_SERVICE_TOKEN: 'unit-test-token-abcdefghijklmnopqrstuvwxyz012345',
      LLM_BASE_URL: 'https://api.openai.com/v1',
      LLM_MODEL: 'gpt-test',
      LLM_API_KEY: 'sk-test-key',
      IMA_ENABLED: 'true',
      IMA_CLIENT_ID: 'ima-client',
      IMA_API_KEY: 'ima-key',
      IMA_KNOWLEDGE_SOURCE_ID: 'ima:english-words',
      IMA_KNOWLEDGE_BASE_ID: 'kb-test',
      ...overrides,
    },
  });
}

function buildRunner(fetchFn, envOverrides) {
  const config = testConfig(envOverrides);
  return {
    config,
    runner: createAgentRunner({
      config,
      agentRegistry: createAgentRegistry(path.join(ROOT, 'agents')),
      skillLoader: createSkillLoader(path.join(ROOT, 'skills')),
      knowledgeStore: createKnowledgeStore(config, { fetch: fetchFn }),
      fetchFn,
    }),
  };
}

test('remote model url must be https; localhost may be http', () => {
  assert.throws(() => assertModelUrl('http://api.openai.com/v1'));
  assert.ok(assertModelUrl('http://127.0.0.1:8080/v1'));
  assert.ok(assertModelUrl('https://api.openai.com/v1'));
});

test('skillAction does not call ima or model', async () => {
  let calls = 0;
  const { runner } = buildRunner(async () => {
    calls += 1;
    throw new Error('should not fetch');
  });
  const out = await runner.run({
    projectId: 'english-web-workbuddy',
    agentId: 'english-learning-assistant',
    skill: 'ebbinghaus-review-planner',
    skillAction: 'plan',
    context: {
      today: '2026-03-01',
      daily_limit: 2,
      word_bank: [{ id: 'w1', word: 'apple' }, { id: 'w2', word: 'banana' }],
      learning_record: { words: {} },
    },
  });
  assert.equal(out.mode, 'skill');
  assert.equal(out.citations.length, 0);
  assert.equal(calls, 0);
  assert.equal(out.output.session.queue.length, 2);
});

test('normal run retrieves ima then calls model with bearer', async () => {
  const urls = [];
  const { runner } = buildRunner(async (url, init = {}) => {
    urls.push(String(url));
    if (String(url).includes('/search_knowledge')) {
      return {
        ok: true, status: 200, headers: { get: () => null }, body: null,
        async text() {
          return JSON.stringify({
            code: 0,
            info_list: [{ media_id: 'm1', title: 'Apple', highlight_content: 'a fruit', score: 1 }],
          });
        },
      };
    }
    if (String(url).includes('/get_media_info')) {
      return {
        ok: true, status: 200, headers: { get: () => null }, body: null,
        async text() {
          return JSON.stringify({ code: 0, data: { note_content: 'Apple means 苹果.' } });
        },
      };
    }
    if (String(url).includes('/chat/completions')) {
      assert.equal(init.headers.Authorization, 'Bearer sk-test-key');
      const body = JSON.parse(init.body);
      assert.equal(body.stream, false);
      assert.equal(body.model, 'gpt-test');
      return {
        ok: true, status: 200, headers: { get: () => null }, body: null,
        async text() {
          return JSON.stringify({
            model: 'gpt-test',
            choices: [{ message: { content: 'Apple is a fruit.' } }],
          });
        },
      };
    }
    throw new Error(`unexpected url ${url}`);
  });

  const out = await runner.run({
    projectId: 'english-web-workbuddy',
    agentId: 'english-learning-assistant',
    input: 'apple',
    context: {},
    history: [],
  });

  assert.equal(out.mode, 'model');
  assert.match(out.output, /Apple/);
  assert.equal(out.citations[0].source, 'ima:english-words');
  assert.ok(urls.some((u) => u.includes('/chat/completions')));
});

test('model failure returns local-preview warning', async () => {
  const { runner } = buildRunner(async (url) => {
    if (String(url).includes('ima.qq.com')) {
      return {
        ok: true, status: 200, headers: { get: () => null }, body: null,
        async text() { return JSON.stringify({ code: 0, info_list: [] }); },
      };
    }
    return {
      ok: false, status: 429, headers: { get: () => null }, body: null,
      async text() { return JSON.stringify({ error: { message: 'rate' } }); },
    };
  });

  const out = await runner.run({
    projectId: 'english-web-workbuddy',
    agentId: 'english-learning-assistant',
    input: 'apple',
  });
  assert.equal(out.mode, 'local-preview');
  assert.equal(out.warning.code, 'model_rate_limited');
  assert.match(out.output, /本地模式|local-preview|学习教练/);
});

test('HTTP API requires token for /v1/runs', async () => {
  const config = testConfig();
  // Use ephemeral server without binding production server.js listen side effects:
  const agentRegistry = createAgentRegistry(path.join(ROOT, 'agents'));
  const skillLoader = createSkillLoader(path.join(ROOT, 'skills'));
  const knowledgeStore = createKnowledgeStore(config, {
    fetch: async () => ({
      ok: true, status: 200, headers: { get: () => null }, body: null,
      async text() { return JSON.stringify({ code: 0, info_list: [] }); },
    }),
  });
  const agentRunner = createAgentRunner({
    config,
    agentRegistry,
    skillLoader,
    knowledgeStore,
    fetchFn: async () => ({
      ok: false, status: 503, headers: { get: () => null }, body: null,
      async text() { return '{}'; },
    }),
  });

  const crypto = require('node:crypto');
  function sendJson(res, statusCode, body) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }
  const server = http.createServer(async (req, res) => {
    if (req.url === '/v1/runs' && req.method === 'POST') {
      const header = req.headers['x-agent-service-workbuddy-token'];
      const expected = config.serviceToken;
      const a = Buffer.from(String(header || ''));
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return sendJson(res, 401, { ok: false, error: { code: 'unauthorized' } });
      }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      try {
        const data = await agentRunner.run(body);
        return sendJson(res, 200, { ok: true, data });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: { code: err.code || 'error', message: err.message } });
      }
    }
    sendJson(res, 404, { ok: false });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  const noToken = await fetch(`http://127.0.0.1:${port}/v1/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectId: 'english-web-workbuddy',
      agentId: 'english-learning-assistant',
      skill: 'ebbinghaus-review-planner',
      skillAction: 'stats',
      context: { today: '2026-03-01', learning_record: { words: {} }, word_bank: [] },
    }),
  });
  assert.equal(noToken.status, 401);

  const withToken = await fetch(`http://127.0.0.1:${port}/v1/runs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-agent-service-workbuddy-Token': config.serviceToken,
    },
    body: JSON.stringify({
      projectId: 'english-web-workbuddy',
      agentId: 'english-learning-assistant',
      skill: 'ebbinghaus-review-planner',
      skillAction: 'stats',
      context: { today: '2026-03-01', learning_record: { words: {} }, word_bank: [] },
    }),
  });
  assert.equal(withToken.status, 200);
  const json = await withToken.json();
  assert.equal(json.data.mode, 'skill');

  await new Promise((r) => server.close(r));
});
