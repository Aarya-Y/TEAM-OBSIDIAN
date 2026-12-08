'use strict';
const { HttpError } = require('../lib/errors');
const { verify, parseCookies, COOKIE } = require('../lib/session');

/** Reads the session cookie and loads the current user fresh from the database on every request. */
function loadSession(db, secret) {
  return (req, _res, next) => {
    const payload = verify(parseCookies(req.headers.cookie)[COOKIE], secret);
    if (payload) {
      const u = db.get(
        `SELECT u.id, u.email, u.role, u.display_name, u.employee_id, e.name, e.is_team_leader
           FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.id = ?`,
        payload.uid,
      );
      if (u) {
        req.user = {
          id: u.id,
          email: u.email,
          role: u.role,
          name: u.name || u.display_name,
          employeeId: u.employee_id || null,
          isTeamLeader: !!u.is_team_leader,
        };
      }
    }
    next();
  };
}

function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'));
  next();
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, "You don't have permission to do that."));
    next();
  };
}

function requireEmployeeProfile(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'));
  if (!req.user.employeeId) return next(new HttpError(403, 'This account has no employee profile.'));
  next();
}

/** True when the user may act as leader of the given task (designated leader of it, or admin). */
function canLead(user, task) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return !!user.employeeId && user.isTeamLeader && task.leader_id === user.employeeId;
}

module.exports = { loadSession, requireAuth, requireRole, requireEmployeeProfile, canLead };
