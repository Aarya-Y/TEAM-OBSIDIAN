-- Workforce Allocator schema (SQLite)

CREATE TABLE IF NOT EXISTS employees (
  id             INTEGER PRIMARY KEY,
  name           TEXT    NOT NULL,
  dept           TEXT    NOT NULL,
  experience     INTEGER NOT NULL CHECK (experience BETWEEN 0 AND 40),
  workload       INTEGER NOT NULL DEFAULT 0 CHECK (workload BETWEEN 0 AND 100),
  is_team_leader INTEGER NOT NULL DEFAULT 0 CHECK (is_team_leader IN (0, 1)),
  job_title      TEXT    NOT NULL DEFAULT 'Employee',
  email          TEXT,
  phone          TEXT,
  location       TEXT,
  shift          TEXT,
  manager_name   TEXT,
  performance_rating REAL CHECK (performance_rating IS NULL OR performance_rating BETWEEN 0 AND 5),
  joined_date    TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('admin', 'hr', 'employee')),
  password_hash TEXT    NOT NULL,
  employee_id   INTEGER UNIQUE REFERENCES employees(id) ON DELETE SET NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS skills (
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  skill       TEXT    NOT NULL,
  level       INTEGER NOT NULL CHECK (level BETWEEN 1 AND 5),
  PRIMARY KEY (employee_id, skill)
);

CREATE TABLE IF NOT EXISTS tasks (
  id           INTEGER PRIMARY KEY,
  title        TEXT    NOT NULL,
  skills       TEXT    NOT NULL,             -- JSON array of required skills
  size         INTEGER NOT NULL CHECK (size BETWEEN 1 AND 50),
  workload_pct INTEGER NOT NULL CHECK (workload_pct BETWEEN 1 AND 100),
  min_exp      INTEGER NOT NULL CHECK (min_exp BETWEEN 0 AND 40),
  status       TEXT    NOT NULL DEFAULT 'open'
               CHECK (status IN ('open', 'active', 'completed', 'cancelled')),
  leader_id    INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS assignments (
  task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  status      TEXT    NOT NULL CHECK (status IN ('active', 'pending_handover', 'released')),
  assigned_at TEXT    NOT NULL DEFAULT (datetime('now')),
  released_at TEXT,
  PRIMARY KEY (task_id, employee_id)
);

-- A handover moves the remaining work of `from_employee` on `task_id` (the older task)
-- to `to_employee`, so `from_employee` can start on `new_task_id`.
CREATE TABLE IF NOT EXISTS handovers (
  id            INTEGER PRIMARY KEY,
  task_id       INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  from_employee INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  to_employee   INTEGER REFERENCES employees(id) ON DELETE SET NULL,
  new_task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  status        TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'cancelled')),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  resolved_at   TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id      INTEGER PRIMARY KEY,
  time    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  user    TEXT NOT NULL,
  action  TEXT NOT NULL,
  details TEXT
);

-- Indexes: ranking reads skills by skill name (covering index), then filters employees by PK.
CREATE INDEX IF NOT EXISTS idx_skills_skill      ON skills(skill, employee_id, level);
CREATE INDEX IF NOT EXISTS idx_employees_name    ON employees(name);
CREATE INDEX IF NOT EXISTS idx_employees_dept    ON employees(dept, workload);
CREATE INDEX IF NOT EXISTS idx_employees_load    ON employees(workload, experience);
CREATE INDEX IF NOT EXISTS idx_employees_leader  ON employees(is_team_leader);
CREATE INDEX IF NOT EXISTS idx_assign_employee   ON assignments(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_assign_task       ON assignments(task_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_status      ON tasks(status, id);
CREATE INDEX IF NOT EXISTS idx_tasks_leader      ON tasks(leader_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_creator     ON tasks(created_by, id);
CREATE INDEX IF NOT EXISTS idx_handover_task     ON handovers(task_id, status);
CREATE INDEX IF NOT EXISTS idx_handover_new      ON handovers(new_task_id, from_employee, status);
CREATE INDEX IF NOT EXISTS idx_handover_status   ON handovers(status, id);
CREATE INDEX IF NOT EXISTS idx_users_role        ON users(role);

-- Groups: HR can store a named group of members (existing employees and/or new joiners added
-- together as a batch). Members are never hard-deleted: removed_at keeps the history.
CREATE TABLE IF NOT EXISTS member_groups (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  status      TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id    INTEGER NOT NULL REFERENCES member_groups(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  source      TEXT    NOT NULL DEFAULT 'existing' CHECK (source IN ('existing', 'new')),
  added_by    TEXT    NOT NULL,
  added_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  removed_at  TEXT,
  PRIMARY KEY (group_id, employee_id)
);

-- History of everything that happens to a group (created, members added/removed, archived…).
CREATE TABLE IF NOT EXISTS group_history (
  id        INTEGER PRIMARY KEY,
  group_id  INTEGER NOT NULL REFERENCES member_groups(id) ON DELETE CASCADE,
  time      TEXT    NOT NULL DEFAULT (datetime('now')),
  user      TEXT    NOT NULL,
  action    TEXT    NOT NULL,
  details   TEXT    NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_groups_status     ON member_groups(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_gm_employee       ON group_members(employee_id);
CREATE INDEX IF NOT EXISTS idx_gm_group          ON group_members(group_id, removed_at);
CREATE INDEX IF NOT EXISTS idx_ghist_group       ON group_history(group_id, id);
CREATE INDEX IF NOT EXISTS idx_ghist_time        ON group_history(time);
CREATE INDEX IF NOT EXISTS idx_tasks_created     ON tasks(created_at);
