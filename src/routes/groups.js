'use strict';
/**
 * Groups & history (HR and Admin).
 *
 * A group is a stored, named set of members. Members can be existing employees or brand-new
 * joiners added together as a batch (they are created as employee profiles at the same time).
 * Every change is written to group_history, so the History tab can show who did what and when.
 *
 *   GET    /api/groups?q=&status=active|archived|all
 *   POST   /api/groups                       {name, description, employeeIds[], newMembers[]}
 *   GET    /api/groups/:id
 *   PUT    /api/groups/:id                   {name, description}
 *   POST   /api/groups/:id/members           {employeeIds[], newMembers[]}
 *   DELETE /api/groups/:id/members/:employeeId
 *   POST   /api/groups/:id/archive | /restore
 *   GET    /api/groups/history?type=all|groups|tasks&q=&page=   (combined timeline)
 */
const express = require('express');
const v = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { audit } = require('../lib/audit');
const { requireRole } = require('../middleware/auth');
const { DEPARTMENTS, empCode } = require('../lib/catalog');
const { skillsFor, COLS, shape } = require('../lib/people');

const MAX_EXISTING = 200;
const MAX_NEW = 100;

function groupFields(body = {}) {
  const description = body.description === undefined || body.description === null || body.description === ''
    ? '' : v.text(body.description, 'description', 'Description', 1, 300);
  return { name: v.text(body.name, 'name', 'Group name', 2, 80), description };
}

function existingIds(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new HttpError(400, 'employeeIds must be a list.', { field: 'employeeIds' });
  if (raw.length > MAX_EXISTING) throw new HttpError(400, `Add at most ${MAX_EXISTING} existing employees at a time.`, { field: 'employeeIds' });
  const ids = raw.map(v.toInt);
  if (ids.some((n) => !Number.isInteger(n) || n < 1)) throw new HttpError(400, 'One of the selected people is not valid.', { field: 'employeeIds' });
  return [...new Set(ids)];
}

function newMembers(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new HttpError(400, 'newMembers must be a list.', { field: 'newMembers' });
  if (raw.length > MAX_NEW) throw new HttpError(400, `Add at most ${MAX_NEW} new joiners at a time.`, { field: 'newMembers' });
  return raw.map((m, i) => {
    const row = `New member ${i + 1}`;
    try {
      const body = m || {};
      const dept = v.dept(body.dept);
      return {
        name: v.text(body.name, 'name', 'Full name', 2, 80),
        dept,
        jobTitle: body.jobTitle ? v.jobTitle(body.jobTitle, dept) : DEPARTMENTS.find((d) => d.name === dept).titles[0],
        experience: v.intIn(body.experience ?? 0, 'experience', 'Years of experience', [0, 40]),
        location: body.location ? v.location(body.location) : 'Remote',
        shift: body.shift ? v.shift(body.shift) : 'IST (Day)',
        email: body.email ? v.email(body.email) : null,
        phone: body.phone ? v.text(body.phone, 'phone', 'Phone', 6, 20) : null,
        skills: v.employeeSkills(body.skills || []),
      };
    } catch (err) {
      if (err instanceof HttpError) throw new HttpError(400, `${row}: ${err.message}`, { field: 'newMembers', row: i, inner: err.extra?.field });
      throw err;
    }
  });
}

function history(db, groupId, user, action, details) {
  db.run('INSERT INTO group_history (group_id, user, action, details) VALUES (?, ?, ?, ?)',
    groupId, String(user).slice(0, 254), action, String(details || '').slice(0, 1000));
  db.run("UPDATE member_groups SET updated_at = datetime('now') WHERE id = ?", groupId);
}

const names = (list, max = 8) => list.length <= max ? list.join(', ') : `${list.slice(0, max).join(', ')} and ${list.length - max} more`;

/** Adds existing and new members to a group inside the caller's transaction. Returns a summary. */
function addMembers(db, groupId, ids, joiners, actor) {
  const added = [];
  const already = [];
  if (ids.length) {
    const found = db.all(`SELECT id, name FROM employees WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
    if (found.length !== ids.length) {
      const known = new Set(found.map((x) => x.id));
      const missing = ids.filter((x) => !known.has(x)).map(empCode);
      throw new HttpError(404, `These employees don't exist: ${names(missing)}.`, { field: 'employeeIds' });
    }
    for (const e of found) {
      const cur = db.get('SELECT removed_at FROM group_members WHERE group_id = ? AND employee_id = ?', groupId, e.id);
      if (cur && cur.removed_at === null) { already.push(e.name); continue; }
      if (cur) {
        db.run("UPDATE group_members SET removed_at = NULL, added_at = datetime('now'), added_by = ? WHERE group_id = ? AND employee_id = ?", actor, groupId, e.id);
      } else {
        db.run("INSERT INTO group_members (group_id, employee_id, source, added_by) VALUES (?, ?, 'existing', ?)", groupId, e.id, actor);
      }
      added.push({ id: e.id, name: e.name });
    }
  }
  const created = [];
  const today = new Date().toISOString().slice(0, 10);
  for (const m of joiners) {
    const r = db.run(
      `INSERT INTO employees (name, dept, experience, workload, is_team_leader, job_title, email, phone, location, shift, joined_date)
       VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)`,
      m.name, m.dept, m.experience, m.jobTitle, m.email, m.phone, m.location, m.shift, today);
    const id = Number(r.lastInsertRowid);
    for (const s of m.skills) db.run('INSERT INTO skills (employee_id, skill, level) VALUES (?, ?, ?)', id, s.skill, s.level);
    db.run("INSERT INTO group_members (group_id, employee_id, source, added_by) VALUES (?, ?, 'new', ?)", groupId, id, actor);
    created.push({ id, name: m.name });
    audit(db, actor, 'employee.create', `${m.name} (${empCode(id)}) joined ${m.dept} as ${m.jobTitle} via group #${groupId}`);
  }
  if (added.length) history(db, groupId, actor, 'members.add', `Added ${added.length} existing: ${names(added.map((x) => `${x.name} (${empCode(x.id)})`))}`);
  if (created.length) history(db, groupId, actor, 'members.new', `Created ${created.length} new joiner profile(s): ${names(created.map((x) => `${x.name} (${empCode(x.id)})`))}`);
  return { added: added.length, created: created.length, already, createdIds: created.map((x) => x.id) };
}

function loadGroup(db, id) {
  const g = db.get(
    `SELECT g.*, u.display_name AS creator_name, u.email AS creator_email,
            (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id AND m.removed_at IS NULL) AS members
       FROM member_groups g LEFT JOIN users u ON u.id = g.created_by WHERE g.id = ?`, id);
  if (!g) throw new HttpError(404, 'That group does not exist.');
  return g;
}

const shapeGroup = (g) => ({
  id: g.id, name: g.name, description: g.description, status: g.status, members: g.members,
  createdBy: g.creator_name || g.creator_email || null, createdAt: g.created_at, updatedAt: g.updated_at,
  newJoiners: g.new_joiners ?? undefined, depts: g.depts ? g.depts.split('|') : undefined,
});

module.exports = function groupRoutes({ db }) {
  const r = express.Router();
  r.use(requireRole('hr', 'admin'));

  // ---------------------------------------------------------------- combined history timeline
  r.get('/history', (req, res) => {
    const { page, pageSize } = v.paging(req.query);
    const type = ['groups', 'tasks'].includes(req.query.type) ? req.query.type : 'all';
    const q = v.search(req.query.q);
    const parts = [];
    const params = [];
    const like = q ? v.likePattern(q) : null;
    if (type !== 'tasks') {
      parts.push(`SELECT 'group' AS kind, h.id AS ref, h.group_id AS target, g.name AS title, h.time AS time,
                         h.user AS actor, h.action AS action, h.details AS details
                    FROM group_history h JOIN member_groups g ON g.id = h.group_id
                   ${like ? "WHERE (g.name LIKE ? ESCAPE '\\' OR h.details LIKE ? ESCAPE '\\' OR h.user LIKE ? ESCAPE '\\')" : ''}`);
      if (like) params.push(like, like, like);
    }
    if (type !== 'groups') {
      const w = like ? "AND (t.title LIKE ? ESCAPE '\\' OR t.skills LIKE ? ESCAPE '\\')" : '';
      parts.push(`SELECT 'task' AS kind, t.id AS ref, t.id AS target, t.title AS title, t.created_at AS time,
                         COALESCE(u.email, 'system') AS actor, 'task.create' AS action,
                         t.size || ' people · ' || t.workload_pct || '% each · skills ' || t.skills AS details
                    FROM tasks t LEFT JOIN users u ON u.id = t.created_by WHERE 1 = 1 ${w}`);
      if (like) params.push(like, like);
      parts.push(`SELECT 'task' AS kind, -t.id AS ref, t.id AS target, t.title AS title, t.completed_at AS time,
                         '' AS actor, 'task.' || CASE t.status WHEN 'completed' THEN 'complete' ELSE 'cancel' END AS action,
                         (SELECT COUNT(*) FROM assignments a WHERE a.task_id = t.id) || ' member(s) released' AS details
                    FROM tasks t WHERE t.completed_at IS NOT NULL ${w}`);
      if (like) params.push(like, like);
    }
    const union = parts.join(' UNION ALL ');
    const total = db.get(`SELECT COUNT(*) AS n FROM (${union})`, ...params).n;
    const items = db.all(`SELECT * FROM (${union}) ORDER BY time DESC, ref DESC LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize)
      .map((x) => ({ ...x, details: x.details ? x.details.replace(/\["|"\]/g, '').replace(/","/g, ', ') : '' }));
    const stats = db.get(
      `SELECT (SELECT COUNT(*) FROM member_groups WHERE status = 'active') AS groups,
              (SELECT COUNT(*) FROM group_members WHERE removed_at IS NULL) AS memberships,
              (SELECT COUNT(*) FROM group_members WHERE source = 'new') AS newJoiners,
              (SELECT COUNT(*) FROM tasks WHERE status IN ('completed', 'cancelled')) AS closedTasks`);
    res.json({ items, total, page, pageSize, type, stats });
  });

  // ---------------------------------------------------------------- groups
  r.get('/', (req, res) => {
    const status = ['archived', 'all'].includes(req.query.status) ? req.query.status : 'active';
    const q = v.search(req.query.q);
    const where = [];
    const params = [];
    if (status !== 'all') { where.push('g.status = ?'); params.push(status); }
    if (q) { where.push("(g.name LIKE ? ESCAPE '\\' OR g.description LIKE ? ESCAPE '\\')"); params.push(v.likePattern(q), v.likePattern(q)); }
    const rows = db.all(
      `SELECT g.*, u.display_name AS creator_name, u.email AS creator_email,
              (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id AND m.removed_at IS NULL) AS members,
              (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id AND m.removed_at IS NULL AND m.source = 'new') AS new_joiners,
              (SELECT GROUP_CONCAT(dept, '|') FROM (SELECT DISTINCT e.dept FROM group_members m JOIN employees e ON e.id = m.employee_id
                  WHERE m.group_id = g.id AND m.removed_at IS NULL LIMIT 4)) AS depts
         FROM member_groups g LEFT JOIN users u ON u.id = g.created_by
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY g.updated_at DESC, g.id DESC LIMIT 500`, ...params);
    res.json({ items: rows.map(shapeGroup), total: rows.length, status });
  });

  r.post('/', (req, res) => {
    const body = req.body || {};
    const f = groupFields(body);
    const ids = existingIds(body.employeeIds);
    const joiners = newMembers(body.newMembers);
    const result = db.tx(() => {
      const g = db.run('INSERT INTO member_groups (name, description, created_by) VALUES (?, ?, ?)', f.name, f.description, req.user.id);
      const id = Number(g.lastInsertRowid);
      history(db, id, req.user.email, 'group.create', f.description ? `Created "${f.name}" — ${f.description}` : `Created "${f.name}"`);
      const summary = addMembers(db, id, ids, joiners, req.user.email);
      audit(db, req.user.email, 'group.create', `#${id} "${f.name}": ${summary.added} existing + ${summary.created} new member(s)`);
      return { id, ...summary };
    });
    res.status(201).json({ ok: true, ...result });
  });

  r.get('/:id', (req, res) => {
    const id = v.id(req.params.id, 'group id');
    const g = loadGroup(db, id);
    const showRemoved = req.query.removed === '1';
    const rows = db.all(
      `SELECT ${COLS}, m.source, m.added_by, m.added_at, m.removed_at
         FROM group_members m JOIN employees e ON e.id = m.employee_id LEFT JOIN users u ON u.employee_id = e.id
        WHERE m.group_id = ? ${showRemoved ? '' : 'AND m.removed_at IS NULL'}
        ORDER BY m.removed_at IS NOT NULL, m.added_at DESC, e.name`, id);
    const skills = skillsFor(db, rows.map((x) => x.id));
    const members = rows.map((e) => ({
      ...shape(e, skills.get(e.id)), source: e.source, addedBy: e.added_by, addedAt: e.added_at, removedAt: e.removed_at,
    }));
    const removedCount = db.get('SELECT COUNT(*) AS n FROM group_members WHERE group_id = ? AND removed_at IS NOT NULL', id).n;
    const hist = db.all('SELECT id, time, user, action, details FROM group_history WHERE group_id = ? ORDER BY id DESC LIMIT 200', id);
    // Skill coverage of the active members, most common first.
    const coverage = db.all(
      `SELECT s.skill, COUNT(*) AS people, MAX(s.level) AS best FROM skills s
         JOIN group_members m ON m.employee_id = s.employee_id AND m.group_id = ? AND m.removed_at IS NULL
        GROUP BY s.skill ORDER BY people DESC, best DESC, s.skill LIMIT 40`, id);
    res.json({ ...shapeGroup(g), memberList: members, removedCount, history: hist, coverage });
  });

  r.put('/:id', (req, res) => {
    const id = v.id(req.params.id, 'group id');
    const f = groupFields(req.body || {});
    db.tx(() => {
      const g = loadGroup(db, id);
      db.run('UPDATE member_groups SET name = ?, description = ? WHERE id = ?', f.name, f.description, id);
      const changes = [];
      if (g.name !== f.name) changes.push(`renamed "${g.name}" → "${f.name}"`);
      if (g.description !== f.description) changes.push('updated the description');
      if (changes.length) history(db, id, req.user.email, 'group.update', changes.join('; '));
    });
    res.json({ ok: true });
  });

  r.post('/:id/members', (req, res) => {
    const id = v.id(req.params.id, 'group id');
    const body = req.body || {};
    const ids = existingIds(body.employeeIds);
    const joiners = newMembers(body.newMembers);
    if (!ids.length && !joiners.length) throw new HttpError(400, 'Choose at least one person or add a new joiner.', { field: 'employeeIds' });
    const result = db.tx(() => {
      const g = loadGroup(db, id);
      if (g.status !== 'active') throw new HttpError(409, 'This group is archived. Restore it before adding members.');
      return addMembers(db, id, ids, joiners, req.user.email);
    });
    res.json({ ok: true, ...result });
  });

  r.delete('/:id/members/:employeeId', (req, res) => {
    const id = v.id(req.params.id, 'group id');
    const employeeId = v.id(req.params.employeeId, 'employee id');
    db.tx(() => {
      loadGroup(db, id);
      const m = db.get(
        `SELECT e.name FROM group_members m JOIN employees e ON e.id = m.employee_id
          WHERE m.group_id = ? AND m.employee_id = ? AND m.removed_at IS NULL`, id, employeeId);
      if (!m) throw new HttpError(404, 'That person is not in this group.');
      db.run("UPDATE group_members SET removed_at = datetime('now') WHERE group_id = ? AND employee_id = ?", id, employeeId);
      history(db, id, req.user.email, 'members.remove', `Removed ${m.name} (${empCode(employeeId)})`);
    });
    res.json({ ok: true });
  });

  for (const [action, status] of [['archive', 'archived'], ['restore', 'active']]) {
    r.post(`/:id/${action}`, (req, res) => {
      const id = v.id(req.params.id, 'group id');
      db.tx(() => {
        const g = loadGroup(db, id);
        if (g.status === status) return;
        db.run('UPDATE member_groups SET status = ? WHERE id = ?', status, id);
        history(db, id, req.user.email, `group.${action}`, `${action === 'archive' ? 'Archived' : 'Restored'} "${g.name}"`);
        audit(db, req.user.email, `group.${action}`, `#${id} "${g.name}"`);
      });
      res.json({ ok: true, status });
    });
  }

  return r;
};
