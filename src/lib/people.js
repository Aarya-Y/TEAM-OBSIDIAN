'use strict';
/** Shared helpers for reading employee profiles (used by the directory, skill search and groups). */
const { empCode } = require('./catalog');

function skillsFor(db, ids) {
  const map = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return map;
  const rows = db.all(
    `SELECT employee_id, skill, level FROM skills WHERE employee_id IN (${ids.map(() => '?').join(',')})
      ORDER BY level DESC, skill`, ...ids);
  for (const r of rows) map.get(r.employee_id).push({ skill: r.skill, level: r.level });
  return map;
}

const COLS = `e.id, e.name, e.dept, e.job_title, e.experience, e.workload, e.is_team_leader, e.email, e.phone,
  e.location, e.shift, e.manager_name, e.performance_rating, e.joined_date, u.email AS login_email, u.role AS login_role`;

function shape(e, skills) {
  return {
    id: e.id, code: empCode(e.id), name: e.name, dept: e.dept, jobTitle: e.job_title, experience: e.experience,
    workload: e.workload, isTeamLeader: !!e.is_team_leader, email: e.email || e.login_email || null,
    phone: e.phone, location: e.location, shift: e.shift, managerName: e.manager_name,
    performanceRating: e.performance_rating, joinedDate: e.joined_date,
    hasLogin: !!e.login_email, loginRole: e.login_role || null, skills,
  };
}

module.exports = { skillsFor, COLS, shape };
