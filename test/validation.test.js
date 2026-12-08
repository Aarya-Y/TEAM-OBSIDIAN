'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');

let env;
let hr;
test.before(async () => { env = await startApp(); hr = await env.as('hr'); });
test.after(() => env.close());

const good = { title: 'Valid task title', skills: ['React'], size: 3, workloadPct: 30, minExp: 2 };

test('task input is validated on the server with field-level messages', async () => {
  const cases = [
    [{ title: '' }, 'title'], [{ title: 'ab' }, 'title'], [{ title: '<script>alert(1)</script>' }, 'title'],
    [{ skills: [] }, 'skills'], [{ skills: ['Not A Skill'] }, 'skills'], [{ skills: 'React' }, 'skills'],
    [{ size: 0 }, 'size'], [{ size: 51 }, 'size'], [{ size: 2.5 }, 'size'], [{ size: 'three' }, 'size'],
    [{ workloadPct: 0 }, 'workloadPct'], [{ workloadPct: 101 }, 'workloadPct'],
    [{ minExp: -1 }, 'minExp'], [{ minExp: 41 }, 'minExp'], [{ minExp: undefined }, 'minExp'],
  ];
  for (const [patch, field] of cases) {
    const r = await hr.post('/tasks', { ...good, ...patch });
    assert.equal(r.status, 400, JSON.stringify(patch));
    assert.equal(r.data.field, field, JSON.stringify(patch));
    assert.ok(r.data.error.length > 5);
  }
  assert.equal((await hr.post('/tasks', good)).status, 201);
  assert.equal((await hr.post('/tasks', { ...good, size: 50, workloadPct: 100, minExp: 40 })).status, 201);
  assert.equal((await hr.post('/tasks', { ...good, size: 1, workloadPct: 1, minExp: 0 })).status, 201);
});

test('wrong login gives one generic message', async () => {
  const c = env.client();
  const wrongPw = await c.post('/auth/login', { email: 'hr_admin@company.com', password: 'nope', role: 'hr' });
  const noUser = await c.post('/auth/login', { email: 'nobody@company.com', password: 'nope', role: 'hr' });
  assert.equal(wrongPw.status, 401);
  assert.equal(noUser.status, 401);
  assert.equal(wrongPw.data.error, noUser.data.error);
  assert.equal((await c.post('/auth/login', { email: 'a@b.c', password: 'x', role: 'superuser' })).status, 400);
});

test('registration validates input and refuses duplicates', async () => {
  const c = env.client();
  const body = { name: 'New Starter', email: 'new.starter@company.com', password: 'Welcome123', dept: 'Data, AI & Analytics', experience: 1, jobTitle: 'Data Analyst', location: 'Pune' };
  assert.equal((await c.post('/auth/register', { ...body, password: 'short' })).data.field, 'password');
  assert.equal((await c.post('/auth/register', { ...body, email: 'not-an-email' })).data.field, 'email');
  assert.equal((await c.post('/auth/register', { ...body, dept: 'Underwater Basket Weaving' })).data.field, 'dept');
  assert.equal((await c.post('/auth/register', { ...body, jobTitle: 'Chief Wizard' })).data.field, 'jobTitle');
  assert.equal((await c.post('/auth/register', { ...body, experience: 41 })).data.field, 'experience');
  const ok = await c.post('/auth/register', body);
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.employee.jobTitle, 'Data Analyst');
  assert.equal((await c.get('/me/profile')).data.skills.length, 0); // signed in, ready to add skills
  const dup = await env.client().post('/auth/register', { ...body, email: 'NEW.STARTER@company.com' });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.field, 'email');
});

test('employees can only save valid skills with levels 1–5', async () => {
  const arjun = await env.as('employee');
  const bad = [
    [{ skill: 'React', level: 6 }], [{ skill: 'React', level: 0 }], [{ skill: 'React', level: 'high' }],
    [{ skill: 'Made Up', level: 3 }], [{ skill: 'React', level: 3 }, { skill: 'React', level: 4 }],
  ];
  for (const skills of bad) {
    const r = await arjun.put('/me/skills', { experience: 4, skills });
    assert.equal(r.status, 400, JSON.stringify(skills));
    assert.equal(r.data.field, 'skills');
  }
  assert.equal((await arjun.put('/me/skills', { experience: 99, skills: [] })).data.field, 'experience');
  const ok = await arjun.put('/me/skills', { experience: 5, skills: [{ skill: 'React', level: 5 }, { skill: 'Node.js', level: 4 }, { skill: 'SQL', level: 3 }] });
  assert.equal(ok.status, 200);
  const p = await arjun.get('/me/profile');
  assert.equal(p.data.experience, 5);
  assert.deepEqual(p.data.skills.find((s) => s.skill === 'React'), { skill: 'React', level: 5 });
});

test('malformed requests get friendly errors instead of crashing', async () => {
  const r = await hr.raw('POST', '/tasks', '{"title": "broken json"');
  assert.equal(r.status, 400);
  assert.match(r.data.error, /not valid JSON/);
  assert.equal((await hr.get('/tasks/abc')).status, 400);
  assert.equal((await hr.get('/tasks/999999')).status, 404);
  assert.equal((await hr.get('/no-such-route')).status, 404);
});

test('a database failure returns a friendly 500 and the server keeps working', async () => {
  const admin = await env.as('admin');
  const original = env.db.all;
  env.db.all = () => { throw new Error('disk I/O error'); };
  try {
    const r = await admin.get('/admin/audit');
    assert.equal(r.status, 500);
    assert.match(r.data.error, /Something went wrong on our side/);
    assert.ok(!r.data.error.includes('disk I/O'));
  } finally {
    env.db.all = original;
  }
  assert.equal((await admin.get('/admin/audit')).status, 200);
});
