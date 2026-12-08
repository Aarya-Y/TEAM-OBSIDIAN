'use strict';
/**
 * Ranking: one indexed SQL pass filters all profiles (skills ∩ capacity ∩ experience),
 * then the pure scoring module scores and sorts the survivors.
 */
const { scoreCandidate, compareCandidates, round1 } = require('./scoring');
const { empCode } = require('../lib/catalog');

function parseLevels(concat) {
  const levels = new Map();
  if (!concat) return levels;
  for (const pair of concat.split('|')) {
    const i = pair.lastIndexOf('=');
    levels.set(pair.slice(0, i), Number(pair.slice(i + 1)));
  }
  return levels;
}

/**
 * @param db
 * @param task  row from tasks with `skills` already parsed to an array
 * @param opts  { limit }
 */
function rankCandidates(db, task, { limit = 25 } = {}) {
  const started = process.hrtime.bigint();
  const required = task.skills;
  const placeholders = required.map(() => '?').join(',');
  const maxWorkload = 100 - task.workload_pct;

  const rows = db.all(
    `SELECT e.id, e.name, e.dept, e.job_title AS jobTitle, e.location, e.experience, e.workload, e.is_team_leader AS isTeamLeader,
            GROUP_CONCAT(s.skill || '=' || s.level, '|') AS matched
       FROM skills s
       JOIN employees e ON e.id = s.employee_id
      WHERE s.skill IN (${placeholders})
        AND e.workload <= ?
        AND e.experience >= ?
        AND NOT EXISTS (
              SELECT 1 FROM assignments a
               WHERE a.employee_id = e.id
                 AND ((a.task_id = ? AND a.status <> 'released') OR a.status = 'pending_handover'))
      GROUP BY e.id`,
    ...required, maxWorkload, task.min_exp, task.id,
  );

  const scored = rows.map((r) => {
    const levels = parseLevels(r.matched);
    const s = scoreCandidate({ required, levels, workload: r.workload, experience: r.experience });
    return {
      id: r.id,
      code: empCode(r.id),
      name: r.name,
      dept: r.dept,
      jobTitle: r.jobTitle,
      location: r.location,
      experience: r.experience,
      workload: r.workload,
      freeCapacity: 100 - r.workload,
      isTeamLeader: !!r.isTeamLeader,
      rawScore: s.raw,
      score: s.total,
      breakdown: { skill: s.skill, capacity: s.capacity, experience: s.experience },
      matched: required.filter((k) => levels.has(k)).map((k) => ({ skill: k, level: levels.get(k) })),
      missing: required.filter((k) => !levels.has(k)),
    };
  });
  scored.sort(compareCandidates);
  const top = scored.slice(0, limit).map(({ rawScore, ...rest }, i) => ({ rank: i + 1, ...rest }));

  const scanned = db.get('SELECT COUNT(*) AS n FROM employees').n;
  const scanMs = round1(Number(process.hrtime.bigint() - started) / 1e6);
  return { scanned, eligible: rows.length, scanMs, candidates: top };
}

module.exports = { rankCandidates, parseLevels };
