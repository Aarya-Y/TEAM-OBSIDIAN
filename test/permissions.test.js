'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');

let env;
test.before(async () => { env = await startApp(); });
test.after(() => env.close());

test('every protected route needs a session', async () => {
  const anon = env.client();
  for (const path of ['/auth/me', '/me/profile', '/tasks', '/employees', '/admin/stats', '/leader/handovers']) {
    assert.equal((await anon.get(path)).status, 401, path);
  }
  assert.equal((await anon.post('/tasks', {})).status, 401);
});

test('employees only see their own data', async () => {
  const arjun = await env.as('employee');
  const me = await arjun.get('/me/profile');
  assert.equal(me.status, 200);
  assert.equal(me.data.id, 1);
  for (const path of ['/employees', '/employees/2', '/tasks', '/tasks/1', '/tasks/1/candidates', '/admin/stats', '/admin/users', '/admin/audit']) {
    assert.equal((await arjun.get(path)).status, 403, path);
  }
  assert.equal((await arjun.post('/tasks', { title: 'x' })).status, 403);
  assert.equal((await arjun.put('/employees/2', {})).status, 403);
  // My tasks shows teammates by name only
  const tasks = await arjun.get('/me/tasks');
  assert.ok(tasks.data.items.every((t) => t.teammates.every((n) => typeof n === 'string')));
});

test('HR can search and assign but cannot edit profiles or manage users', async () => {
  const hr = await env.as('hr');
  assert.equal((await hr.get('/employees')).status, 200);
  assert.equal((await hr.get('/employees/5')).status, 200);
  assert.equal((await hr.put('/employees/5', { name: 'X' })).status, 403);
  assert.equal((await hr.put('/employees/5/leader', { isTeamLeader: true })).status, 403);
  assert.equal((await hr.get('/admin/stats')).status, 403);
  assert.equal((await hr.del('/admin/users/1')).status, 403);
  assert.equal((await hr.put('/admin/users/3/role', { role: 'admin' })).status, 403);
  assert.equal((await hr.post('/tasks/1/cancel')).status, 403);
});

test('admin has full access but cannot lock themselves out', async () => {
  const admin = await env.as('admin');
  for (const path of ['/admin/stats', '/admin/users', '/admin/audit', '/employees', '/tasks', '/leader/handovers']) {
    assert.equal((await admin.get(path)).status, 200, path);
  }
  const self = (await admin.get('/admin/users?q=admin@company.com')).data.items[0];
  assert.equal((await admin.put(`/admin/users/${self.id}/role`, { role: 'hr' })).status, 400);
  assert.equal((await admin.del(`/admin/users/${self.id}`)).status, 400);
});

test('team-leader pages are only for designated leaders', async () => {
  assert.equal((await (await env.as('employee')).get('/leader/tasks')).status, 403);
  const priya = await env.as('leader');
  const r = await priya.get('/leader/tasks');
  assert.equal(r.status, 200);
  assert.ok(r.data.items.some((t) => t.title === 'Payment Gateway'));
  const other = env.db.get("SELECT id FROM tasks WHERE status = 'active' AND leader_id <> 2 LIMIT 1").id;
  assert.equal((await priya.post(`/tasks/${other}/complete`)).status, 403);
});

test('role changes take effect immediately, checked on the server for every request', async () => {
  const admin = await env.as('admin');
  const arjunUser = (await admin.get('/admin/users?q=arjun001')).data.items[0];
  const arjun = await env.as('employee');
  assert.equal((await arjun.get('/employees')).status, 403);
  assert.equal((await admin.put(`/admin/users/${arjunUser.id}/role`, { role: 'hr' })).status, 200);
  assert.equal((await arjun.get('/employees')).status, 200);
  assert.equal((await admin.put(`/admin/users/${arjunUser.id}/role`, { role: 'employee' })).status, 200);
  assert.equal((await arjun.get('/employees')).status, 403);
});

test('signing in with the wrong role is refused with a helpful message', async () => {
  const c = env.client();
  const r = await c.post('/auth/login', { email: 'hr_admin@company.com', password: 'admin123', role: 'admin' });
  assert.equal(r.status, 401);
  assert.match(r.data.error, /signs in as HR/);
  assert.equal((await c.get('/auth/me')).status, 401);
});

test('state-changing requests without the fetch header are blocked (CSRF)', async () => {
  const c = env.client();
  const r = await c.raw('POST', '/auth/login', { email: 'x@y.z', password: 'p', role: 'hr' }, { 'X-Requested-With': '' });
  assert.equal(r.status, 403);
});

test('passwords are stored as scrypt hashes, never plain text', () => {
  for (const u of env.db.all('SELECT password_hash FROM users')) {
    assert.match(u.password_hash, /^scrypt\$16384\$8\$1\$/);
    assert.ok(!u.password_hash.includes('pass123'));
  }
});
