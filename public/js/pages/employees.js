// Employee directory. Admin: searchable, paginated, editable. HR: read-only.
import { h, icon, clear, debounce } from '../core/dom.js';
import { api, put, qs } from '../core/api.js';
import {
  pager, loadingBlock, emptyState, errorState, toast, toastError, meterRow, skillChips,
  personCell, openDialog, field, setFieldError, skillPicker, pageHead, withBusy, alertBox,
} from '../core/ui.js';

export default async function render(root, ctx) {
  const canEdit = ctx.me.user.role === 'admin';
  const st = { page: 1, q: '', dept: '' };
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search by name or EMP-ID (e.g. EMP-00042)', 'aria-label': 'Search employees' });
  const deptSel = h('select', { class: 'select', 'aria-label': 'Filter by department' },
    h('option', { value: '' }, 'All departments'), ctx.meta.departments.map((d) => h('option', { value: d.name }, d.name)));
  const body = h('div');

  root.append(
    pageHead({
      eyebrow: canEdit ? 'Manage' : 'Recruiting',
      title: canEdit ? 'Employees' : 'Employee directory',
      text: canEdit ? 'Search all profiles and correct details, skills or team-leader status.' : 'Read-only view of every profile. Employees update their own skills.',
    }),
    h('section', { class: 'card' }, h('div', { class: 'toolbar' }, h('div', { class: 'grow input-icon' }, icon('search'), search), deptSel), body));

  async function load() {
    clear(body).append(loadingBlock('Loading employees…'));
    try {
      const data = await api(`/employees${qs({ page: st.page, q: st.q, dept: st.dept })}`);
      if (!ctx.isCurrent()) return;
      clear(body);
      if (!data.items.length) {
        body.append(emptyState({ iconName: 'users', title: 'No employees found', text: 'Try a different name, ID or department.' }));
        return;
      }
      const cols = ['Employee', 'Department', 'Location', 'Experience', 'Workload', 'Skills'];
      if (canEdit) cols.push('');
      body.append(
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Employees'),
          h('thead', null, h('tr', null, cols.map((c) => h('th', { scope: 'col' }, c)))),
          h('tbody', null, data.items.map((e) => h('tr', null,
            h('td', null, personCell(e)),
            h('td', null, e.dept),
            h('td', { class: 'nowrap' }, e.location || '—', e.shift ? h('div', { class: 'hint' }, e.shift) : null),
            h('td', { class: 'num nowrap' }, `${e.experience} yrs`),
            h('td', null, meterRow(e.workload, { label: `${e.name} workload` })),
            h('td', null, e.skills.length ? skillChips(e.skills, { max: 3 }) : h('span', { class: 'muted small' }, 'No skills yet')),
            canEdit ? h('td', { class: 'right' }, h('button', {
              class: 'btn btn-secondary btn-sm', type: 'button', 'aria-label': `Edit ${e.name}`, onClick: () => edit(e),
            }, icon('edit'), 'Edit')) : null))))),
        pager({ ...data, label: 'employees', onChange: (p) => { st.page = p; load(); } }));
    } catch (err) {
      clear(body).append(errorState(err, load));
    }
  }

  function edit(e) {
    const name = h('input', { class: 'input', value: e.name, maxlength: '80' });
    const dept = h('select', { class: 'select' }, ctx.meta.departments.map((d) => h('option', { value: d.name, selected: d.name === e.dept }, d.name)));
    const titleList = h('datalist', { id: 'title-options' });
    const fillTitles = () => clear(titleList).append(
      (ctx.meta.departments.find((d) => d.name === dept.value)?.titles || []).map((t) => h('option', { value: t })));
    fillTitles();
    dept.addEventListener('change', fillTitles);
    const jobTitle = h('input', { class: 'input', value: e.jobTitle || '', maxlength: '80', list: 'title-options' });
    const loc = h('select', { class: 'select' }, ctx.meta.locations.map((l) => h('option', { value: l, selected: l === e.location }, l)));
    const shift = h('select', { class: 'select' }, ctx.meta.shifts.map((s) => h('option', { value: s, selected: s === e.shift }, s)));
    const exp = h('input', { class: 'input', type: 'number', min: '0', max: '40', step: '1', value: e.experience, inputmode: 'numeric' });
    const leader = h('input', { type: 'checkbox', id: 'edit-leader', checked: e.isTeamLeader });
    const picker = skillPicker({
      skills: ctx.meta.skills, selected: new Map(e.skills.map((s) => [s.skill, s.level])), withLevels: true,
      legend: 'Skills and levels (1 = beginner, 5 = expert)', groups: ctx.meta.departments, defaultGroup: e.dept,
    });
    const errBox = h('div', { 'aria-live': 'assertive' });
    const save = h('button', { class: 'btn btn-primary', type: 'button' }, 'Save changes');
    const cancel = h('button', { class: 'btn btn-secondary', type: 'button' }, 'Cancel');
    const d = openDialog({
      title: `Edit ${e.name}`, wide: true, iconName: 'edit',
      body: h('div', { class: 'form-grid' }, errBox,
        h('div', { class: 'form-row' },
          field({ label: 'Full name', input: name, required: true }),
          field({ label: 'Department', input: dept, required: true }),
          field({ label: 'Years of experience', input: exp, required: true, hint: '0–40' })),
        h('div', { class: 'form-row' },
          field({ label: 'Job title', input: jobTitle, required: true, hint: 'Pick a suggestion or type a title' }),
          field({ label: 'Location', input: loc, required: true }),
          field({ label: 'Shift', input: shift, required: true })),
        titleList,
        h('label', { class: 'check', for: 'edit-leader' }, leader, 'Designated team leader'),
        picker.el),
      actions: [cancel, save],
    });
    cancel.addEventListener('click', d.close);
    save.addEventListener('click', () => withBusy(save, async () => {
      clear(errBox);
      setFieldError(name, ''); setFieldError(exp, ''); setFieldError(jobTitle, '');
      const n = Number(exp.value);
      if (name.value.trim().length < 2) { setFieldError(name, 'Enter a name of at least 2 characters.'); name.focus(); return; }
      if (exp.value === '' || !Number.isInteger(n) || n < 0 || n > 40) { setFieldError(exp, 'Enter a whole number from 0 to 40.'); exp.focus(); return; }
      if (jobTitle.value.trim().length < 2) { setFieldError(jobTitle, 'Enter a job title.'); jobTitle.focus(); return; }
      try {
        const r = await put(`/employees/${e.id}`, {
          name: name.value, dept: dept.value, jobTitle: jobTitle.value, location: loc.value, shift: shift.value,
          experience: n, isTeamLeader: leader.checked, skills: picker.value(),
        });
        d.close();
        toast(`Saved ${name.value.trim()}${r.cleared ? ` — ${r.cleared} task(s) now need a new leader` : ''}.`, 'success');
        load();
      } catch (err) {
        errBox.append(alertBox('danger', "Couldn't save", err.message));
        if (err.data?.field === 'name') setFieldError(name, err.message);
        if (err.data?.field === 'experience') setFieldError(exp, err.message);
        if (err.data?.field === 'jobTitle') setFieldError(jobTitle, err.message);
        if (err.data?.field === 'skills') picker.setError(err.message);
      }
    }, 'Saving…'));
  }

  search.addEventListener('input', debounce(() => { st.q = search.value; st.page = 1; load(); }, 300));
  deptSel.addEventListener('change', () => { st.dept = deptSel.value; st.page = 1; load(); });
  await load();
}
