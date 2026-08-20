'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  loadConfig,
  parseImaSources,
  configFlags,
  publicConfigSummary,
} = require('../src/config');
const { createAgentRegistry } = require('../src/agent-registry');
const { createSkillLoader, resolveInside } = require('../src/skill-loader');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('loadConfig parses port, bool and llm flags without leaking secrets', () => {
  const config = loadConfig({
    skipDotEnv: true,
    env: {
      AGENT_PORT: '3200',
      AGENT_SERVICE_TOKEN: 'test-token-abcdefghijklmnopqrstuvwxyz012345',
      LLM_BASE_URL: 'https://api.openai.com/v1',
      LLM_MODEL: 'gpt-4o-mini',
      LLM_API_KEY: 'sk-secret-should-not-appear',
      IMA_ENABLED: 'true',
      IMA_CLIENT_ID: 'client-secret-abc',
      IMA_API_KEY: 'ima-secret-xyz',
      IMA_KNOWLEDGE_SOURCE_ID: 'ima:english-words',
      IMA_KNOWLEDGE_BASE_ID: 'kb-secret-id-12345',
    },
  });

  assert.equal(config.port, 3200);
  assert.equal(config.llm.configured, true);
  assert.equal(config.ima.enabled, true);
  assert.equal(config.ima.configured, true);
  assert.equal(config.ima.sources.length, 1);

  const summary = JSON.stringify(publicConfigSummary(config));
  assert.equal(summary.includes('sk-secret'), false);
  assert.equal(summary.includes('ima-secret'), false);
  assert.equal(summary.includes('kb-secret'), false);
  assert.equal(summary.includes('client-secret'), false);
  assert.equal(summary.includes('test-token-abcdefghijklmnop'), false);

  const flags = configFlags(config);
  assert.equal(flags.hasModelApiKey, true);
  assert.equal(flags.imaSourceCount, 1);
});

test('parseImaSources supports multi JSON array', () => {
  const sources = parseImaSources({
    IMA_KNOWLEDGE_SOURCES: JSON.stringify([
      { id: 'ima:a', knowledgeBaseId: 'kb1' },
      { id: 'ima:b', knowledgeBaseId: 'kb2' },
    ]),
  });
  assert.equal(sources.length, 2);
  assert.equal(sources[0].id, 'ima:a');
});

test('invalid AGENT_PORT throws', () => {
  assert.throws(() => loadConfig({
    skipDotEnv: true,
    env: { AGENT_PORT: '99999' },
  }));
});

test('agent registry loads and hides systemPrompt in listPublic', () => {
  const dir = tempDir('agents-');
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({
    projectId: 'english-web-workbuddy',
    id: 'english-learning-assistant',
    name: 'English Assistant',
    systemPrompt: 'SECRET_PROMPT',
    skills: ['english-tutor'],
    knowledgeSources: ['ima:english-words'],
  }));

  const registry = createAgentRegistry(dir);
  assert.equal(registry.size(), 1);
  const agent = registry.get('english-web-workbuddy', 'english-learning-assistant');
  assert.ok(agent);
  assert.equal(agent.systemPrompt, 'SECRET_PROMPT');

  const pub = registry.listPublic();
  assert.equal(pub.length, 1);
  assert.equal('systemPrompt' in pub[0], false);
  assert.equal(JSON.stringify(pub).includes('SECRET_PROMPT'), false);
});

test('duplicate agent id fails at load', () => {
  const dir = tempDir('agents-dup-');
  const body = {
    projectId: 'p',
    id: 'same',
    name: 'A',
    systemPrompt: 'x',
  };
  fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify(body));
  fs.writeFileSync(path.join(dir, '2.json'), JSON.stringify(body));
  assert.throws(() => createAgentRegistry(dir), /Duplicate agent/);
});

test('skill loader rejects path escape and loads prompt skill', () => {
  const root = tempDir('skills-');
  const skillDir = path.join(root, 'english-tutor');
  fs.mkdirSync(skillDir);
  fs.writeFileSync(path.join(skillDir, 'manifest.json'), JSON.stringify({
    id: 'english-tutor',
    name: 'English Tutor',
    entry: 'SKILL.md',
    kind: 'prompt',
  }));
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), 'Help with English.');

  const loader = createSkillLoader(root);
  assert.equal(loader.size(), 1);
  const pub = loader.listPublic();
  assert.equal(pub[0].id, 'english-tutor');
  assert.equal('skillMd' in pub[0], false);
  assert.equal('run' in pub[0], false);

  assert.throws(
    () => resolveInside(skillDir, '../outside.js', 'runtime'),
    /escapes/
  );
});

test('skill runtime path escape in manifest fails', () => {
  const root = tempDir('skills-escape-');
  const skillDir = path.join(root, 'bad');
  fs.mkdirSync(skillDir);
  fs.writeFileSync(path.join(skillDir, 'manifest.json'), JSON.stringify({
    id: 'bad',
    entry: 'SKILL.md',
    runtime: '../escape.js',
  }));
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), 'x');
  assert.throws(() => createSkillLoader(root), /escapes/);
});
