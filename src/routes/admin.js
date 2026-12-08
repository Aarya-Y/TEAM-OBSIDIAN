'use strict';
const express = require('express');
const v = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { requireRole } = require('../middleware/auth');

module.exports = function adminRoutes({ db }) {
  const r = express.Router();
  r.use(requireRole('admin'));

  r.get('/stats', (_req, res) => {
    const e = db.get(
      `SELECT COUNT(*) AS total, ROUND(AVG(workload), 1) AS avgWorkload,
              SUM(workload = 0) AS available, SUM(workload > 0 AND workload < 80) AS partial,
              SUM(workload >= 80) AS full, SUM(is_team_leader) AS leaders
         FROM employees`);
    const t = db.get(
      `SELECT SUM(status = 'active') AS active, SUM(status = 'open') AS open,
              SUM(status = 'completed') AS completed FROM tasks`);
    const pendingHandovers = db.get("SELECT COUNT(*) AS n FROM handovers WHERE status = 'pending'").n;
    const users = db.get('SELECT COUNT(*) AS n FROM users').n;
    const recentAudit = db.all('SELECT id, time, user, action, details FROM audit_log ORDER BY id DESC LIMIT 8');
    res.json({
      totalEmployees: e.total || 0, averageWorkload: e.avgWorkload || 0,
      workloadBands: { available: e.available || 0, partial: e.partial || 0, full: e.full || 0 },
      teamLeaders: e.leaders || 0, users,
      activeTasks: t.active || 0, openTasks: t.open || 0, completedTasks: t.completed || 0,
      pendingHandovers, recentAudit,
    });
  });

  r.get('/users', (req, res) => {
    const { page, pageSize } = v.paging(req.query);
    const where = [];
    const params = [];
    const q = v.search(req.query.q);
    if (q) {
      where.push("(u.email LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\')");
      params.push(v.likePattern(q), v.likePattern(q));
    }
    if (typeof req.query.role === 'string' && req.query.role) { where.push('u.role = ?'); params.push(v.role(req.query.role)); }
    const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.get(`SELECT COUNT(*) AS n FROM users u ${sql}`, ...params).n;
    const items = db.all(
      `SELECT u.id, u.email, u.role, u.display_name AS name, u.employee_id AS employeeId, u.created_at AS createdAt,
              e.dept, e.is_team_leader AS isTeamLeader
         FROM users u LEFT JOIN employees e ON e.id = u.employee_id
         ${sql} ORDER BY u.id LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize)
      .map((u) => ({ ...u, isTeamLeader: !!u.isTeamLeader }));
    res.json({ items, total, page, pageSize });
  });

  r.put('/users/:id/role', (req, res) => {
    const id = v.id(req.params.id, 'user id');
    const role = v.role((req.body || {}).role);
    const result = db.tx(() => {
      const u = db.get('SELECT id, email, role, employee_id FROM users WHERE id = ?', id);
      if (!u) throw new HttpError(404, 'That user does not exist.');
      if (u.id === req.user.id) throw new HttpError(400, "You can't change your own role.");
      if (u.role === role) return { role };
      if (role === 'employee' && !u.employee_id) {
        throw new HttpError(400, 'This account has no employee profile, so it cannot have the Employee role.');
      }
      if (u.role === 'admin' && db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").n <= 1) {
        throw new HttpError(400, 'There must always be at least one admin.');
      }
      db.run('UPDATE users SET role = ? WHERE id = ?', role, id);
      audit(db, req.user.email, 'user.role', `${u.email}: ${u.role} → ${role}`);
      return { role };
    });
    res.json({ ok: true, ...result });
  });

  r.delete('/users/:id', (req, res) => {
    const id = v.id(req.params.id, 'user id');
    db.tx(() => {
      const u = db.get('SELECT id, email, role FROM users WHERE id = ?', id);
      if (!u) throw new HttpError(404, 'That user does not exist.');
      if (u.id === req.user.id) throw new HttpError(400, "You can't delete your own account.");
      if (u.role === 'admin' && db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").n <= 1) {
        throw new HttpError(400, 'There must always be at least one admin.');
      }
      db.run('UPDATE tasks SET created_by = NULL WHERE created_by = ?', id);
      db.run('DELETE FROM users WHERE id = ?', id);
      audit(db, req.user.email, 'user.delete', `${u.email} (${u.role}) — login removed; employee profile kept`);
    });
    res.json({ ok: true });
  });

  r.get('/audit', (req, res) => {
    const { page, pageSize } = v.paging(req.query);
    const q = v.search(req.query.q);
    const where = q ? "WHERE user LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\' OR details LIKE ? ESCAPE '\\'" : '';
    const params = q ? [v.likePattern(q), v.likePattern(q), v.likePattern(q)] : [];
    const total = db.get(`SELECT COUNT(*) AS n FROM audit_log ${where}`, ...params).n;
    const items = db.all(`SELECT id, time, user, action, details FROM audit_log ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      ...params, pageSize, (page - 1) * pageSize);
    res.json({ items, total, page, pageSize });
  });

  return r;
};
