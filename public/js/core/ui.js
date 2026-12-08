// Reusable UI pieces: toasts, dialogs, loading/empty/error states, meters, badges, chips, pager,
// form error helpers and the skill picker.
import { h, icon, fmt, nextId, clear } from './dom.js';

// ------------------------------------------------------------------ toasts (aria-live region)
export function toast(message, type = 'info', { timeout = 5000 } = {}) {
  const region = document.getElementById('toasts');
  if (!region) return;
  const iconName = type === 'success' ? 'checkCircle' : type === 'error' ? 'alert' : 'info';
  const el = h('div', { class: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(iconName), h('div', { class: 'msg' }, message),
    h('button', { class: 'close', type: 'button', 'aria-label': 'Dismiss message', onClick: () => el.remove() }, icon('x')));
  region.append(el);
  if (timeout) setTimeout(() => el.remove(), type === 'error' ? timeout * 1.6 : timeout);
}

export function toastError(err) {
  toast(err?.message || 'Something went wrong. Please try again.', 'error');
}

// ------------------------------------------------------------------ dialogs (native <dialog>)
export function openDialog({ title, description, body, actions = [], wide = false, tone = '', iconName = '' }) {
  const titleId = nextId('dlg-title');
  const descId = description ? nextId('dlg-desc') : null;
  const dlg = h('dialog', { class: `dialog${wide ? ' wide' : ''}`, 'aria-labelledby': titleId, 'aria-describedby': descId });
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 0));
  const head = h('div', { class: 'dialog-head' },
    h('div', { class: 'row' },
      iconName ? h('div', { class: `dialog-icon ${tone}` }, icon(iconName)) : null,
      h('h2', { id: titleId }, title)),
    h('button', { class: 'btn btn-ghost btn-icon', type: 'button', 'aria-label': 'Close dialog', onClick: close }, icon('x')));
  const bodyEl = h('div', { class: 'dialog-body' }, description ? h('p', { id: descId }, description) : null, body || null);
  const foot = h('div', { class: 'dialog-foot' }, actions);
  dlg.append(head, bodyEl, foot);
  document.body.append(dlg);
  dlg.showModal();
  return { dlg, close, body: bodyEl, foot };
}

/** Resolves true when confirmed, false when cancelled / dismissed. */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false, iconName }) {
  return new Promise((resolve) => {
    let result = false;
    const cancel = h('button', { class: 'btn btn-secondary', type: 'button' }, 'Cancel');
    const ok = h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button' }, confirmLabel);
    const d = openDialog({
      title, description: message, actions: [cancel, ok],
      tone: danger ? 'danger' : '', iconName: iconName || (danger ? 'alert' : 'info'),
    });
    cancel.addEventListener('click', d.close);
    ok.addEventListener('click', () => { result = true; d.close(); });
    d.dlg.addEventListener('close', () => resolve(result));
    (danger ? cancel : ok).focus();
  });
}

// ------------------------------------------------------------------ states
export const spinner = () => h('span', { class: 'spinner', 'aria-hidden': 'true' });

export function loadingBlock(text = 'Loading…') {
  return h('div', { class: 'loading', role: 'status' }, spinner(), h('span', null, text));
}

export function emptyState({ iconName = 'inbox', title, text, actions = [] }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-icon' }, icon(iconName)),
    h('h3', null, title), text ? h('p', null, text) : null,
    actions.length ? h('div', { class: 'row' }, actions) : null);
}

export function errorState(err, onRetry) {
  return emptyState({
    iconName: 'alert',
    title: err?.status === 403 ? "You can't open this page" : "We couldn't load this",
    text: err?.message || 'Something went wrong. Please try again.',
    actions: onRetry ? [h('button', { class: 'btn btn-secondary', type: 'button', onClick: onRetry }, icon('refresh'), 'Try again')] : [],
  });
}

export function alertBox(kind, title, ...content) {
  const iconName = kind === 'success' ? 'checkCircle' : kind === 'info' ? 'info' : 'alert';
  return h('div', { class: `alert alert-${kind}`, role: kind === 'danger' ? 'alert' : null },
    icon(iconName), h('div', null, title ? h('strong', null, title) : null, ...content));
}

/** Put a button into a busy state while an async action runs. */
export async function withBusy(btn, fn, busyLabel) {
  const original = [...btn.childNodes];
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.replaceChildren(spinner(), busyLabel || btn.textContent);
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.replaceChildren(...original);
  }
}

// ------------------------------------------------------------------ meters, badges, chips
export function meter(value, { label = 'Workload', size = '' } = {}) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  const tone = v >= 80 ? 'full' : v >= 50 ? 'busy' : '';
  return h('div', {
    class: `meter ${size} ${tone}`, role: 'meter', 'aria-label': label,
    'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': v, 'aria-valuetext': `${v}%`,
  }, h('span', { style: { width: `${v}%` } }));
}

export function meterRow(value, opts) {
  return h('div', { class: 'meter-row' }, meter(value, opts), h('span', { class: 'val' }, `${value}%`));
}

export function scoreBar(score, breakdown) {
  const label = `Score ${score} of 100: skills ${breakdown.skill}, capacity ${breakdown.capacity}, experience ${breakdown.experience}`;
  return h('div', { class: 'scorebar', title: label },
    h('div', { class: 'track', role: 'img', 'aria-label': label },
      h('span', { class: 'seg-s', style: { width: `${breakdown.skill}%` } }),
      h('span', { class: 'seg-c', style: { width: `${breakdown.capacity}%` } }),
      h('span', { class: 'seg-e', style: { width: `${breakdown.experience}%` } })),
    h('span', { class: 'val', 'aria-hidden': 'true' }, score.toFixed(1)));
}

const ROLE_LABEL = { admin: 'Admin', hr: 'HR', employee: 'Employee' };
export const roleLabel = (r) => ROLE_LABEL[r] || r;
export const roleBadge = (role) => h('span', { class: `badge badge-${role}` }, roleLabel(role));
export const leaderBadge = () => h('span', { class: 'badge badge-leader', title: 'Team leader' }, icon('star'), 'Leader');

const STATUS = {
  open: ['Open', 'open'], active: ['Active', 'active'], completed: ['Completed', 'completed'],
  cancelled: ['Cancelled', 'cancelled'], pending_handover: ['Waiting for handover', 'pending'],
  pending: ['Pending', 'pending'], done: ['Handed over', 'active'], released: ['Released', 'released'],
};
export function statusBadge(status) {
  const [label, cls] = STATUS[status] || [status, 'open'];
  return h('span', { class: `badge badge-${cls}` }, label);
}

export function levelDots(level) {
  return h('span', { class: 'dots', 'aria-hidden': 'true' },
    [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= level ? 'on' : '' })));
}

export function skillChip({ skill, level }) {
  return h('span', { class: 'chip', title: level ? `${skill} — level ${level} of 5` : skill },
    skill, level ? h('span', { class: 'lvl' }, `L${level}`) : null);
}

export function skillChips(skills = [], { max = Infinity } = {}) {
  const list = skills.map((s) => (typeof s === 'string' ? { skill: s } : s));
  const shown = list.slice(0, max);
  return h('div', { class: 'chips' }, shown.map(skillChip),
    list.length > max ? h('span', { class: 'chip chip-more' }, `+${list.length - max}`) : null);
}

export function missingChips(skills = []) {
  if (!skills.length) return h('span', { class: 'muted small' }, 'None');
  return h('div', { class: 'chips' }, skills.map((s) =>
    h('span', { class: 'chip chip-missing', title: `Missing: ${s}` }, h('span', { class: 'sr-only' }, 'Missing '), s)));
}

export function personCell({ name, id, jobTitle, dept, isTeamLeader }) {
  return h('div', { class: 'cell-person' },
    h('span', { class: 'nm' }, name, isTeamLeader ? leaderBadge() : null),
    h('span', { class: 'meta' }, h('span', { class: 'mono' }, fmt.code(id)), jobTitle ? ` · ${jobTitle}` : dept ? ` · ${dept}` : ''));
}

// ------------------------------------------------------------------ pagination
export function pager({ page, pageSize, total, onChange, label = 'results' }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  return h('nav', { class: 'pager', 'aria-label': `${label} pages` },
    h('span', { 'aria-live': 'polite' }, `Showing ${fmt.num(from)}–${fmt.num(to)} of ${fmt.num(total)} ${label}`),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: page <= 1, onClick: () => onChange(page - 1) },
        icon('chevronLeft'), 'Previous'),
      h('span', { class: 'num' }, `Page ${fmt.num(page)} of ${fmt.num(pages)}`),
      h('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: page >= pages, onClick: () => onChange(page + 1) },
        'Next', icon('chevronRight'))));
}

// ------------------------------------------------------------------ form helpers
export function field({ label, input, hint, required = false, id }) {
  const fid = id || input.id || nextId('f');
  input.id = fid;
  const errId = `${fid}-err`;
  const hintId = hint ? `${fid}-hint` : null;
  input.setAttribute('aria-describedby', [hintId, errId].filter(Boolean).join(' '));
  if (required) input.setAttribute('aria-required', 'true');
  return h('div', { class: 'field' },
    h('label', { for: fid }, label, required ? h('span', { class: 'req', 'aria-hidden': 'true' }, '*') : null),
    input,
    hint ? h('span', { class: 'hint', id: hintId }, hint) : null,
    h('span', { class: 'field-error', id: errId }));
}

export function setFieldError(input, message) {
  if (!input) return;
  const err = document.getElementById(`${input.id}-err`);
  if (message) {
    input.setAttribute('aria-invalid', 'true');
    if (err) err.textContent = message;
  } else {
    input.removeAttribute('aria-invalid');
    if (err) err.textContent = '';
  }
}

export function clearFormErrors(form) {
  form.querySelectorAll('[aria-invalid="true"]').forEach((el) => setFieldError(el, ''));
  form.querySelectorAll('.field-error').forEach((el) => { el.textContent = ''; });
}

/** Skill picker: checkbox grid with an optional 1–5 level select per ticked skill. */
export function skillPicker({ skills, selected = new Map(), withLevels = false, legend = 'Skills', name = 'skill', groups = [], defaultGroup = '' }) {
  const state = new Map(selected);
  const errId = nextId('skills-err');
  const filter = h('input', { class: 'input', type: 'search', placeholder: `Search ${skills.length} skills…`, 'aria-label': 'Search skills' });
  const groupSel = groups.length ? h('select', { class: 'select', 'aria-label': 'Show skills for department', style: { width: 'auto', minWidth: '220px' } },
    h('option', { value: '' }, 'All departments'), groups.map((g) => h('option', { value: g.name, selected: g.name === defaultGroup }, g.name))) : null;
  const onlySel = h('input', { type: 'checkbox', id: nextId('only-sel') });
  const count = h('span', { class: 'hint', 'aria-live': 'polite' });
  const picked = h('div', { class: 'picked', 'aria-hidden': 'true' });
  const grid = h('div', { class: 'skill-grid' });
  const items = [];

  const refresh = () => {
    count.textContent = `${state.size} selected`;
    clear(picked);
    for (const [s, lvl] of state) picked.append(skillChip({ skill: s, level: withLevels ? lvl : null }));
    if (!state.size) picked.append(h('span', { class: 'hint' }, 'Nothing selected yet.'));
  };

  for (const skill of skills) {
    const cid = nextId(name);
    const cb = h('input', { type: 'checkbox', id: cid, value: skill, checked: state.has(skill) });
    let lvl = null;
    if (withLevels) {
      lvl = h('select', { class: 'select', 'aria-label': `Level for ${skill}`, disabled: !state.has(skill) },
        [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: (state.get(skill) || 3) === n }, String(n))));
      lvl.addEventListener('change', () => { if (state.has(skill)) state.set(skill, Number(lvl.value)); refresh(); });
    }
    const item = h('div', { class: `skill-item${state.has(skill) ? ' is-on' : ''}` },
      h('label', { for: cid }, cb, skill), lvl);
    cb.addEventListener('change', () => {
      if (cb.checked) state.set(skill, lvl ? Number(lvl.value) : 1);
      else state.delete(skill);
      item.classList.toggle('is-on', cb.checked);
      if (lvl) lvl.disabled = !cb.checked;
      el.querySelector('.field-error').textContent = '';
      refresh();
    });
    items.push({ skill, item });
    grid.append(item);
  }
  const applyFilter = () => {
    const q = filter.value.trim().toLowerCase();
    const g = groupSel && groupSel.value ? new Set(groups.find((x) => x.name === groupSel.value).skills) : null;
    let shown = 0;
    for (const { skill, item } of items) {
      const hide = (q && !skill.toLowerCase().includes(q)) || (g && !g.has(skill) && !state.has(skill)) || (onlySel.checked && !state.has(skill));
      item.hidden = !!hide;
      if (!hide) shown += 1;
    }
    noMatch.hidden = shown > 0;
  };
  const noMatch = h('p', { class: 'hint', hidden: true }, 'No skills match this search.');
  filter.addEventListener('input', applyFilter);
  groupSel?.addEventListener('change', applyFilter);
  onlySel.addEventListener('change', applyFilter);

  const el = h('fieldset', { class: 'skill-picker', 'aria-describedby': errId },
    h('legend', { class: 'label' }, legend),
    h('div', { class: 'row' }, h('div', { style: { flex: '1 1 220px' } }, filter), groupSel,
      h('label', { class: 'check small', for: onlySel.id }, onlySel, 'Selected only'), count),
    grid, noMatch,
    h('div', { class: 'stack-sm' }, h('span', { class: 'section-label' }, 'Selected'), picked),
    h('span', { class: 'field-error', id: errId }));
  refresh();
  if (groupSel && defaultGroup) applyFilter();
  return {
    el,
    value: () => [...state.entries()].map(([skill, level]) => ({ skill, level })),
    names: () => [...state.keys()],
    setError: (msg) => { el.querySelector('.field-error').textContent = msg || ''; if (msg) filter.focus(); },
  };
}

export function pageHead({ eyebrow, title, text, actions = [] }) {
  return h('div', { class: 'page-head' },
    h('div', null, eyebrow ? h('div', { class: 'eyebrow' }, eyebrow) : null, h('h2', null, title), text ? h('p', null, text) : null),
    actions.length ? h('div', { class: 'row' }, actions) : null);
}
