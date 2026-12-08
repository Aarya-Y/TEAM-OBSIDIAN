'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, addEmployee, workloadOf } = require('./helpers');

let env;
test.before(async () => { env = await startApp(); });
test.after(() => env.close());

test('the seeded demo handover is waiting for Priya, and resolving it moves the workload to the peer', async () => {
  const priya = await env.as('leader');
  const list = await priya.get('/leader/handovers');
  assert.equal(list.status, 200);
  const ho = list.data.items.find((h) => h.fromId === 1);
  assert.ok(ho, 'Arjun handover should be pending');
  assert.equal(ho.taskTitle, 'Payment Gateway');

  const peers = await priya.get(`/leader/handovers/${ho.id}/peers`);
  assert.equal(peers.status, 200);
  assert.ok(peers.data.peers.length > 0);
  for (const p of peers.data.peers) {
    assert.equal(p.dept, 'Cloud, DevOps & Networking');
    assert.ok(p.freeCapacity >= ho.workloadPct);
  }

  const arjunBefore = workloadOf(env.db, 1);
  const peer = peers.data.peers[0];
  const peerBefore = workloadOf(env.db, peer.id);
  const r = await priya.post(`/leader/handovers/${ho.id}/resolve`, { peerId: peer.id });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(workloadOf(env.db, 1), arjunBefore - 30);
  assert.equal(workloadOf(env.db, peer.id), peerBefore + 30);
  assert.equal(env.db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = 1', ho.taskId).status, 'released');
  assert.equal(env.db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = ?', ho.taskId, peer.id).status, 'active');
  assert.equal(env.db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = 1', ho.newTaskId).status, 'active');
  assert.equal(env.db.get('SELECT status, to_employee FROM handovers WHERE id = ?', ho.id).to_employee, peer.id);

  const again = await priya.post(`/leader/handovers/${ho.id}/resolve`, { peerId: peer.id });
  assert.equal(again.status, 409);
});

async function scenario() {
  // An old task with a leader and a member, then HR moves the member to a new task.
  const hr = await env.as('hr');
  const leader = addEmployee(env.db, { dept: 'Embedded & IoT', leader: true, skills: { Yocto: 4 } });
  const mover = addEmployee(env.db, { dept: 'Embedded & IoT', workload: 0, skills: { Yocto: 5, RTOS: 5 } });
  const old = (await hr.post('/tasks', { title: 'Old firmware task', skills: ['Yocto'], size: 2, workloadPct: 30, minExp: 0 })).data;
  assert.equal((await hr.post(`/tasks/${old.id}/assign`, { employeeIds: [leader, mover], leaderId: leader })).status, 200);
  const fresh = (await hr.post('/tasks', { title: 'New urgent task', skills: ['RTOS'], size: 1, workloadPct: 20, minExp: 0 })).data;
  const r = await hr.post(`/tasks/${fresh.id}/assign`, { employeeIds: [mover] });
  assert.equal(r.status, 200);
  assert.equal(r.data.handoversPending, 1);
  const h = env.db.get("SELECT id FROM handovers WHERE task_id = ? AND from_employee = ? AND status = 'pending'", old.id, mover);
  return { hr, leader, mover, old, fresh, handoverId: h.id };
}

test('assigning someone who is still on an older task makes the new assignment pending handover', async () => {
  const { mover, old, fresh, handoverId } = await scenario();
  assert.ok(handoverId);
  assert.equal(env.db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = ?', fresh.id, mover).status, 'pending_handover');
  assert.equal(env.db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = ?', old.id, mover).status, 'active');
  assert.equal(workloadOf(env.db, mover), 50); // 30 (old, still working) + 20 (new)
});

test('no peer with enough capacity: the list is empty and an overloaded peer is rejected', async () => {
  const { handoverId, mover, leader } = await scenario();
  const admin = await env.as('admin');
  env.db.run("UPDATE employees SET workload = 100 WHERE dept = 'Embedded & IoT' AND id NOT IN (?, ?)", mover, leader);
  const peers = await admin.get(`/leader/handovers/${handoverId}/peers`);
  assert.equal(peers.status, 200);
  assert.deepEqual(peers.data.peers, []);
  const busyPeer = env.db.get("SELECT id FROM employees WHERE dept = 'Embedded & IoT' AND id NOT IN (?, ?) LIMIT 1", mover, leader).id;
  const r = await admin.post(`/leader/handovers/${handoverId}/resolve`, { peerId: busyPeer });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /only 0% free/);
  assert.equal(env.db.get('SELECT status FROM handovers WHERE id = ?', handoverId).status, 'pending');
});

test('a peer must come from the same department', async () => {
  const { handoverId } = await scenario();
  const outsider = addEmployee(env.db, { dept: 'Mobile Apps', workload: 0 });
  const admin = await env.as('admin');
  const r = await admin.post(`/leader/handovers/${handoverId}/resolve`, { peerId: outsider });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /same department/);
});

test('only the leader of the old task (or an admin) can approve a handover', async () => {
  const { handoverId } = await scenario();
  const priya = await env.as('leader'); // a team leader, but not of this task
  const peers = await priya.get(`/leader/handovers/${handoverId}/peers`);
  assert.equal(peers.status, 403);
  const arjun = await env.as('employee'); // not a leader at all
  assert.equal((await arjun.get('/leader/handovers')).status, 403);
});

test('completing the old task cancels the handover and lets the person start the new one', async () => {
  const { handoverId, mover, old, fresh } = await scenario();
  const admin = await env.as('admin');
  assert.equal((await admin.post(`/tasks/${old.id}/complete`)).status, 200);
  assert.equal(env.db.get('SELECT status FROM handovers WHERE id = ?', handoverId).status, 'cancelled');
  assert.equal(env.db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = ?', fresh.id, mover).status, 'active');
  assert.equal(workloadOf(env.db, mover), 20);
});

test('people waiting for a handover cannot be booked onto a third task', async () => {
  const { hr, mover } = await scenario();
  const third = (await hr.post('/tasks', { title: 'Third task', skills: ['RTOS'], size: 1, workloadPct: 10, minExp: 0 })).data;
  const r = await hr.post(`/tasks/${third.id}/assign`, { employeeIds: [mover] });
  assert.equal(r.status, 409);
  assert.match(r.data.conflicts[0].reason, /waiting for another handover/);
});
