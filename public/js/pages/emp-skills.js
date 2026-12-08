import { h, icon, clear } from '../core/dom.js';
import { api, put } from '../core/api.js';
import { field, setFieldError, skillPicker, toast, alertBox, withBusy, pageHead } from '../core/ui.js';

export default async function render(root, ctx) {
  const p = await api('/me/profile');
  const exp = h('input', { class: 'input', type: 'number', inputmode: 'numeric', min: '0', max: '40', step: '1', value: p.experience, style: { maxWidth: '200px' } });
  const picker = skillPicker({
    skills: ctx.meta.skills, selected: new Map(p.skills.map((s) => [s.skill, s.level])), withLevels: true,
    legend: 'Tick your skills and choose a level for each', name: 'my-skill', groups: ctx.meta.departments, defaultGroup: p.dept,
  });
  const msg = h('div', { 'aria-live': 'assertive' });
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('check'), 'Save skills');
  let dirty = false;

  const form = h('form', { class: 'card', novalidate: true },
    h('div', { class: 'card-header' }, h('h2', null, 'Skills and experience'), h('span', { class: 'sub' }, 'Only you can change these')),
    h('div', { class: 'card-body form-grid' },
      msg,
      !p.skills.length ? alertBox('info', 'Welcome! Start by adding your skills.', 'HR searches by skill, so people without skills are never matched to new work.') : null,
      field({ label: 'Total years of experience', input: exp, required: true, hint: 'Whole years, 0–40' }),
      h('div', { class: 'legend' },
        h('span', null, h('b', null, '1'), ' Beginner'), h('span', null, h('b', null, '2'), ' Basic'), h('span', null, h('b', null, '3'), ' Confident'),
        h('span', null, h('b', null, '4'), ' Advanced'), h('span', null, h('b', null, '5'), ' Expert')),
      picker.el),
    h('div', { class: 'card-footer' }, h('span', { class: 'hint', style: { marginRight: 'auto' }, id: 'dirty-note', 'aria-live': 'polite' }), save));

  form.addEventListener('change', () => { dirty = true; form.querySelector('#dirty-note').textContent = 'You have unsaved changes.'; });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clear(msg);
    setFieldError(exp, '');
    picker.setError('');
    const n = Number(exp.value);
    if (exp.value === '' || !Number.isInteger(n) || n < 0 || n > 40) { setFieldError(exp, 'Enter a whole number from 0 to 40.'); exp.focus(); return; }
    const skills = picker.value();
    if (skills.some((s) => !Number.isInteger(s.level) || s.level < 1 || s.level > 5)) { picker.setError('Each skill level must be from 1 to 5.'); return; }
    withBusy(save, async () => {
      try {
        await put('/me/skills', { experience: n, skills });
        dirty = false;
        form.querySelector('#dirty-note').textContent = '';
        toast(`Saved ${skills.length} skill${skills.length === 1 ? '' : 's'} and ${n} years of experience.`, 'success');
        msg.append(alertBox('success', 'Your profile is up to date.', 'HR will see these skills the next time they search.'));
      } catch (err) {
        if (err.data?.field === 'skills') picker.setError(err.message);
        else if (err.data?.field === 'experience') setFieldError(exp, err.message);
        msg.append(alertBox('danger', "Couldn't save your skills", err.message));
      }
    }, 'Saving…');
  });

  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);

  root.append(pageHead({ eyebrow: 'My work', title: 'My skills', text: `${p.name} · ${p.jobTitle} · ${p.dept}` }), form);
  return () => window.removeEventListener('beforeunload', beforeUnload);
}
