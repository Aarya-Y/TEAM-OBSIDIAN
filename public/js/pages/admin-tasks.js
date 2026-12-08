// All tasks (Admin). Also reused by HR "My tasks" with { mine: true }.
import { h, icon, clear, fmt, debounce } from '../core/dom.js';
import { api, qs } from '../core/api.js';
import { pager, loadingBlock, emptyState, errorState, statusBadge, skillChips, pageHead } from '../core/ui.js';

export async function taskList(root, ctx, { mine = false } = {}) {
  const st = { page: 1, q: '', status: '' };
  const statuses = [['', 'All'], ['open', 'Open'], ['active', 'Active'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];
  const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Filter by status' },
    statuses.map(([v, label]) => {
      const id = `st-${v || 'all'}`;
      const input = h('input', { type: 'radio', name: 'task-status', id, value: v, checked: v === '' });
      input.addEventListener('change', () => { st.status = v; st.page = 1; load(); });
      return [input, h('label', { for: id }, label)];
    }));
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search task titles', 'aria-label': 'Search tasks' });
  const body = h('div');

  root.append(
    pageHead(mine
      ? { eyebrow: 'Recruiting', title: 'My tasks', text: 'Every task you created, with its team and handover status.', actions: [h('a', { class: 'btn btn-primary', href: '#/hr/create' }, icon('plus'), 'Create task')] }
      : { eyebrow: 'Manage', title: 'Tasks and teams', text: 'All tasks across the company. Open one to edit its team, leader or status.' }),
    h('section', { class: 'card' }, h('div', { class: 'toolbar' }, seg, h('div', { class: 'grow input-icon' }, icon('search'), search)), body));

  async function load() {
    clear(body).append(loadingBlock('Loading tasks…'));
    try {
      const data = await api(`/tasks${qs({ page: st.page, q: st.q, status: st.status })}`);
      if (!ctx.isCurrent()) return;
      clear(body);
      if (!data.items.length) {
        body.append(emptyState({
          iconName: 'clipboard', title: st.q || st.status ? 'No tasks match' : 'No tasks yet',
          text: st.q || st.status ? 'Try another filter.' : 'Create a task to find and assign the right people.',
          actions: [h('a', { class: 'btn btn-primary', href: '#/hr/create' }, icon('plus'), 'Create task')],
        }));
        return;
      }
      body.append(
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Tasks'),
          h('thead', null, h('tr', null, ['Task', 'Required skills', 'Team', 'Workload', 'Leader', 'Status', 'Created', ''].map((c) => h('th', { scope: 'col' }, c)))),
          h('tbody', null, data.items.map((t) => {
            const slots = t.size - t.members;
            const canStaff = (t.status === 'open' || t.status === 'active') && slots > 0;
            return h('tr', null,
              h('td', null, h('div', { class: 'cell-person' },
                h('a', { class: 'row-link', href: `#/tasks/${t.id}` }, t.title),
                h('span', { class: 'meta' }, `#${t.id}`, t.pendingHandovers ? ` · ${fmt.plural(t.pendingHandovers, 'handover')} pending` : ''))),
              h('td', null, skillChips(t.skills, { max: 3 })),
              h('td', { class: 'num nowrap' }, `${t.members} / ${t.size}`, t.waitingMembers ? h('div', { class: 'hint' }, `${t.waitingMembers} waiting`) : null),
              h('td', { class: 'num' }, `${t.workloadPct}%`),
              h('td', null, t.leaderName || h('span', { class: 'muted small' }, 'Not set')),
              h('td', null, statusBadge(t.status)),
              h('td', { class: 'nowrap small muted' }, fmt.date(t.createdAt)),
              h('td', { class: 'right nowrap' },
                canStaff ? h('a', { class: 'btn btn-secondary btn-sm', href: `#/hr/tasks/${t.id}/results` }, icon('search'), 'Find people') : null,
                ' ', h('a', { class: 'btn btn-ghost btn-sm', href: `#/tasks/${t.id}`, 'aria-label': `View team for ${t.title}` }, 'View')));
          })))),
        pager({ ...data, label: 'tasks', onChange: (p) => { st.page = p; load(); } }));
    } catch (err) {
      clear(body).append(errorState(err, load));
    }
  }
  search.addEventListener('input', debounce(() => { st.q = search.value; st.page = 1; load(); }, 300));
  await load();
}

export default (root, ctx) => taskList(root, ctx, { mine: false });
