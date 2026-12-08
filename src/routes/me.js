'use strict';
/** Employee self-service: only ever reads or writes the signed-in person's own record. */
const express = require('express');
const v = require('../lib/validate');
const { audit } = require('../lib/audit');
const { requireEmployeeProfile } = require('../middleware/auth');
const { empCode } = require('../lib/catalog');

module.exports = function meRoutes({ db }) {
  const r = express.Router();
  r.use(requireEmployeeProfile);

  r.get('/profile', (req, res) => {
    const e = db.get(
      `SELECT id, name, dept, job_title, email, phone, location, shift, manager_name, performance_rating, joined_date,
              experience, workload, is_team_leader, created_at FROM employees WHERE id = ?`, req.user.employeeId);
    const skills = db.all('SELECT skill, level FROM skills WHERE employee_id = ? ORDER BY level DESC, skill', e.id);
    const counts = db.get(
      `SELECT SUM(status = 'active') AS active, SUM(status = 'pending_handover') AS pending
         FROM assignments WHERE employee_id = ?`, e.id);
    res.json({
      id: e.id, code: empCode(e.id), name: e.name, dept: e.dept, experience: e.experience,
      workload: e.workload, isTeamLeader: !!e.is_team_leader, joined: e.joined_date || e.created_at,
      jobTitle: e.job_title, email: e.email, phone: e.phone, location: e.location, shift: e.shift,
      managerName: e.manager_name, performanceRating: e.performance_rating,
      skills, activeTasks: counts.active || 0, pendingTasks: counts.pending || 0,
    });
  });

  r.put('/skills', (req, res) => {
    const body = req.body || {};
    const experience = v.intIn(body.experience, 'experience', 'Years of experience', [0, 40]);
    const skills = v.employeeSkills(body.skills);
    db.tx(() => {
      db.run('UPDATE employees SET experience = ? WHERE id = ?', experience, req.user.employeeId);
      db.run('DELETE FROM skills WHERE employee_id = ?', req.user.employeeId);
      for (const s of skills) {
        db.run('INSERT INTO skills (employee_id, skill, level) VALUES (?, ?, ?)', req.user.employeeId, s.skill, s.level);
      }
      audit(db, req.user.email, 'profile.skills', `${skills.length} skill${skills.length === 1 ? '' : 's'}, ${experience} yrs experience`);
    });
    res.json({ ok: true, experience, skills });
  });

  r.get('/tasks', (req, res) => {
    const rows = db.all(
      `SELECT t.id, t.title, t.skills, t.workload_pct, t.status AS taskStatus, a.status, a.assigned_at,
              t.leader_id, l.name AS leaderName
         FROM assignments a
         JOIN tasks t ON t.id = a.task_id
         LEFT JOIN employees l ON l.id = t.leader_id
        WHERE a.employee_id = ? AND a.status <> 'released'
        ORDER BY a.assigned_at DESC`, req.user.employeeId);
    const items = rows.map((t) => {
      // Teammates are shown by name only — no private data about other employees.
      const team = db.all(
        `SELECT e.name FROM assignments a JOIN employees e ON e.id = a.employee_id
          WHERE a.task_id = ? AND a.status <> 'released' AND a.employee_id <> ? ORDER BY e.name`,
        t.id, req.user.employeeId).map((x) => x.name);
      const waitingOn = t.status === 'pending_handover'
        ? db.all(
          `SELECT o.title FROM handovers h JOIN tasks o ON o.id = h.task_id
            WHERE h.new_task_id = ? AND h.from_employee = ? AND h.status = 'pending'`,
          t.id, req.user.employeeId).map((x) => x.title)
        : [];
      return {
        id: t.id, title: t.title, skills: JSON.parse(t.skills), workloadPct: t.workload_pct,
        status: t.status, taskStatus: t.taskStatus, assignedAt: t.assigned_at,
        leaderName: t.leaderName || null, isLeader: t.leader_id === req.user.employeeId,
        teammates: team, waitingOn,
      };
    });
    res.json({ items });
  });

  return r;
};
