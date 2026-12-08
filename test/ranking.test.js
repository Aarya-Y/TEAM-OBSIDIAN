'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addEmployee } = require('./helpers');

let env;
let hr;
test.before(async () => { env = await startApp(); hr = await env.as('hr'); });
test.after(() => env.close());

async function makeTask(body) {
  const r = await hr.post('/tasks', { title: 'Ranking test task', size: 2, workloadPct: 20, minExp: 2, ...body });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}

test('ranks by weighted score and explains matched and missing skills', async () => {
  // COBOL (Software Development) and Yocto (Embedded & IoT) never appear together in generated data.
  const best = addEmployee(env.db, { experience: 15, workload: 0, skills: { COBOL: 5, Yocto: 5 } });
  const partial = addEmployee(env.db, { experience: 4, workload: 50, skills: { COBOL: 3 } });
  const tooBusy = addEmployee(env.db, { experience: 10, workload: 90, skills: { COBOL: 5, Yocto: 5 } });
  const tooJunior = addEmployee(env.db, { experience: 1, workload: 0, skills: { COBOL: 5, Yocto: 5 } });
  const noSkills = addEmployee(env.db, { experience: 9, workload: 0, skills: { React: 5 } });

  const task = await makeTask({ skills: ['COBOL', 'Yocto'] });
  const r = await hr.get(`/tasks/${task.id}/candidates?limit=200`);
  assert.equal(r.status, 200);
  const ids = r.data.candidates.map((c) => c.id);

  assert.equal(r.data.candidates[0].id, best);
  assert.equal(r.data.candidates[0].score, 100);
  assert.deepEqual(r.data.candidates[0].breakdown, { skill: 50, capacity: 30, experience: 20 });
  assert.ok(ids.includes(partial));
  for (const excluded of [tooBusy, tooJunior, noSkills]) assert.ok(!ids.includes(excluded));

  const p = r.data.candidates.find((c) => c.id === partial);
  assert.deepEqual(p.matched, [{ skill: 'COBOL', level: 3 }]);
  assert.deepEqual(p.missing, ['Yocto']);

  const scores = r.data.candidates.map((c) => c.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.equal(r.data.scanned, env.db.get('SELECT COUNT(*) AS n FROM employees').n);
  assert.equal(typeof r.data.scanMs, 'number');
  assert.ok(r.data.eligible >= r.data.candidates.length);
});

test('nobody qualifying returns an empty list, not an error', async () => {
  const task = await makeTask({ skills: ['COBOL'], minExp: 40 });
  const r = await hr.get(`/tasks/${task.id}/candidates`);
  assert.equal(r.status, 200);
  assert.equal(r.data.eligible, 0);
  assert.deepEqual(r.data.candidates, []);
});

test('fewer qualified people than requested is reported through eligible < openSlots', async () => {
  const only = addEmployee(env.db, { experience: 20, workload: 0, skills: { 'CAN Bus': 5, PMP: 5 } });
  const task = await makeTask({ skills: ['CAN Bus', 'PMP'], size: 50, minExp: 19 });
  const r = await hr.get(`/tasks/${task.id}/candidates`);
  assert.ok(r.data.eligible < r.data.openSlots);
  assert.ok(r.data.candidates.some((c) => c.id === only));
});

test('people waiting on a handover and people already on the team are excluded', async () => {
  const waiting = env.db.get("SELECT employee_id AS id FROM assignments WHERE status = 'pending_handover'").id;
  const task = await makeTask({ skills: ['React', 'Node.js'], minExp: 0 });
  const r = await hr.get(`/tasks/${task.id}/candidates?limit=200`);
  assert.ok(!r.data.candidates.some((c) => c.id === waiting));

  const pick = r.data.candidates[0].id;
  assert.equal((await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [pick] })).status, 200);
  const again = await hr.get(`/tasks/${task.id}/candidates?limit=200`);
  assert.ok(!again.data.candidates.some((c) => c.id === pick));
});
