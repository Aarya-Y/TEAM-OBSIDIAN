'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const gen = require('../scripts/generate-db');

const data = gen.generate({ count: 6000 });

test('generated dataset passes every validation rule, including skill coverage', () => {
  assert.deepEqual(gen.validate(data.employees, data.assignments, { coverage: true }), []);
});

test('the same seed produces identical data', () => {
  const a = gen.generate({ count: 300, tasks: 20, seed: 7 });
  const b = gen.generate({ count: 300, tasks: 20, seed: 7 });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('records keep the exact schema field order', () => {
  assert.deepEqual(Object.keys(data.employees[10]), ['id', 'name', 'email', 'password', 'phone', 'accountRole', 'jobTitle',
    'department', 'skills', 'experienceYears', 'currentWorkload', 'availabilityStatus', 'activeProject', 'location', 'shift',
    'managerName', 'performanceRating', 'joinedDate', 'updatedAt']);
  assert.deepEqual(Object.keys(data.assignments[0]), ['taskId', 'taskName', 'requiredSkills', 'workloadAdded',
    'assignedEmployeeIds', 'replacements', 'createdBy', 'createdAt']);
});

test('pinned demo accounts are preserved', () => {
  const [arjun, priya, hr] = data.employees;
  assert.equal(arjun.id, 'EMP-00001'); assert.equal(arjun.email, 'arjun001@company.com'); assert.equal(arjun.password, 'pass123');
  assert.equal(priya.id, 'EMP-00002'); assert.equal(priya.name, 'Priya Nair');
  assert.equal(hr.email, 'hr_admin@company.com'); assert.equal(hr.password, 'admin123'); assert.equal(hr.accountRole, 'hr');
});

test('every field covers its full range of values', () => {
  const values = (k) => new Set(data.employees.map((e) => e[k]));
  for (const loc of gen.LOCATIONS) assert.ok(values('location').has(loc), loc);
  for (const sh of gen.SHIFTS) assert.ok(values('shift').has(sh), sh);
  for (const d of gen.DEPARTMENT_NAMES) assert.ok(values('department').has(d), d);
  assert.ok(values('availabilityStatus').size === 3);
  const share = (fn) => data.employees.filter(fn).length / data.employees.length;
  assert.ok(share((e) => e.currentWorkload === 0) > 0.15);
  assert.ok(share((e) => e.currentWorkload >= 80) > 0.15);
  for (const prefix of ['Junior ', 'Senior ', 'Lead ', 'Principal ']) {
    assert.ok(data.employees.some((e) => e.jobTitle.startsWith(prefix)), prefix);
  }
});

test('the catalog covers a large IT company and includes the new departments', () => {
  assert.ok(gen.DEPARTMENTS.length >= 17);
  assert.ok(gen.ALL_SKILLS.length >= 200);
  for (const s of ['Database Administration', 'PostgreSQL', 'Oracle DB', 'Query Tuning', 'Vue.js', 'FastAPI', 'C#', 'Go',
    'Ansible', 'Windows Server', 'DNS & Firewalls', 'LLMs', 'BigQuery', 'API Testing', 'SOC 2',
    'Accessibility (WCAG)', 'Technical Documentation', 'SAP', 'Salesforce', 'ServiceNow', 'ITIL']) {
    assert.ok(gen.ALL_SKILLS.includes(s), s);
  }
  const hr = gen.DEPARTMENTS.find((d) => d.name === gen.HR_DEPARTMENT);
  assert.equal(hr.accountRole, 'hr');
  assert.ok(hr.titles.includes('Resource Manager'));
});

test('senior titles only go to people with enough experience', () => {
  for (const e of data.employees.slice(3)) {
    assert.ok(gen.minExperienceFor(e.jobTitle.replace(/^(Junior|Senior|Lead|Principal) /, '')) <= e.experienceYears, `${e.id} ${e.jobTitle}`);
  }
});
