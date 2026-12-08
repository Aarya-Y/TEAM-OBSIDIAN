'use strict';
const express = require('express');
const v = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { hashPassword, verifyPassword, dummyVerify } = require('../lib/password');
const { setSessionCookie, clearSessionCookie } = require('../lib/session');
const { audit } = require('../lib/audit');
const { requireAuth } = require('../middleware/auth');
const { empCode } = require('../lib/catalog');

const ROLE_LABEL = { admin: 'Admin', hr: 'HR', employee: 'Employee' };

function mePayload(db, user) {
  let employee = null;
  if (user.employeeId) {
    const e = db.get('SELECT id, name, dept, job_title, experience, workload, is_team_leader FROM employees WHERE id = ?', user.employeeId);
    if (e) {
      employee = {
        id: e.id, code: empCode(e.id), name: e.name, dept: e.dept, jobTitle: e.job_title,
        experience: e.experience, workload: e.workload, isTeamLeader: !!e.is_team_leader,
      };
    }
  }
  return { user: { id: user.id, email: user.email, role: user.role, name: user.name }, employee };
}

/** Very small in-memory limiter: 8 failed sign-ins per IP+email per 10 minutes. */
function makeLimiter() {
  const hits = new Map();
  const WINDOW = 10 * 60 * 1000;
  const MAX = 8;
  return {
    blocked(key) {
      const h = hits.get(key);
      if (!h) return false;
      if (Date.now() - h.first > WINDOW) { hits.delete(key); return false; }
      return h.count >= MAX;
    },
    fail(key) {
      const h = hits.get(key);
      if (!h || Date.now() - h.first > WINDOW) hits.set(key, { first: Date.now(), count: 1 });
      else h.count += 1;
      if (hits.size > 10000) hits.clear();
    },
    reset(key) { hits.delete(key); },
  };
}

module.exports = function authRoutes({ db, config }) {
  const r = express.Router();
  const limiter = makeLimiter();
  const cookieOpts = { secret: config.sessionSecret, hours: config.sessionHours, secure: config.production };

  r.post('/login', async (req, res) => {
    const body = req.body || {};
    const role = v.role(body.role);
    if (typeof body.email !== 'string' || !body.email.trim() || typeof body.password !== 'string' || !body.password) {
      throw new HttpError(400, 'Enter your email and password.');
    }
    const email = body.email.trim().toLowerCase().slice(0, 254);
    const key = `${req.ip}|${email}`;
    if (limiter.blocked(key)) throw new HttpError(429, 'Too many failed attempts. Wait a few minutes and try again.');

    const u = db.get('SELECT id, email, role, password_hash FROM users WHERE email = ?', email);
    const ok = u ? await verifyPassword(body.password, u.password_hash) : await dummyVerify(body.password);
    if (!ok) {
      limiter.fail(key);
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    if (u.role !== role) {
      throw new HttpError(401, `This account signs in as ${ROLE_LABEL[u.role]}. Choose ${ROLE_LABEL[u.role]} and try again.`, { field: 'role' });
    }
    limiter.reset(key);
    setSessionCookie(res, u.id, cookieOpts);
    audit(db, u.email, 'auth.login', `Signed in as ${ROLE_LABEL[u.role]}`);
    const fresh = db.get(
      `SELECT u.id, u.email, u.role, u.display_name, u.employee_id, e.name, e.is_team_leader
         FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.id = ?`, u.id);
    res.json(mePayload(db, {
      id: fresh.id, email: fresh.email, role: fresh.role, name: fresh.name || fresh.display_name,
      employeeId: fresh.employee_id, isTeamLeader: !!fresh.is_team_leader,
    }));
  });

  r.post('/register', async (req, res) => {
    const input = v.registration(req.body || {});
    if (db.get('SELECT 1 AS x FROM users WHERE email = ?', input.email)) {
      throw new HttpError(409, 'An account with this email already exists. Sign in instead.', { field: 'email' });
    }
    const hash = await hashPassword(input.password);
    let userId;
    try {
      userId = db.tx(() => {
        const e = db.run(
          `INSERT INTO employees (name, dept, experience, workload, job_title, email, location, shift, joined_date)
           VALUES (?, ?, ?, 0, ?, ?, ?, ?, date('now'))`,
          input.name, input.dept, input.experience, input.jobTitle, input.email, input.location, input.shift);
        const empId = Number(e.lastInsertRowid);
        const u = db.run("INSERT INTO users (email, display_name, role, password_hash, employee_id) VALUES (?, ?, 'employee', ?, ?)",
          input.email, input.name, hash, empId);
        audit(db, input.email, 'auth.register', `New employee ${input.name} (${empCode(empId)}), ${input.dept}`);
        return Number(u.lastInsertRowid);
      });
    } catch (err) {
      if (/UNIQUE/.test(String(err.message))) {
        throw new HttpError(409, 'An account with this email already exists. Sign in instead.', { field: 'email' });
      }
      throw err;
    }
    setSessionCookie(res, userId, cookieOpts);
    const empId = db.get('SELECT employee_id FROM users WHERE id = ?', userId).employee_id;
    res.status(201).json(mePayload(db, {
      id: userId, email: input.email, role: 'employee', name: input.name, employeeId: empId, isTeamLeader: false,
    }));
  });

  r.post('/logout', (req, res) => {
    if (req.user) audit(db, req.user.email, 'auth.logout', '');
    clearSessionCookie(res, cookieOpts);
    res.json({ ok: true });
  });

  r.get('/me', requireAuth, (req, res) => {
    res.json(mePayload(db, req.user));
  });

  return r;
};
