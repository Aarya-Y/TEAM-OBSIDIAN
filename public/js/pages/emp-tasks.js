import { h, icon, fmt } from '../core/dom.js';
import { api } from '../core/api.js';
import { statusBadge, skillChips, emptyState, alertBox, pageHead } from '../core/ui.js';

export default async function render(root) {
  const { items } = await api('/me/tasks');
  root.append(pageHead({ eyebrow: 'My work', title: 'My current tasks', text: 'Where you are assigned right now, and who leads each team.' }));
  if (!items.length) {
    root.append(h('section', { class: 'card' }, emptyState({
      iconName: 'clipboard', title: 'You have no current assignments',
      text: 'When HR assigns you to a task it shows up here. Keep your skills up to date so you can be found.',
      actions: [h('a', { class: 'btn btn-secondary', href: '#/me/skills' }, icon('sliders'), 'Update my skills')],
    })));
    return;
  }
  const total = items.reduce((s, t) => s + t.workloadPct, 0);
  root.append(h('section', { class: 'card', 'aria-label': 'My tasks' },
    h('div', { class: 'card-header' }, h('h2', null, fmt.plural(items.length, 'assignment')), h('span', { class: 'sub' }, `${total}% of your time across these tasks`)),
    items.map((t) => h('article', { class: 'task-card' },
      h('div', { class: 'row-between' }, h('span', { class: 'title' }, t.title), statusBadge(t.status)),
      h('div', { class: 'facts' },
        h('span', null, 'Workload ', h('b', null, `${t.workloadPct}%`)),
        h('span', null, 'Team leader ', h('b', null, t.isLeader ? 'You' : (t.leaderName || 'Not set yet'))),
        h('span', null, 'Assigned ', h('b', null, fmt.date(t.assignedAt)))),
      skillChips(t.skills),
      t.teammates.length
        ? h('div', { class: 'small' }, h('span', { class: 'section-label' }, 'Teammates'), h('div', { style: { marginTop: '4px' } }, t.teammates.join(', ')))
        : h('div', { class: 'small muted' }, 'No teammates yet.'),
      t.status === 'pending_handover'
        ? alertBox('warn', 'Waiting for handover',
          `Before you start, your work on ${t.waitingOn.map((x) => `“${x}”`).join(' and ')} must be handed to a colleague. The team leader of that task will nominate someone.`)
        : null))));
}
