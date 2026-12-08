'use strict';
const crypto = require('crypto');
const config = require('./config');
const { openDb } = require('./db');
const { seed, printDemoLogins } = require('./db/seed');
const { createApp } = require('./app');

async function main() {
  if (!config.sessionSecret) {
    config.sessionSecret = crypto.randomBytes(32).toString('hex');
    console.warn('SESSION_SECRET is not set — using a random one. Everyone is signed out when the server restarts.');
  }
  const db = openDb(config.dbPath);
  if (db.get('SELECT COUNT(*) AS n FROM employees').n === 0) {
    console.log(`First run: seeding ${config.seedEmployees.toLocaleString('en-IN')} sample employees…`);
    await seed(db, { count: config.seedEmployees, log: console.log });
    printDemoLogins();
  }
  const app = createApp({ db, config });
  const server = app.listen(config.port, () => {
    console.log(`Workforce Allocator is running at http://localhost:${config.port}`);
  });
  const shutdown = () => server.close(() => { db.close(); process.exit(0); });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Could not start the server:', err.message);
  process.exit(1);
});
