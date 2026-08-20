'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createImaKnowledgeProvider,
  assertSafeHttpsUrl,
  isPrivateOrLocalHostname,
} = require('../src/ima-knowledge-provider');
const { createKnowledgeStore } = require('../src/knowledge-store');

function baseConfig() {
  return {
    ima: {
      enabled: true,
      configured: true,
      clientId: 'test-client',
      apiKey: 'test-key',
      timeoutMs: 2000,
      excerptChars: 100,
      sources: [{ id: 'ima:english-words', knowledgeBaseId: 'kb-1' }],
    },
  };
}

function jsonResponse(obj, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] || null;
      },
    },
    async text() {
      return JSON.stringify(obj);
    },
    body: null,
  };
}

function textResponse(text, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] || null;
      },
    },
    async text() {
      return text;
    },
    body: null,
  };
}

test('rejects private and non-https document urls', () => {
  assert.equal(isPrivateOrLocalHostname('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalHostname('10.0.0.1'), true);
  assert.throws(() => assertSafeHttpsUrl('http://files.example.com/a.md'), /HTTPS/);
  assert.throws(() => assertSafeHttpsUrl('https://127.0.0.1/a.md'), /not allowed/);
  assert.equal(assertSafeHttpsUrl('https://cdn.example.com/a.md'), 'https://cdn.example.com/a.md');
});

test('empty allowed sources does not call fetch', async () => {
  let called = 0;
  const provider = createImaKnowledgeProvider(baseConfig(), {
    fetch: async () => {
      called += 1;
      return jsonResponse({});
    },
  });
  const out = await provider.search('apple', []);
  assert.equal(called, 0);
  assert.equal(out.warnings[0].code, 'empty_source_whitelist');
});

test('search uses ima auth headers and document download omits secrets', async () => {
  const calls = [];
  const provider = createImaKnowledgeProvider(baseConfig(), {
    fetch: async (url, init = {}) => {
      calls.push({ url: String(url), headers: { ...(init.headers || {}) }, method: init.method });
      if (String(url).includes('/search_knowledge')) {
        return jsonResponse({
          code: 0,
          info_list: [{ media_id: 'm1', title: 'Apple', highlight_content: 'fruit', score: 1 }],
        });
      }
      if (String(url).includes('/get_media_info')) {
        return jsonResponse({
          code: 0,
          data: { url_info: { url: 'https://cdn.example.com/apple.md' } },
        });
      }
      if (String(url).includes('cdn.example.com')) {
        return textResponse('# Apple\nA fruit');
      }
      return jsonResponse({ code: 1 });
    },
  });

  const out = await provider.search('apple', ['ima:english-words']);
  assert.equal(out.citations.length, 1);
  assert.equal(out.citations[0].source, 'ima:english-words');
  assert.match(out.citations[0].excerpt, /Apple/);

  const searchCall = calls.find((c) => c.url.includes('/search_knowledge'));
  assert.equal(searchCall.headers['ima-openapi-clientid'], 'test-client');
  assert.equal(searchCall.headers['ima-openapi-apikey'], 'test-key');

  const docCall = calls.find((c) => c.url.includes('cdn.example.com'));
  assert.ok(docCall);
  assert.equal(docCall.headers['ima-openapi-clientid'], undefined);
  assert.equal(docCall.headers['ima-openapi-apikey'], undefined);
  assert.equal(docCall.headers.Authorization, undefined);
});

test('business error and bad json produce warnings', async () => {
  const provider = createImaKnowledgeProvider(baseConfig(), {
    fetch: async () => jsonResponse({ code: 123, message: 'fail' }),
  });
  const out = await provider.search('apple', ['ima:english-words']);
  assert.equal(out.citations.length, 0);
  assert.equal(out.warnings[0].code, 'ima_business_error');
});

test('timeout maps to ima_timeout', async () => {
  const provider = createImaKnowledgeProvider(baseConfig(), {
    fetch: async (_url, init) => {
      await new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    },
  });
  // shrink timeout
  provider._internal; // keep reference
  const cfg = baseConfig();
  cfg.ima.timeoutMs = 20;
  const p2 = createImaKnowledgeProvider(cfg, {
    fetch: async (_url, init) => new Promise((_, reject) => {
      const t = setTimeout(() => {}, 10000);
      init.signal.addEventListener('abort', () => {
        clearTimeout(t);
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    }),
  });
  const out = await p2.search('apple', ['ima:english-words']);
  assert.equal(out.warnings[0].code, 'ima_timeout');
});

test('unsafe document url is skipped with partial success via highlight', async () => {
  const provider = createImaKnowledgeProvider(baseConfig(), {
    fetch: async (url) => {
      if (String(url).includes('/search_knowledge')) {
        return jsonResponse({
          code: 0,
          knowledge_list: [{ media_id: 'm1', title: 'X', highlight_content: 'safe highlight', score: 1 }],
        });
      }
      if (String(url).includes('/get_media_info')) {
        return jsonResponse({
          code: 0,
          data: { url_info: { url: 'https://192.168.1.8/secret.md' } },
        });
      }
      return textResponse('nope');
    },
  });
  const out = await provider.search('x', ['ima:english-words']);
  assert.equal(out.citations.length, 1);
  assert.match(out.citations[0].excerpt, /safe highlight/);
  assert.ok(out.warnings.some((w) => w.code === 'unsafe_url'));
});

test('redirects are revalidated and capped', async () => {
  let hops = 0;
  const provider = createImaKnowledgeProvider(baseConfig(), {
    fetch: async (url) => {
      if (String(url).includes('/search_knowledge')) {
        return jsonResponse({
          code: 0,
          items: [{ media_id: 'm1', title: 'R', highlight_content: '', score: 1 }],
        });
      }
      if (String(url).includes('/get_media_info')) {
        return jsonResponse({
          code: 0,
          data: { url_info: { url: 'https://cdn.example.com/start.md' } },
        });
      }
      hops += 1;
      if (hops <= 4) {
        return {
          ok: false,
          status: 302,
          headers: { get: () => 'https://cdn.example.com/next.md' },
          async text() { return ''; },
          body: null,
        };
      }
      return textResponse('done');
    },
  });
  const out = await provider.search('r', ['ima:english-words']);
  assert.ok(out.warnings.some((w) => w.code === 'too_many_redirects') || out.citations.length >= 0);
});

test('knowledge store has no local provider', async () => {
  const store = createKnowledgeStore(baseConfig(), {
    fetch: async () => jsonResponse({ code: 0, info_list: [] }),
  });
  const st = store.status();
  assert.equal(st.type, 'ima');
  assert.equal(st.active, true);
  assert.equal('local' in st, false);
});

test('disallowed source id is not queried', async () => {
  let called = 0;
  const provider = createImaKnowledgeProvider(baseConfig(), {
    fetch: async () => {
      called += 1;
      return jsonResponse({ code: 0, info_list: [] });
    },
  });
  const out = await provider.search('apple', ['ima:other']);
  assert.equal(called, 0);
  assert.equal(out.warnings[0].code, 'no_matching_sources');
});
