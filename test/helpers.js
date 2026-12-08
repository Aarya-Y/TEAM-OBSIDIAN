'use strict';
/** Test helpers: an in-memory database seeded from the real generator, a running server and a cookie-aware client. */
const { openDb } = require('../src/db');
const { seed } = require('../src/db/seed');
const { createApp } = require('../src/app');

const LOGINS = {
  admin: ['admin@company.com', 'Admin@2026', 'admin'],
  hr: ['hr_admin@company.com', 'admin123', 'hr'],
  employee: ['arjun001@company.com', 'pass123', 'employee'],
  leader: ['priya002@company.com', 'pass123', 'employee'],
};

function client(base) {
  let cookie = '';
  async function call(method, path, body, headers = {}) {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    let data = {};
    try { data = await res.json(); } catch { data = {}; }
    return { status: res.status, data };
  }
  return {
    get: (p) => call('GET', p),
    post: (p, b) => call('POST', p, b ?? {}),
    put: (p, b) => call('PUT', p, b ?? {}),
    del: (p) => call('DELETE', p),
    raw: call,
    async as(who) {
      const [email, password, role] = LOGINS[who];
      const r = await call('POST', '/auth/login', { email, password, role });
      if (r.status !== 200) throw new Error(`login as ${who} failed: ${r.status} ${JSON.stringify(r.data)}`);
      return this;
    },
  };
}

async function startApp({ count = 1500 } = {}) {
  const db = openDb(':memory:');
  await seed(db, { count, source: 'generate' });
  const config = { sessionSecret: 'test-secret-not-for-production', sessionHours: 1, production: false, quiet: true };
  const app = createApp({ db, config });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    db,
    base,
    client: () => client(base),
    as: (who) => client(base).as(who),
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => { db.close(); resolve(); }); }),
  };
}

let nextName = 0;
/** Insert a controlled employee: addEmployee(db, { skills: { React: 5 }, workload: 10, experience: 6 }) → id */
function addEmployee(db, { name, dept = 'Software Development', experience = 5, workload = 0, leader = false, skills = {} } = {}) {
  nextName += 1;
  const r = db.run(
    'INSERT INTO employees (name, dept, experience, workload, is_team_leader, job_title) VALUES (?, ?, ?, ?, ?, ?)',
    name || `Test Person ${nextName}`, dept, experience, workload, leader ? 1 : 0, 'Test Engineer',
  );
  const id = Number(r.lastInsertRowid);
  for (const [skill, level] of Object.entries(skills)) db.run('INSERT INTO skills (employee_id, skill, level) VALUES (?, ?, ?)', id, skill, level);
  return id;
}

const workloadOf = (db, id) => db.get('SELECT workload FROM employees WHERE id = ?', id).workload;

module.exports = { startApp, client, addEmployee, workloadOf, LOGINS };
