// App shell: loads the signed-in user, builds role-based navigation and runs the hash router.
import { h, icon, clear, fmt } from './core/dom.js';
import { api, post, setUnauthorizedHandler } from './core/api.js';
import { roleBadge, loadingBlock, errorState, toast } from './core/ui.js';
import { skillCombo } from './core/skill-combo.js';

const ROUTES = [
  // Admin
  { path: '/admin/dashboard', title: 'Dashboard', group: 'Overview', icon: 'grid', roles: ['admin'], page: 'admin-dashboard' },
  { path: '/admin/users', title: 'Users & roles', group: 'Manage', icon: 'shield', roles: ['admin'], page: 'admin-users' },
  { path: '/admin/employees', title: 'Employees', group: 'Manage', icon: 'users', roles: ['admin'], page: 'employees' },
  { path: '/admin/tasks', title: 'Tasks & teams', group: 'Manage', icon: 'briefcase', roles: ['admin'], page: 'admin-tasks' },
  { path: '/admin/handovers', title: 'Handovers', group: 'Manage', icon: 'swap', roles: ['admin'], page: 'leader-handovers', badge: 'handovers' },
  { path: '/admin/audit', title: 'Audit log', group: 'Manage', icon: 'activity', roles: ['admin'], page: 'admin-audit' },
  // HR (Admin can use these too)
  { path: '/hr/create', title: 'Create task', group: 'Recruiting', icon: 'plus', roles: ['hr', 'admin'], page: 'hr-create-task' },
  { path: '/hr/tasks', title: 'My tasks', group: 'Recruiting', icon: 'clipboard', roles: ['hr'], page: 'hr-my-tasks' },
  { path: '/hr/skills', title: 'Skill search', group: 'Recruiting', icon: 'search', roles: ['hr', 'admin'], page: 'hr-skill-search' },
  { path: '/hr/history', title: 'History & groups', group: 'Recruiting', icon: 'clock', roles: ['hr', 'admin'], page: 'hr-history' },
  { path: '/hr/history/groups/:id', title: 'Group', roles: ['hr', 'admin'], page: 'hr-group-detail' },
  { path: '/hr/employees', title: 'Employee directory', group: 'Recruiting', icon: 'users', roles: ['hr'], page: 'employees' },
  { path: '/hr/tasks/:id/results', title: 'Ranked results', roles: ['hr', 'admin'], page: 'hr-results' },
  // Employee
  { path: '/me/profile', title: 'My profile', group: 'My work', icon: 'user', roles: ['employee'], page: 'emp-profile' },
  { path: '/me/skills', title: 'My skills', group: 'My work', icon: 'sliders', roles: ['employee'], page: 'emp-skills' },
  { path: '/me/tasks', title: 'My tasks', group: 'My work', icon: 'clipboard', roles: ['employee'], page: 'emp-tasks' },
  // Team leader (employees with the leader flag)
  { path: '/leader/handovers', title: 'Pending handovers', group: 'Team leader', icon: 'swap', roles: [], leader: true, page: 'leader-handovers', badge: 'handovers' },
  { path: '/leader/complete', title: 'Mark task complete', group: 'Team leader', icon: 'checkCircle', roles: [], leader: true, page: 'leader-complete' },
  // Shared detail page (server checks the exact permission)
  { path: '/tasks/:id', title: 'Task team', roles: ['hr', 'admin'], leader: true, page: 'task-detail' },
];

const HOME = { admin: '/admin/dashboard', hr: '/hr/create', employee: '/me/profile' };

const state = { me: null, meta: null, cleanup: null, renderToken: 0, counts: {} };

function isLeader() { return !!state.me?.employee?.isTeamLeader; }
function allowed(route) {
  const role = state.me.user.role;
  return route.roles.includes(role) || (route.leader && isLeader() && role === 'employee');
}

function match(hash) {
  const path = (hash.replace(/^#/, '') || '/').split('?')[0];
  for (const r of ROUTES) {
    const names = [];
    const re = new RegExp(`^${r.path.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
    const m = path.match(re);
    if (m) return { route: r, params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])])), path };
  }
  return { route: null, params: {}, path };
}

export function navigate(path) {
  if (location.hash === `#${path}`) render();
  else location.hash = path;
}

// ------------------------------------------------------------------ shell
function buildSidebar() {
  const sb = clear(document.getElementById('sidebar'));
  const groups = new Map();
  for (const r of ROUTES) {
    if (!r.group || !allowed(r)) continue;
    if (!groups.has(r.group)) groups.set(r.group, []);
    groups.get(r.group).push(r);
  }
  sb.append(
    h('div', { class: 'sidebar-head' },
      h('a', { class: 'brand', href: `#${HOME[state.me.user.role]}` },
        h('span', { class: 'lens', 'aria-hidden': 'true' }),
        h('span', { class: 'brand-name' }, 'Workforce Allocator', h('small', null, 'Skills · Capacity · Teams'))),
      h('button', { class: 'btn btn-ghost btn-icon close-nav', type: 'button', 'aria-label': 'Close menu', onClick: closeNav, style: { color: 'var(--mist)' } }, icon('x'))),
    h('nav', { class: 'nav', 'aria-label': 'Pages' }, [...groups].map(([name, routes]) => h('div', { class: 'nav-group' },
      h('span', { class: 'section-label' }, name),
      routes.map((r) => h('a', { href: `#${r.path}`, dataset: { path: r.path } },
        icon(r.icon), h('span', null, r.title),
        r.badge && state.counts[r.badge] ? h('span', { class: 'count', 'aria-label': `${state.counts[r.badge]} pending` }, String(state.counts[r.badge])) : null))))),
    h('div', { class: 'sidebar-foot' }, `Signed in as ${state.me.user.email}`),
  );
}

function buildTopbar() {
  const tb = clear(document.getElementById('topbar'));
  const { user, employee } = state.me;
  tb.append(
    h('button', {
      class: 'btn btn-ghost btn-icon menu-btn', type: 'button', id: 'menu-btn',
      'aria-label': 'Open menu', 'aria-controls': 'sidebar', 'aria-expanded': 'false', onClick: openNav,
    }, icon('menu')),
    h('h1', { id: 'page-title', tabindex: '-1' }, 'Workforce Allocator'),
    ['hr', 'admin'].includes(user.role) ? topSearch() : null,
    h('div', { class: 'userbox' },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, fmt.initials(user.name)),
      h('div', { class: 'who' },
        h('div', { class: 'nm' }, user.name),
        h('div', { class: 'row', style: { gap: '6px' } }, roleBadge(user.role),
          employee?.isTeamLeader ? h('span', { class: 'badge badge-leader' }, icon('star'), 'Team leader') : null)),
      h('span', { class: 'sr-only' }, `Role: ${user.role}`),
      h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onClick: signOut }, icon('logout'), h('span', null, 'Sign out'))),
  );
}

/** Quick skill search in the top bar (HR + Admin): jumps to the Skill search page. */
function topSearch() {
  const go = (q) => navigate(`/hr/skills?${q}`);
  const combo = skillCombo({
    skills: state.meta.skills, max: 8, placeholder: 'Search any skill…', label: 'Quick skill search',
    onPick: (s) => go(`s=${encodeURIComponent(s)}`),
    onText: (t) => go(`q=${encodeURIComponent(t)}`),
  });
  return h('div', { class: 'topsearch input-icon', role: 'search' }, icon('search'), combo.el);
}

function openNav() {
  document.getElementById('sidebar').classList.add('open');
  document.getElementById('scrim').hidden = false;
  document.getElementById('menu-btn')?.setAttribute('aria-expanded', 'true');
  document.querySelector('#sidebar a')?.focus();
}
function closeNav() {
  const sb = document.getElementById('sidebar');
  if (!sb.classList.contains('open')) return;
  sb.classList.remove('open');
  document.getElementById('scrim').hidden = true;
  const btn = document.getElementById('menu-btn');
  btn?.setAttribute('aria-expanded', 'false');
  btn?.focus();
}
document.getElementById('scrim').addEventListener('click', closeNav);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNav(); });

function markCurrent(route) {
  for (const a of document.querySelectorAll('#sidebar .nav a')) {
    if (route && a.dataset.path === route.path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

async function signOut() {
  try { await post('/auth/logout'); } catch { /* ignore */ }
  location.replace('/');
}

async function refreshCounts() {
  if (state.me.user.role !== 'admin' && !isLeader()) return;
  try {
    const data = await api('/leader/handovers');
    const n = data.items.length;
    if (n !== state.counts.handovers) { state.counts.handovers = n; buildSidebar(); markCurrent(match(location.hash).route); }
  } catch { /* non-critical */ }
}

export async function refreshMe() {
  state.me = await api('/auth/me');
  buildTopbar();
  buildSidebar();
  markCurrent(match(location.hash).route);
}

// ------------------------------------------------------------------ router
async function render() {
  const token = ++state.renderToken;
  const { route, params } = match(location.hash);
  closeNav();
  if (typeof state.cleanup === 'function') { try { state.cleanup(); } catch { /* ignore */ } }
  state.cleanup = null;
  if (!route) { location.replace(`#${HOME[state.me.user.role]}`); return; }

  const main = clear(document.getElementById('main'));
  const titleEl = document.getElementById('page-title');
  markCurrent(route);
  if (!allowed(route)) {
    titleEl.textContent = 'Not available';
    document.title = 'Not available · Workforce Allocator';
    main.append(errorState({ status: 403, message: "Your role doesn't have access to this page." }));
    return;
  }
  titleEl.textContent = route.title;
  document.title = `${route.title} · Workforce Allocator`;
  main.append(loadingBlock());

  const container = h('div', { class: 'stack' });
  const ctx = {
    me: state.me, meta: state.meta, params, navigate, refreshMe, refreshCounts,
    setTitle: (t) => { titleEl.textContent = t; document.title = `${t} · Workforce Allocator`; },
    isCurrent: () => token === state.renderToken,
  };
  try {
    const mod = await import(`./pages/${route.page}.js`);
    const cleanup = await mod.default(container, ctx);
    if (token !== state.renderToken) return; // user navigated away meanwhile
    clear(main).append(container);
    state.cleanup = cleanup || null;
  } catch (err) {
    if (token !== state.renderToken) return;
    clear(main).append(errorState(err, render));
  }
  titleEl.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  refreshCounts();
}

// ------------------------------------------------------------------ boot
setUnauthorizedHandler(() => {
  toast('Your session has ended. Please sign in again.', 'error');
  setTimeout(() => location.replace('/'), 1200);
});

(async function boot() {
  try {
    [state.me, state.meta] = await Promise.all([api('/auth/me'), api('/meta')]);
  } catch (err) {
    if (err.status === 401) { location.replace('/'); return; }
    const boot = clear(document.getElementById('boot'));
    boot.append(errorState(err, () => location.reload()));
    return;
  }
  document.getElementById('boot').remove();
  document.getElementById('shell').hidden = false;
  buildTopbar();
  buildSidebar();
  if (!location.hash || location.hash === '#' || location.hash === '#/') location.replace(`#${HOME[state.me.user.role]}`);
  window.addEventListener('hashchange', render);
  render();
}());
