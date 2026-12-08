import { h, icon, clear, fmt, debounce } from '../core/dom.js';
import { api, put, del, qs } from '../core/api.js';
import {
  pager, loadingBlock, emptyState, errorState, confirmDialog, toast, toastError,
  roleLabel, meterRow, leaderBadge, pageHead,
} from '../core/ui.js';

export default async function render(root, ctx) {
  const tabs = [
    { id: 'accounts', label: 'Login accounts' },
    { id: 'leaders', label: 'Team leaders' },
  ];
  const tabEls = [];
  const panel = h('div', { role: 'tabpanel', id: 'users-panel' });
  let current = 'accounts';

  const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'User management' },
    tabs.map((t, i) => {
      const b = h('button', {
        role: 'tab', type: 'button', id: `tab-${t.id}`, 'aria-controls': 'users-panel',
        'aria-selected': String(i === 0), tabindex: i === 0 ? '0' : '-1',
        onClick: () => select(t.id),
        onKeydown: (e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
          select(next.id); document.getElementById(`tab-${next.id}`).focus();
        },
      }, t.label);
      tabEls.push(b);
      return b;
    }));

  function select(id) {
    current = id;
    for (const b of tabEls) {
      const on = b.id === `tab-${id}`;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', `tab-${id}`);
    clear(panel);
    if (id === 'accounts') accounts(panel, ctx); else leaders(panel, ctx);
  }

  root.append(
    pageHead({ eyebrow: 'Manage', title: 'Users and roles', text: 'Change what each login can do, and choose who can lead teams.' }),
    h('section', { class: 'card' }, tablist, panel));
  select(current);
}

// ------------------------------------------------------------------ login accounts
function accounts(panel, ctx) {
  const st = { page: 1, q: '', role: '' };
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search by name or email', 'aria-label': 'Search accounts' });
  const roleSel = h('select', { class: 'select', 'aria-label': 'Filter by role' },
    h('option', { value: '' }, 'All roles'), ['admin', 'hr', 'employee'].map((r) => h('option', { value: r }, roleLabel(r))));
  const body = h('div');
  panel.append(h('div', { class: 'toolbar' }, h('div', { class: 'grow input-icon' }, icon('search'), search), roleSel), body);

  async function load() {
    clear(body).append(loadingBlock('Loading accounts…'));
    try {
      const data = await api(`/admin/users${qs({ page: st.page, q: st.q, role: st.role })}`);
      clear(body);
      if (!data.items.length) {
        body.append(emptyState({ iconName: 'users', title: 'No accounts found', text: 'Try a different name, email or role.' }));
        return;
      }
      body.append(
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Login accounts'),
          h('thead', null, h('tr', null, ['User', 'Role', 'Employee profile', 'Team leader', 'Created', ''].map((c) => h('th', { scope: 'col' }, c)))),
          h('tbody', null, data.items.map((u) => row(u))))),
        pager({ ...data, label: 'accounts', onChange: (p) => { st.page = p; load(); } }));
    } catch (err) {
      clear(body).append(errorState(err, load));
    }
  }

  function row(u) {
    const self = u.id === ctx.me.user.id;
    const sel = h('select', { class: 'select', 'aria-label': `Role for ${u.email}`, disabled: self, style: { minWidth: '130px', width: 'auto' } },
      ['admin', 'hr', 'employee'].map((r) => h('option', { value: r, selected: r === u.role, disabled: r === 'employee' && !u.employeeId }, roleLabel(r))));
    sel.addEventListener('change', async () => {
      const next = sel.value;
      const ok = await confirmDialog({
        title: 'Change role?',
        message: `${u.name} (${u.email}) will change from ${roleLabel(u.role)} to ${roleLabel(next)}. They get the new access the next time a page loads.`,
        confirmLabel: `Make ${roleLabel(next)}`,
      });
      if (!ok) { sel.value = u.role; return; }
      try {
        await put(`/admin/users/${u.id}/role`, { role: next });
        u.role = next;
        toast(`${u.name} is now ${roleLabel(next)}.`, 'success');
      } catch (err) { sel.value = u.role; toastError(err); }
    });
    const delBtn = h('button', { class: 'btn btn-danger-outline btn-sm', type: 'button', disabled: self, 'aria-label': `Delete login for ${u.email}` }, icon('trash'), 'Delete');
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Delete this login?', danger: true, confirmLabel: 'Delete login',
        message: `${u.email} will no longer be able to sign in. ${u.employeeId ? 'Their employee profile, skills and assignments are kept.' : ''} This cannot be undone.`,
      });
      if (!ok) return;
      try { await del(`/admin/users/${u.id}`); toast(`Deleted the login for ${u.email}.`, 'success'); load(); } catch (err) { toastError(err); }
    });
    return h('tr', null,
      h('td', null, h('div', { class: 'cell-person' }, h('span', { class: 'nm' }, u.name, self ? h('span', { class: 'badge' }, 'You') : null), h('span', { class: 'meta' }, u.email))),
      h('td', null, sel),
      h('td', null, u.employeeId ? h('span', null, h('span', { class: 'mono' }, fmt.code(u.employeeId)), ` · ${u.dept}`) : h('span', { class: 'muted' }, 'None')),
      h('td', null, u.employeeId ? (u.isTeamLeader ? leaderBadge() : h('span', { class: 'muted small' }, 'No')) : h('span', { class: 'muted' }, '—')),
      h('td', { class: 'nowrap small muted' }, fmt.date(u.createdAt)),
      h('td', { class: 'right' }, delBtn));
  }

  search.addEventListener('input', debounce(() => { st.q = search.value; st.page = 1; load(); }, 300));
  roleSel.addEventListener('change', () => { st.role = roleSel.value; st.page = 1; load(); });
  load();
}

// ------------------------------------------------------------------ team leaders
function leaders(panel) {
  const st = { page: 1, q: '', leaders: true };
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search employees by name or EMP-ID', 'aria-label': 'Search employees' });
  const only = h('input', { type: 'checkbox', checked: true, id: 'leaders-only' });
  const body = h('div');
  panel.append(
    h('div', { class: 'toolbar' }, h('div', { class: 'grow input-icon' }, icon('search'), search),
      h('label', { class: 'check', for: 'leaders-only' }, only, 'Show team leaders only')),
    body);

  async function load() {
    clear(body).append(loadingBlock('Loading employees…'));
    try {
      const data = await api(`/employees${qs({ page: st.page, q: st.q, leaders: st.leaders ? '1' : '' })}`);
      clear(body);
      if (!data.items.length) {
        body.append(emptyState({ iconName: 'star', title: 'Nobody matches', text: st.leaders ? 'Untick “team leaders only” to search everyone and designate a new leader.' : 'Try another name or ID.' }));
        return;
      }
      body.append(
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Employees and team-leader status'),
          h('thead', null, h('tr', null, ['Employee', 'Department', 'Experience', 'Workload', 'Status', ''].map((c) => h('th', { scope: 'col' }, c)))),
          h('tbody', null, data.items.map((e) => {
            const btn = h('button', { class: `btn btn-sm ${e.isTeamLeader ? 'btn-danger-outline' : 'btn-secondary'}`, type: 'button' },
              icon('star'), e.isTeamLeader ? 'Remove leader' : 'Make leader');
            btn.addEventListener('click', async () => {
              const next = !e.isTeamLeader;
              if (!next) {
                const ok = await confirmDialog({
                  title: 'Remove team leader?', danger: true, confirmLabel: 'Remove leader',
                  message: `${e.name} will lose team-leader tools. Any open or active task they lead will need a new leader.`,
                });
                if (!ok) return;
              }
              try {
                const r = await put(`/employees/${e.id}/leader`, { isTeamLeader: next });
                toast(next ? `${e.name} is now a team leader.` : `${e.name} is no longer a team leader${r.cleared ? ` (${r.cleared} task${r.cleared === 1 ? '' : 's'} now need a leader)` : ''}.`, 'success');
                load();
              } catch (err) { toastError(err); }
            });
            return h('tr', null,
              h('td', null, h('div', { class: 'cell-person' }, h('span', { class: 'nm' }, e.name), h('span', { class: 'meta mono' }, e.code))),
              h('td', null, e.dept),
              h('td', { class: 'num' }, `${e.experience} yrs`),
              h('td', null, meterRow(e.workload, { label: `${e.name} workload` })),
              h('td', null, e.isTeamLeader ? leaderBadge() : h('span', { class: 'muted small' }, 'Member')),
              h('td', { class: 'right' }, btn));
          })))),
        pager({ ...data, label: 'employees', onChange: (p) => { st.page = p; load(); } }));
    } catch (err) {
      clear(body).append(errorState(err, load));
    }
  }
  search.addEventListener('input', debounce(() => { st.q = search.value; st.page = 1; load(); }, 300));
  only.addEventListener('change', () => { st.leaders = only.checked; st.page = 1; load(); });
  load();
}
