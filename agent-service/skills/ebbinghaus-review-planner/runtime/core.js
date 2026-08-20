'use strict';

/**
 * Deterministic Ebbinghaus review planner.
 * No IO, no network, no system business date.
 */

const INTERVALS_DAYS = [1, 2, 4, 7, 15, 30];
const GRADUATED_STAGE = 7;
const DEFAULT_DAILY_LIMIT = 10;
const REQUEUE_GAP = 3;
const MAX_REQUEUE_PER_SESSION = 2;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function fail(code, message, details) {
  const err = new Error(message);
  err.code = code;
  err.details = details;
  return err;
}

function assertDate(today) {
  if (typeof today !== 'string' || !DATE_RE.test(today)) {
    throw fail('invalid_date', 'today must be YYYY-MM-DD');
  }
  const t = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(t)) throw fail('invalid_date', 'today is not a valid date');
  return today;
}

function addDays(dateStr, days) {
  const t = Date.parse(`${dateStr}T00:00:00Z`);
  const next = new Date(t + days * 86400000);
  return next.toISOString().slice(0, 10);
}

function cmpDate(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function emptyRecord() {
  return { words: {} };
}

function cloneRecord(record) {
  const src = record && typeof record === 'object' ? record : emptyRecord();
  const words = src.words && typeof src.words === 'object' ? src.words : {};
  const out = { words: {} };
  for (const [id, w] of Object.entries(words)) {
    out.words[id] = { ...w };
  }
  return out;
}

function cloneSession(session) {
  if (!session || typeof session !== 'object') return null;
  return {
    date: session.date,
    queue: Array.isArray(session.queue) ? [...session.queue] : [],
    cursor: Number(session.cursor) || 0,
    requeueCount: { ...(session.requeueCount || {}) },
    pendingRequeue: Array.isArray(session.pendingRequeue)
      ? session.pendingRequeue.map((p) => ({ ...p }))
      : [],
    answered: { ...(session.answered || {}) },
    completed: Boolean(session.completed),
  };
}

function ensureWordState(record, wordId, wordMeta) {
  if (!record.words[wordId]) {
    record.words[wordId] = {
      wordId,
      word: wordMeta?.word || wordId,
      stage: 0,
      nextReviewDate: null,
      lastResult: null,
      lastStudiedDate: null,
      correctCount: 0,
      wrongCount: 0,
      settledDate: null,
      advancedOnDate: null,
      wrongOnDate: null,
    };
  } else if (wordMeta?.word) {
    record.words[wordId].word = wordMeta.word;
  }
  return record.words[wordId];
}

function isDue(wordState, today) {
  if (!wordState) return false;
  if (wordState.stage >= GRADUATED_STAGE) return false;
  if (!wordState.nextReviewDate) {
    // never studied → not due, it's new
    return wordState.stage > 0 || wordState.lastStudiedDate != null;
  }
  return cmpDate(wordState.nextReviewDate, today) <= 0;
}

function isNew(wordState) {
  return !wordState || (wordState.stage === 0 && !wordState.lastStudiedDate && !wordState.nextReviewDate);
}

function bankIndex(word_bank) {
  const map = new Map();
  const list = Array.isArray(word_bank) ? word_bank : [];
  for (const item of list) {
    if (!item || item.id == null) continue;
    const id = String(item.id);
    map.set(id, { id, word: String(item.word || id) });
  }
  return map;
}

function plan(input) {
  const today = assertDate(input.today);
  const dailyLimit = Number.isFinite(Number(input.daily_limit))
    ? Math.max(1, Math.floor(Number(input.daily_limit)))
    : DEFAULT_DAILY_LIMIT;
  const bank = bankIndex(input.word_bank);
  if (bank.size === 0) {
    return {
      mode: 'skill',
      action: 'plan',
      session: {
        date: today,
        queue: [],
        cursor: 0,
        requeueCount: {},
        pendingRequeue: [],
        answered: {},
        completed: true,
      },
      items: [],
      learning_record: cloneRecord(input.learning_record),
    };
  }

  const record = cloneRecord(input.learning_record);
  const due = [];
  const neu = [];

  for (const [id, meta] of bank.entries()) {
    const state = record.words[id];
    if (state && state.stage >= GRADUATED_STAGE) continue;
    if (isNew(state)) neu.push(meta);
    else if (isDue(state, today)) due.push(meta);
  }

  // stable order by id
  due.sort((a, b) => a.id.localeCompare(b.id));
  neu.sort((a, b) => a.id.localeCompare(b.id));

  const picked = [];
  for (const w of due) {
    if (picked.length >= dailyLimit) break;
    picked.push({ wordId: w.id, word: w.word, reason: 'due' });
  }
  if (picked.length < dailyLimit) {
    for (const w of neu) {
      if (picked.length >= dailyLimit) break;
      picked.push({ wordId: w.id, word: w.word, reason: 'new' });
    }
  }

  const queue = picked.map((p) => p.wordId);
  return {
    mode: 'skill',
    action: 'plan',
    session: {
      date: today,
      queue,
      cursor: 0,
      requeueCount: {},
      pendingRequeue: [],
      answered: {},
      completed: queue.length === 0,
    },
    items: picked,
    learning_record: record,
  };
}

function advanceStage(state, today) {
  if (state.stage >= GRADUATED_STAGE) return state;
  const nextStage = Math.min(GRADUATED_STAGE, (Number(state.stage) || 0) + 1);
  state.stage = nextStage;
  state.advancedOnDate = today;
  if (nextStage >= GRADUATED_STAGE) {
    state.nextReviewDate = null;
  } else {
    const interval = INTERVALS_DAYS[nextStage - 1] || INTERVALS_DAYS[INTERVALS_DAYS.length - 1];
    state.nextReviewDate = addDays(today, interval);
  }
  return state;
}

function scheduleWrong(state, today) {
  state.wrongOnDate = today;
  state.nextReviewDate = addDays(today, 1);
  // stay at current stage (or keep stage 0 if new)
  if (!state.stage || state.stage < 1) state.stage = 0;
  return state;
}

function applyPendingRequeues(session) {
  if (!session.pendingRequeue.length) return;
  const still = [];
  for (const item of session.pendingRequeue) {
    const gapLeft = item.afterAnswers - session.cursor;
    // afterAnswers is absolute answered count target; use answered length
    const answeredCount = Object.keys(session.answered).length;
    if (answeredCount >= item.afterAnswers) {
      const count = session.requeueCount[item.wordId] || 0;
      if (count < MAX_REQUEUE_PER_SESSION) {
        // insert near current cursor if not already upcoming
        const upcoming = session.queue.slice(session.cursor);
        if (!upcoming.includes(item.wordId)) {
          const insertAt = Math.min(session.cursor + 1, session.queue.length);
          session.queue.splice(insertAt, 0, item.wordId);
          session.requeueCount[item.wordId] = count + 1;
        }
      }
    } else {
      still.push(item);
    }
  }
  session.pendingRequeue = still;
}

function submit(input) {
  const today = assertDate(input.today);
  const wordId = String(input.wordId || '');
  if (!wordId) throw fail('invalid_input', 'wordId is required');
  if (typeof input.correct !== 'boolean') throw fail('invalid_input', 'correct must be boolean');

  const bank = bankIndex(input.word_bank);
  const meta = bank.get(wordId) || { id: wordId, word: wordId };
  const record = cloneRecord(input.learning_record);
  const session = cloneSession(input.session) || {
    date: today,
    queue: [wordId],
    cursor: 0,
    requeueCount: {},
    pendingRequeue: [],
    answered: {},
    completed: false,
  };

  if (session.date && session.date !== today) {
    throw fail('session_date_mismatch', 'session.date must match today');
  }

  const state = ensureWordState(record, wordId, meta);
  const already = session.answered[wordId];

  // Same-day idempotent settle: do not re-advance / re-demote learning stage
  const alreadySettledToday = state.settledDate === today;
  const wrongEarlierToday = state.wrongOnDate === today;

  if (input.correct) {
    state.lastResult = 'correct';
    state.lastStudiedDate = today;
    state.correctCount = (state.correctCount || 0) + (already ? 0 : 1);
    if (!alreadySettledToday && !wrongEarlierToday && !already) {
      advanceStage(state, today);
      state.settledDate = today;
    } else if (!alreadySettledToday && wrongEarlierToday) {
      // wrong then correct same day: schedule stay / next day already set; do not advance
      state.settledDate = today;
      if (!state.nextReviewDate || cmpDate(state.nextReviewDate, today) <= 0) {
        state.nextReviewDate = addDays(today, 1);
      }
    }
  } else {
    state.lastResult = 'wrong';
    state.lastStudiedDate = today;
    state.wrongCount = (state.wrongCount || 0) + (already ? 0 : 1);
    if (!already) {
      scheduleWrong(state, today);
      state.settledDate = today;
      const answeredCount = Object.keys(session.answered).length + 1;
      const requeues = session.requeueCount[wordId] || 0;
      if (requeues < MAX_REQUEUE_PER_SESSION) {
        session.pendingRequeue.push({
          wordId,
          afterAnswers: answeredCount + REQUEUE_GAP,
        });
      }
    }
  }

  if (!already) {
    session.answered[wordId] = {
      correct: input.correct,
      at: today,
    };
    // advance cursor past current occurrence if it matches
    if (session.queue[session.cursor] === wordId) {
      session.cursor += 1;
    } else {
      const idx = session.queue.indexOf(wordId, session.cursor);
      if (idx >= 0) session.cursor = idx + 1;
    }
  }

  applyPendingRequeues(session);

  if (session.cursor >= session.queue.length && session.pendingRequeue.length === 0) {
    session.completed = true;
  }

  const nextWordId = session.cursor < session.queue.length ? session.queue[session.cursor] : null;

  return {
    mode: 'skill',
    action: 'submit',
    correct: input.correct,
    learning_record: record,
    session,
    wordState: { ...state },
    nextWordId,
  };
}

function stats(input) {
  const today = assertDate(input.today);
  const bank = bankIndex(input.word_bank);
  const record = cloneRecord(input.learning_record);
  const stageDistribution = {};
  for (let i = 0; i <= GRADUATED_STAGE; i += 1) stageDistribution[i] = 0;

  let covered = 0;
  let correct = 0;
  let wrong = 0;
  let dueCount = 0;
  let graduatedCount = 0;
  const hard = [];

  const ids = bank.size ? [...bank.keys()] : Object.keys(record.words);
  for (const id of ids) {
    const state = record.words[id];
    if (!state) {
      stageDistribution[0] += 1;
      continue;
    }
    const stage = Number(state.stage) || 0;
    stageDistribution[stage] = (stageDistribution[stage] || 0) + 1;
    if (state.lastStudiedDate || stage > 0) covered += 1;
    correct += state.correctCount || 0;
    wrong += state.wrongCount || 0;
    if (stage >= GRADUATED_STAGE) graduatedCount += 1;
    else if (isDue(state, today)) dueCount += 1;
    if ((state.wrongCount || 0) > 0) {
      hard.push({
        wordId: id,
        word: state.word || id,
        wrongCount: state.wrongCount || 0,
        correctCount: state.correctCount || 0,
        stage,
        nextReviewDate: state.nextReviewDate,
      });
    }
  }

  hard.sort((a, b) => b.wrongCount - a.wrongCount || a.wordId.localeCompare(b.wordId));
  const attempts = correct + wrong;

  return {
    mode: 'skill',
    action: 'stats',
    covered,
    accuracy: attempts === 0 ? null : Number((correct / attempts).toFixed(4)),
    dueCount,
    graduatedCount,
    stageDistribution,
    hardWords: hard.slice(0, 20),
  };
}

function wrong(input) {
  assertDate(input.today || '1970-01-01');
  const record = cloneRecord(input.learning_record);
  const limit = Number.isFinite(Number(input.limit)) ? Math.max(1, Math.floor(Number(input.limit))) : 50;
  const list = [];

  for (const [id, state] of Object.entries(record.words)) {
    const wrongCount = state.wrongCount || 0;
    if (wrongCount <= 0 && state.lastResult !== 'wrong') continue;
    const attempts = (state.correctCount || 0) + wrongCount;
    const forgetScore = wrongCount + (state.lastResult === 'wrong' ? 1 : 0);
    list.push({
      wordId: id,
      word: state.word || id,
      wrongCount,
      correctCount: state.correctCount || 0,
      stage: Number(state.stage) || 0,
      lastResult: state.lastResult,
      nextReviewDate: state.nextReviewDate,
      forgetScore,
      errorRate: attempts ? wrongCount / attempts : 1,
    });
  }

  list.sort((a, b) => b.forgetScore - a.forgetScore || b.errorRate - a.errorRate || a.wordId.localeCompare(b.wordId));
  return {
    mode: 'skill',
    action: 'wrong',
    words: list.slice(0, limit),
  };
}

function run(payload) {
  const action = String(payload?.action || payload?.skillAction || '').trim();
  const input = payload?.input || payload?.context || payload || {};
  switch (action) {
    case 'plan':
      return plan(input);
    case 'submit':
      return submit(input);
    case 'stats':
      return stats(input);
    case 'wrong':
      return wrong(input);
    default:
      throw fail('unknown_action', `Unknown action: ${action}`);
  }
}

function safeRun(payload) {
  try {
    const data = run(payload);
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: err.code || 'skill_error',
        message: err.message || 'skill failed',
        details: err.details || undefined,
      },
    };
  }
}

module.exports = {
  INTERVALS_DAYS,
  GRADUATED_STAGE,
  run,
  safeRun,
  plan,
  submit,
  stats,
  wrong,
};
