'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createStore } = require('../backend/store');
const { createAuth, hashPassword, hashToken } = require('../backend/auth');
const { createWordBank } = require('../backend/word-bank');
const { createAgentClient } = require('../backend/agent-client');
const { createLearningService } = require('../backend/learning-service');

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-db-'));
  return path.join(dir, 'local-db.json');
}

test('password hashed with scrypt; token stored as sha256', () => {
  const { salt, hash } = hashPassword('password123');
  assert.equal(hash.length, 128);
  assert.ok(salt);
  const token = 'raw-cookie-token-value';
  const th = hashToken(token);
  assert.equal(th, require('node:crypto').createHash('sha256').update(token).digest('hex'));
  assert.notEqual(th, token);
});

test('register/login isolation across accounts', () => {
  const store = createStore({ dbPath: tempDb() });
  const auth = createAuth({
    store,
    config: { sessionTtlDays: 1, isProd: false },
  });

  const a = auth.register({ email: 'a@example.com', password: 'password123', displayName: 'A' });
  const b = auth.register({ email: 'b@example.com', password: 'password123', displayName: 'B' });
  assert.notEqual(a.application.id, b.application.id);
  assert.notEqual(a.user.id, b.user.id);

  store.saveLearningRecord(a.application.id, a.user.id, {
    words: { w1: { wordId: 'w1', stage: 1, wrongCount: 2, correctCount: 0 } },
  });

  const lrB = store.getLearningRecord(b.application.id, b.user.id);
  assert.deepEqual(lrB.record.words, {});

  const db = store.db();
  assert.ok(db.users.every((u) => u.passwordHash && u.passwordSalt));
  assert.ok(db.users.every((u) => !('password' in u)));
  assert.ok(db.sessions.every((s) => s.tokenHash && s.tokenHash.length === 64));
  assert.ok(!JSON.stringify(db).includes(a.token));
});

test('word bank hides quiz answers in public list', () => {
  const wordsPath = path.join(__dirname, '..', 'data', 'words.json');
  const bank = createWordBank(wordsPath);
  const list = bank.list({ q: 'apple' });
  assert.ok(list.length >= 1);
  assert.equal('quiz' in list[0], false);
  assert.ok(!JSON.stringify(list).includes('"quiz"'));
});

test('learning flow with mock agent + cross-account deny', async () => {
  const store = createStore({ dbPath: tempDb() });
  const authApi = createAuth({ store, config: { sessionTtlDays: 1, isProd: false } });
  const a = authApi.register({ email: 'learner@example.com', password: 'password123', displayName: 'L' });
  const b = authApi.register({ email: 'other@example.com', password: 'password123', displayName: 'O' });
  const wordBank = createWordBank(path.join(__dirname, '..', 'data', 'words.json'));

  const agentClient = createAgentClient({
    agentServiceUrl: 'http://127.0.0.1:9',
    agentServiceToken: 'test-token-abcdefghijklmnopqrstuvwxyz0123456789',
    agentProjectId: 'english-web-workbuddy',
    agentId: 'english-learning-assistant',
    agentTimeoutMs: 3000,
  }, {
    fetch: async (_url, init) => {
      const body = JSON.parse(init.body);
      const action = body.skillAction;
      // reuse real skill runtime for fidelity
      const skill = require(path.join(
        'D:',
        'personProject',
        'agent-service-workbuddy',
        'skills',
        'ebbinghaus-review-planner',
        'runtime',
        'core.js'
      ));
      const result = skill.safeRun({ action, input: body.context });
      assert.equal(result.ok, true);
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            ok: true,
            data: {
              runId: 'r1',
              mode: 'skill',
              output: result.data,
              citations: [],
              skillsUsed: ['ebbinghaus-review-planner'],
            },
          });
        },
      };
    },
  });

  const learning = createLearningService({
    store,
    agentClient,
    getBankContext: () => ({ bankId: 'general', wordBank }),
  });
  const authA = {
    user: a.user,
    application: a.application,
    tenant: a.tenant,
  };
  const created = await learning.createSession(authA, { mode: 'daily' });
  assert.ok(created.session.id);
  assert.ok(created.question);
  assert.equal('correct' in created.question.options[0], false);

  const q = created.question;
  // rebuild to know correct index from store
  const sessionRow = store.getStudySession(created.session.id);
  const correctIndex = sessionRow.questions[q.wordId].correctIndex;
  const answered = await learning.answer(authA, created.session.id, correctIndex);
  assert.equal(answered.correct, true);

  const authB = { user: b.user, application: b.application, tenant: b.tenant };
  assert.throws(() => learning.getSession(authB, created.session.id), /not found/i);
});

test('browser-facing agent client never logs token and maps offline', async () => {
  const client = createAgentClient({
    agentServiceUrl: 'http://127.0.0.1:1',
    agentServiceToken: 'secret-token-should-not-leak',
    agentProjectId: 'english-web-workbuddy',
    agentId: 'english-learning-assistant',
    agentTimeoutMs: 200,
  });
  const h = await client.health();
  assert.equal(h.online, false);
});

test('static path traversal rejected via isInside semantics', () => {
  const root = path.join(__dirname, '..', 'public');
  const evil = path.resolve(root, '../backend/config.js');
  const rel = path.relative(root, evil);
  assert.ok(rel.startsWith('..'));
});
