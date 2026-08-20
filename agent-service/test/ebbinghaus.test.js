'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createSkillLoader } = require('../src/skill-loader');

const skill = require('../skills/ebbinghaus-review-planner/runtime/core');

const BANK = [
  { id: 'w1', word: 'apple' },
  { id: 'w2', word: 'banana' },
  { id: 'w3', word: 'cat' },
  { id: 'w4', word: 'dog' },
  { id: 'w5', word: 'egg' },
];

test('skill loader loads both skill packages', () => {
  const loader = createSkillLoader(path.join(__dirname, '..', 'skills'));
  assert.equal(loader.get('english-tutor').kind, 'prompt');
  assert.equal(loader.get('ebbinghaus-review-planner').kind, 'deterministic');
  assert.equal(typeof loader.get('ebbinghaus-review-planner').run, 'function');
});

test('empty word bank plan', () => {
  const out = skill.plan({ today: '2026-03-01', word_bank: [], learning_record: { words: {} } });
  assert.equal(out.session.completed, true);
  assert.deepEqual(out.queue || out.session.queue, []);
});

test('invalid date fails via safeRun', () => {
  const res = skill.safeRun({ action: 'plan', input: { today: '03-01-2026', word_bank: BANK } });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'invalid_date');
});

test('first plan prefers new words up to daily_limit', () => {
  const out = skill.plan({
    today: '2026-03-01',
    daily_limit: 3,
    word_bank: BANK,
    learning_record: { words: {} },
  });
  assert.equal(out.items.length, 3);
  assert.ok(out.items.every((i) => i.reason === 'new'));
  assert.deepEqual(out.session.queue, ['w1', 'w2', 'w3']);
});

test('due words prioritize and block new when full', () => {
  const record = {
    words: {
      w4: {
        wordId: 'w4', word: 'dog', stage: 1, nextReviewDate: '2026-03-01',
        lastStudiedDate: '2026-02-28', correctCount: 1, wrongCount: 0,
      },
      w5: {
        wordId: 'w5', word: 'egg', stage: 2, nextReviewDate: '2026-02-28',
        lastStudiedDate: '2026-02-20', correctCount: 2, wrongCount: 0,
      },
    },
  };
  const out = skill.plan({
    today: '2026-03-01',
    daily_limit: 2,
    word_bank: BANK,
    learning_record: record,
  });
  assert.equal(out.items.length, 2);
  assert.ok(out.items.every((i) => i.reason === 'due'));
  assert.deepEqual(out.items.map((i) => i.wordId).sort(), ['w4', 'w5']);
});

test('correct advances stage with interval', () => {
  const planned = skill.plan({
    today: '2026-03-01',
    daily_limit: 1,
    word_bank: [{ id: 'w1', word: 'apple' }],
    learning_record: { words: {} },
  });
  const out = skill.submit({
    today: '2026-03-01',
    wordId: 'w1',
    correct: true,
    word_bank: [{ id: 'w1', word: 'apple' }],
    learning_record: planned.learning_record,
    session: planned.session,
  });
  const st = out.learning_record.words.w1;
  assert.equal(st.stage, 1);
  assert.equal(st.nextReviewDate, '2026-03-02');
  assert.equal(st.settledDate, '2026-03-01');
});

test('same-day duplicate correct is idempotent', () => {
  let record = { words: {} };
  let session = skill.plan({
    today: '2026-03-01',
    daily_limit: 1,
    word_bank: [{ id: 'w1', word: 'apple' }],
    learning_record: record,
  }).session;

  const first = skill.submit({
    today: '2026-03-01', wordId: 'w1', correct: true,
    word_bank: [{ id: 'w1', word: 'apple' }], learning_record: record, session,
  });
  const second = skill.submit({
    today: '2026-03-01', wordId: 'w1', correct: true,
    word_bank: [{ id: 'w1', word: 'apple' }],
    learning_record: first.learning_record,
    session: first.session,
  });
  assert.equal(second.learning_record.words.w1.stage, 1);
  assert.equal(second.learning_record.words.w1.correctCount, 1);
});

test('wrong schedules next day and requeues after gap', () => {
  const bank = [
    { id: 'a', word: 'a' },
    { id: 'b', word: 'b' },
    { id: 'c', word: 'c' },
    { id: 'd', word: 'd' },
    { id: 'e', word: 'e' },
  ];
  let { session, learning_record } = skill.plan({
    today: '2026-03-01',
    daily_limit: 5,
    word_bank: bank,
    learning_record: { words: {} },
  });

  let out = skill.submit({
    today: '2026-03-01', wordId: 'a', correct: false,
    word_bank: bank, learning_record, session,
  });
  assert.equal(out.learning_record.words.a.nextReviewDate, '2026-03-02');
  learning_record = out.learning_record;
  session = out.session;

  // answer b, c, d to reach ~3 gap
  for (const id of ['b', 'c', 'd']) {
    out = skill.submit({
      today: '2026-03-01', wordId: id, correct: true,
      word_bank: bank, learning_record, session,
    });
    learning_record = out.learning_record;
    session = out.session;
  }

  assert.ok(session.queue.includes('a'), 'word a should be requeued');
  assert.equal(session.requeueCount.a, 1);
});

test('wrong then correct same day does not advance stage', () => {
  const bank = [{ id: 'w1', word: 'apple' }];
  let { session, learning_record } = skill.plan({
    today: '2026-03-01', daily_limit: 1, word_bank: bank, learning_record: { words: {} },
  });
  let out = skill.submit({
    today: '2026-03-01', wordId: 'w1', correct: false,
    word_bank: bank, learning_record, session,
  });
  // force another submit as correct after wrong (simulate requeue answer)
  session = out.session;
  session.answered = {}; // allow another logical settle path via wrongOnDate
  // Actually submit guards with session.answered — clear only answered to simulate requeue item
  out = skill.submit({
    today: '2026-03-01', wordId: 'w1', correct: true,
    word_bank: bank, learning_record: out.learning_record, session,
  });
  assert.equal(out.learning_record.words.w1.stage, 0);
  assert.equal(out.learning_record.words.w1.nextReviewDate, '2026-03-02');
});

test('cross-day due after interval', () => {
  const bank = [{ id: 'w1', word: 'apple' }];
  let { session, learning_record } = skill.plan({
    today: '2026-03-01', daily_limit: 1, word_bank: bank, learning_record: { words: {} },
  });
  const day1 = skill.submit({
    today: '2026-03-01', wordId: 'w1', correct: true,
    word_bank: bank, learning_record, session,
  });
  const day2plan = skill.plan({
    today: '2026-03-02',
    daily_limit: 5,
    word_bank: bank,
    learning_record: day1.learning_record,
  });
  assert.equal(day2plan.items[0].reason, 'due');
});

test('graduation at stage 7', () => {
  const bank = [{ id: 'w1', word: 'apple' }];
  let record = {
    words: {
      w1: {
        wordId: 'w1', word: 'apple', stage: 6,
        nextReviewDate: '2026-03-01', lastStudiedDate: '2026-02-01',
        correctCount: 6, wrongCount: 0, settledDate: null,
      },
    },
  };
  const planned = skill.plan({ today: '2026-03-01', daily_limit: 1, word_bank: bank, learning_record: record });
  const out = skill.submit({
    today: '2026-03-01', wordId: 'w1', correct: true,
    word_bank: bank, learning_record: planned.learning_record, session: planned.session,
  });
  assert.equal(out.learning_record.words.w1.stage, 7);
  assert.equal(out.learning_record.words.w1.nextReviewDate, null);

  const again = skill.plan({
    today: '2026-03-10', daily_limit: 5, word_bank: bank, learning_record: out.learning_record,
  });
  assert.equal(again.items.length, 0);
});

test('stats and wrong ranking', () => {
  const record = {
    words: {
      w1: { wordId: 'w1', word: 'apple', stage: 1, wrongCount: 3, correctCount: 1, lastResult: 'wrong', nextReviewDate: '2026-03-01' },
      w2: { wordId: 'w2', word: 'banana', stage: 2, wrongCount: 1, correctCount: 4, lastResult: 'correct', nextReviewDate: '2026-03-05' },
    },
  };
  const s = skill.stats({ today: '2026-03-01', learning_record: record, word_bank: BANK });
  assert.equal(s.covered, 2);
  assert.equal(s.dueCount, 1);
  assert.ok(s.accuracy !== null);

  const w = skill.wrong({ today: '2026-03-01', learning_record: record, limit: 10 });
  assert.equal(w.words[0].wordId, 'w1');
});
