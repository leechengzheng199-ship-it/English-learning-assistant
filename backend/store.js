'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function emptyDb() {
  return {
    users: [],
    tenants: [],
    applications: [],
    memberships: [],
    sessions: [],
    learningRecords: [],
    studySessions: [],
    practiceLogs: [],
    conversations: [],
    messages: [],
    userBankPrefs: [],
    bankImports: [],
  };
}

function createStore(options = {}) {
  const dbPath = options.dbPath;
  const dataDir = path.dirname(dbPath);
  let db = emptyDb();

  function ensureDir() {
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  }

  function writeDb(next) {
    ensureDir();
    const tmp = `${dbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, dbPath);
    db = next;
  }

  function readOrInit() {
    ensureDir();
    if (!fs.existsSync(dbPath)) {
      const fresh = emptyDb();
      writeDb(fresh);
      return;
    }
    try {
      const raw = fs.readFileSync(dbPath, 'utf8');
      const parsed = JSON.parse(raw);
      db = { ...emptyDb(), ...parsed };
    } catch {
      const bak = `${dbPath}.corrupt-${Date.now()}`;
      try { fs.copyFileSync(dbPath, bak); } catch { /* ignore */ }
      writeDb(emptyDb());
    }
  }

  readOrInit();

  function id(prefix) {
    return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function cleanup(sessionTtlDays = 14) {
    const now = Date.now();
    const ttlMs = sessionTtlDays * 86400000;
    db.sessions = db.sessions.filter((s) => {
      const exp = Date.parse(s.expiresAt || 0);
      return Number.isFinite(exp) && exp > now;
    });
    db.studySessions = db.studySessions.filter((s) => {
      if (s.status !== 'ended') return true;
      const t = Date.parse(s.endedAt || s.updatedAt || 0);
      return !Number.isFinite(t) || now - t < ttlMs;
    });
    writeDb(db);
  }

  function findUserByEmail(email) {
    const e = String(email || '').trim().toLowerCase();
    return db.users.find((u) => u.email === e) || null;
  }

  function publicUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt,
    };
  }

  function getLearningRecord(applicationId, userId, bankId = 'cet46') {
    const bid = String(bankId || 'cet46');
    let row = db.learningRecords.find(
      (r) => r.applicationId === applicationId && r.userId === userId && (r.bankId || 'cet46') === bid,
    );
    if (!row) {
      // migrate legacy records without bankId into default bank once
      if (bid === 'cet46') {
        row = db.learningRecords.find(
          (r) => r.applicationId === applicationId && r.userId === userId && !r.bankId,
        );
        if (row) {
          row.bankId = 'cet46';
          writeDb(db);
          return row;
        }
      }
      row = {
        id: id('lr'),
        applicationId,
        userId,
        bankId: bid,
        record: { words: {} },
        updatedAt: nowIso(),
      };
      db.learningRecords.push(row);
      writeDb(db);
    }
    return row;
  }

  function saveLearningRecord(applicationId, userId, record, bankId = 'cet46') {
    const row = getLearningRecord(applicationId, userId, bankId);
    row.record = record;
    row.bankId = String(bankId || 'cet46');
    row.updatedAt = nowIso();
    writeDb(db);
    return row;
  }

  function getUserBankPref(userId) {
    return db.userBankPrefs.find((p) => p.userId === userId) || null;
  }

  function setUserBankPref(userId, { bankId }) {
    let row = getUserBankPref(userId);
    if (!row) {
      row = { userId, bankId, updatedAt: nowIso() };
      db.userBankPrefs.push(row);
    } else {
      row.bankId = bankId;
      row.updatedAt = nowIso();
    }
    writeDb(db);
    return row;
  }

  function getBankImport(userId, bankId) {
    return db.bankImports.find((r) => r.userId === userId && r.bankId === bankId) || null;
  }

  function saveBankImport(userId, bankId, { words, source, citations }) {
    let row = getBankImport(userId, bankId);
    const payload = {
      userId,
      bankId,
      words: Array.isArray(words) ? words : [],
      source: source || 'local-seed',
      citations: Array.isArray(citations) ? citations : [],
      importedAt: nowIso(),
    };
    if (!row) {
      db.bankImports.push(payload);
      row = payload;
    } else {
      Object.assign(row, payload);
    }
    writeDb(db);
    return row;
  }

  function getStudySession(sessionId) {
    return db.studySessions.find((s) => s.id === sessionId) || null;
  }

  function listStudySessions(applicationId, userId) {
    return db.studySessions.filter(
      (s) => s.applicationId === applicationId && s.userId === userId
    );
  }

  return {
    db: () => db,
    persist: () => writeDb(db),
    reload: () => { readOrInit(); return db; },
    id,
    nowIso,
    cleanup,
    emptyDb,
    findUserByEmail,
    publicUser,
    getLearningRecord,
    saveLearningRecord,
    getUserBankPref,
    setUserBankPref,
    getBankImport,
    saveBankImport,
    getStudySession,
    listStudySessions,
    createUser(user) {
      db.users.push(user);
      writeDb(db);
      return user;
    },
    createTenant(tenant) {
      db.tenants.push(tenant);
      writeDb(db);
      return tenant;
    },
    createApplication(app) {
      db.applications.push(app);
      writeDb(db);
      return app;
    },
    createMembership(m) {
      db.memberships.push(m);
      writeDb(db);
      return m;
    },
    createSession(session) {
      db.sessions.push(session);
      writeDb(db);
      return session;
    },
    findSessionByHash(tokenHash) {
      return db.sessions.find((s) => s.tokenHash === tokenHash) || null;
    },
    deleteSessionByHash(tokenHash) {
      db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
      writeDb(db);
    },
    saveStudySession(session) {
      const idx = db.studySessions.findIndex((s) => s.id === session.id);
      if (idx >= 0) db.studySessions[idx] = session;
      else db.studySessions.push(session);
      writeDb(db);
      return session;
    },
    appendPracticeLog(log) {
      db.practiceLogs.push(log);
      writeDb(db);
      return log;
    },
    listPracticeLogs(applicationId, userId) {
      return db.practiceLogs.filter(
        (l) => l.applicationId === applicationId && l.userId === userId
      );
    },
  };
}

module.exports = { createStore, emptyDb };
