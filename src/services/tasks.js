'use strict';
/**
 * Task lifecycle: create, assign a team (all-or-nothing), release members, complete / cancel,
 * and resolve handovers. Every state change runs inside one transaction so workloads never drift.
 *
 * Invariant: employees.workload = baseline + Σ workload_pct of the person's non-released assignments.
 */
const { HttpError } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { empCode } = require('../lib/catalog');

function getTask(db, id) {
  const t = db.get('SELECT * FROM tasks WHERE id = ?', id);
  if (!t) throw new HttpError(404, 'That task does not exist.');
  t.skills = JSON.parse(t.skills);
  return t;
}

function openSlots(db, task) {
  const n = db.get("SELECT COUNT(*) AS n FROM assignments WHERE task_id = ? AND status <> 'released'", task.id).n;
  return task.size - n;
}

function createTask(db, { title, skills, size, workloadPct, minExp }, actor) {
  return db.tx(() => {
    const r = db.run(
      'INSERT INTO tasks (title, skills, size, workload_pct, min_exp, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      title, JSON.stringify(skills), size, workloadPct, minExp, actor.id,
    );
    const id = Number(r.lastInsertRowid);
    audit(db, actor.email, 'task.create', `Task #${id} "${title}" — ${size} × ${workloadPct}%, skills: ${skills.join(', ')}`);
    return getTask(db, id);
  });
}

/** Activate a person's new assignment once every handover they owe for it is settled. */
function activateIfReady(db, newTaskId, employeeId) {
  const pending = db.get(
    "SELECT COUNT(*) AS n FROM handovers WHERE new_task_id = ? AND from_employee = ? AND status = 'pending'",
    newTaskId, employeeId,
  ).n;
  if (pending === 0) {
    db.run(
      "UPDATE assignments SET status = 'active' WHERE task_id = ? AND employee_id = ? AND status = 'pending_handover'",
      newTaskId, employeeId,
    );
  }
}

/**
 * HR assigns the selected people in one click. All-or-nothing: capacity is re-checked now,
 * and if anyone would go over 100% nobody is assigned.
 */
function assignTeam(db, { taskId, employeeIds, leaderId = null }, actor) {
  return db.tx(() => {
    const task = getTask(db, taskId);
    if (task.status !== 'open' && task.status !== 'active') {
      throw new HttpError(409, `This task is ${task.status} and can't take new members.`);
    }
    const slots = openSlots(db, task);
    if (slots <= 0) throw new HttpError(409, 'This team is already full.');
    if (employeeIds.length > slots) {
      throw new HttpError(400, `Only ${slots} place${slots === 1 ? '' : 's'} left on this team — select ${slots} or fewer people.`, { field: 'employeeIds' });
    }

    const people = [];
    const conflicts = [];
    for (const id of employeeIds) {
      const e = db.get('SELECT id, name, workload, is_team_leader FROM employees WHERE id = ?', id);
      if (!e) {
        conflicts.push({ id, name: empCode(id), reason: 'no longer exists' });
        continue;
      }
      const existing = db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = ?', task.id, id);
      if (existing && existing.status !== 'released') {
        conflicts.push({ id, name: e.name, reason: 'is already on this team' });
        continue;
      }
      if (db.get("SELECT 1 AS x FROM assignments WHERE employee_id = ? AND status = 'pending_handover'", id)) {
        conflicts.push({ id, name: e.name, reason: 'is waiting for another handover to finish' });
        continue;
      }
      if (e.workload + task.workload_pct > 100) {
        conflicts.push({
          id, name: e.name, workload: e.workload,
          reason: `is now at ${e.workload}% — adding ${task.workload_pct}% would exceed 100%`,
        });
        continue;
      }
      people.push({ ...e, existing });
    }
    if (conflicts.length) {
      const n = conflicts.length;
      throw new HttpError(409,
        `Nobody was assigned: ${n} of the ${employeeIds.length} selected ${n === 1 ? 'person is' : 'people are'} no longer available. Refresh the results and try again.`,
        { conflicts });
    }

    // Team leader: an explicit choice must be a designated leader on this team.
    let leader = task.leader_id;
    if (leaderId) {
      const isMember = employeeIds.includes(leaderId) || db.get(
        "SELECT 1 AS x FROM assignments WHERE task_id = ? AND employee_id = ? AND status <> 'released'", task.id, leaderId);
      if (!isMember) throw new HttpError(400, 'The team leader must be one of the team members.', { field: 'leaderId' });
      const l = db.get('SELECT name, is_team_leader FROM employees WHERE id = ?', leaderId);
      if (!l || !l.is_team_leader) {
        throw new HttpError(400, `${l ? l.name : 'That person'} is not a designated team leader. Ask an admin to designate them, or pick someone else.`, { field: 'leaderId' });
      }
      leader = leaderId;
    } else if (!leader) {
      const firstLeader = people.find((p) => p.is_team_leader);
      leader = firstLeader ? firstLeader.id : null;
    }

    let handovers = 0;
    for (const e of people) {
      const older = db.all(
        `SELECT a.task_id FROM assignments a JOIN tasks t ON t.id = a.task_id
          WHERE a.employee_id = ? AND a.status = 'active' AND t.status = 'active' AND a.task_id <> ?`,
        e.id, task.id,
      );
      const status = older.length ? 'pending_handover' : 'active';
      if (e.existing) {
        db.run("UPDATE assignments SET status = ?, assigned_at = datetime('now'), released_at = NULL WHERE task_id = ? AND employee_id = ?",
          status, task.id, e.id);
      } else {
        db.run('INSERT INTO assignments (task_id, employee_id, status) VALUES (?, ?, ?)', task.id, e.id, status);
      }
      for (const o of older) {
        db.run('INSERT INTO handovers (task_id, from_employee, new_task_id) VALUES (?, ?, ?)', o.task_id, e.id, task.id);
        handovers += 1;
      }
      db.run('UPDATE employees SET workload = workload + ? WHERE id = ?', task.workload_pct, e.id);
    }

    db.run("UPDATE tasks SET status = 'active', leader_id = ? WHERE id = ?", leader, task.id);
    audit(db, actor.email, 'task.assign',
      `Task #${task.id}: assigned ${people.map((p) => `${p.name} (${empCode(p.id)})`).join(', ')} at ${task.workload_pct}%` +
      (handovers ? `; ${handovers} handover${handovers === 1 ? '' : 's'} pending` : ''));

    return { assigned: people.length, handoversPending: handovers, leaderId: leader };
  });
}

/** Release one member from a task and tidy any handovers that depended on them. */
function releaseMember(db, task, employeeId) {
  const a = db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = ?', task.id, employeeId);
  if (!a || a.status === 'released') return false;
  db.run("UPDATE assignments SET status = 'released', released_at = datetime('now') WHERE task_id = ? AND employee_id = ?",
    task.id, employeeId);
  db.run('UPDATE employees SET workload = MAX(0, workload - ?) WHERE id = ?', task.workload_pct, employeeId);

  // They were waiting to join this task: their handovers from older tasks are no longer needed.
  db.run("UPDATE handovers SET status = 'cancelled', resolved_at = datetime('now') WHERE new_task_id = ? AND from_employee = ? AND status = 'pending'",
    task.id, employeeId);

  // They were leaving this task for a newer one: nothing left to hand over, so let them start.
  const leaving = db.all("SELECT id, new_task_id FROM handovers WHERE task_id = ? AND from_employee = ? AND status = 'pending'",
    task.id, employeeId);
  for (const h of leaving) {
    db.run("UPDATE handovers SET status = 'cancelled', resolved_at = datetime('now') WHERE id = ?", h.id);
    activateIfReady(db, h.new_task_id, employeeId);
  }
  if (task.leader_id === employeeId) db.run('UPDATE tasks SET leader_id = NULL WHERE id = ?', task.id);
  return true;
}

function closeTask(db, taskId, actor, finalStatus) {
  return db.tx(() => {
    const task = getTask(db, taskId);
    if (finalStatus === 'completed' && task.status !== 'active') {
      throw new HttpError(409, task.status === 'open'
        ? 'This task has no team yet, so it cannot be completed.'
        : `This task is already ${task.status}.`);
    }
    if (finalStatus === 'cancelled' && !['open', 'active'].includes(task.status)) {
      throw new HttpError(409, `This task is already ${task.status}.`);
    }
    const members = db.all("SELECT employee_id FROM assignments WHERE task_id = ? AND status <> 'released'", task.id);
    for (const m of members) releaseMember(db, { ...task, leader_id: null }, m.employee_id);
    db.run("UPDATE tasks SET status = ?, completed_at = datetime('now') WHERE id = ?", finalStatus, task.id);
    audit(db, actor.email, finalStatus === 'completed' ? 'task.complete' : 'task.cancel',
      `Task #${task.id} "${task.title}" ${finalStatus}; released ${members.length} member${members.length === 1 ? '' : 's'} (${task.workload_pct}% each)`);
    return { released: members.length };
  });
}

const completeTask = (db, taskId, actor) => closeTask(db, taskId, actor, 'completed');
const cancelTask = (db, taskId, actor) => closeTask(db, taskId, actor, 'cancelled');

function removeMember(db, taskId, employeeId, actor) {
  return db.tx(() => {
    const task = getTask(db, taskId);
    if (!releaseMember(db, task, employeeId)) throw new HttpError(404, 'That person is not on this team.');
    const left = db.get("SELECT COUNT(*) AS n FROM assignments WHERE task_id = ? AND status <> 'released'", task.id).n;
    if (left === 0 && task.status === 'active') db.run("UPDATE tasks SET status = 'open' WHERE id = ?", task.id);
    audit(db, actor.email, 'task.member.remove', `Task #${task.id}: removed ${empCode(employeeId)}`);
    return { ok: true };
  });
}

function setLeader(db, taskId, employeeId, actor) {
  return db.tx(() => {
    const task = getTask(db, taskId);
    if (employeeId === null) {
      db.run('UPDATE tasks SET leader_id = NULL WHERE id = ?', task.id);
      audit(db, actor.email, 'task.leader.clear', `Task #${task.id}`);
      return { leaderId: null };
    }
    const member = db.get("SELECT 1 AS x FROM assignments WHERE task_id = ? AND employee_id = ? AND status <> 'released'", task.id, employeeId);
    if (!member) throw new HttpError(400, 'The team leader must be a current member of this team.', { field: 'employeeId' });
    db.run('UPDATE employees SET is_team_leader = 1 WHERE id = ?', employeeId);
    db.run('UPDATE tasks SET leader_id = ? WHERE id = ?', employeeId, task.id);
    audit(db, actor.email, 'task.leader.set', `Task #${task.id}: leader ${empCode(employeeId)}`);
    return { leaderId: employeeId };
  });
}

// ---------------------------------------------------------------------------- handovers

function getHandover(db, id) {
  const h = db.get('SELECT * FROM handovers WHERE id = ?', id);
  if (!h) throw new HttpError(404, 'That handover does not exist.');
  return h;
}

/** Peers = colleagues in the same department, not on the task, with enough free capacity. */
function listPeers(db, handoverId) {
  const h = getHandover(db, handoverId);
  const task = getTask(db, h.task_id);
  const from = db.get('SELECT id, name, dept FROM employees WHERE id = ?', h.from_employee);
  const placeholders = task.skills.map(() => '?').join(',');
  const peers = db.all(
    `SELECT e.id, e.name, e.dept, e.job_title AS jobTitle, e.workload, e.experience,
            (SELECT COUNT(*) FROM skills s WHERE s.employee_id = e.id AND s.skill IN (${placeholders})) AS matchCount
       FROM employees e
      WHERE e.dept = ? AND e.id <> ? AND e.workload <= ?
        AND NOT EXISTS (SELECT 1 FROM assignments a WHERE a.employee_id = e.id
                         AND ((a.task_id = ? AND a.status <> 'released') OR a.status = 'pending_handover'))
      ORDER BY matchCount DESC, e.workload ASC, e.experience DESC, e.id ASC
      LIMIT 50`,
    ...task.skills, from.dept, from.id, 100 - task.workload_pct, task.id,
  ).map((p) => ({ ...p, code: empCode(p.id), freeCapacity: 100 - p.workload, skillsTotal: task.skills.length }));
  return { handover: h, task, from, peers };
}

function resolveHandover(db, { handoverId, peerId }, actor) {
  return db.tx(() => {
    const h = getHandover(db, handoverId);
    if (h.status !== 'pending') throw new HttpError(409, 'This handover has already been resolved.');
    const task = getTask(db, h.task_id);
    if (task.status !== 'active') throw new HttpError(409, `The task is ${task.status}; there is nothing to hand over.`);
    const from = db.get('SELECT id, name, dept FROM employees WHERE id = ?', h.from_employee);
    const peer = db.get('SELECT id, name, dept, workload, is_team_leader FROM employees WHERE id = ?', peerId);
    if (!peer) throw new HttpError(404, 'That peer does not exist.', { field: 'peerId' });
    if (peer.id === from.id) throw new HttpError(400, 'Choose someone other than the person who is leaving.', { field: 'peerId' });
    if (peer.dept !== from.dept) throw new HttpError(400, `Choose a peer from the same department (${from.dept}).`, { field: 'peerId' });
    if (db.get("SELECT 1 AS x FROM assignments WHERE task_id = ? AND employee_id = ? AND status <> 'released'", task.id, peer.id)) {
      throw new HttpError(409, `${peer.name} is already on this team.`, { field: 'peerId' });
    }
    if (db.get("SELECT 1 AS x FROM assignments WHERE employee_id = ? AND status = 'pending_handover'", peer.id)) {
      throw new HttpError(409, `${peer.name} is waiting for a handover of their own. Choose another peer.`, { field: 'peerId' });
    }
    if (peer.workload + task.workload_pct > 100) {
      throw new HttpError(409, `${peer.name} now has only ${100 - peer.workload}% free, but this work needs ${task.workload_pct}%. Choose another peer.`, { field: 'peerId' });
    }

    // Move the work: release the leaver, add the peer, and free the leaver's capacity.
    db.run("UPDATE assignments SET status = 'released', released_at = datetime('now') WHERE task_id = ? AND employee_id = ?", task.id, from.id);
    db.run('UPDATE employees SET workload = MAX(0, workload - ?) WHERE id = ?', task.workload_pct, from.id);
    const prior = db.get('SELECT status FROM assignments WHERE task_id = ? AND employee_id = ?', task.id, peer.id);
    if (prior) {
      db.run("UPDATE assignments SET status = 'active', assigned_at = datetime('now'), released_at = NULL WHERE task_id = ? AND employee_id = ?", task.id, peer.id);
    } else {
      db.run("INSERT INTO assignments (task_id, employee_id, status) VALUES (?, ?, 'active')", task.id, peer.id);
    }
    db.run('UPDATE employees SET workload = workload + ? WHERE id = ?', task.workload_pct, peer.id);
    db.run("UPDATE handovers SET to_employee = ?, status = 'done', resolved_at = datetime('now') WHERE id = ?", peer.id, h.id);
    if (task.leader_id === from.id) {
      db.run('UPDATE tasks SET leader_id = ? WHERE id = ?', peer.is_team_leader ? peer.id : null, task.id);
    }
    activateIfReady(db, h.new_task_id, from.id);

    audit(db, actor.email, 'handover.resolve',
      `Task #${task.id}: ${from.name} (${empCode(from.id)}) → ${peer.name} (${empCode(peer.id)}), ${task.workload_pct}% moved`);
    return { ok: true, from: from.name, to: peer.name };
  });
}

module.exports = {
  getTask, openSlots, createTask, assignTeam, releaseMember, completeTask, cancelTask,
  removeMember, setLeader, getHandover, listPeers, resolveHandover, activateIfReady,
};
