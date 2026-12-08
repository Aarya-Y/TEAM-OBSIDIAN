import { h, icon, clear, fmt, debounce } from '../core/dom.js';
import { api, qs } from '../core/api.js';
import { pager, loadingBlock, emptyState, errorState, pageHead } from '../core/ui.js';

export default async function render(root, ctx) {
  const st = { page: 1, q: '' };
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search by user, action or detail', 'aria-label': 'Search audit log' });
  const body = h('div');
  root.append(
    pageHead({ eyebrow: 'Manage', title: 'Audit log', text: 'Every sign-in, assignment, handover and change, newest first.' }),
    h('section', { class: 'card' }, h('div', { class: 'toolbar' }, h('div', { class: 'grow input-icon' }, icon('search'), search)), body));

  async function load() {
    clear(body).append(loadingBlock('Loading audit log…'));
    try {
      const data = await api(`/admin/audit${qs({ page: st.page, q: st.q, pageSize: 30 })}`);
      if (!ctx.isCurrent()) return;
      clear(body);
      if (!data.items.length) { body.append(emptyState({ iconName: 'activity', title: 'No entries found', text: 'Try a different search.' })); return; }
      body.append(
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Audit log entries'),
          h('thead', null, h('tr', null, ['Time', 'User', 'Action', 'Details'].map((c) => h('th', { scope: 'col' }, c)))),
          h('tbody', null, data.items.map((a) => h('tr', null,
            h('td', { class: 'nowrap small' }, fmt.dateTime(a.time)),
            h('td', { class: 'small', style: { fontWeight: '600' } }, a.user),
            h('td', null, h('span', { class: 'tag' }, a.action)),
            h('td', { class: 'small muted', style: { minWidth: '280px' } }, a.details || '—')))))),
        pager({ ...data, label: 'entries', onChange: (p) => { st.page = p; load(); } }));
    } catch (err) {
      clear(body).append(errorState(err, load));
    }
  }
  search.addEventListener('input', debounce(() => { st.q = search.value; st.page = 1; load(); }, 300));
  await load();
}
