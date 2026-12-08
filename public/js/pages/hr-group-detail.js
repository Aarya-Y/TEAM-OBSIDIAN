// One stored group: members (existing + new joiners), skill coverage and the group's own history.
import { h, icon, clear, fmt } from '../core/dom.js';
import { api, put, post, del } from '../core/api.js';
import {
  pageHead, personCell, meterRow, skillChips, emptyState, openDialog, field, setFieldError, alertBox,
  withBusy, toast, toastError, confirmDialog,
} from '../core/ui.js';
import { openMemberDialog } from '../core/groups-ui.js';
import { timelineItem } from './hr-history.js';

export default async function render(root, ctx) {
  const id = Number(ctx.params.id);
  const showRemoved = location.hash.includes('removed=1');
  const g = await api(`/groups/${id}${showRemoved ? '?removed=1' : ''}`);
  ctx.setTitle(`Group · ${g.name}`);
  const archived = g.status === 'archived';
  const reload = () => ctx.navigate(`/hr/history/groups/${id}${showRemoved ? '?removed=1' : ''}`);

  const addBtn = (startTab, label, ic, cls) => h('button', {
    class: `btn ${cls}`, type: 'button', disabled: archived,
    onClick: async () => { if (await openMemberDialog({ meta: ctx.meta, group: g, startTab })) reload(); },
  }, icon(ic), label);

  root.append(pageHead({
    eyebrow: h('a', { href: '#/hr/history' }, '← History'),
    title: g.name,
    text: g.description || 'No description.',
    actions: [
      h('button', { class: 'btn btn-secondary', type: 'button', onClick: edit }, icon('edit'), 'Edit'),
      h('button', { class: 'btn btn-secondary', type: 'button', onClick: toggleArchive }, icon(archived ? 'refresh' : 'inbox'), archived ? 'Restore' : 'Archive'),
      addBtn('new', 'Add new joiners', 'user', 'btn-secondary'),
      addBtn('existing', 'Add members', 'plus', 'btn-primary'),
    ],
  }));
  if (archived) root.append(alertBox('info', 'This group is archived.', 'Restore it to add members. Its history is kept.'));

  // ---------------------------------------------------------------- members
  const members = g.memberList;
  const active = members.filter((m) => !m.removedAt);
  const avgLoad = active.length ? Math.round(active.reduce((a, m) => a + m.workload, 0) / active.length) : 0;
  const membersCard = h('section', { class: 'card' },
    h('div', { class: 'card-header' },
      h('h2', null, icon('users'), `Members (${fmt.num(g.members)})`),
      h('div', { class: 'row' },
        h('span', { class: 'sub' }, `Average workload ${avgLoad}%`),
        g.removedCount ? h('a', { class: 'btn btn-ghost btn-sm', href: `#/hr/history/groups/${id}${showRemoved ? '' : '?removed=1'}` },
          showRemoved ? 'Hide removed' : `Show ${g.removedCount} removed`) : null)),
    members.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('caption', { class: 'sr-only' }, 'Group members'),
      h('thead', null, h('tr', null, ['Employee', 'Department', 'Skills', 'Experience', 'Workload', 'Added', ''].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', null, members.map((m) => h('tr', { class: m.removedAt ? 'is-removed' : '' },
        h('td', null, personCell(m), m.source === 'new' ? h('span', { class: 'badge badge-active' }, 'New joiner') : null),
        h('td', { class: 'small' }, m.dept, m.location ? h('div', { class: 'hint' }, m.location) : null),
        h('td', null, m.skills.length ? skillChips(m.skills, { max: 4 }) : h('span', { class: 'muted small' }, 'No skills yet')),
        h('td', { class: 'num nowrap' }, `${m.experience} yrs`),
        h('td', null, meterRow(m.workload, { label: `${m.name} workload` })),
        h('td', { class: 'small nowrap' }, m.removedAt ? `Removed ${fmt.date(m.removedAt)}` : fmt.date(m.addedAt), h('div', { class: 'hint' }, m.addedBy)),
        h('td', { class: 'right' }, m.removedAt || archived ? null : h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Remove ${m.name} from the group`,
          onClick: async () => {
            if (!await confirmDialog({ title: `Remove ${m.name}?`, message: 'They leave this group only. Their profile stays, and the removal is kept in the history.', confirmLabel: 'Remove', danger: true })) return;
            try { await del(`/groups/${id}/members/${m.id}`); toast(`Removed ${m.name}.`, 'success'); reload(); } catch (err) { toastError(err); }
          },
        }, icon('x'), 'Remove'))))))) : emptyState({
      iconName: 'users', title: 'No members yet', text: 'Add existing employees, or a batch of new joiners.',
      actions: archived ? [] : [addBtn('existing', 'Add members', 'plus', 'btn-primary'), addBtn('new', 'Add new joiners', 'user', 'btn-secondary')],
    }));

  // ---------------------------------------------------------------- side: coverage + history
  const coverage = h('section', { class: 'card' },
    h('div', { class: 'card-header' }, h('h2', null, icon('sliders'), 'Skill coverage')),
    h('div', { class: 'card-body' }, g.coverage.length
      ? h('div', { class: 'chips' }, g.coverage.map((c) => h('a', {
        class: 'chip chip-btn', href: `#/hr/skills?s=${encodeURIComponent(c.skill)}`, title: `${c.people} member(s) · best level ${c.best} — click to find more people with ${c.skill}`,
      }, c.skill, h('span', { class: 'lvl' }, `×${c.people}`))))
      : h('p', { class: 'hint' }, 'Members have no skills recorded yet.')));
  const hist = h('section', { class: 'card' },
    h('div', { class: 'card-header' }, h('h2', null, icon('clock'), 'Group history'), h('span', { class: 'sub' }, `Created ${fmt.date(g.createdAt)}${g.createdBy ? ` by ${g.createdBy}` : ''}`)),
    h('ol', { class: 'timeline card-body' }, g.history.map((ev) => timelineItem({ ...ev, kind: 'group' }, { link: false }))));

  root.append(membersCard, h('div', { class: 'grid-2 align-start' }, hist, coverage));

  // ---------------------------------------------------------------- actions
  function edit() {
    const name = h('input', { class: 'input', value: g.name, maxlength: '80' });
    const desc = h('textarea', { class: 'input', maxlength: '300', rows: '3' });
    desc.value = g.description;
    const errBox = h('div', { 'aria-live': 'assertive' });
    const save = h('button', { class: 'btn btn-primary', type: 'button' }, 'Save');
    const cancel = h('button', { class: 'btn btn-secondary', type: 'button' }, 'Cancel');
    const d = openDialog({
      title: 'Edit group', iconName: 'edit',
      body: h('div', { class: 'form-grid' }, errBox, field({ label: 'Group name', input: name, required: true }), field({ label: 'Description', input: desc })),
      actions: [cancel, save],
    });
    cancel.addEventListener('click', d.close);
    save.addEventListener('click', () => withBusy(save, async () => {
      setFieldError(name, '');
      if (name.value.trim().length < 2) { setFieldError(name, 'Enter a name of at least 2 characters.'); name.focus(); return; }
      try { await put(`/groups/${id}`, { name: name.value, description: desc.value.trim() }); d.close(); toast('Group saved.', 'success'); reload(); } catch (err) { clear(errBox).append(alertBox('danger', null, err.message)); }
    }, 'Saving…'));
  }

  async function toggleArchive() {
    if (!archived && !await confirmDialog({ title: `Archive "${g.name}"?`, message: 'It moves to Archived groups. Members and history are kept, and you can restore it any time.', confirmLabel: 'Archive' })) return;
    try { await post(`/groups/${id}/${archived ? 'restore' : 'archive'}`); toast(archived ? 'Group restored.' : 'Group archived.', 'success'); reload(); } catch (err) { toastError(err); }
  }
}
