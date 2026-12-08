'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addEmployee } = require('./helpers');

let env;
test.before(async () => { env = await startApp(); });
test.after(() => env.close());

test('only HR and Admin can use skill search, groups and history', async () => {
  const anon = env.client();
  const emp = await env.as('employee');
  for (const path of ['/skills', '/skills/people?skills=React', '/groups', '/groups/history']) {
    assert.equal((await anon.get(path)).status, 401, path);
    assert.equal((await emp.get(path)).status, 403, path);
  }
  assert.equal((await emp.post('/groups', { name: 'Nope' })).status, 403);
  const admin = await env.as('admin');
  assert.equal((await admin.get('/groups')).status, 200);
});

test('skill catalogue lists every skill with counts and filters by text', async () => {
  const hr = await env.as('hr');
  const all = await hr.get('/skills');
  assert.equal(all.status, 200);
  assert.equal(all.data.items.length, all.data.allSkills);
  const py = await hr.get('/skills?q=py');
  assert.ok(py.data.items.length >= 1);
  assert.ok(py.data.items.every((x) => x.skill.toLowerCase().includes('py')));
  assert.ok(py.data.items.every((x) => x.available <= x.people));
});

test('people search ranks by matched skills and honours any / all, level and capacity', async () => {
  const hr = await env.as('hr');
  const both = addEmployee(env.db, { name: 'Zed Both', skills: { Rust: 5, gRPC: 5 }, workload: 0 });
  const one = addEmployee(env.db, { name: 'Zed One', skills: { Rust: 5 }, workload: 0 });
  const busy = addEmployee(env.db, { name: 'Zed Busy', skills: { Rust: 5, gRPC: 5 }, workload: 100 });

  const any = await hr.get('/skills/people?skills=Rust|gRPC&mode=any&minLevel=5&pageSize=100');
  assert.equal(any.status, 200);
  const ids = any.data.items.map((p) => p.id);
  assert.ok(ids.includes(both) && ids.includes(one) && ids.includes(busy));
  assert.ok(ids.indexOf(both) < ids.indexOf(one), 'two matches rank above one');

  const all = await hr.get('/skills/people?skills=Rust|gRPC&mode=all&minLevel=5&pageSize=100');
  assert.ok(all.data.items.every((p) => p.matchCount === 2));
  assert.ok(!all.data.items.some((p) => p.id === one));

  const free = await hr.get('/skills/people?skills=Rust|gRPC&mode=all&minLevel=5&minFree=50&pageSize=100');
  assert.ok(!free.data.items.some((p) => p.id === busy));
  assert.ok(free.data.items.some((p) => p.id === both));

  const text = await hr.get('/skills/people?q=testing&pageSize=5');
  assert.ok(text.data.skills.length > 1);
  assert.ok(text.data.skills.every((s) => s.toLowerCase().includes('testing')));

  assert.equal((await hr.get('/skills/people?skills=NotASkill')).status, 400);
  assert.equal((await hr.get('/skills/people?skills=Rust&minLevel=9')).status, 400);
});

test('a group can be created from existing employees and new joiners, with history', async () => {
  const hr = await env.as('hr');
  const before = env.db.get('SELECT COUNT(*) AS n FROM employees').n;
  const r = await hr.post('/groups', {
    name: 'Campus batch', description: 'Freshers',
    employeeIds: [1, 2],
    newMembers: [
      { name: 'Divya S', dept: 'Software Development', experience: 0, location: 'Chennai', skills: [{ skill: 'Java', level: 2 }] },
      { name: 'Rahul M', dept: 'Quality Assurance' },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.added, 2);
  assert.equal(r.data.created, 2);
  assert.equal(env.db.get('SELECT COUNT(*) AS n FROM employees').n, before + 2);
  const newbie = env.db.get('SELECT * FROM employees WHERE id = ?', r.data.createdIds[0]);
  assert.equal(newbie.workload, 0);
  assert.equal(newbie.job_title, 'Software Engineer');

  const g = await hr.get(`/groups/${r.data.id}`);
  assert.equal(g.data.members, 4);
  assert.equal(g.data.memberList.filter((m) => m.source === 'new').length, 2);
  assert.deepEqual(g.data.history.map((x) => x.action).sort(), ['group.create', 'members.add', 'members.new']);

  // New joiners are searchable by skill straight away.
  const s = await hr.get('/skills/people?skills=Java&pageSize=100&minExp=0');
  assert.ok(s.data.total >= 1);

  // Remove, re-add, duplicate add.
  assert.equal((await hr.del(`/groups/${r.data.id}/members/2`)).status, 200);
  assert.equal((await hr.get(`/groups/${r.data.id}`)).data.members, 3);
  const again = await hr.post(`/groups/${r.data.id}/members`, { employeeIds: [2, 1] });
  assert.equal(again.data.added, 1);
  assert.deepEqual(again.data.already.length, 1);
  assert.equal((await hr.del(`/groups/${r.data.id}/members/999999`)).status, 404);

  // Archive blocks adding; restore allows it again.
  assert.equal((await hr.post(`/groups/${r.data.id}/archive`)).status, 200);
  assert.equal((await hr.post(`/groups/${r.data.id}/members`, { employeeIds: [5] })).status, 409);
  assert.equal((await hr.post(`/groups/${r.data.id}/restore`)).status, 200);

  // The combined timeline shows group and task events, newest first.
  const h = await hr.get('/groups/history?pageSize=50');
  assert.equal(h.status, 200);
  assert.ok(h.data.items.some((x) => x.kind === 'group' && x.target === r.data.id));
  assert.ok(h.data.items.some((x) => x.kind === 'task'));
  const times = h.data.items.map((x) => x.time);
  assert.deepEqual(times, [...times].sort().reverse());
  const onlyGroups = await hr.get('/groups/history?type=groups&q=Campus');
  assert.ok(onlyGroups.data.items.length >= 5 && onlyGroups.data.items.every((x) => x.kind === 'group'));
});

test('group input is validated and nothing is saved on error', async () => {
  const hr = await env.as('hr');
  const count = () => env.db.get('SELECT COUNT(*) AS n FROM member_groups').n;
  const before = count();
  assert.equal((await hr.post('/groups', { name: 'x' })).status, 400);
  const bad = await hr.post('/groups', { name: 'Bad batch', newMembers: [{ name: 'Ok Person', dept: 'Software Development' }, { name: 'Y', dept: 'Nope' }] });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.row, 1);
  const missing = await hr.post('/groups', { name: 'Ghosts', employeeIds: [99999999] });
  assert.equal(missing.status, 404);
  assert.equal(count(), before, 'failed requests roll back');
  assert.equal((await hr.post('/groups', { name: '<script>' })).status, 400);
});
