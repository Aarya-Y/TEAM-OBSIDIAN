// History (HR + Admin): stored groups of members, and a timeline of everything that happened
// to groups and tasks. New groups can be created here from existing employees and/or new joiners.
import { h, icon, clear, fmt, debounce } from '../core/dom.js';
import { api, qs } from '../core/api.js';
import { pageHead, loadingBlock, emptyState, errorState, pager } from '../core/ui.js';
import { openMemberDialog } from '../core/groups-ui.js';

const ACTION = {
  'group.create': ['Group created', 'users'],
  'group.update': ['Group edited', 'edit'],
  'group.archive': ['Group archived', 'inbox'],
  'group.restore': ['Group restored', 'refresh'],
  'members.add': ['Members added', 'plus'],
  'members.new': ['New joiners added', 'user'],
  'members.remove': ['Member removed', 'x'],
  'task.create': ['Task created', 'briefcase'],
  'task.complete': ['Task completed', 'checkCircle'],
  'task.cancel': ['Task cancelled', 'x'],
};
export const actionLabel = (a) => (ACTION[a] || [a, 'activity']);

export function timelineItem(ev, { link = true } = {}) {
  const [label, ic] = actionLabel(ev.action);
  const href = ev.kind === 'task' ? `#/tasks/${ev.target}` : `#/hr/history/groups/${ev.target ?? ev.group_id}`;
  return h('li', { class: `tl-item tl-${ev.kind || 'group'}` },
    h('span', { class: 'tl-dot', 'aria-hidden': 'true' }, icon(ic)),
    h('div', { class: 'tl-body' },
      h('div', { class: 'row-between' },
        h('div', { class: 'row', style: { gap: '8px' } },
          h('strong', null, label),
          ev.title && link ? h('a', { href, class: 'tl-link' }, ev.title) : null),
        h('time', { class: 'hint nowrap', datetime: ev.time }, fmt.dateTime(ev.time))),
      ev.details ? h('p', { class: 'small muted' }, ev.details) : null,
      ev.actor || ev.user ? h('p', { class: 'hint' }, `by ${ev.actor || ev.user}`) : null));
}

export default async function render(root, ctx) {
  const tabFromHash = () => (location.hash.includes('tab=timeline') ? 'timeline' : 'groups');
  const st = { tab: tabFromHash(), gq: '', gstatus: 'active', tq: '', ttype: 'all', tpage: 1 };

  const statsEl = h('div', { class: 'stat-grid' });
  const tabG = h('input', { type: 'radio', name: 'hist-tab', id: 'hist-g', checked: st.tab === 'groups' });
  const tabT = h('input', { type: 'radio', name: 'hist-tab', id: 'hist-t', checked: st.tab === 'timeline' });
  const tabs = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'History view' },
    tabG, h('label', { for: 'hist-g' }, icon('users'), 'Groups'),
    tabT, h('label', { for: 'hist-t' }, icon('clock'), 'Timeline'));
  const panel = h('div', { class: 'stack' });

  const newGroup = async (startTab) => {
    const r = await openMemberDialog({ meta: ctx.meta, startTab });
    if (r?.id) ctx.navigate(`/hr/history/groups/${r.id}`);
  };

  root.append(
    pageHead({
      eyebrow: 'Recruiting', title: 'History',
      text: 'Stored groups of members, and a timeline of every group change and task.',
      actions: [
        h('button', { class: 'btn btn-secondary', type: 'button', onClick: () => newGroup('new') }, icon('user'), 'Add new joiners as a group'),
        h('button', { class: 'btn btn-primary', type: 'button', onClick: () => newGroup('existing') }, icon('plus'), 'New group'),
      ],
    }),
    statsEl, tabs, panel);

  const stat = (label, value, ic, sub) => h('div', { class: 'card stat' },
    h('div', { class: 'stat-label' }, icon(ic), label), h('div', { class: 'stat-value' }, fmt.num(value)), sub ? h('div', { class: 'stat-sub' }, sub) : null);
  const drawStats = (s) => clear(statsEl).append(
    stat('Active groups', s.groups, 'users', 'Stored and ready to use'),
    stat('Group memberships', s.memberships, 'list', 'People across all active groups'),
    stat('New joiners added', s.newJoiners, 'user', 'Profiles created through groups'),
    stat('Closed tasks', s.closedTasks, 'checkCircle', 'Completed or cancelled'));

  // ---------------------------------------------------------------- groups tab
  async function drawGroups() {
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search groups by name or description', 'aria-label': 'Search groups', value: st.gq });
    const status = h('select', { class: 'select', 'aria-label': 'Group status' },
      [['active', 'Active groups'], ['archived', 'Archived'], ['all', 'All groups']].map(([v, t]) => h('option', { value: v, selected: v === st.gstatus }, t)));
    const list = h('div');
    clear(panel).append(h('section', { class: 'card' },
      h('div', { class: 'toolbar' }, h('div', { class: 'grow input-icon' }, icon('search'), search), status), list));
    const load = async () => {
      clear(list).append(loadingBlock('Loading groups…'));
      try {
        const data = await api(`/groups${qs({ q: st.gq, status: st.gstatus })}`);
        if (!ctx.isCurrent()) return;
        clear(list);
        if (!data.items.length) {
          list.append(emptyState({
            iconName: 'users', title: st.gq ? 'No groups match' : 'No groups yet',
            text: 'Create a group from existing employees, or add a batch of new joiners together.',
            actions: [h('button', { class: 'btn btn-primary', type: 'button', onClick: () => newGroup('existing') }, icon('plus'), 'New group')],
          }));
          return;
        }
        list.append(h('div', { class: 'group-grid' }, data.items.map((g) => h('a', { class: 'group-card', href: `#/hr/history/groups/${g.id}` },
          h('div', { class: 'row-between' },
            h('h3', null, g.name),
            g.status === 'archived' ? h('span', { class: 'badge badge-cancelled' }, 'Archived') : null),
          g.description ? h('p', { class: 'small muted clamp-2' }, g.description) : null,
          h('div', { class: 'group-nums' },
            h('span', null, h('b', null, fmt.num(g.members)), ' members'),
            g.newJoiners ? h('span', null, h('b', null, fmt.num(g.newJoiners)), ' new joiners') : null),
          g.depts?.length ? h('div', { class: 'chips' }, g.depts.map((d) => h('span', { class: 'chip' }, d))) : null,
          h('p', { class: 'hint' }, `Updated ${fmt.dateTime(g.updatedAt)}${g.createdBy ? ` · created by ${g.createdBy}` : ''}`)))));
      } catch (err) { clear(list).append(errorState(err, load)); }
    };
    search.addEventListener('input', debounce(() => { st.gq = search.value; load(); }, 300));
    status.addEventListener('change', () => { st.gstatus = status.value; load(); });
    await load();
  }

  // ---------------------------------------------------------------- timeline tab
  async function drawTimeline() {
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search by group, task, person or skill', 'aria-label': 'Search history', value: st.tq });
    const type = h('select', { class: 'select', 'aria-label': 'Show' },
      [['all', 'Everything'], ['groups', 'Groups only'], ['tasks', 'Tasks only']].map(([v, t]) => h('option', { value: v, selected: v === st.ttype }, t)));
    const list = h('div');
    clear(panel).append(h('section', { class: 'card' },
      h('div', { class: 'toolbar' }, h('div', { class: 'grow input-icon' }, icon('search'), search), type), list));
    const load = async () => {
      clear(list).append(loadingBlock('Loading history…'));
      try {
        const data = await api(`/groups/history${qs({ q: st.tq, type: st.ttype, page: st.tpage, pageSize: 30 })}`);
        if (!ctx.isCurrent()) return;
        drawStats(data.stats);
        clear(list);
        if (!data.items.length) { list.append(emptyState({ iconName: 'clock', title: 'Nothing found', text: 'Try a different search or show everything.' })); return; }
        list.append(h('ol', { class: 'timeline card-body' }, data.items.map((ev) => timelineItem(ev))),
          pager({ ...data, label: 'events', onChange: (p) => { st.tpage = p; load(); } }));
      } catch (err) { clear(list).append(errorState(err, load)); }
    };
    search.addEventListener('input', debounce(() => { st.tq = search.value; st.tpage = 1; load(); }, 300));
    type.addEventListener('change', () => { st.ttype = type.value; st.tpage = 1; load(); });
    await load();
  }

  const show = () => {
    st.tab = tabT.checked ? 'timeline' : 'groups';
    history.replaceState(null, '', `#/hr/history${st.tab === 'timeline' ? '?tab=timeline' : ''}`);
    return st.tab === 'timeline' ? drawTimeline() : drawGroups();
  };
  tabG.addEventListener('change', show);
  tabT.addEventListener('change', show);

  // Stats come with the timeline call; load them once up front.
  try { drawStats((await api('/groups/history?pageSize=5')).stats); } catch { /* non-critical */ }
  await show();
}
