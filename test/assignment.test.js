'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addEmployee, workloadOf } = require('./helpers');

let env;
let hr;
test.before(async () => { env = await startApp(); hr = await env.as('hr'); });
test.after(() => env.close());

async function makeTask(body = {}) {
  const r = await hr.post('/tasks', { title: 'Assignment test', skills: ['COBOL'], size: 3, workloadPct: 40, minExp: 0, ...body });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}

test('assigning adds the workload % to every member and activates the task', async () => {
  const a = addEmployee(env.db, { workload: 10, skills: { COBOL: 4 } });
  const b = addEmployee(env.db, { workload: 60, skills: { COBOL: 2 } });
  const task = await makeTask();
  const r = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [a, b] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.assigned, 2);
  assert.equal(workloadOf(env.db, a), 50);
  assert.equal(workloadOf(env.db, b), 100);
  assert.equal(r.data.task.status, 'active');
  assert.deepEqual(r.data.task.team.map((m) => m.status), ['active', 'active']);
});

test('all-or-nothing: if one person would exceed 100%, nobody is assigned', async () => {
  const ok1 = addEmployee(env.db, { workload: 0, skills: { COBOL: 4 } });
  const ok2 = addEmployee(env.db, { workload: 20, skills: { COBOL: 4 } });
  const over = addEmployee(env.db, { workload: 70, skills: { COBOL: 4 } });
  const task = await makeTask();
  const r = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [ok1, ok2, over] });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Nobody was assigned/);
  assert.deepEqual(r.data.conflicts.map((c) => c.id), [over]);
  assert.equal(workloadOf(env.db, ok1), 0);
  assert.equal(workloadOf(env.db, ok2), 20);
  assert.equal(workloadOf(env.db, over), 70);
  assert.equal(env.db.get('SELECT COUNT(*) AS n FROM assignments WHERE task_id = ?', task.id).n, 0);
});

test('double-booking is prevented across tasks', async () => {
  const p = addEmployee(env.db, { workload: 50, skills: { COBOL: 5 } });
  const t1 = await makeTask({ workloadPct: 40 });
  assert.equal((await hr.post(`/tasks/${t1.id}/assign`, { employeeIds: [p] })).status, 200);
  assert.equal(workloadOf(env.db, p), 90);
  const t2 = await makeTask({ workloadPct: 20 });
  const r = await hr.post(`/tasks/${t2.id}/assign`, { employeeIds: [p] });
  assert.equal(r.status, 409);
  assert.equal(workloadOf(env.db, p), 90);
});

test('capacity is re-checked at assignment time (someone became busy after the search)', async () => {
  const p = addEmployee(env.db, { workload: 0, experience: 18, skills: { COBOL: 5, Go: 5 } });
  const task = await makeTask({ skills: ['COBOL', 'Go'], workloadPct: 50 });
  const ranked = await hr.get(`/tasks/${task.id}/candidates`);
  assert.equal(ranked.data.candidates[0].id, p);
  env.db.run('UPDATE employees SET workload = 70 WHERE id = ?', p); // another assignment happened meanwhile
  const r = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [p] });
  assert.equal(r.status, 409);
  assert.match(r.data.conflicts[0].reason, /would exceed 100%/);
});

test('cannot select more people than open places, or the same person twice', async () => {
  const ids = [1, 2, 3].map(() => addEmployee(env.db, { skills: { COBOL: 3 } }));
  const task = await makeTask({ size: 2 });
  const tooMany = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: ids });
  assert.equal(tooMany.status, 400);
  assert.match(tooMany.data.error, /Only 2 places left/);
  const dup = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [ids[0], ids[0]] });
  assert.equal(dup.status, 400);
  assert.equal((await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [ids[0]] })).status, 200);
  const again = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [ids[0]] });
  assert.equal(again.status, 409);
  assert.match(again.data.conflicts[0].reason, /already on this team/);
});

test('an explicit team leader must be a designated leader on the team', async () => {
  const member = addEmployee(env.db, { skills: { COBOL: 3 } });
  const leader = addEmployee(env.db, { skills: { COBOL: 3 }, leader: true });
  const task = await makeTask();
  const bad = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [member], leaderId: member });
  assert.equal(bad.status, 400);
  assert.equal(workloadOf(env.db, member), 0);
  const good = await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [member, leader], leaderId: leader });
  assert.equal(good.status, 200);
  assert.equal(good.data.leaderId, leader);
});

test('completing a task releases the workload of all its members', async () => {
  const lead = addEmployee(env.db, { workload: 10, skills: { COBOL: 4 }, leader: true });
  const m = addEmployee(env.db, { workload: 30, skills: { COBOL: 4 } });
  const task = await makeTask({ workloadPct: 25 });
  await hr.post(`/tasks/${task.id}/assign`, { employeeIds: [lead, m], leaderId: lead });
  assert.equal(workloadOf(env.db, m), 55);
  const admin = await env.as('admin');
  const r = await admin.post(`/tasks/${task.id}/complete`);
  assert.equal(r.status, 200);
  assert.equal(r.data.released, 2);
  assert.equal(workloadOf(env.db, lead), 10);
  assert.equal(workloadOf(env.db, m), 30);
  assert.equal(env.db.get('SELECT status FROM tasks WHERE id = ?', task.id).status, 'completed');
  assert.equal((await admin.post(`/tasks/${task.id}/complete`)).status, 409);
});

test('workload never exceeds 100% anywhere after the seed and these operations', () => {
  assert.equal(env.db.get('SELECT COUNT(*) AS n FROM employees WHERE workload > 100 OR workload < 0').n, 0);
});
