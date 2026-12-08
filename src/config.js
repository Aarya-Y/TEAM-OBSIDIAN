'use strict';
const path = require('path');

/** All settings come from environment variables (see .env.example). No secrets live in the code. */
module.exports = {
  port: Number(process.env.PORT) || 3000,
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'workforce.db'),
  seedEmployees: Number(process.env.SEED_EMPLOYEES) || 30000,
  sessionSecret: process.env.SESSION_SECRET || '',
  sessionHours: Number(process.env.SESSION_HOURS) || 8,
  production: process.env.NODE_ENV === 'production',
  quiet: process.env.QUIET === '1',
};
