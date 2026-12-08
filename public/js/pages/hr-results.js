import { h, icon, clear, fmt } from '../core/dom.js';
import { api, post } from '../core/api.js';
import {
  emptyState, alertBox, scoreBar, skillChips, missingChips, meterRow, leaderBadge, toast, toastError,
  withBusy, statusBadge, loadingBlock,
} from '../core/ui.js';

export default async function render(root, ctx) {
  const id = Number(ctx.params.id);
  const data = await api(`/tasks/${id}/candidates`);
  const { task, openSlots } = data;
  ctx.setTitle(`Ranked results · ${task.title}`);

  const summary = h('section', { class: 'card', 'aria-labelledby': 'task-title' },
    h('div', { class: 'card-header' },
      h('div', null,
        h('div', { class: 'section-label' }, `Task #${task.id}`),
        h('h2', { id: 'task-title', style: { fontSize: '1.25rem', marginTop: '4px' } }, task.title)),
      h('div', { class: 'row' }, statusBadge(task.status),
        h('a', { class: 'btn btn-secondary btn-sm', href: `#/tasks/${task.id}` }, 'View team'))),
    h('div', { class: 'card-body' },
      h('dl', { class: 'kv' },
        h('div', null, h('dt', null, 'Required skills'), h('dd', null, skillChips(task.skills))),
        h('div', null, h('dt', null, 'Team'), h('dd', { class: 'num' }, `${task.members} of ${task.size} filled · ${fmt.plural(openSlots, 'place')} open`)),
        h('div', null, h('dt', null, 'Workload per person'), h('dd', { class: 'num' }, `${task.workloadPct}%`)),
        h('div', null, h('dt', null, 'Minimum experience'), h('dd', { class: 'num' }, `${task.minExp} years`)))));

  const strip = h('div', { class: 'scan-strip', role: 'status' },
    h('span', { class: 'pulse', 'aria-hidden': 'true' }),
    h('span', null, 'Scanned ', h('b', null, fmt.num(data.scanned)), ' profiles in ', h('b', null, `${data.scanMs} ms`)),
    h('span', null, h('b', null, fmt.num(data.eligible)), ' eligible'),
    h('span', null, 'Showing top ', h('b', null, fmt.num(data.candidates.length))));

  root.append(summary, strip);

  if (!['open', 'active'].includes(task.status)) {
    root.append(alertBox('info', `This task is ${task.status}.`, 'It can no longer take new members.'));
    return;
  }
  if (openSlots <= 0) {
    root.append(h('section', { class: 'card' }, emptyState({
      iconName: 'checkCircle', title: 'This team is full',
      text: 'Every place on this task is filled.',
      actions: [h('a', { class: 'btn btn-primary', href: `#/tasks/${task.id}` }, 'View team')],
    })));
    return;
  }
  if (data.eligible === 0) {
    root.append(h('section', { class: 'card' }, emptyState({
      iconName: 'search', title: 'No eligible employees, try fewer skills',
      text: `Nobody has at least one of these skills, ${task.minExp}+ years of experience and ${task.workloadPct}% free capacity. Try fewer or different skills, a lower workload % or less experience.`,
      actions: [h('a', { class: 'btn btn-primary', href: '#/hr/create' }, icon('plus'), 'Create a new task')],
    })));
    return;
  }
  if (data.eligible < openSlots) {
    root.append(alertBox('warn', `Only ${fmt.plural(data.eligible, 'person qualifies', 'people qualify')} for ${fmt.plural(openSlots, 'place')}.`,
      'You can assign them now and come back for the rest later, or create a task with looser requirements.'));
  }

  // ---------------------------------------------------------------- results table
  const selected = new Set(data.candidates.slice(0, Math.min(openSlots, data.candidates.length)).map((c) => c.id));
  const conflictBox = h('div', { 'aria-live': 'assertive' });
  const rowsById = new Map();
  const boxes = [];
  const countEl = h('b', { class: 'num' });
  const leaderSel = h('select', { class: 'select', id: 'leader-select' });
  const leaderNote = h('span', { class: 'hint' });
  const assignBtn = h('button', { class: 'btn btn-primary', type: 'button' }, icon('check'), 'Assign all');

  const tbody = h('tbody', null, data.candidates.map((c) => {
    const cb = h('input', { type: 'checkbox', checked: selected.has(c.id), 'aria-label': `Select ${c.name}` });
    boxes.push({ cb, c });
    cb.addEventListener('change', () => {
      if (cb.checked) selected.add(c.id); else selected.delete(c.id);
      sync();
    });
    const tr = h('tr', { class: selected.has(c.id) ? 'is-selected' : '' },
      h('td', { class: 'w-check' }, cb),
      h('td', null, h('span', { class: `rank${c.rank <= 3 ? ' top' : ''}` }, String(c.rank))),
      h('td', null, h('div', { class: 'cell-person' },
        h('span', { class: 'nm' }, c.name, c.isTeamLeader ? leaderBadge() : null),
        h('span', { class: 'meta' }, h('span', { class: 'mono' }, c.code), ` · ${c.jobTitle}`),
        h('span', { class: 'meta' }, `${c.dept} · ${c.location}`))),
      h('td', null, scoreBar(c.score, c.breakdown),
        h('div', { class: 'hint num' }, `Skills ${c.breakdown.skill} · Capacity ${c.breakdown.capacity} · Exp ${c.breakdown.experience}`)),
      h('td', null, skillChips(c.matched)),
      h('td', null, missingChips(c.missing)),
      h('td', null, meterRow(c.freeCapacity, { label: `${c.name} free capacity` })),
      h('td', { class: 'num nowrap' }, `${c.experience} yrs`));
    rowsById.set(c.id, tr);
    return tr;
  }));

  function sync() {
    const full = selected.size >= openSlots;
    for (const { cb, c } of boxes) {
      cb.disabled = !cb.checked && full;
      rowsById.get(c.id).classList.toggle('is-selected', cb.checked);
    }
    countEl.textContent = `${selected.size} of ${openSlots}`;
    assignBtn.disabled = selected.size === 0;
    const leaders = data.candidates.filter((c) => selected.has(c.id) && c.isTeamLeader);
    const prev = leaderSel.value;
    clear(leaderSel).append(
      h('option', { value: '' }, task.leaderName ? `Keep ${task.leaderName}` : leaders.length ? 'Automatic (first leader selected)' : 'Assign later'),
      leaders.map((l) => h('option', { value: l.id, selected: String(l.id) === prev }, l.name)));
    leaderNote.textContent = task.leaderName || leaders.length
      ? ''
      : 'No designated team leader selected — an admin can set one later.';
  }

  assignBtn.addEventListener('click', () => withBusy(assignBtn, async () => {
    clear(conflictBox);
    for (const tr of rowsById.values()) tr.classList.remove('is-conflict');
    try {
      const r = await post(`/tasks/${task.id}/assign`, {
        employeeIds: [...selected], leaderId: leaderSel.value ? Number(leaderSel.value) : null,
      });
      toast(`${fmt.plural(r.assigned, 'person', 'people')} assigned to “${task.title}”.` +
        (r.handoversPending ? ` ${fmt.plural(r.handoversPending, 'handover')} waiting for team-leader approval.` : ''), 'success');
      ctx.navigate(`/tasks/${task.id}`);
    } catch (err) {
      const conflicts = err.data?.conflicts || [];
      for (const c of conflicts) rowsById.get(c.id)?.classList.add('is-conflict');
      conflictBox.append(alertBox('danger', err.message,
        conflicts.length ? h('ul', null, conflicts.map((c) => h('li', null, `${c.name} ${c.reason}.`))) : null,
        h('div', { class: 'row', style: { marginTop: '10px' } },
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onClick: () => ctx.navigate(`/hr/tasks/${task.id}/results`) }, icon('refresh'), 'Refresh results'))));
      conflictBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!conflicts.length) toastError(err);
    }
  }, 'Assigning…'));

  root.append(
    conflictBox,
    h('section', { class: 'card', 'aria-labelledby': 'res-title' },
      h('div', { class: 'card-header' },
        h('h2', { id: 'res-title' }, 'Ranked candidates'),
        h('div', { class: 'legend', 'aria-hidden': 'true' },
          h('span', null, h('i', { class: 'k-s' }), 'Skills (50)'), h('span', null, h('i', { class: 'k-c' }), 'Capacity (30)'), h('span', null, h('i', { class: 'k-e' }), 'Experience (20)'))),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('caption', { class: 'sr-only' }, `Top ${data.candidates.length} candidates for ${task.title}, best first`),
        h('thead', null, h('tr', null,
          h('th', { scope: 'col', class: 'w-check' }, h('span', { class: 'sr-only' }, 'Select')),
          ['Rank', 'Employee', 'Score', 'Matched skills', 'Missing', 'Free capacity', 'Experience'].map((c) => h('th', { scope: 'col' }, c)))),
        tbody))),
    h('div', { class: 'action-bar', role: 'region', 'aria-label': 'Assign selected people' },
      h('div', { class: 'stack-sm', style: { gap: '2px' } },
        h('span', null, 'Selected ', countEl, ' places'),
        h('span', { class: 'hint' }, `Adds ${task.workloadPct}% to each person. All-or-nothing.`)),
      h('div', { class: 'row' },
        h('label', { class: 'label', for: 'leader-select' }, 'Team leader'), leaderSel, leaderNote,
        h('button', { class: 'btn btn-secondary', type: 'button', onClick: () => { clear(root).append(loadingBlock('Re-ranking…')); render(clear(root), ctx); } }, icon('refresh'), 'Refresh'),
        assignBtn)),
  );
  sync();
}
