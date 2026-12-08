'use strict';
/**
 * Reference data shared by the API, the seed/import and the UI (via GET /api/meta).
 * The single source of truth is scripts/generate-db.js, so the dataset generator,
 * the database and the skill pickers always agree on departments, titles and skills.
 */
const gen = require('../../scripts/generate-db');

const DEPARTMENTS = gen.DEPARTMENTS.map(({ name, titles, skills }) => ({ name, titles, skills }));
const DEPARTMENT_NAMES = gen.DEPARTMENT_NAMES;
const SKILLS = gen.ALL_SKILLS;
const LOCATIONS = gen.LOCATIONS;
const SHIFTS = gen.SHIFTS;
const ROLES = ['admin', 'hr', 'employee'];

const LIMITS = Object.freeze({
  size: [1, 50],
  workloadPct: [1, 100],
  minExp: [0, 40],
  experience: [0, 40],
  level: [1, 5],
  maxSkillsPerTask: 10,
  maxSkillsPerEmployee: 25,
});

const empCode = (id) => `EMP-${String(id).padStart(5, '0')}`;
const parseEmpCode = (code) => {
  const m = /^EMP-(\d+)$/i.exec(String(code));
  return m ? Number(m[1]) : null;
};

module.exports = { DEPARTMENTS, DEPARTMENT_NAMES, SKILLS, LOCATIONS, SHIFTS, ROLES, LIMITS, empCode, parseEmpCode };
