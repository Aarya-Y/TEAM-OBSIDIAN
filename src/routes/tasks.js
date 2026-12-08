'use strict';
const express = require('express');
const v = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { requireRole, requireAuth, canLead } = require('../middleware/auth');
const { rankCandidates } = require('../services/ranking');
const svc = require('../services/tasks');
const { empCode } = require('../lib/catalog');

const STATUSES = ['open', 'active', 'completed', 'cancelled'];

function summary(db, t) {
  const c = db.get(
    `SELECT SUM(status <> 'released') AS members, SUM(status = 'pending_handover') AS waiting
       FROM assignments WHERE task_id = ?`, t.id);
  const handovers = db.get("SELECT COUNT(*) AS n FROM handovers WHERE task_id = ? AND status = 'pending'", t.id).n;
  return {
    id: t.id, title: t.title, skills: JSON.parse(t.skills), size: t.size, workloadPct: t.workload_pct,
    minExp: t.min_exp, status: t.status, leaderId: t.leader_id, leaderName: t.leaderName || null,
    createdBy: t.createdBy || null, createdAt: t.created_at, completedAt: t.completed_at,
    members: c.members || 0, waitingMembers: c.waiting || 0, pendingHandovers: handovers,
  };
}

function detail(db, task) {
  const base = db.get(
    `SELECT t.*, l.name AS leaderName, u.email AS createdBy FROM tasks t
       LEFT JOIN employees l ON l.id = t.leader_id LEFT JOIN users u ON u.id = t.created_by WHERE t.id = ?`, task.id);
  const team = db.all(
    `SELECT e.id, e.name, e.dept, e.job_title AS jobTitle, e.workload, e.is_team_leader AS isTeamLeader, a.status, a.assigned_at AS assignedAt, a.released_at AS releasedAt
       FROM assignments a JOIN employees e ON e.id = a.employee_id
      WHERE a.task_id = ? ORDER BY (a.status = 'released'), e.name`, task.id)
    .map((m) => ({ ...m, code: empCode(m.id), isTeamLeader: !!m.isTeamLeader }));
  const handovers = db.all(
    `SELECT h.id, h.status, h.created_at AS createdAt, h.resolved_at AS resolvedAt,
            f.name AS fromName, h.from_employee AS fromId, p.name AS toName, n.title AS newTaskTitle,
            h.task_id AS taskId, h.new_task_id AS newTaskId
       FROM handovers h JOIN employees f ON f.id = h.from_employee
       LEFT JOIN employees p ON p.id = h.to_employee JOIN tasks n ON n.id = h.new_task_id
      WHERE h.task_id = ? OR h.new_task_id = ? ORDER BY h.id DESC`, task.id, task.id);
  return { ...summary(db, base), team, handovers, openSlots: svc.openSlots(db, task) };
}

module.exports = function taskRoutes({ db }) {
  const r = express.Router();
  r.use(requireAuth);

  r.post('/', requireRole('hr', 'admin'), (req, res) => {
    const input = v.task(req.body || {});
    const task = svc.createTask(db, input, req.user);
    res.status(201).json(detail(db, task));
  });

  r.get('/', requireRole('hr', 'admin'), (req, res) => {
    const { page, pageSize } = v.paging(req.query);
    const where = [];
    const params = [];
    // HR sees the tasks they created; Admin sees everything.
    if (req.user.role === 'hr' || req.query.mine === '1') { where.push('t.created_by = ?'); params.push(req.user.id); }
    if (typeof req.query.status === 'string' && req.query.status) {
      if (!STATUSES.includes(req.query.status)) throw new HttpError(400, 'Unknown status filter.');
      where.push('t.status = ?'); params.push(req.query.status);
    }
    const q = v.search(req.query.q);
    if (q) { where.push("t.title LIKE ? ESCAPE '\\'"); params.push(v.likePattern(q)); }
    const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.get(`SELECT COUNT(*) AS n FROM tasks t ${sql}`, ...params).n;
    const rows = db.all(
      `SELECT t.*, l.name AS leaderName, u.email AS createdBy FROM tasks t
         LEFT JOIN employees l ON l.id = t.leader_id LEFT JOIN users u ON u.id = t.created_by
         ${sql} ORDER BY t.id DESC LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize);
    res.json({ items: rows.map((t) => summary(db, t)), total, page, pageSize });
  });

  r.get('/:id', (req, res) => {
    const task = svc.getTask(db, v.id(req.params.id, 'task id'));
    if (!['hr', 'admin'].includes(req.user.role) && !canLead(req.user, task)) {
      throw new HttpError(403, "You don't have permission to view this team.");
    }
    res.json(detail(db, task));
  });

  r.get('/:id/candidates', requireRole('hr', 'admin'), (req, res) => {
    const task = svc.getTask(db, v.id(req.params.id, 'task id'));
    const slots = svc.openSlots(db, task);
    const requested = v.toInt(req.query.limit);
    const limit = Number.isInteger(requested) && requested >= 1 && requested <= 200
      ? requested : Math.min(100, Math.max(10, slots * 3));
    const result = rankCandidates(db, task, { limit });
    res.json({ task: detail(db, task), openSlots: slots, limit, ...result });
  });

  r.post('/:id/assign', requireRole('hr', 'admin'), (req, res) => {
    const taskId = v.id(req.params.id, 'task id');
    const body = req.body || {};
    const employeeIds = v.idList(body.employeeIds);
    const leaderId = body.leaderId === undefined || body.leaderId === null || body.leaderId === ''
      ? null : v.id(body.leaderId, 'team leader');
    const result = svc.assignTeam(db, { taskId, employeeIds, leaderId }, req.user);
    res.json({ ...result, task: detail(db, svc.getTask(db, taskId)) });
  });

  r.post('/:id/complete', (req, res) => {
    const task = svc.getTask(db, v.id(req.params.id, 'task id'));
    if (!canLead(req.user, task)) throw new HttpError(403, 'Only the team leader of this task (or an admin) can mark it complete.');
    res.json(svc.completeTask(db, task.id, req.user));
  });

  r.post('/:id/cancel', requireRole('admin'), (req, res) => {
    res.json(svc.cancelTask(db, v.id(req.params.id, 'task id'), req.user));
  });

  r.put('/:id/leader', requireRole('admin'), (req, res) => {
    const raw = (req.body || {}).employeeId;
    const employeeId = raw === null ? null : v.id(raw, 'employee id');
    res.json(svc.setLeader(db, v.id(req.params.id, 'task id'), employeeId, req.user));
  });

  r.delete('/:id/members/:employeeId', requireRole('admin'), (req, res) => {
    res.json(svc.removeMember(db, v.id(req.params.id, 'task id'), v.id(req.params.employeeId, 'employee id'), req.user));
  });

  return r;
};
