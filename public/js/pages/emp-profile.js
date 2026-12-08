import { h, icon, fmt } from '../core/dom.js';
import { api } from '../core/api.js';
import { meter, skillChips, leaderBadge, emptyState, alertBox } from '../core/ui.js';

export default async function render(root, ctx) {
  const p = await api('/me/profile');
  const free = 100 - p.workload;
  const state = p.workload === 0 ? 'Available' : p.workload >= 80 ? 'Fully occupied' : 'Partially busy';

  root.append(
    h('section', { class: 'card' }, h('div', { class: 'card-body' },
      h('div', { class: 'profile-head' },
        h('span', { class: 'avatar lg', 'aria-hidden': 'true' }, fmt.initials(p.name)),
        h('div', { style: { flex: '1' } },
          h('div', { class: 'row' }, h('h2', { style: { fontSize: '1.4rem' } }, p.name), p.isTeamLeader ? leaderBadge() : null),
          h('div', { class: 'meta' },
            h('span', null, p.jobTitle),
            h('span', { class: 'mono' }, p.code),
            h('span', null, p.dept))),
        h('a', { class: 'btn btn-secondary', href: '#/me/skills' }, icon('sliders'), 'Edit my skills')),
      h('hr', { class: 'divider', style: { margin: '20px 0' } }),
      h('dl', { class: 'kv' },
        h('div', null, h('dt', null, 'Experience'), h('dd', null, `${p.experience} years`)),
        h('div', null, h('dt', null, 'Location'), h('dd', null, p.location || '—')),
        h('div', null, h('dt', null, 'Shift'), h('dd', null, p.shift || '—')),
        h('div', null, h('dt', null, 'Reporting manager'), h('dd', null, p.managerName || '—')),
        h('div', null, h('dt', null, 'Performance rating'), h('dd', null, p.performanceRating != null ? `${p.performanceRating.toFixed(1)} / 5` : '—')),
        h('div', null, h('dt', null, 'Joined'), h('dd', null, fmt.date(p.joined))),
        h('div', { style: { gridColumn: 'span 2' } }, h('dt', null, 'Work email'), h('dd', { style: { overflowWrap: 'anywhere' } }, p.email || ctx.me.user.email))))),

    h('div', { class: 'grid-2' },
      h('section', { class: 'card', 'aria-labelledby': 'load-title' },
        h('div', { class: 'card-header' }, h('h2', { id: 'load-title' }, 'My workload'), h('span', { class: 'sub' }, state)),
        h('div', { class: 'card-body big-meter' },
          h('div', { class: 'figure' }, h('b', null, `${p.workload}%`), h('span', { class: 'muted' }, 'allocated')),
          meter(p.workload, { label: 'My workload', size: 'lg' }),
          h('div', { class: 'row-between small muted' },
            h('span', null, `${free}% free capacity`),
            h('span', null, `${fmt.plural(p.activeTasks, 'active task')}${p.pendingTasks ? ` · ${p.pendingTasks} waiting for handover` : ''}`)),
          h('a', { class: 'btn btn-ghost btn-sm', href: '#/me/tasks', style: { justifySelf: 'start' } }, 'See my tasks', icon('arrowRight')))),
      h('section', { class: 'card', 'aria-labelledby': 'skills-title' },
        h('div', { class: 'card-header' }, h('h2', { id: 'skills-title' }, 'My skills'), h('span', { class: 'sub' }, fmt.plural(p.skills.length, 'skill'))),
        h('div', { class: 'card-body stack-sm' },
          p.skills.length
            ? [skillChips(p.skills), h('p', { class: 'hint' }, 'Levels: L1 beginner · L3 confident · L5 expert. HR ranks people by these levels.')]
            : [alertBox('info', 'Add your skills so HR can find you', 'People without skills never appear in search results.'),
              emptyState({ iconName: 'sliders', title: 'No skills yet', actions: [h('a', { class: 'btn btn-primary', href: '#/me/skills' }, 'Add skills')] })]))),
  );
}
