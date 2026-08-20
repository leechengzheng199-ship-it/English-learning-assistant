'use strict';

const fs = require('node:fs');

function normalizeWord(raw, index) {
  const word = String(raw.word || '').trim();
  if (!word) throw new Error(`words entry ${index} missing word`);
  return {
    id: String(raw.id || `word_${index + 1}`),
    word,
    phonetic: String(raw.phonetic || ''),
    pos: String(raw.pos || ''),
    meaning: String(raw.meaning || ''),
    level: String(raw.level || 'A1').toUpperCase(),
    tag: String(raw.tag || ''),
    example_en: String(raw.example_en || ''),
    example_zh: String(raw.example_zh || ''),
    quiz: raw.quiz && typeof raw.quiz === 'object' ? raw.quiz : {},
  };
}

function createWordBankFromArray(rawList) {
  if (!Array.isArray(rawList)) throw new Error('words must be an array');
  const words = rawList.map(normalizeWord);
  const byId = new Map(words.map((w) => [w.id, w]));

  function publicWord(w) {
    return {
      id: w.id,
      word: w.word,
      phonetic: w.phonetic,
      pos: w.pos,
      meaning: w.meaning,
      level: w.level,
      tag: w.tag,
      example_en: w.example_en,
      example_zh: w.example_zh,
    };
  }

  function list({ q = '', level = '' } = {}) {
    const query = String(q || '').trim().toLowerCase();
    const lv = String(level || '').trim().toUpperCase();
    return words
      .filter((w) => {
        if (lv && w.level !== lv) return false;
        if (!query) return true;
        return (
          w.word.toLowerCase().includes(query) ||
          w.meaning.toLowerCase().includes(query) ||
          w.tag.toLowerCase().includes(query)
        );
      })
      .map(publicWord);
  }

  function get(id) {
    return byId.get(String(id)) || null;
  }

  function asSkillBank() {
    return words.map((w) => ({ id: w.id, word: w.word }));
  }

  return {
    words,
    list,
    get,
    publicWord,
    asSkillBank,
    size: () => words.length,
  };
}

function createWordBank(wordsPath) {
  const raw = JSON.parse(fs.readFileSync(wordsPath, 'utf8'));
  return createWordBankFromArray(raw);
}

module.exports = { createWordBank, createWordBankFromArray, normalizeWord };
