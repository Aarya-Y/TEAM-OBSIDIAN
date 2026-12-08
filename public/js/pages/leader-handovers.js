// Pending handovers: the leader of the old task nominates a peer with enough free capacity.
// Admin sees every pending handover.
import { h, icon, clear, fmt } from '../core/dom.js';
import { api, post } from '../core/api.js';
import { emptyState, alertBox, confirmDialog, toast, withBusy, spinner, pageHead } from '../core/ui.js';

export default async function render(root, ctx) {
  const isAdmin = ctx.me.user.role === 'admin';
  const { items } = await api('/leader/handovers');
  root.append(pageHead({
    eyebrow: isAdmin ? 'Manage' : 'Team leader', title: 'Pending handovers',
    text: 'These people were assigned to new urgent work. Choose a colleague to take over what they leave behind — their capacity is freed once you confirm.',
  }));
  if (!items.length) {
    root.append(h('section', { class: 'card' }, emptyState({
      iconName: 'swap', title: 'No handovers waiting',
      text: isAdmin ? 'Nobody is waiting for a handover anywhere in the company.' : 'Nobody on your teams is waiting to move to new work.',
    })));
    return;
  }

  const list = h('section', { class: 'card', 'aria-label': 'Pending handovers' },
    h('div', { class: 'card-header' }, h('h2', null, fmt.plural(items.length, 'handover')), h('span', { class: 'sub' }, 'Oldest first')));
  root.append(list);

  for (const ho of items) {
    const card = h('article', { class: 'handover-card', 'aria-labelledby': `ho-${ho.id}` });
    const pickArea = h('div', null, h('div', { class: 'loading', style: { padding: '12px', justifyContent: 'flex-start' } }, spinner(), 'Finding peers with enough capacity…'));
    card.append(
      h('div', { class: 'row-between' },
        h('h3', { id: `ho-${ho.id}` }, `${ho.fromName} is moving to new work`),
        h('span', { class: 'badge badge-pending' }, 'Waiting')),
      h('div', { class: 'handover-flow' },
        h('span', null, 'Leaving ', h('a', { href: `#/tasks/${ho.taskId}` }, ho.taskTitle), ` (${ho.workloadPct}%)`),
        icon('arrowRight'),
        h('span', null, 'Joining ', h('b', null, ho.newTaskTitle))),
      h('div', { class: 'small muted' }, h('span', { class: 'mono' }, ho.fromCode), ` · ${ho.fromDept} · requested ${fmt.dateTime(ho.createdAt)}`,
        isAdmin ? ` · leader: ${ho.leaderName || 'not set'}` : ''),
      pickArea);
    list.append(card);
    loadPeers(ho, pickArea, card);
  }

  async function loadPeers(ho, area, card) {
    try {
      const { peers, workloadPct, dept } = await api(`/leader/handovers/${ho.id}/peers`);
      clear(area);
      if (!peers.length) {
        area.append(alertBox('warn', 'No peer with enough capacity available',
          `Nobody else in ${dept} has ${workloadPct}% free right now. Ask an admin to free up capacity, or try again later.`,
          h('div', { style: { marginTop: '8px' } }, h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onClick: () => { clear(area).append(spinner()); loadPeers(ho, area, card); } }, icon('refresh'), 'Check again'))));
        return;
      }
      const selId = `peer-${ho.id}`;
      const sel = h('select', { class: 'select', id: selId },
        peers.map((p) => h('option', { value: p.id },
          `${p.name} · ${p.jobTitle} · ${p.freeCapacity}% free · ${p.matchCount}/${p.skillsTotal} task skills`)));
      const err = h('div', { 'aria-live': 'assertive' });
      const btn = h('button', { class: 'btn btn-primary', type: 'button' }, icon('check'), 'Confirm handover');
      btn.addEventListener('click', async () => {
        const peer = peers.find((p) => String(p.id) === sel.value);
        const ok = await confirmDialog({
          title: 'Confirm handover?', confirmLabel: 'Hand over', iconName: 'swap',
          message: `${peer.name} takes over ${ho.fromName}'s ${ho.workloadPct}% on “${ho.taskTitle}”. ${ho.fromName} is released from it and can start “${ho.newTaskTitle}”.`,
        });
        if (!ok) return;
        clear(err);
        await withBusy(btn, async () => {
          try {
            const r = await post(`/leader/handovers/${ho.id}/resolve`, { peerId: peer.id });
            toast(`Handover done: ${r.to} took over from ${r.from}.`, 'success');
            card.replaceChildren(alertBox('success', `${r.from} → ${r.to}`, `${r.to} now works on “${ho.taskTitle}”; ${r.from} is free to start “${ho.newTaskTitle}”.`));
            ctx.refreshCounts();
          } catch (e) {
            err.append(alertBox('danger', "Couldn't complete the handover", e.message));
            if (e.status === 409) { clear(area).append(spinner()); loadPeers(ho, area, card); }
          }
        }, 'Handing over…');
      });
      area.append(h('div', { class: 'handover-pick' },
        h('div', { class: 'field' },
          h('label', { for: selId }, `Hand over to (${peers.length} ${dept} colleague${peers.length === 1 ? '' : 's'} with ${workloadPct}%+ free)`),
          sel),
        btn), err);
    } catch (e) {
      clear(area).append(alertBox('danger', "Couldn't load peers", e.message));
    }
  }
}
