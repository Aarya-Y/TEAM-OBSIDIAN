'use strict';
const path = require('path');
const express = require('express');
const { HttpError } = require('./lib/errors');
const { loadSession } = require('./middleware/auth');
const { DEPARTMENTS, SKILLS, LOCATIONS, SHIFTS, LIMITS } = require('./lib/catalog');
const { DEMO_ACCOUNTS, demoPasswords } = require('./db/seed');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function securityHeaders(_req, res, next) {
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
    "font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

/** Blocks cross-site form posts: every state-changing API call must come from our own fetch(). */
function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'fetch') return next(new HttpError(403, 'Request blocked. Reload the page and try again.'));
  next();
}

function createApp({ db, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', csrfGuard, (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use(loadSession(db, config.sessionSecret));

  const ctx = { db, config };
  // Demo sign-in hints are shown on the login page outside production only (DEMO_HINTS=0 turns them off).
  const demo = !config.production && process.env.DEMO_HINTS !== '0'
    ? (() => {
      const pw = demoPasswords();
      return DEMO_ACCOUNTS.map((a) => ({
        role: a.role, email: a.email, password: pw[a.key],
        label: { admin: 'Admin', hr: 'HR', employee: 'Employee', leader: 'Employee + team leader' }[a.key],
      }));
    })()
    : [];
  app.get('/api/meta', (_req, res) => res.json({ departments: DEPARTMENTS, skills: SKILLS, locations: LOCATIONS, shifts: SHIFTS, limits: LIMITS, demo }));
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', require('./routes/auth')(ctx));
  app.use('/api/me', require('./routes/me')(ctx));
  app.use('/api/employees', require('./routes/employees')(ctx));
  app.use('/api/tasks', require('./routes/tasks')(ctx));
  app.use('/api/leader', require('./routes/leader')(ctx));
  app.use('/api/admin', require('./routes/admin')(ctx));
  app.use('/api/skills', require('./routes/skills')(ctx));
  app.use('/api/groups', require('./routes/groups')(ctx));
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));

  app.use(express.static(PUBLIC_DIR, { index: 'index.html', maxAge: config.production ? '1h' : 0 }));
  app.get('/app', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'app.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'The request body is not valid JSON.' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'The request is too large.' });
    }
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, ...err.extra });
    }
    const busy = err && (err.errcode === 5 || err.errcode === 6 || /database is locked|SQLITE_BUSY/i.test(String(err.message)));
    if (busy) return res.status(503).json({ error: 'The database is busy. Please try again in a moment.' });
    if (!config.quiet) console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
    if (!req.path.startsWith('/api')) return res.status(500).send('Something went wrong.');
    res.status(500).json({ error: 'Something went wrong on our side. Your change was not saved — please try again.' });
  });

  return app;
}

module.exports = { createApp };
