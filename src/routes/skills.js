'use strict';
/**
 * Skill search for HR and Admin.
 *   GET /api/skills?q=py            → every skill (or those matching q) with head-counts
 *   GET /api/skills/people?skills=React|Node.js&mode=all&minLevel=3&available=1&dept=&location=&page=
 *   GET /api/skills/people?q=cloud  → people with ANY skill whose name contains "cloud"
 */
const express = require('express');
const v = require('../lib/validate');
const { HttpError } = require('../lib/errors');
const { requireRole } = require('../middleware/auth');
const { SKILLS, DEPARTMENTS, LOCATIONS } = require('../lib/catalog');
const { skillsFor, COLS, shape } = require('../lib/people');

const SKILL_SET = new Set(SKILLS);
const DEPTS_BY_SKILL = new Map(SKILLS.map((s) => [s, DEPARTMENTS.filter((d) => d.skills.includes(s)).map((d) => d.name)]));
const MAX_SKILLS = 25;

function parseSkills(raw) {
  if (raw === undefined || raw === '') return [];
  const list = (Array.isArray(raw) ? raw : String(raw).split('|')).map((s) => String(s).trim()).filter(Boolean);
  const out = [...new Set(list)];
  if (out.length > MAX_SKILLS) throw new HttpError(400, `Search for at most ${MAX_SKILLS} skills at a time.`, { field: 'skills' });
  for (const s of out) if (!SKILL_SET.has(s)) throw new HttpError(400, `Unknown skill: ${s.slice(0, 40)}.`, { field: 'skills' });
  return out;
}

const matchText = (q) => {
  const t = q.toLowerCase();
  return SKILLS.filter((s) => s.toLowerCase().includes(t));
};

module.exports = function skillRoutes({ db }) {
  const r = express.Router();
  r.use(requireRole('hr', 'admin'));

  // Skill catalogue with live head-counts (who has it, who has free capacity, how many are experts).
  r.get('/', (req, res) => {
    const q = v.search(req.query.q);
    const wanted = q ? matchText(q) : SKILLS;
    const rows = db.all(
      `SELECT s.skill, COUNT(*) AS people, SUM(e.workload < 100) AS available, SUM(e.workload = 0) AS bench,
              SUM(s.level >= 4) AS experts, ROUND(AVG(s.level), 1) AS avgLevel
         FROM skills s JOIN employees e ON e.id = s.employee_id
        GROUP BY s.skill`);
    const byName = new Map(rows.map((x) => [x.skill, x]));
    const items = wanted.map((skill) => {
      const x = byName.get(skill) || {};
      return {
        skill, departments: DEPTS_BY_SKILL.get(skill) || [],
        people: x.people || 0, available: x.available || 0, bench: x.bench || 0,
        experts: x.experts || 0, avgLevel: x.avgLevel || 0,
      };
    }).sort((a, b) => b.people - a.people || a.skill.localeCompare(b.skill));
    res.json({ items, total: items.length, allSkills: SKILLS.length });
  });

  // People who have the searched skills, best matches first.
  r.get('/people', (req, res) => {
    const started = process.hrtime.bigint();
    const { page, pageSize } = v.paging(req.query);
    const q = v.search(req.query.q);
    let skills = parseSkills(req.query.skills);
    let mode = req.query.mode === 'all' ? 'all' : 'any';
    if (!skills.length && q) {
      skills = matchText(q);
      mode = 'any';
    }
    if (!skills.length) {
      return res.json({ items: [], total: 0, page, pageSize, skills: [], mode, scanMs: 0, message: q ? `No skill matches "${q}".` : '' });
    }
    const minLevel = req.query.minLevel ? v.intIn(req.query.minLevel, 'minLevel', 'Minimum level', [1, 5]) : 1;
    const minFree = req.query.minFree ? v.intIn(req.query.minFree, 'minFree', 'Free capacity', [0, 100]) : 0;
    const minExp = req.query.minExp ? v.intIn(req.query.minExp, 'minExp', 'Minimum experience', [0, 40]) : 0;

    const where = [`s.skill IN (${skills.map(() => '?').join(',')})`, 's.level >= ?'];
    const params = [...skills, minLevel];
    if (minFree > 0) { where.push('e.workload <= ?'); params.push(100 - minFree); }
    if (minExp > 0) { where.push('e.experience >= ?'); params.push(minExp); }
    if (req.query.dept) { where.push('e.dept = ?'); params.push(v.dept(req.query.dept)); }
    if (req.query.location) {
      if (!LOCATIONS.includes(req.query.location)) throw new HttpError(400, 'Choose a location from the list.', { field: 'location' });
      where.push('e.location = ?'); params.push(req.query.location);
    }
    const need = mode === 'all' ? skills.length : 1;
    const base = `SELECT e.id, COUNT(*) AS matched, SUM(s.level) AS levelSum, e.workload
                    FROM skills s JOIN employees e ON e.id = s.employee_id
                   WHERE ${where.join(' AND ')}
                   GROUP BY e.id HAVING COUNT(*) >= ?`;
    const total = db.get(`SELECT COUNT(*) AS n FROM (${base})`, ...params, need).n;
    const hits = db.all(`${base} ORDER BY matched DESC, levelSum DESC, e.workload ASC, e.id LIMIT ? OFFSET ?`,
      ...params, need, pageSize, (page - 1) * pageSize);
    const ids = hits.map((x) => x.id);
    const rows = ids.length
      ? db.all(`SELECT ${COLS} FROM employees e LEFT JOIN users u ON u.employee_id = e.id WHERE e.id IN (${ids.map(() => '?').join(',')})`, ...ids)
      : [];
    const byId = new Map(rows.map((x) => [x.id, x]));
    const allSkills = skillsFor(db, ids);
    const wanted = new Set(skills);
    const items = hits.map((hit) => {
      const own = allSkills.get(hit.id);
      return {
        ...shape(byId.get(hit.id), own),
        matched: own.filter((s) => wanted.has(s.skill) && s.level >= minLevel),
        matchCount: hit.matched,
      };
    });
    const scanMs = Number(process.hrtime.bigint() - started) / 1e6;
    res.json({ items, total, page, pageSize, skills, mode, scanMs: Math.round(scanMs * 10) / 10 });
  });

  return r;
};
