'use strict';

const path = require('node:path');
const fs = require('node:fs');

function loadLocalReviewSkill() {
  const candidates = [
    path.resolve(__dirname, '..', '..', 'agent-service-workbuddy', 'skills', 'ebbinghaus-review-planner', 'runtime', 'core.js'),
    path.resolve(__dirname, '..', 'skills', 'ebbinghaus-review-planner', 'runtime', 'core.js'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      // eslint-disable-next-line import/no-dynamic-require, global-require
      return require(file);
    }
  }
  return null;
}

function createAgentClient(config, deps = {}) {
  const fetchFn = deps.fetch || globalThis.fetch;
  const base = config.agentServiceUrl;
  const token = config.agentServiceToken;
  const timeoutMs = config.agentTimeoutMs || 60000;
  const localSkill = deps.localSkill || loadLocalReviewSkill();

  async function request(pathname, { method = 'GET', body } = {}) {
    if (!token || token.startsWith('replace-')) {
      const err = new Error('Agent service token not configured');
      err.code = 'agent_token_missing';
      err.status = 503;
      throw err;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(`${base}${pathname}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-agent-service-workbuddy-Token': token,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* ignore */ }
      if (!res.ok) {
        const err = new Error(json?.error?.message || `Agent HTTP ${res.status}`);
        err.code = json?.error?.code || 'agent_http_error';
        err.status = res.status === 401 ? 502 : res.status;
        throw err;
      }
      if (!json || json.ok !== true) {
        const err = new Error('Invalid agent response');
        err.code = 'agent_bad_response';
        err.status = 502;
        throw err;
      }
      return json.data;
    } catch (err) {
      if (err.name === 'AbortError') {
        const e = new Error('Agent service timeout');
        e.code = 'agent_timeout';
        e.status = 504;
        throw e;
      }
      if (err.code === 'ECONNREFUSED' || /fetch failed/i.test(err.message)) {
        const e = new Error('Agent service offline');
        e.code = 'agent_offline';
        e.status = 503;
        throw e;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function runLocalReview(action, context) {
    if (!localSkill || typeof localSkill.safeRun !== 'function') {
      const err = new Error('Agent service offline and local skill unavailable');
      err.code = 'agent_offline';
      err.status = 503;
      throw err;
    }
    const result = localSkill.safeRun({ action, input: context });
    if (!result.ok) {
      const err = new Error(result.error?.message || 'Local skill failed');
      err.code = result.error?.code || 'skill_error';
      err.status = 502;
      throw err;
    }
    return {
      runId: `local-${Date.now()}`,
      mode: 'local-skill',
      output: result.data,
      citations: [],
      skillsUsed: ['ebbinghaus-review-planner'],
      warning: { code: 'agent_offline_fallback', message: 'Using local review skill (agent offline)' },
    };
  }

  async function health() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 5000));
      try {
        const res = await fetchFn(`${base}/health`, { signal: controller.signal });
        const json = await res.json();
        return { online: res.ok && json?.ok === true, data: json?.data || null };
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return {
        online: false,
        data: localSkill
          ? { mode: 'local-skill-fallback', hasLocalSkill: true }
          : null,
      };
    }
  }

  async function runReviewSkill(action, context) {
    try {
      return await request('/v1/runs', {
        method: 'POST',
        body: {
          projectId: config.agentProjectId,
          agentId: config.agentId,
          skill: 'ebbinghaus-review-planner',
          skillAction: action,
          context,
        },
      });
    } catch (err) {
      if (err.code === 'agent_offline' || err.code === 'agent_timeout' || err.code === 'agent_token_missing') {
        return runLocalReview(action, context);
      }
      throw err;
    }
  }

  async function ask({ input, history = [], context = {} }) {
    try {
      return await request('/v1/runs', {
        method: 'POST',
        body: {
          projectId: config.agentProjectId,
          agentId: config.agentId,
          input,
          history,
          context,
          outputFormat: 'text',
        },
      });
    } catch (err) {
      if (err.code !== 'agent_offline' && err.code !== 'agent_timeout' && err.code !== 'agent_token_missing') {
        throw err;
      }
      // Lightweight offline coach answer so the panel stays usable
      const hits = Array.isArray(context.wordHits) ? context.wordHits : [];
      if (hits.length) {
        const w = hits[0];
        const lines = [
          '（词库答疑 · Agent 暂未连接，以下根据本地词库整理）',
          '',
          `【${w.word}】${w.phonetic ? ` ${w.phonetic}` : ''}${w.pos ? ` · ${w.pos}` : ''}`,
          `释义：${w.meaning || '（暂无释义）'}`,
        ];
        if (w.example_en) {
          lines.push(`例句：${w.example_en}${w.example_zh ? `（${w.example_zh}）` : ''}`);
        }
        return {
          runId: `local-ask-${Date.now()}`,
          mode: 'local-preview',
          output: lines.join('\n'),
          citations: [],
          skillsUsed: [],
          warning: { code: 'local_word_bank', message: 'Agent offline; answered from local word bank' },
        };
      }
      const hard = Array.isArray(context.hardWords) ? context.hardWords.slice(0, 5).join('、') : '';
      const tip = hard
        ? `当前可优先复盘这些词：${hard}。`
        : '可先去「今日」开始每日学习，或到「词库」挑选单词练习。';
      return {
        runId: `local-ask-${Date.now()}`,
        mode: 'local-preview',
        output: `学习教练暂时以本地模式回复（Agent 服务未连接）。\n\n你的问题：${String(input).slice(0, 200)}\n\n建议：结合艾宾浩斯复习节奏，先完成今日计划与错词复习。${tip}\n\n启动 agent-service-workbuddy（端口 3200）后可获得完整答疑能力。`,
        citations: [],
        skillsUsed: [],
        warning: { code: 'agent_offline_fallback', message: 'Agent offline; local preview reply' },
      };
    }
  }

  async function knowledgeSearch({ query, sources } = {}) {
    return request('/v1/knowledge/search', {
      method: 'POST',
      body: { query, sources },
    });
  }

  return { health, runReviewSkill, ask, knowledgeSearch, request };
}

module.exports = { createAgentClient };
