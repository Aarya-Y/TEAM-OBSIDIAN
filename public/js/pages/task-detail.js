// One task and its team. HR/Admin: view + find people. Admin: change leader, remove members, cancel.
// Team leader of this task: mark complete.
import { h, icon, fmt } from '../core/dom.js';
import { api, post, put, del } from '../core/api.js';
import {
  statusBadge, skillChips, meterRow, leaderBadge, confirmDialog, toast, toastError, emptyState, withBusy,
} from '../core/ui.js';

export default async function render(root, ctx) {
  const t = await api(`/tasks/${Number(ctx.params.id)}`);
  ctx.setTitle(t.title);
  const role = ctx.me.user.role;
  const isAdmin = role === 'admin';
  const canLead = isAdmin || (ctx.me.employee?.isTeamLeader && ctx.me.employee.id === t.leaderId);
  const live = t.status === 'open' || t.status === 'active';
  const reload = () => ctx.navigate(`/tasks/${t.id}`);

  const actions = [];
  if ((role === 'hr' || isAdmin) && live && t.openSlots > 0) {
    actions.push(h('a', { class: 'btn btn-primary', href: `#/hr/tasks/${t.id}/results` }, icon('search'), `Find people (${t.openSlots} open)`));
  }
  if (canLead && t.status === 'active') {
    const b = h('button', { class: 'btn btn-secondary', type: 'button' }, icon('checkCircle'), 'Mark complete');
    b.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Mark this task complete?', confirmLabel: 'Mark complete', iconName: 'checkCircle',
        message: `This releases ${t.workloadPct}% workload for each of the ${t.members} current members and closes the task.`,
      });
      if (!ok) return;
      withBusy(b, async () => {
        try { const r = await post(`/tasks/${t.id}/complete`); toast(`Task completed. Released ${fmt.plural(r.released, 'member')}.`, 'success'); reload(); } catch (err) { toastError(err); }
      }, 'Completing…');
    });
    actions.push(b);
  }
  if (isAdmin && live) {
    const b = h('button', { class: 'btn btn-danger-outline', type: 'button' }, icon('x'), 'Cancel task');
    b.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Cancel this task?', danger: true, confirmLabel: 'Cancel task',
        message: `Everyone on the team is released and their ${t.workloadPct}% workload is freed. Pending handovers are cancelled. This cannot be undone.`,
      });
      if (!ok) return;
      try { await post(`/tasks/${t.id}/cancel`); toast('Task cancelled and team released.', 'success'); reload(); } catch (err) { toastError(err); }
    });
    actions.push(b);
  }

  const current = t.team.filter((m) => m.status !== 'released');
  const past = t.team.filter((m) => m.status === 'released');

  const memberRow = (m) => {
    const cells = [
      h('td', null, h('div', { class: 'cell-person' },
        h('span', { class: 'nm' }, m.name, m.id === t.leaderId ? leaderBadge() : null),
        h('span', { class: 'meta' }, h('span', { class: 'mono' }, m.code), ` · ${m.jobTitle}`),
        h('span', { class: 'meta' }, m.dept))),
      h('td', null, statusBadge(m.status)),
      h('td', null, meterRow(m.workload, { label: `${m.name} workload` })),
      h('td', { class: 'small muted nowrap' }, fmt.date(m.status === 'released' ? m.releasedAt : m.assignedAt)),
    ];
    if (isAdmin) {
      const acts = h('td', { class: 'right nowrap' });
      if (live && m.status !== 'released' && m.id !== t.leaderId) {
        acts.append(h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Make ${m.name} team leader`,
          onClick: async () => {
            const ok = await confirmDialog({ title: 'Change team leader?', confirmLabel: 'Make leader', iconName: 'star',
              message: `${m.name} will lead this task${m.isTeamLeader ? '' : ' and will be designated as a team leader'}.` });
            if (!ok) return;
            try { await put(`/tasks/${t.id}/leader`, { employeeId: m.id }); toast(`${m.name} now leads this task.`, 'success'); reload(); } catch (err) { toastError(err); }
          },
        }, icon('star'), 'Make leader'));
      }
      if (live && m.status !== 'released') {
        acts.append(h('button', {
          class: 'btn btn-danger-outline btn-sm', type: 'button', 'aria-label': `Remove ${m.name} from this team`,
          onClick: async () => {
            const ok = await confirmDialog({ title: `Remove ${m.name}?`, danger: true, confirmLabel: 'Remove from team',
              message: `${m.name} leaves this team and gets ${t.workloadPct}% capacity back.` });
            if (!ok) return;
            try { await del(`/tasks/${t.id}/members/${m.id}`); toast(`${m.name} removed from the team.`, 'success'); reload(); } catch (err) { toastError(err); }
          },
        }, icon('trash'), 'Remove'));
      }
      cells.push(acts);
    }
    return h('tr', null, cells);
  };

  const membersTable = (list, caption) => h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('caption', { class: 'sr-only' }, caption),
    h('thead', null, h('tr', null, ['Member', 'Status', 'Workload now', 'Since', ...(isAdmin ? [''] : [])].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', null, list.map(memberRow))));

  root.append(
    h('section', { class: 'card' },
      h('div', { class: 'card-header' },
        h('div', null, h('div', { class: 'section-label' }, `Task #${t.id}`),
          h('h2', { style: { fontSize: '1.3rem', marginTop: '4px' } }, t.title)),
        h('div', { class: 'row' }, statusBadge(t.status), ...actions)),
      h('div', { class: 'card-body' }, h('dl', { class: 'kv' },
        h('div', null, h('dt', null, 'Required skills'), h('dd', null, skillChips(t.skills))),
        h('div', null, h('dt', null, 'Team'), h('dd', { class: 'num' }, `${t.members} of ${t.size}`)),
        h('div', null, h('dt', null, 'Workload per person'), h('dd', { class: 'num' }, `${t.workloadPct}%`)),
        h('div', null, h('dt', null, 'Minimum experience'), h('dd', { class: 'num' }, `${t.minExp} years`)),
        h('div', null, h('dt', null, 'Team leader'), h('dd', null, t.leaderName || h('span', { class: 'muted' }, isAdmin ? 'Not set — pick one below' : 'Not set yet'))),
        h('div', null, h('dt', null, 'Created'), h('dd', null, fmt.date(t.createdAt), t.createdBy ? h('div', { class: 'hint' }, t.createdBy) : null))))),

    h('section', { class: 'card', 'aria-labelledby': 'team-title' },
      h('div', { class: 'card-header' }, h('h2', { id: 'team-title' }, 'Current team'), h('span', { class: 'sub' }, `${current.length} of ${t.size}`)),
      current.length ? membersTable(current, 'Current team members') : emptyState({
        iconName: 'users', title: 'No one on this team yet',
        text: live ? 'Find and assign people to get started.' : 'This task has no current members.',
        actions: (role === 'hr' || isAdmin) && live ? [h('a', { class: 'btn btn-primary', href: `#/hr/tasks/${t.id}/results` }, icon('search'), 'Find people')] : [],
      })),

    t.handovers.length ? h('section', { class: 'card', 'aria-labelledby': 'ho-title' },
      h('div', { class: 'card-header' }, h('h2', { id: 'ho-title' }, icon('swap'), 'Handovers')),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('caption', { class: 'sr-only' }, 'Handovers involving this task'),
        h('thead', null, h('tr', null, ['Person', 'From task', 'To task', 'Taken over by', 'Status'].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', null, t.handovers.map((x) => h('tr', null,
          h('td', null, x.fromName),
          h('td', null, x.taskId === t.id ? 'This task' : h('a', { href: `#/tasks/${x.taskId}` }, `Task #${x.taskId}`)),
          h('td', null, x.newTaskId === t.id ? 'This task' : h('a', { href: `#/tasks/${x.newTaskId}` }, x.newTaskTitle)),
          h('td', null, x.toName || h('span', { class: 'muted' }, '—')),
          h('td', null, statusBadge(x.status)))))))) : null,

    past.length ? h('section', { class: 'card', 'aria-labelledby': 'past-title' },
      h('div', { class: 'card-header' }, h('h2', { id: 'past-title' }, 'Past members'), h('span', { class: 'sub' }, String(past.length))),
      membersTable(past, 'Past team members')) : null,
  );
}
