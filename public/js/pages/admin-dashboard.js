import { h, icon, fmt } from '../core/dom.js';
import { api } from '../core/api.js';
import { meter, pageHead, emptyState } from '../core/ui.js';

function stat({ label, iconName, value, sub, href }) {
  const tag = href ? 'a' : 'div';
  return h(tag, { class: 'card stat', href: href || null },
    h('div', { class: 'stat-label' }, icon(iconName), label),
    h('div', { class: 'stat-value' }, value),
    sub ? h('div', { class: 'stat-sub' }, sub) : null);
}

export default async function render(root) {
  const s = await api('/admin/stats');
  const total = s.totalEmployees || 1;
  const band = (label, count, hint) => h('div', { class: 'band' },
    h('div', null, h('div', { style: { fontWeight: '600' } }, label), h('div', { class: 'hint' }, hint)),
    meter(Math.round((count / total) * 100), { label: `${label}: ${fmt.num(count)} employees` }),
    h('div', { class: 'count' }, fmt.num(count)));

  root.append(
    pageHead({
      eyebrow: 'Overview', title: 'Workforce at a glance',
      text: 'Capacity, live tasks and handovers across the whole company.',
      actions: [h('a', { class: 'btn btn-primary', href: '#/hr/create' }, icon('plus'), 'Create task')],
    }),
    h('div', { class: 'stat-grid' },
      stat({ label: 'Total employees', iconName: 'users', value: fmt.num(s.totalEmployees), sub: `${fmt.num(s.teamLeaders)} team leaders · ${fmt.num(s.users)} login accounts`, href: '#/admin/employees' }),
      stat({ label: 'Average workload', iconName: 'activity', value: `${s.averageWorkload}%`, sub: meter(s.averageWorkload, { label: 'Average workload' }) }),
      stat({ label: 'Active tasks', iconName: 'briefcase', value: fmt.num(s.activeTasks), sub: `${fmt.num(s.openTasks)} open · ${fmt.num(s.completedTasks)} completed`, href: '#/admin/tasks' }),
      stat({ label: 'Pending handovers', iconName: 'swap', value: fmt.num(s.pendingHandovers), sub: s.pendingHandovers ? 'Waiting for a team leader to pick a peer' : 'Nothing waiting', href: '#/admin/handovers' })),
    h('div', { class: 'grid-2' },
      h('section', { class: 'card', 'aria-labelledby': 'cap-title' },
        h('div', { class: 'card-header' }, h('h2', { id: 'cap-title' }, 'Capacity distribution'), h('span', { class: 'sub' }, `${fmt.num(s.totalEmployees)} employees`)),
        h('div', { class: 'card-body' },
          band('Available', s.workloadBands.available, '0% workload'),
          band('Partially busy', s.workloadBands.partial, '1–79% workload'),
          band('Fully occupied', s.workloadBands.full, '80–100% workload'))),
      h('section', { class: 'card', 'aria-labelledby': 'audit-title' },
        h('div', { class: 'card-header' }, h('h2', { id: 'audit-title' }, 'Recent activity'),
          h('a', { class: 'btn btn-ghost btn-sm', href: '#/admin/audit' }, 'View audit log', icon('arrowRight'))),
        s.recentAudit.length
          ? h('ul', { class: 'audit-list' }, s.recentAudit.map((a) => h('li', null,
            h('div', { class: 'top' }, h('span', { class: 'tag' }, a.action), h('span', { class: 'small', style: { fontWeight: '600' } }, a.user),
              h('span', { class: 'small muted' }, fmt.dateTime(a.time))),
            a.details ? h('div', { class: 'details' }, a.details) : null)))
          : emptyState({ iconName: 'activity', title: 'No activity yet', text: 'Sign-ins, assignments and changes will appear here.' }))),
  );
}
