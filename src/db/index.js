'use strict';
/**
 * Thin wrapper around Node's built-in SQLite driver (node:sqlite).
 * - Caches prepared statements
 * - Parameterised helpers only (all / get / run) — never string-concatenate user input
 * - tx(fn) runs fn inside BEGIN IMMEDIATE … COMMIT and rolls back on any error
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

class Database {
  constructor(file) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.file = file;
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    if (file !== ':memory:') this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.raw.exec(SCHEMA);
    this.cache = new Map();
    this.depth = 0;
  }

  stmt(sql) {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }

  all(sql, ...params) { return this.stmt(sql).all(...params); }
  get(sql, ...params) { return this.stmt(sql).get(...params); }
  run(sql, ...params) { return this.stmt(sql).run(...params); }
  exec(sql) { return this.raw.exec(sql); }

  tx(fn) {
    if (this.depth > 0) return fn(); // already inside a transaction
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth = 1;
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (err) {
      try { this.raw.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    } finally {
      this.depth = 0;
    }
  }

  close() {
    this.cache.clear();
    this.raw.close();
  }
}

function openDb(file) {
  return new Database(file);
}

module.exports = { openDb, Database };
