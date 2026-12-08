'use strict';

/** Append an entry to the audit log. `actor` is the signed-in user's email (or "system"). */
function audit(db, actor, action, details = '') {
  db.run('INSERT INTO audit_log (user, action, details) VALUES (?, ?, ?)',
    String(actor || 'system').slice(0, 254), String(action).slice(0, 80), String(details).slice(0, 500));
}

module.exports = { audit };
