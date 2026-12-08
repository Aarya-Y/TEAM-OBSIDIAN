import { h, icon, fmt } from '../core/dom.js';
import { api, post } from '../core/api.js';
import { emptyState, confirmDialog, toast, toastError, withBusy, skillChips, statusBadge, pageHead, alertBox } from '../core/ui.js';

export default async function render(root, ctx) {
  const { items } = await api('/leader/tasks');
  root.append(pageHead({ eyebrow: 'Team leader', title: 'Mark task complete', text: 'When the work is done, close the task to free everyone’s capacity for the next assignment.' }));
  if (!items.length) {
    root.append(h('section', { class: 'card' }, emptyState({ iconName: 'checkCircle', title: "You aren't leading any active tasks", text: 'Tasks you lead appear here while they are active.' })));
    return;
  }
  const list = h('section', { class: 'card', 'aria-label': 'Tasks I lead' },
    h('div', { class: 'card-header' }, h('h2', null, fmt.plural(items.length, 'active task')), h('span', { class: 'sub' }, 'You lead these')));
  for (const t of items) {
    const btn = h('button', { class: 'btn btn-primary', type: 'button' }, icon('checkCircle'), 'Mark complete');
    const card = h('article', { class: 'task-card' },
      h('div', { class: 'row-between' },
        h('a', { class: 'title', href: `#/tasks/${t.id}`, style: { color: 'var(--ink)' } }, t.title), btn),
      h('div', { class: 'facts' },
        h('span', null, 'Team ', h('b', null, `${t.members.length} / ${t.size}`)),
        h('span', null, 'Workload ', h('b', null, `${t.workloadPct}% each`)),
        h('span', null, 'Started ', h('b', null, fmt.date(t.createdAt)))),
      skillChips(t.skills),
      h('div', { class: 'chips' }, t.members.map((m) => h('span', { class: 'chip' }, m.name, m.status === 'pending_handover' ? statusBadge('pending_handover') : null))),
      t.pendingHandovers ? alertBox('warn', `${fmt.plural(t.pendingHandovers, 'handover')} still pending`, 'Completing the task cancels them — the people leaving can start their new work straight away.') : null);
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `Complete “${t.title}”?`, confirmLabel: 'Mark complete', iconName: 'checkCircle',
        message: `This closes the task and releases ${t.workloadPct}% workload for each of the ${t.members.length} members. It cannot be reopened.`,
      });
      if (!ok) return;
      withBusy(btn, async () => {
        try {
          const r = await post(`/tasks/${t.id}/complete`);
          toast(`“${t.title}” completed. Released ${fmt.plural(r.released, 'member')}.`, 'success');
          card.replaceChildren(alertBox('success', `“${t.title}” is complete`, `${fmt.plural(r.released, 'member')} released.`));
          ctx.refreshCounts();
        } catch (err) { toastError(err); }
      }, 'Completing…');
    });
    list.append(card);
  }
  root.append(list);
}
