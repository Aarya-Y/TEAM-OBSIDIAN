import { h, icon, clear } from '../core/dom.js';
import { post } from '../core/api.js';
import { field, setFieldError, clearFormErrors, skillPicker, toast, alertBox, withBusy, pageHead, meter } from '../core/ui.js';

export default async function render(root, ctx) {
  const { limits } = ctx.meta;
  const title = h('input', { class: 'input', name: 'title', maxlength: '120', placeholder: 'e.g. Urgent Checkout API Fix', autocomplete: 'off' });
  const size = h('input', { class: 'input', name: 'size', type: 'number', inputmode: 'numeric', min: limits.size[0], max: limits.size[1], step: '1', value: '3' });
  const pct = h('input', { class: 'input', name: 'workloadPct', type: 'number', inputmode: 'numeric', min: limits.workloadPct[0], max: limits.workloadPct[1], step: '5', value: '40' });
  const minExp = h('input', { class: 'input', name: 'minExp', type: 'number', inputmode: 'numeric', min: limits.minExp[0], max: limits.minExp[1], step: '1', value: '2' });
  const picker = skillPicker({ skills: ctx.meta.skills, legend: `Required skills (1–${limits.maxSkillsPerTask})`, name: 'req-skill', groups: ctx.meta.departments });
  const summary = h('div', { 'aria-live': 'assertive' });
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('search'), 'Create task and rank people');

  const form = h('form', { class: 'card', novalidate: true },
    h('div', { class: 'card-header' }, h('h2', null, 'Task details'), h('span', { class: 'sub' }, 'Fields marked * are required')),
    h('div', { class: 'card-body form-grid' },
      summary,
      field({ label: 'Task title', input: title, required: true, hint: '3–120 characters. Make it specific so the team knows what it is for.' }),
      picker.el,
      h('div', { class: 'form-row' },
        field({ label: 'Team size', input: size, required: true, hint: `${limits.size[0]}–${limits.size[1]} people` }),
        field({ label: 'Workload % per person', input: pct, required: true, hint: `${limits.workloadPct[0]}–${limits.workloadPct[1]}% added to each member` }),
        field({ label: 'Minimum experience (years)', input: minExp, required: true, hint: `${limits.minExp[0]}–${limits.minExp[1]} years` }))),
    h('div', { class: 'card-footer' },
      h('button', { class: 'btn btn-secondary', type: 'reset' }, 'Clear'), submit));

  const intIn = (el, [lo, hi], label) => {
    const n = Number(el.value);
    if (el.value.trim() === '' || !Number.isInteger(n) || n < lo || n > hi) return `${label} must be a whole number from ${lo} to ${hi}.`;
    return '';
  };

  form.addEventListener('reset', () => setTimeout(() => { clearFormErrors(form); clear(summary); }, 0));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearFormErrors(form);
    clear(summary);
    picker.setError('');
    const errors = [];
    const t = title.value.trim();
    if (t.length < 3 || t.length > 120) errors.push([title, 'Enter a task title of 3–120 characters.']);
    if (/[<>]/.test(t)) errors.push([title, 'The title cannot contain < or >.']);
    const skills = picker.names();
    if (!skills.length) errors.push(['skills', 'Select at least one required skill.']);
    if (skills.length > limits.maxSkillsPerTask) errors.push(['skills', `Select at most ${limits.maxSkillsPerTask} skills.`]);
    for (const [el, rng, label] of [[size, limits.size, 'Team size'], [pct, limits.workloadPct, 'Workload %'], [minExp, limits.minExp, 'Minimum experience']]) {
      const msg = intIn(el, rng, label);
      if (msg) errors.push([el, msg]);
    }
    if (errors.length) {
      for (const [el, msg] of errors) { if (el === 'skills') picker.setError(msg); else setFieldError(el, msg); }
      summary.append(alertBox('danger', `Please fix ${errors.length} ${errors.length === 1 ? 'problem' : 'problems'}`,
        h('ul', null, errors.map(([, m]) => h('li', null, m)))));
      const first = errors[0][0];
      if (first !== 'skills') first.focus();
      return;
    }
    withBusy(submit, async () => {
      try {
        const task = await post('/tasks', {
          title: t, skills, size: Number(size.value), workloadPct: Number(pct.value), minExp: Number(minExp.value),
        });
        toast(`Task “${task.title}” created. Ranking candidates…`, 'success');
        ctx.navigate(`/hr/tasks/${task.id}/results`);
      } catch (err) {
        const map = { title, size, workloadPct: pct, minExp };
        if (err.data?.field === 'skills') picker.setError(err.message);
        else if (map[err.data?.field]) { setFieldError(map[err.data.field], err.message); map[err.data.field].focus(); }
        summary.append(alertBox('danger', "Couldn't create the task", err.message));
      }
    }, 'Creating…');
  });

  const weight = (label, pctVal, desc) => h('div', { class: 'w' },
    h('span', null, h('b', null, label), h('span', { class: 'muted' }, ` — ${desc}`)), h('b', { class: 'num' }, `${pctVal}%`),
    meter(pctVal, { label: `${label} weight ${pctVal}%` }));

  root.append(
    pageHead({ eyebrow: 'Recruiting', title: 'Build a team for urgent work', text: 'Describe what you need. Every profile is scanned and ranked in well under a second.' }),
    h('div', { class: 'grid-main-side' },
      form,
      h('aside', { class: 'card', 'aria-labelledby': 'how-title' },
        h('div', { class: 'card-header' }, h('h2', { id: 'how-title' }, icon('info'), 'How ranking works')),
        h('div', { class: 'card-body stack' },
          h('div', { class: 'formula' },
            weight('Skill match', 50, 'weighted by level 1–5'),
            weight('Free capacity', 30, '100% minus workload'),
            weight('Experience', 20, 'capped at 15 years')),
          h('hr', { class: 'divider' }),
          h('div', { class: 'stack-sm small' },
            h('span', { class: 'section-label' }, 'Filtered out first'),
            h('span', null, '• Not enough free capacity for the workload %'),
            h('span', null, '• Less than the minimum experience'),
            h('span', null, '• None of the required skills'),
            h('span', null, '• Already waiting on another handover')),
          alertBox('info', 'No double-booking', 'Capacity is checked again at the moment you assign. If anyone would go over 100%, nobody is assigned.')))),
  );
  title.focus();
}
