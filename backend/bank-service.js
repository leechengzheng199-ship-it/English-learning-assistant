'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createWordBank, createWordBankFromArray, normalizeWord } = require('./word-bank');

const MAX_UPLOAD_WORDS = 5000;

function createBankService({ banksDir, catalogPath, store }) {
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const bankMeta = new Map((catalog.banks || []).map((b) => [b.id, b]));
  const seedCache = new Map();

  function defaultBankId() {
    return catalog.defaultBankId || catalog.banks?.[0]?.id || 'cet46';
  }

  function listCatalog() {
    return (catalog.banks || []).map((b) => ({
      id: b.id,
      name: b.name,
      description: b.description,
      exam: b.exam,
    }));
  }

  function getMeta(bankId) {
    return bankMeta.get(bankId) || null;
  }

  function loadSeed(bankId) {
    if (seedCache.has(bankId)) return seedCache.get(bankId);
    const meta = getMeta(bankId);
    if (!meta) throw Object.assign(new Error('Bank not found'), { code: 'bank_not_found', status: 404 });
    const file = path.join(banksDir, meta.seedFile);
    if (!fs.existsSync(file)) {
      throw Object.assign(new Error('Bank seed missing'), { code: 'bank_seed_missing', status: 500 });
    }
    const bank = createWordBank(file);
    seedCache.set(bankId, bank);
    return bank;
  }

  function getUserPref(userId) {
    return store.getUserBankPref(userId) || {
      userId,
      bankId: defaultBankId(),
      updatedAt: null,
    };
  }

  function selectBank(userId, bankId) {
    if (!getMeta(bankId)) {
      const err = new Error('Bank not found');
      err.code = 'bank_not_found';
      err.status = 404;
      throw err;
    }
    return store.setUserBankPref(userId, { bankId });
  }

  function getImportedWords(userId, bankId) {
    return store.getBankImport(userId, bankId);
  }

  function resolveWordBank(userId) {
    const pref = getUserPref(userId);
    const bankId = pref.bankId || defaultBankId();
    const imported = getImportedWords(userId, bankId);
    if (imported?.words?.length) {
      return {
        bankId,
        source: imported.source || 'upload',
        wordBank: createWordBankFromArray(imported.words),
        importedAt: imported.importedAt || null,
      };
    }
    const seed = loadSeed(bankId);
    return {
      bankId,
      source: 'local-seed',
      wordBank: seed,
      importedAt: null,
    };
  }

  function parseTextLines(text, bankId) {
    const lines = String(text || '').split(/\r?\n/);
    const out = [];
    const seen = new Set();
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      // word,meaning  or word\tmeaning or word — meaning
      const m = trimmed.match(
        /^([A-Za-z][A-Za-z\-']{0,40})\s*[,，\t—\-–:：]\s*(.+)$/,
      );
      if (!m) continue;
      const word = m[1].toLowerCase();
      const meaning = m[2].replace(/\s+/g, ' ').trim();
      if (seen.has(word) || !meaning) continue;
      seen.add(word);
      out.push({
        id: `${bankId}_${word}`,
        word,
        meaning,
        level: bankId === 'ielts' ? 'IELTS' : 'CET4',
        tag: bankId,
        pos: '',
        phonetic: '',
        example_en: '',
        example_zh: '',
      });
      if (out.length >= MAX_UPLOAD_WORDS) break;
    }
    return out;
  }

  function parseUploadPayload(raw, bankId, fileName = '') {
    let list = null;
    if (typeof raw === 'string') {
      const text = raw.trim();
      if (text.startsWith('[') || text.startsWith('{')) {
        try {
          raw = JSON.parse(text);
        } catch {
          list = parseTextLines(text, bankId);
        }
      } else {
        list = parseTextLines(text, bankId);
      }
    }

    if (!list) {
      if (Array.isArray(raw)) list = raw;
      else if (raw && typeof raw === 'object' && Array.isArray(raw.words)) list = raw.words;
      else {
        const err = new Error('文件格式无效：请上传 JSON 词表数组，或「单词,释义」文本');
        err.code = 'invalid_upload';
        err.status = 400;
        throw err;
      }
    }

    if (!list.length) {
      const err = new Error('文件中没有可识别的单词');
      err.code = 'empty_upload';
      err.status = 400;
      throw err;
    }
    if (list.length > MAX_UPLOAD_WORDS) {
      const err = new Error(`单词数量超过上限 ${MAX_UPLOAD_WORDS}`);
      err.code = 'upload_too_large';
      err.status = 400;
      throw err;
    }

    const defaultLevel = bankId === 'ielts' ? 'IELTS' : 'CET4';
    const words = list.map((item, index) => {
      try {
        const normalized = normalizeWord(
          {
            ...item,
            id: item.id || `${bankId}_up_${index + 1}`,
            level: item.level || defaultLevel,
            tag: item.tag || bankId,
          },
          index,
        );
        return normalized;
      } catch (err) {
        const e = new Error(`第 ${index + 1} 条词条无效：${err.message}`);
        e.code = 'invalid_word';
        e.status = 400;
        throw e;
      }
    });

    return { words, fileName: String(fileName || '').slice(0, 200) };
  }

  function importBank(userId, bankId, options = {}) {
    const meta = getMeta(bankId);
    if (!meta) {
      const err = new Error('Bank not found');
      err.code = 'bank_not_found';
      err.status = 404;
      throw err;
    }

    let words;
    let source = 'local-seed';
    let fileName = null;

    if (options.words != null || options.content != null) {
      const parsed = parseUploadPayload(
        options.words != null ? options.words : options.content,
        bankId,
        options.fileName,
      );
      words = parsed.words;
      source = 'upload';
      fileName = parsed.fileName || null;
    } else {
      words = loadSeed(bankId).words.map((w) => ({ ...w }));
    }

    const saved = store.saveBankImport(userId, bankId, {
      words,
      source,
      citations: fileName ? [{ title: fileName, source: 'upload' }] : [],
    });
    store.setUserBankPref(userId, { bankId });

    return {
      bankId,
      source,
      importedCount: words.length,
      importedAt: saved.importedAt,
      fileName,
    };
  }

  function publicBanksForUser(userId) {
    const pref = getUserPref(userId);
    return listCatalog().map((b) => {
      const imported = getImportedWords(userId, b.id);
      const seed = loadSeed(b.id);
      const activeCount = imported?.words?.length || seed.size();
      return {
        ...b,
        selected: pref.bankId === b.id,
        wordCount: activeCount,
        seedCount: seed.size(),
        imported: Boolean(imported?.words?.length),
        importSource: imported?.source || null,
        importedAt: imported?.importedAt || null,
      };
    });
  }

  return {
    defaultBankId,
    listCatalog,
    getMeta,
    getUserPref,
    selectBank,
    resolveWordBank,
    importBank,
    parseUploadPayload,
    publicBanksForUser,
    loadSeed,
  };
}

module.exports = { createBankService };
