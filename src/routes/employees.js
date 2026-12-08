'use strict';
/** Employee directory: HR and Admin can read; only Admin can edit. */
const express = require('express');
const v = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { requireRole } = require('../middleware/auth');
const { empCode } = require('../lib/catalog');
const { skillsFor, COLS, shape } = require('../lib/people');

function buildFilter(q) {
  const where = [];
  const params = [];
  const term = v.search(q.q);
  if (term) {
    const m = term.match(/^(?:emp-?)?0*(\d{1,7})$/i);
    if (m) {
      where.push('(e.id = ? OR e.name LIKE ? ESCAPE \'\\\')');
      params.push(Number(m[1]), v.likePattern(term));
    } else {
      where.push("e.name LIKE ? ESCAPE '\\'");
      params.push(v.likePattern(term));
    }
  }
  if (typeof q.dept === 'string' && q.dept) {
    where.push('e.dept = ?');
    params.push(v.dept(q.dept));
  }
  if (q.leaders === '1') where.push('e.is_team_leader = 1');
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

module.exports = function employeeRoutes({ db }) {
  const r = express.Router();

  r.get('/', requireRole('hr', 'admin'), (req, res) => {
    const { page, pageSize } = v.paging(req.query);
    const f = buildFilter(req.query);
    const total = db.get(`SELECT COUNT(*) AS n FROM employees e ${f.sql}`, ...f.params).n;
    const rows = db.all(
      `SELECT ${COLS} FROM employees e LEFT JOIN users u ON u.employee_id = e.id
         ${f.sql} ORDER BY e.id LIMIT ? OFFSET ?`,
      ...f.params, pageSize, (page - 1) * pageSize);
    const skills = skillsFor(db, rows.map((x) => x.id));
    res.json({ items: rows.map((e) => shape(e, skills.get(e.id))), total, page, pageSize });
  });

  r.get('/:id', requireRole('hr', 'admin'), (req, res) => {
    const id = v.id(req.params.id, 'employee id');
    const e = db.get(
      `SELECT ${COLS} FROM employees e LEFT JOIN users u ON u.employee_id = e.id WHERE e.id = ?`, id);
    if (!e) throw new HttpError(404, 'That employee does not exist.');
    const tasks = db.all(
      `SELECT t.id, t.title, t.workload_pct AS workloadPct, a.status FROM assignments a JOIN tasks t ON t.id = a.task_id
        WHERE a.employee_id = ? AND a.status <> 'released' ORDER BY a.assigned_at DESC`, id);
    res.json({ ...shape(e, skillsFor(db, [id]).get(id)), tasks });
  });

  r.put('/:id', requireRole('admin'), (req, res) => {
    const id = v.id(req.params.id, 'employee id');
    const body = req.body || {};
    const name = v.text(body.name, 'name', 'Full name', 2, 80);
    const dept = v.dept(body.dept);
    const jobTitle = v.jobTitle(body.jobTitle, dept);
    const location = v.location(body.location);
    const shift = v.shift(body.shift);
    const experience = v.intIn(body.experience, 'experience', 'Years of experience', [0, 40]);
    const isTeamLeader = v.bool(body.isTeamLeader, 'isTeamLeader');
    const skills = v.employeeSkills(body.skills);
    const result = db.tx(() => {
      const e = db.get('SELECT id FROM employees WHERE id = ?', id);
      if (!e) throw new HttpError(404, 'That employee does not exist.');
      db.run('UPDATE employees SET name = ?, dept = ?, job_title = ?, location = ?, shift = ?, experience = ?, is_team_leader = ? WHERE id = ?',
        name, dept, jobTitle, location, shift, experience, isTeamLeader ? 1 : 0, id);
      db.run('DELETE FROM skills WHERE employee_id = ?', id);
      for (const s of skills) db.run('INSERT INTO skills (employee_id, skill, level) VALUES (?, ?, ?)', id, s.skill, s.level);
      let cleared = 0;
      if (!isTeamLeader) {
        cleared = Number(db.run("UPDATE tasks SET leader_id = NULL WHERE leader_id = ? AND status IN ('open','active')", id).changes);
      }
      db.run('UPDATE users SET display_name = ? WHERE employee_id = ?', name, id);
      audit(db, req.user.email, 'employee.update', `${name} (${empCode(id)}): ${jobTitle}, ${dept}, ${location}, ${experience} yrs, ${skills.length} skills, leader=${isTeamLeader}`);
      return { cleared };
    });
    res.json({ ok: true, ...result });
  });

  r.put('/:id/leader', requireRole('admin'), (req, res) => {
    const id = v.id(req.params.id, 'employee id');
    const isTeamLeader = v.bool((req.body || {}).isTeamLeader, 'isTeamLeader');
    const result = db.tx(() => {
      const e = db.get('SELECT id, name FROM employees WHERE id = ?', id);
      if (!e) throw new HttpError(404, 'That employee does not exist.');
      db.run('UPDATE employees SET is_team_leader = ? WHERE id = ?', isTeamLeader ? 1 : 0, id);
      let cleared = 0;
      if (!isTeamLeader) {
        cleared = Number(db.run("UPDATE tasks SET leader_id = NULL WHERE leader_id = ? AND status IN ('open','active')", id).changes);
      }
      audit(db, req.user.email, isTeamLeader ? 'leader.set' : 'leader.remove',
        `${e.name} (${empCode(id)})${cleared ? `; cleared leader on ${cleared} task(s)` : ''}`);
      return { cleared, name: e.name };
    });
    res.json({ ok: true, isTeamLeader, ...result });
  });

  return r;
};
