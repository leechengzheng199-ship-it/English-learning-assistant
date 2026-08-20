'use strict';

const crypto = require('node:crypto');

const COOKIE_NAME = 'ew_session';
const MIN_PASSWORD = 8;

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  const next = crypto.scryptSync(String(password), salt, 64);
  const prev = Buffer.from(hash, 'hex');
  if (next.length !== prev.length) return false;
  return crypto.timingSafeEqual(next, prev);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCookies(header) {
  const out = {};
  const raw = String(header || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function cookieHeader(token, { maxAgeSec, secure }) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function clearCookieHeader({ secure }) {
  const parts = [
    `${COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function createAuth({ store, config }) {
  const ttlDays = config.sessionTtlDays || 14;

  function issueSession(user, application, tenant) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + ttlDays * 86400000).toISOString();
    store.createSession({
      id: store.id('sess'),
      userId: user.id,
      applicationId: application.id,
      tenantId: tenant.id,
      tokenHash: hashToken(token),
      expiresAt,
      createdAt: store.nowIso(),
    });
    return { token, expiresAt };
  }

  function register({ email, password, displayName }) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      const err = new Error('Invalid email');
      err.code = 'invalid_email';
      throw err;
    }
    if (String(password || '').length < MIN_PASSWORD) {
      const err = new Error(`Password must be at least ${MIN_PASSWORD} characters`);
      err.code = 'weak_password';
      throw err;
    }
    if (store.findUserByEmail(normalized)) {
      const err = new Error('Email already registered');
      err.code = 'email_taken';
      throw err;
    }

    const { salt, hash } = hashPassword(password);
    const user = {
      id: store.id('user'),
      email: normalized,
      displayName: String(displayName || normalized.split('@')[0]).slice(0, 64),
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: store.nowIso(),
    };
    const tenant = {
      id: store.id('tenant'),
      name: `${user.displayName}'s workspace`,
      ownerUserId: user.id,
      createdAt: store.nowIso(),
    };
    const application = {
      id: store.id('app'),
      tenantId: tenant.id,
      name: 'English Learning',
      createdAt: store.nowIso(),
    };
    const membership = {
      id: store.id('mem'),
      tenantId: tenant.id,
      applicationId: application.id,
      userId: user.id,
      role: 'owner',
      createdAt: store.nowIso(),
    };

    store.createUser(user);
    store.createTenant(tenant);
    store.createApplication(application);
    store.createMembership(membership);
    store.getLearningRecord(application.id, user.id);

    const session = issueSession(user, application, tenant);
    return {
      user: store.publicUser(user),
      tenant: { id: tenant.id, name: tenant.name },
      application: { id: application.id, name: application.name },
      token: session.token,
      expiresAt: session.expiresAt,
    };
  }

  function login({ email, password }) {
    const user = store.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      const err = new Error('Invalid email or password');
      err.code = 'invalid_credentials';
      throw err;
    }
    const membership = store.db().memberships.find((m) => m.userId === user.id);
    const application = store.db().applications.find((a) => a.id === membership?.applicationId);
    const tenant = store.db().tenants.find((t) => t.id === membership?.tenantId);
    if (!membership || !application || !tenant) {
      const err = new Error('Account membership missing');
      err.code = 'membership_missing';
      throw err;
    }
    const session = issueSession(user, application, tenant);
    return {
      user: store.publicUser(user),
      tenant: { id: tenant.id, name: tenant.name },
      application: { id: application.id, name: application.name },
      token: session.token,
      expiresAt: session.expiresAt,
    };
  }

  function logout(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (token) store.deleteSessionByHash(hashToken(token));
  }

  function requireAuth(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (!token) {
      const err = new Error('Not authenticated');
      err.code = 'unauthorized';
      err.status = 401;
      throw err;
    }
    const session = store.findSessionByHash(hashToken(token));
    if (!session || Date.parse(session.expiresAt) <= Date.now()) {
      if (session) store.deleteSessionByHash(session.tokenHash);
      const err = new Error('Session expired');
      err.code = 'unauthorized';
      err.status = 401;
      throw err;
    }
    const user = store.db().users.find((u) => u.id === session.userId);
    const application = store.db().applications.find((a) => a.id === session.applicationId);
    const tenant = store.db().tenants.find((t) => t.id === session.tenantId);
    if (!user || !application || !tenant) {
      const err = new Error('Session identity missing');
      err.code = 'unauthorized';
      err.status = 401;
      throw err;
    }
    return {
      user: store.publicUser(user),
      application: { id: application.id, name: application.name },
      tenant: { id: tenant.id, name: tenant.name },
      session,
    };
  }

  return {
    register,
    login,
    logout,
    requireAuth,
    cookieHeader: (token) => cookieHeader(token, {
      maxAgeSec: ttlDays * 86400,
      secure: config.isProd,
    }),
    clearCookieHeader: () => clearCookieHeader({ secure: config.isProd }),
    COOKIE_NAME,
    hashPassword,
    verifyPassword,
    hashToken,
  };
}

module.exports = { createAuth, hashPassword, verifyPassword, hashToken, parseCookies };
