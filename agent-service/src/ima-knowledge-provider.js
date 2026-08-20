'use strict';

/**
 * Pure ima OpenAPI knowledge provider.
 * No local file scanning / local knowledge provider.
 */

const { URL } = require('node:url');

const IMA_BASE = 'https://ima.qq.com/openapi/wiki/v1';
const MAX_BODY_BYTES = 1 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_RESULTS = 5;

function isPrivateOrLocalHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '127.0.0.1' || h === '::1' || h === '0.0.0.0') return true;
  if (h.endsWith('.local')) return true;
  // IPv4 private / link-local
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

function assertSafeHttpsUrl(urlString) {
  let u;
  try {
    u = new URL(urlString);
  } catch {
    throw Object.assign(new Error('Invalid document URL'), { code: 'unsafe_url' });
  }
  if (u.protocol !== 'https:') {
    throw Object.assign(new Error('Document URL must be HTTPS'), { code: 'unsafe_url' });
  }
  if (isPrivateOrLocalHostname(u.hostname)) {
    throw Object.assign(new Error('Document URL host is not allowed'), { code: 'unsafe_url' });
  }
  return u.toString();
}

function truncate(text, maxChars) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, maxChars)}…`;
}

function pickList(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const data = payload.data && typeof payload.data === 'object' ? payload.data : payload;
  const candidates = [
    data.info_list,
    data.knowledge_list,
    data.list,
    data.items,
    payload.info_list,
    payload.knowledge_list,
    payload.list,
    payload.items,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c;
  }
  return [];
}

function businessCode(payload) {
  if (!payload || typeof payload !== 'object') return 0;
  const code = payload.code ?? payload.ret ?? payload.ret_code ?? payload.errcode;
  if (code === undefined || code === null || code === '') return 0;
  const n = Number(code);
  return Number.isFinite(n) ? n : 0;
}

async function readLimitedBody(res, maxBytes) {
  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    const buf = Buffer.from(text);
    if (buf.length > maxBytes) {
      const err = new Error('Response too large');
      err.code = 'response_too_large';
      throw err;
    }
    return text;
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { reader.cancel(); } catch { /* ignore */ }
      const err = new Error('Response too large');
      err.code = 'response_too_large';
      throw err;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function createImaKnowledgeProvider(config = {}, deps = {}) {
  const fetchFn = deps.fetch || globalThis.fetch;
  const ima = config.ima || {};
  const enabled = Boolean(ima.enabled);
  const configured = Boolean(ima.configured);
  const sources = Array.isArray(ima.sources) ? ima.sources : [];
  const timeoutMs = ima.timeoutMs || 12000;
  const excerptChars = ima.excerptChars || 3200;
  let lastSuccessAt = null;
  let lastErrorCode = null;

  function authHeaders() {
    return {
      'Content-Type': 'application/json',
      'ima-openapi-clientid': ima.clientId,
      'ima-openapi-apikey': ima.apiKey,
    };
  }

  function status() {
    return {
      type: 'ima',
      enabled,
      configured,
      active: enabled && configured && typeof fetchFn === 'function',
      sources: sources.map((s) => ({ id: s.id })),
      lastSuccessAt,
      lastErrorCode,
    };
  }

  async function imaPost(path, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(`${IMA_BASE}${path}`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: 'error',
      });
      const text = await readLimitedBody(res, MAX_BODY_BYTES);
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        const err = new Error('Invalid JSON from ima');
        err.code = 'ima_bad_json';
        err.status = res.status;
        throw err;
      }
      if (!res.ok) {
        const err = new Error(`ima HTTP ${res.status}`);
        err.code = 'ima_http_error';
        err.status = res.status;
        throw err;
      }
      const code = businessCode(json);
      if (code !== 0) {
        const err = new Error(`ima business code ${code}`);
        err.code = 'ima_business_error';
        err.status = code;
        throw err;
      }
      return json;
    } catch (err) {
      if (err.name === 'AbortError') {
        const e = new Error('ima timeout');
        e.code = 'ima_timeout';
        throw e;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function downloadDocument(urlString, redirectCount = 0) {
    const safeUrl = assertSafeHttpsUrl(urlString);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(safeUrl, {
        method: 'GET',
        // Critical: never attach ima credentials to signed document URLs
        headers: {
          Accept: 'text/plain, text/markdown, text/html, application/json, */*',
        },
        signal: controller.signal,
        redirect: 'manual',
      });

      if ([301, 302, 303, 307, 308].includes(res.status)) {
        if (redirectCount >= MAX_REDIRECTS) {
          const err = new Error('Too many redirects');
          err.code = 'too_many_redirects';
          throw err;
        }
        const loc = res.headers.get('location');
        if (!loc) {
          const err = new Error('Redirect without location');
          err.code = 'unsafe_url';
          throw err;
        }
        const next = new URL(loc, safeUrl).toString();
        return downloadDocument(next, redirectCount + 1);
      }

      if (!res.ok) {
        const err = new Error(`Document HTTP ${res.status}`);
        err.code = 'document_http_error';
        err.status = res.status;
        throw err;
      }

      return readLimitedBody(res, MAX_BODY_BYTES);
    } catch (err) {
      if (err.name === 'AbortError') {
        const e = new Error('document download timeout');
        e.code = 'ima_timeout';
        throw e;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function searchOneSource(source, query) {
    const searchJson = await imaPost('/search_knowledge', {
      query,
      knowledge_base_id: source.knowledgeBaseId,
      cursor: '',
    });

    const list = pickList(searchJson).slice(0, MAX_RESULTS);
    const citations = [];
    const warnings = [];

    for (const item of list) {
      const mediaId = item.media_id || item.mediaId || item.id;
      const title = item.title || item.name || mediaId || 'untitled';
      const highlight = item.highlight_content || item.snippet || item.summary || '';
      const score = Number(item.score || item.rank || 0) || 0;

      if (!mediaId) continue;

      try {
        const mediaJson = await imaPost('/get_media_info', { media_id: mediaId });
        const data = mediaJson.data || mediaJson;
        const noteContent = data.note_content || data.notebook_ext_info?.content;
        let excerpt = '';

        if (noteContent) {
          excerpt = truncate(noteContent, excerptChars);
        } else {
          const docUrl = data.url_info?.url || data.url || data.download_url;
          if (!docUrl) {
            excerpt = truncate(highlight, excerptChars);
          } else {
            const body = await downloadDocument(docUrl);
            excerpt = truncate(body || highlight, excerptChars);
          }
        }

        if (!excerpt && highlight) excerpt = truncate(highlight, excerptChars);

        citations.push({
          id: String(mediaId),
          source: source.id,
          title: String(title),
          excerpt,
          score,
        });
      } catch (err) {
        warnings.push({
          code: err.code || 'document_failed',
          message: 'One document failed; other results kept',
          mediaId: String(mediaId),
        });
        if (highlight) {
          citations.push({
            id: String(mediaId),
            source: source.id,
            title: String(title),
            excerpt: truncate(highlight, excerptChars),
            score,
          });
        }
      }
    }

    return { citations, warnings };
  }

  async function search(query, allowedSources) {
    if (!enabled) {
      return {
        citations: [],
        warnings: [{ code: 'ima_disabled', message: 'ima is disabled' }],
      };
    }
    if (!configured) {
      return {
        citations: [],
        warnings: [{ code: 'ima_not_configured', message: 'ima credentials incomplete' }],
      };
    }

    const allowed = Array.isArray(allowedSources) ? allowedSources.map(String) : [];
    if (allowed.length === 0) {
      return {
        citations: [],
        warnings: [{ code: 'empty_source_whitelist', message: 'No knowledge sources allowed' }],
      };
    }

    const selected = sources.filter((s) => allowed.includes(s.id));
    if (selected.length === 0) {
      return {
        citations: [],
        warnings: [{ code: 'no_matching_sources', message: 'Allowed sources not configured' }],
      };
    }

    const q = String(query || '').trim();
    if (!q) {
      return { citations: [], warnings: [{ code: 'empty_query', message: 'Empty query' }] };
    }

    const citations = [];
    const warnings = [];

    for (const source of selected) {
      try {
        const part = await searchOneSource(source, q);
        citations.push(...part.citations);
        warnings.push(...part.warnings);
      } catch (err) {
        lastErrorCode = err.code || 'ima_error';
        warnings.push({
          code: lastErrorCode,
          message: 'ima search failed',
        });
      }
    }

    if (citations.length > 0) {
      lastSuccessAt = new Date().toISOString();
      lastErrorCode = null;
    }

    return { citations, warnings };
  }

  return {
    type: 'ima',
    search,
    status,
    // exported for tests
    _internal: {
      assertSafeHttpsUrl,
      downloadDocument,
      authHeaders,
      IMA_BASE,
    },
  };
}

module.exports = {
  createImaKnowledgeProvider,
  assertSafeHttpsUrl: (url) => {
    // re-export helper via temporary provider internals
    const { assertSafeHttpsUrl: fn } = (() => {
      // duplicate minimal export
      return {
        assertSafeHttpsUrl(urlString) {
          let u;
          try {
            u = new URL(urlString);
          } catch {
            throw Object.assign(new Error('Invalid document URL'), { code: 'unsafe_url' });
          }
          if (u.protocol !== 'https:') {
            throw Object.assign(new Error('Document URL must be HTTPS'), { code: 'unsafe_url' });
          }
          if (isPrivateOrLocalHostname(u.hostname)) {
            throw Object.assign(new Error('Document URL host is not allowed'), { code: 'unsafe_url' });
          }
          return u.toString();
        },
      };
    })();
    return fn(url);
  },
  isPrivateOrLocalHostname,
};
