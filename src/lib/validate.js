'use strict';
/** Server-side input validation. Every function returns a clean value or throws HttpError(400). */
const { HttpError } = require('./errors');
const { SKILLS, DEPARTMENT_NAMES, DEPARTMENTS, LOCATIONS, SHIFTS, LIMITS, ROLES } = require('./catalog');

const SKILL_SET = new Set(SKILLS);

function fail(field, message) {
  throw new HttpError(400, message, { field });
}

function toInt(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^\s*-?\d+\s*$/.test(v)) return Number(v.trim());
  return NaN;
}

function intIn(v, field, label, [min, max]) {
  if (v === undefined || v === null || v === '') fail(field, `${label} is required.`);
  const n = toInt(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(field, `${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

function text(v, field, label, min, max) {
  if (typeof v !== 'string' || !v.trim()) fail(field, `${label} is required.`);
  const s = v.trim().replace(/\s+/g, ' ');
  if (s.length < min || s.length > max) fail(field, `${label} must be ${min}–${max} characters.`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>]/.test(s)) fail(field, `${label} contains characters that aren't allowed.`);
  return s;
}

function email(v) {
  if (typeof v !== 'string' || !v.trim()) fail('email', 'Email is required.');
  const s = v.trim().toLowerCase();
  if (s.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)) fail('email', 'Enter a valid email address.');
  return s;
}

function password(v) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 128) fail('password', 'Password must be 8–128 characters.');
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) fail('password', 'Password must include at least one letter and one number.');
  return v;
}

function role(v) {
  if (!ROLES.includes(v)) fail('role', 'Choose a role: Admin, HR or Employee.');
  return v;
}

function dept(v) {
  if (!DEPARTMENT_NAMES.includes(v)) fail('dept', 'Choose a department from the list.');
  return v;
}

function location(v) {
  if (!LOCATIONS.includes(v)) fail('location', 'Choose a location from the list.');
  return v;
}

function shift(v) {
  if (!SHIFTS.includes(v)) fail('shift', 'Choose a shift from the list.');
  return v;
}

/** A job title: any listed title for the department, or free text an admin types (2–80 chars). */
function jobTitle(v, deptName, { strict = false } = {}) {
  const dept = DEPARTMENTS.find((d) => d.name === deptName);
  if (strict) {
    if (!dept || !dept.titles.includes(v)) fail('jobTitle', 'Choose a job title from the list.');
    return v;
  }
  return text(v, 'jobTitle', 'Job title', 2, 80);
}

function bool(v, field) {
  if (typeof v !== 'boolean') fail(field, `${field} must be true or false.`);
  return v;
}

function taskSkills(v) {
  if (!Array.isArray(v) || v.length === 0) fail('skills', 'Select at least one required skill.');
  const out = [...new Set(v)];
  if (out.length > LIMITS.maxSkillsPerTask) fail('skills', `Select at most ${LIMITS.maxSkillsPerTask} skills.`);
  for (const s of out) {
    if (typeof s !== 'string' || !SKILL_SET.has(s)) fail('skills', `Unknown skill: ${String(s).slice(0, 40)}.`);
  }
  return out;
}

function employeeSkills(v) {
  if (!Array.isArray(v)) fail('skills', 'Skills must be a list.');
  if (v.length > LIMITS.maxSkillsPerEmployee) fail('skills', `You can list up to ${LIMITS.maxSkillsPerEmployee} skills.`);
  const seen = new Set();
  return v.map((item) => {
    if (!item || typeof item !== 'object') fail('skills', 'Each skill needs a name and a level.');
    const { skill } = item;
    if (typeof skill !== 'string' || !SKILL_SET.has(skill)) fail('skills', `Unknown skill: ${String(skill).slice(0, 40)}.`);
    if (seen.has(skill)) fail('skills', `${skill} is listed twice.`);
    seen.add(skill);
    const level = toInt(item.level);
    if (!Number.isInteger(level) || level < 1 || level > 5) fail('skills', `Skill level for ${skill} must be from 1 to 5.`);
    return { skill, level };
  });
}

function task(body = {}) {
  return {
    title: text(body.title, 'title', 'Task title', 3, 120),
    skills: taskSkills(body.skills),
    size: intIn(body.size, 'size', 'Team size', LIMITS.size),
    workloadPct: intIn(body.workloadPct, 'workloadPct', 'Workload %', LIMITS.workloadPct),
    minExp: intIn(body.minExp, 'minExp', 'Minimum experience', LIMITS.minExp),
  };
}

function registration(body = {}) {
  return {
    name: text(body.name, 'name', 'Full name', 2, 80),
    email: email(body.email),
    password: password(body.password),
    dept: dept(body.dept),
    experience: intIn(body.experience, 'experience', 'Years of experience', LIMITS.experience),
    jobTitle: body.jobTitle ? jobTitle(body.jobTitle, body.dept, { strict: true })
      : DEPARTMENTS.find((d) => d.name === body.dept).titles[0],
    location: body.location ? location(body.location) : 'Remote',
    shift: body.shift ? shift(body.shift) : 'IST (Day)',
  };
}

function idList(v, field = 'employeeIds') {
  if (!Array.isArray(v) || v.length === 0) fail(field, 'Select at least one person.');
  if (v.length > LIMITS.size[1]) fail(field, `Select at most ${LIMITS.size[1]} people.`);
  const ids = v.map(toInt);
  if (ids.some((n) => !Number.isInteger(n) || n < 1)) fail(field, 'One of the selected people is not valid.');
  if (new Set(ids).size !== ids.length) fail(field, 'Each person can only be selected once.');
  return ids;
}

function id(v, label = 'id') {
  const n = toInt(v);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, `Invalid ${label}.`);
  return n;
}

function paging(q = {}) {
  const p = toInt(q.page);
  const ps = toInt(q.pageSize);
  return {
    page: Number.isInteger(p) && p > 0 ? Math.min(p, 100000) : 1,
    pageSize: Number.isInteger(ps) && ps >= 5 && ps <= 100 ? ps : 25,
  };
}

function search(v) {
  return typeof v === 'string' ? v.trim().slice(0, 80) : '';
}

/** Escape LIKE wildcards so user text is matched literally (used with ESCAPE '\'). */
function likePattern(s) {
  return `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

module.exports = {
  toInt, intIn, text, email, password, role, dept, location, shift, jobTitle, bool, taskSkills, employeeSkills,
  task, registration, idList, id, paging, search, likePattern,
};
