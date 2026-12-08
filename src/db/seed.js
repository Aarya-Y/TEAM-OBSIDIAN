'use strict';
/**
 * Seeds the SQLite database from the enterprise dataset.
 *
 * Source (in order):
 *   1. data/employees.json + data/assignments.json, if present (run `npm run generate` to create them)
 *   2. otherwise the same deterministic generator runs in memory (scripts/generate-db.js)
 *
 * Mapping to the database:
 *   employees.json  → employees (+ skills with a level 1–5 derived deterministically from experience)
 *   assignments.json → tasks (status active) + assignments; swap history → audit log
 *   pinned records  → hashed demo logins (plain-text passwords in the JSON are never stored)
 *
 *   npm run seed                  → delete the database and rebuild it
 *   SEED_EMPLOYEES=5000 npm run seed
 */
const fs = require('fs');
const path = require('path');
const gen = require('../../scripts/generate-db');
const { hashPassword } = require('../lib/password');
const { parseEmpCode, empCode } = require('../lib/catalog');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');

function demoPasswords() {
  return {
    admin: process.env.DEMO_ADMIN_PASSWORD || 'Admin@2026',
    hr: process.env.DEMO_HR_PASSWORD || 'admin123',
    employee: process.env.DEMO_EMPLOYEE_PASSWORD || 'pass123',
    leader: process.env.DEMO_LEADER_PASSWORD || 'pass123',
  };
}

/** Demo logins. The last three are the pinned records of the dataset (EMP-00001..3). */
const DEMO_ACCOUNTS = [
  { key: 'admin', email: 'admin@company.com', role: 'admin', name: 'System Administrator' },
  { key: 'hr', email: 'hr_admin@company.com', role: 'hr', employeeId: 3 },
  { key: 'employee', email: 'arjun001@company.com', role: 'employee', employeeId: 1 },
  { key: 'leader', email: 'priya002@company.com', role: 'employee', employeeId: 2 },
];

const LEADER_TITLE = /\b(Lead|Principal|Manager|Architect|Head)\b/;
const FIXED_LEVELS = {
  1: { React: 4, 'Node.js': 4, SQL: 3 },
  2: { AWS: 5, Kubernetes: 5, Terraform: 4, Docker: 4, 'CI/CD': 4 },
};

/** FNV-1a hash → 0..1, so the same employee+skill always gets the same level. */
function noise(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) / 4294967296;
}
function skillLevel(id, skill, experience) {
  if (FIXED_LEVELS[id]?.[skill]) return FIXED_LEVELS[id][skill];
  const base = 1 + (Math.min(experience, 18) / 18) * 3;            // 1 (fresher) … 4 (18 yrs)
  return Math.max(1, Math.min(5, Math.round(base + noise(`${id}|${skill}`) * 1.8 - 0.6)));
}
const sqlTime = (iso) => String(iso).replace('T', ' ').replace(/(\.\d+)?Z$/, '').slice(0, 19);

function loadDataset({ count, source = 'auto', dataDir = DATA_DIR } = {}) {
  const empFile = path.join(dataDir, 'employees.json');
  const asgFile = path.join(dataDir, 'assignments.json');
  if (source !== 'generate' && fs.existsSync(empFile) && fs.existsSync(asgFile)) {
    return {
      origin: `files in ${path.relative(process.cwd(), dataDir) || dataDir}`,
      employees: JSON.parse(fs.readFileSync(empFile, 'utf8')),
      assignments: JSON.parse(fs.readFileSync(asgFile, 'utf8')),
    };
  }
  return { origin: 'generator (in memory)', ...gen.generate({ count }) };
}

/**
 * @param db    Database from ./index.js (empty)
 * @param opts  { count, source: 'auto' | 'generate', dataDir, log }
 */
async function seed(db, { count = 30000, source = 'auto', dataDir = DATA_DIR, log = () => {} } = {}) {
  const started = Date.now();
  const { origin, employees, assignments } = loadDataset({ count, source, dataDir });
  const problems = gen.validate(employees, assignments, { coverage: false });
  if (problems.length) {
    throw new Error(`The dataset is not valid (${problems.length} problem(s)), e.g. ${problems.slice(0, 3).join('; ')}`);
  }

  const pw = demoPasswords();
  const hashes = {};
  for (const a of DEMO_ACCOUNTS) hashes[a.key] = await hashPassword(pw[a.key]);

  // Team-leader flag: senior titles with a strong rating, plus the pinned leader (Priya).
  const leaderIds = new Set([2]);
  for (const e of employees) {
    if (e.accountRole === 'employee' && LEADER_TITLE.test(e.jobTitle) && e.performanceRating >= 4) leaderIds.add(parseEmpCode(e.id));
  }

  // Tasks from assignments.json, plus one demo task (Arjun on Priya's team) so the handover flow can be tried at once.
  const tasks = assignments.map((a) => ({
    code: a.taskId, title: a.taskName, skills: a.requiredSkills, pct: a.workloadAdded,
    members: a.assignedEmployeeIds.map(parseEmpCode), createdBy: a.createdBy, createdAt: sqlTime(a.createdAt),
    replacements: a.replacements,
  }));
  const pinnedOk = employees[0]?.id === 'EMP-00001' && employees[1]?.id === 'EMP-00002'
    && employees[0].currentWorkload >= 30 && employees[1].currentWorkload >= 30;
  // Second demo task: Arjun has just been picked for it, so Priya (leader of Payment Gateway)
  // sees a pending handover the moment she signs in. This adds 20% to Arjun and the other member.
  let demoHandover = null;
  if (pinnedOk) {
    tasks.unshift({
      code: 'DEMO', title: 'Payment Gateway', skills: ['Node.js', 'REST APIs', 'SQL'], pct: 30,
      members: [2, 1], createdBy: 'hr_admin@company.com', createdAt: '2026-11-20 09:30:00', replacements: [],
    });
    const busyIds = new Set(tasks.flatMap((t) => t.members));
    const free = (e) => e.currentWorkload <= 80 && !busyIds.has(parseEmpCode(e.id)) && parseEmpCode(e.id) > 3;
    const partner = employees.find((e) => free(e) && e.department === 'Software Development' && leaderIds.has(parseEmpCode(e.id)) && e.skills.includes('React'))
      || employees.find((e) => free(e) && e.department === 'Software Development')
      || employees.find((e) => free(e) && e.accountRole === 'employee');
    if (employees[0].currentWorkload <= 80 && partner) {
      demoHandover = { arjun: 1, partner: parseEmpCode(partner.id), pct: 20 };
      tasks.splice(1, 0, {
        code: 'DEMO-2', title: 'Urgent Customer Portal Hotfix', skills: ['React', 'Node.js'], pct: 20,
        members: [demoHandover.partner, 1], createdBy: 'hr_admin@company.com', createdAt: '2026-12-07 10:15:00',
        replacements: [], pendingFor: 1,
      });
    }
  }

  db.tx(() => {
    for (const e of employees) {
      const id = parseEmpCode(e.id);
      db.run(
        `INSERT INTO employees (id, name, dept, experience, workload, is_team_leader, job_title, email, phone,
                                location, shift, manager_name, performance_rating, joined_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, e.name, e.department, e.experienceYears, e.currentWorkload, leaderIds.has(id) ? 1 : 0, e.jobTitle,
        e.email, e.phone, e.location, e.shift, e.managerName, e.performanceRating, e.joinedDate,
      );
      for (const skill of e.skills) {
        db.run('INSERT INTO skills (employee_id, skill, level) VALUES (?, ?, ?)', id, skill, skillLevel(id, skill, e.experienceYears));
      }
    }

    for (const a of DEMO_ACCOUNTS) {
      if (a.employeeId && a.employeeId > employees.length) continue;
      const name = a.employeeId ? employees[a.employeeId - 1].name : a.name;
      db.run('INSERT INTO users (email, display_name, role, password_hash, employee_id) VALUES (?, ?, ?, ?, ?)',
        a.email, name, a.role, hashes[a.key], a.employeeId || null);
    }
    const userByEmail = new Map(db.all('SELECT id, email FROM users').map((u) => [u.email, u.id]));
    const hrAdminId = userByEmail.get('hr_admin@company.com') || null;

    let taskId = 0;
    for (const t of tasks) {
      taskId += 1;
      let leader = t.members.find((m) => leaderIds.has(m));
      if (!leader) {
        leader = t.members[0];
        leaderIds.add(leader);
        db.run('UPDATE employees SET is_team_leader = 1 WHERE id = ?', leader);
      }
      db.run(
        `INSERT INTO tasks (id, title, skills, size, workload_pct, min_exp, status, leader_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 'active', ?, ?, ?)`,
        taskId, t.title, JSON.stringify(t.skills), t.members.length, t.pct, leader,
        userByEmail.get(t.createdBy) || hrAdminId, t.createdAt,
      );
      for (const m of t.members) {
        const pending = t.pendingFor === m;
        db.run('INSERT INTO assignments (task_id, employee_id, status, assigned_at) VALUES (?, ?, ?, ?)',
          taskId, m, pending ? 'pending_handover' : 'active', t.createdAt);
        if (t.pendingFor) db.run('UPDATE employees SET workload = workload + ? WHERE id = ?', t.pct, m);
        if (pending) db.run('INSERT INTO handovers (task_id, from_employee, new_task_id, created_at) VALUES (1, ?, ?, ?)', m, taskId, t.createdAt);
      }
      for (const r of t.replacements) {
        db.run('INSERT INTO audit_log (time, user, action, details) VALUES (?, ?, ?, ?)',
          t.createdAt.replace(' ', 'T') + 'Z', t.createdBy, 'swap.import',
          `${t.code} "${t.title}": ${r.replacedId} moved off ${r.fromProject}; ${r.backfillId} took it over`);
      }
    }
    seedGroups(db, hrAdminId);
    db.run("INSERT INTO audit_log (user, action, details) VALUES ('system', 'seed', ?)",
      `Imported ${employees.length} employees and ${tasks.length} tasks from ${origin}`);
  });
  db.exec('ANALYZE');

  log(`Imported ${employees.length.toLocaleString('en-IN')} employees and ${tasks.length} active tasks from ${origin} in ${Date.now() - started} ms.`);
  return { employees: employees.length, tasks: tasks.length, origin };
}

/** Two sample groups so the History tab has something to show on first run. */
function seedGroups(db, hrUserId) {
  const actor = 'hr_admin@company.com';
  const pick = (sql, ...p) => db.all(sql, ...p).map((x) => x.id);
  const samples = [
    {
      name: 'Cloud bench — ready to deploy', time: '2026-11-24 10:00:00',
      description: 'Free AWS / Kubernetes people kept on standby for urgent cloud work.',
      ids: pick(`SELECT e.id FROM employees e JOIN skills s ON s.employee_id = e.id AND s.skill = 'Kubernetes'
                  WHERE e.workload = 0 AND s.level >= 3 ORDER BY s.level DESC, e.experience DESC LIMIT 8`),
    },
    {
      name: 'Q1 2027 appraisal panel', time: '2026-12-01 11:30:00',
      description: 'Senior reviewers for the next appraisal cycle.',
      ids: pick(`SELECT id FROM employees WHERE is_team_leader = 1 AND performance_rating >= 4.5 ORDER BY performance_rating DESC, id LIMIT 6`),
    },
  ];
  for (const g of samples) {
    if (!g.ids.length) continue;
    const id = Number(db.run('INSERT INTO member_groups (name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      g.name, g.description, hrUserId, g.time, g.time).lastInsertRowid);
    db.run('INSERT INTO group_history (group_id, time, user, action, details) VALUES (?, ?, ?, ?, ?)', id, g.time, actor, 'group.create', `Created "${g.name}" — ${g.description}`);
    for (const e of g.ids) db.run("INSERT INTO group_members (group_id, employee_id, source, added_by, added_at) VALUES (?, ?, 'existing', ?, ?)", id, e, actor, g.time);
    db.run('INSERT INTO group_history (group_id, time, user, action, details) VALUES (?, ?, ?, ?, ?)', id, g.time, actor, 'members.add', `Added ${g.ids.length} existing member(s)`);
  }
}

function printDemoLogins(log = console.log) {
  const pw = demoPasswords();
  log('\nDemo logins (role → email / password):');
  log(`  Admin                    admin@company.com       ${pw.admin}`);
  log(`  HR                       hr_admin@company.com    ${pw.hr}`);
  log(`  Employee                 arjun001@company.com    ${pw.employee}`);
  log(`  Employee + team leader   priya002@company.com    ${pw.leader}\n`);
}

module.exports = { seed, loadDataset, printDemoLogins, DEMO_ACCOUNTS, demoPasswords, skillLevel, empCode };

// CLI: node src/db/seed.js [--reset] [--generate]
if (require.main === module) {
  (async () => {
    const config = require('../config');
    const { openDb } = require('./index');
    if (process.argv.includes('--reset')) {
      for (const f of [config.dbPath, `${config.dbPath}-wal`, `${config.dbPath}-shm`]) if (fs.existsSync(f)) fs.rmSync(f);
    }
    const db = openDb(config.dbPath);
    if (db.get('SELECT COUNT(*) AS n FROM employees').n > 0) {
      console.log('The database already has data. Run "npm run seed" to rebuild it.');
    } else {
      await seed(db, { count: config.seedEmployees, source: process.argv.includes('--generate') ? 'generate' : 'auto', log: console.log });
      printDemoLogins();
    }
    db.close();
  })().catch((err) => {
    console.error('Seeding failed:', err.message);
    process.exit(1);
  });
}
