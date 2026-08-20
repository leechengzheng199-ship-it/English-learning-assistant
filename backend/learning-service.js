'use strict';

const crypto = require('node:crypto');

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

function createLearningService({ store, agentClient, getBankContext }) {
  function bankCtx(auth) {
    if (typeof getBankContext === 'function') {
      return getBankContext(auth);
    }
    throw new Error('getBankContext is required');
  }
  function normalizePos(pos) {
    return String(pos || '')
      .toLowerCase()
      .replace(/\./g, '')
      .trim();
  }

  function pickDistractors(word, allWords, count = 3) {
    const targetPos = normalizePos(word.pos);
    const others = allWords.filter((w) => w.id !== word.id);
    const samePos = targetPos
      ? others.filter((w) => normalizePos(w.pos) === targetPos)
      : [];
    const pool = samePos.length >= count ? samePos : others;
    return shuffle(pool).slice(0, count);
  }

  function buildQuestion(word, allWords, type) {
    const distractors = pickDistractors(word, allWords, 3);

    if (type === 'en2zh') {
      const options = shuffle([
        { label: word.meaning, correct: true },
        ...distractors.map((d) => ({ label: d.meaning, correct: false })),
      ]);
      return {
        type,
        prompt: `「${word.word}」的中文意思是？`,
        options: options.map((o) => ({ label: o.label })),
        correctIndex: options.findIndex((o) => o.correct),
        wordId: word.id,
      };
    }

    if (type === 'zh2en') {
      const options = shuffle([
        { label: word.word, correct: true },
        ...distractors.map((d) => ({ label: d.word, correct: false })),
      ]);
      return {
        type,
        prompt: `「${word.meaning}」对应的英文是？`,
        options: options.map((o) => ({ label: o.label })),
        correctIndex: options.findIndex((o) => o.correct),
        wordId: word.id,
      };
    }

    // cloze — blank length matches the target word; distractors share POS
    const sentence = word.example_en || `I like ${word.word}.`;
    const blank = '_'.repeat(Math.max(String(word.word).length, 4));
    const blanked = sentence.replace(
      new RegExp(`\\b${String(word.word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'),
      blank,
    );
    const options = shuffle([
      { label: word.word, correct: true },
      ...distractors.map((d) => ({ label: d.word, correct: false })),
    ]);
    return {
      type: 'cloze',
      prompt: `填空：${blanked}`,
      options: options.map((o) => ({ label: o.label })),
      correctIndex: options.findIndex((o) => o.correct),
      wordId: word.id,
    };
  }

  function publicQuestion(q) {
    return {
      type: q.type,
      prompt: q.prompt,
      options: q.options.map((o) => ({ label: o.label })),
      wordId: q.wordId,
    };
  }

  function currentQuestion(session) {
    const wordId = session.skillSession?.queue?.[session.skillSession.cursor];
    if (!wordId) return null;
    const built = session.questions?.[wordId];
    return built || null;
  }

  function ensureQuestion(session, wordId, wordBank) {
    if (!session.questions) session.questions = {};
    if (session.questions[wordId]) return session.questions[wordId];
    const word = wordBank.get(wordId);
    if (!word) return null;
    const types = ['en2zh', 'zh2en', 'cloze'];
    const type = types[crypto.randomInt(0, types.length)];
    const q = buildQuestion(word, wordBank.words, type);
    session.questions[wordId] = q;
    return q;
  }

  async function dashboard(auth) {
    const { bankId, wordBank } = bankCtx(auth);
    const lr = store.getLearningRecord(auth.application.id, auth.user.id, bankId);
    const today = todayUTC();
    const contextBase = {
      today,
      learning_record: lr.record,
      word_bank: wordBank.asSkillBank(),
    };

    let stats = null;
    let plan = null;
    let wrong = null;
    let agentError = null;
    try {
      const [s, p, w] = await Promise.all([
        agentClient.runReviewSkill('stats', contextBase),
        agentClient.runReviewSkill('plan', { ...contextBase, daily_limit: 10 }),
        agentClient.runReviewSkill('wrong', { ...contextBase, limit: 20 }),
      ]);
      stats = s.output;
      plan = p.output;
      wrong = w.output;
    } catch (err) {
      agentError = { code: err.code || 'agent_error', message: err.message };
    }

    return {
      today,
      bankId,
      stats,
      planPreview: plan ? {
        count: plan.items?.length || 0,
        items: (plan.items || []).map((i) => ({ wordId: i.wordId, word: i.word, reason: i.reason })),
      } : null,
      wrongWords: wrong?.words || [],
      agentError,
    };
  }

  async function createSession(auth, { mode = 'daily' } = {}) {
    const { bankId, wordBank } = bankCtx(auth);
    const lr = store.getLearningRecord(auth.application.id, auth.user.id, bankId);
    const today = todayUTC();
    let skillOut;
    try {
      if (mode === 'wrong') {
        const wrong = await agentClient.runReviewSkill('wrong', {
          today,
          learning_record: lr.record,
          limit: 10,
        });
        const ids = (wrong.output?.words || []).map((w) => w.wordId);
        skillOut = {
          output: {
            session: {
              date: today,
              queue: ids,
              cursor: 0,
              requeueCount: {},
              pendingRequeue: [],
              answered: {},
              completed: ids.length === 0,
            },
            items: ids.map((id) => {
              const w = wordBank.get(id);
              return { wordId: id, word: w?.word || id, reason: 'wrong' };
            }),
          },
        };
      } else if (mode === 'bank') {
        const ids = wordBank.asSkillBank().slice(0, 10).map((w) => w.id);
        skillOut = {
          output: {
            session: {
              date: today,
              queue: ids,
              cursor: 0,
              requeueCount: {},
              pendingRequeue: [],
              answered: {},
              completed: ids.length === 0,
            },
            items: ids.map((id) => {
              const w = wordBank.get(id);
              return { wordId: id, word: w?.word || id, reason: 'bank' };
            }),
          },
        };
      } else {
        skillOut = await agentClient.runReviewSkill('plan', {
          today,
          daily_limit: 10,
          word_bank: wordBank.asSkillBank(),
          learning_record: lr.record,
        });
      }
    } catch (err) {
      const e = new Error(err.message || 'Failed to create study plan');
      e.code = err.code || 'agent_error';
      e.status = err.status || 503;
      throw e;
    }

    const skillSession = skillOut.output.session;
    const session = {
      id: store.id('study'),
      applicationId: auth.application.id,
      userId: auth.user.id,
      bankId,
      mode,
      status: skillSession.completed ? 'ended' : 'active',
      createdAt: store.nowIso(),
      updatedAt: store.nowIso(),
      skillSession,
      questions: {},
      score: { correct: 0, total: 0 },
    };

    for (const wordId of skillSession.queue || []) {
      ensureQuestion(session, wordId, wordBank);
    }

    store.saveStudySession(session);
    const q = currentQuestion(session);
    return {
      session: publicSession(session),
      question: q ? publicQuestion(q) : null,
    };
  }

  function publicSession(session) {
    return {
      id: session.id,
      mode: session.mode,
      bankId: session.bankId || null,
      status: session.status,
      score: session.score,
      cursor: session.skillSession?.cursor || 0,
      total: session.skillSession?.queue?.length || 0,
      completed: Boolean(session.skillSession?.completed),
    };
  }

  function getSession(auth, sessionId) {
    const { wordBank } = bankCtx(auth);
    const session = store.getStudySession(sessionId);
    if (!session || session.applicationId !== auth.application.id || session.userId !== auth.user.id) {
      const err = new Error('Study session not found');
      err.code = 'not_found';
      err.status = 404;
      throw err;
    }
    const q = currentQuestion(session);
    return {
      session: publicSession(session),
      question: q ? publicQuestion(ensureQuestion(session, q.wordId, wordBank) || q) : null,
    };
  }

  async function answer(auth, sessionId, optionIndex) {
    const session = store.getStudySession(sessionId);
    if (!session || session.applicationId !== auth.application.id || session.userId !== auth.user.id) {
      const err = new Error('Study session not found');
      err.code = 'not_found';
      err.status = 404;
      throw err;
    }
    if (session.status !== 'active') {
      const err = new Error('Session already ended');
      err.code = 'session_ended';
      err.status = 400;
      throw err;
    }

    const bankId = session.bankId || bankCtx(auth).bankId;
    const { wordBank } = bankCtx(auth);

    const wordId = session.skillSession.queue[session.skillSession.cursor];
    if (!wordId) {
      session.status = 'ended';
      session.endedAt = store.nowIso();
      store.saveStudySession(session);
      return { correct: false, done: true, session: publicSession(session), question: null };
    }

    const question = ensureQuestion(session, wordId, wordBank);
    const idx = Number(optionIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= question.options.length) {
      const err = new Error('Invalid optionIndex');
      err.code = 'invalid_option';
      err.status = 400;
      throw err;
    }

    const correct = idx === question.correctIndex;
    const lr = store.getLearningRecord(auth.application.id, auth.user.id, bankId);

    let skillOut;
    try {
      skillOut = await agentClient.runReviewSkill('submit', {
        today: session.skillSession.date || todayUTC(),
        wordId,
        correct,
        learning_record: lr.record,
        session: session.skillSession,
        word_bank: wordBank.asSkillBank(),
      });
    } catch (err) {
      const e = new Error(err.message || 'submit skill failed');
      e.code = err.code || 'agent_error';
      e.status = err.status || 502;
      throw e;
    }

    const output = skillOut.output;
    store.saveLearningRecord(auth.application.id, auth.user.id, output.learning_record, bankId);
    session.skillSession = output.session;
    session.score.total += 1;
    if (correct) session.score.correct += 1;
    session.updatedAt = store.nowIso();
    if (output.session.completed) {
      session.status = 'ended';
      session.endedAt = store.nowIso();
    }

    if (output.nextWordId) ensureQuestion(session, output.nextWordId, wordBank);
    store.saveStudySession(session);

    store.appendPracticeLog({
      id: store.id('plog'),
      applicationId: auth.application.id,
      userId: auth.user.id,
      bankId,
      studySessionId: session.id,
      wordId,
      correct,
      questionType: question.type,
      createdAt: store.nowIso(),
    });

    const nextQ = currentQuestion(session);
    return {
      correct,
      done: session.status === 'ended',
      wordState: output.wordState,
      session: publicSession(session),
      question: nextQ ? publicQuestion(nextQ) : null,
    };
  }

  async function progress(auth) {
    const { bankId, wordBank } = bankCtx(auth);
    const lr = store.getLearningRecord(auth.application.id, auth.user.id, bankId);
    try {
      const stats = await agentClient.runReviewSkill('stats', {
        today: todayUTC(),
        learning_record: lr.record,
        word_bank: wordBank.asSkillBank(),
      });
      return { bankId, stats: stats.output, recordUpdatedAt: lr.updatedAt };
    } catch (err) {
      return {
        bankId,
        stats: null,
        recordUpdatedAt: lr.updatedAt,
        agentError: { code: err.code || 'agent_error', message: err.message },
      };
    }
  }

  async function wrongList(auth) {
    const { bankId, wordBank } = bankCtx(auth);
    const lr = store.getLearningRecord(auth.application.id, auth.user.id, bankId);
    try {
      const wrong = await agentClient.runReviewSkill('wrong', {
        today: todayUTC(),
        learning_record: lr.record,
        word_bank: wordBank.asSkillBank(),
        limit: 50,
      });
      return { bankId, words: wrong.output?.words || [] };
    } catch (err) {
      const e = new Error(err.message || 'wrong skill failed');
      e.code = err.code || 'agent_error';
      e.status = err.status || 503;
      throw e;
    }
  }

  return {
    dashboard,
    createSession,
    getSession,
    answer,
    progress,
    wrongList,
    publicQuestion,
    buildQuestion,
  };
}

module.exports = { createLearningService, todayUTC };
