'use strict';
/** Team-leader tools (also open to Admin): pending handovers and the tasks they lead. */
const express = require('express');
const v = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { requireAuth, canLead } = require('../middleware/auth');
const svc = require('../services/tasks');
const { empCode } = require('../lib/catalog');

function requireLeaderOrAdmin(req, _res, next) {
  if (req.user.role === 'admin') return next();
  if (req.user.employeeId && req.user.isTeamLeader) return next();
  next(new HttpError(403, 'Only team leaders can use this page.'));
}

module.exports = function leaderRoutes({ db }) {
  const r = express.Router();
  r.use(requireAuth, requireLeaderOrAdmin);

  r.get('/handovers', (req, res) => {
    const scope = req.user.role === 'admin' ? '' : 'AND t.leader_id = ?';
    const params = req.user.role === 'admin' ? [] : [req.user.employeeId];
    const rows = db.all(
      `SELECT h.id, h.created_at AS createdAt, h.task_id AS taskId, t.title AS taskTitle, t.workload_pct AS workloadPct,
              t.leader_id AS leaderId, l.name AS leaderName,
              h.from_employee AS fromId, f.name AS fromName, f.dept AS fromDept,
              h.new_task_id AS newTaskId, n.title AS newTaskTitle
         FROM handovers h
         JOIN tasks t ON t.id = h.task_id
         JOIN tasks n ON n.id = h.new_task_id
         JOIN employees f ON f.id = h.from_employee
         LEFT JOIN employees l ON l.id = t.leader_id
        WHERE h.status = 'pending' ${scope}
        ORDER BY h.id ASC LIMIT 200`, ...params);
    res.json({ items: rows.map((h) => ({ ...h, fromCode: empCode(h.fromId) })) });
  });

  r.get('/handovers/:id/peers', (req, res) => {
    const data = svc.listPeers(db, v.id(req.params.id, 'handover id'));
    if (!canLead(req.user, data.task)) throw new HttpError(403, 'Only the team leader of this task (or an admin) can choose a peer.');
    res.json({ peers: data.peers, workloadPct: data.task.workload_pct, dept: data.from.dept });
  });

  r.post('/handovers/:id/resolve', (req, res) => {
    const handoverId = v.id(req.params.id, 'handover id');
    const h = svc.getHandover(db, handoverId);
    const task = svc.getTask(db, h.task_id);
    if (!canLead(req.user, task)) throw new HttpError(403, 'Only the team leader of this task (or an admin) can approve a handover.');
    const peerId = v.id((req.body || {}).peerId, 'peer');
    res.json(svc.resolveHandover(db, { handoverId, peerId }, req.user));
  });

  r.get('/tasks', (req, res) => {
    const scope = req.user.role === 'admin' ? "t.status = 'active'" : "t.status = 'active' AND t.leader_id = ?";
    const params = req.user.role === 'admin' ? [] : [req.user.employeeId];
    const rows = db.all(
      `SELECT t.id, t.title, t.skills, t.size, t.workload_pct AS workloadPct, t.created_at AS createdAt
         FROM tasks t WHERE ${scope} ORDER BY t.id DESC LIMIT 200`, ...params);
    const items = rows.map((t) => ({
      ...t,
      skills: JSON.parse(t.skills),
      members: db.all(
        `SELECT e.id, e.name, a.status FROM assignments a JOIN employees e ON e.id = a.employee_id
          WHERE a.task_id = ? AND a.status <> 'released' ORDER BY e.name`, t.id),
      pendingHandovers: db.get("SELECT COUNT(*) AS n FROM handovers WHERE task_id = ? AND status = 'pending'", t.id).n,
    }));
    res.json({ items });
  });

  return r;
};
