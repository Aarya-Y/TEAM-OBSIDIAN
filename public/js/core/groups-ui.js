// Group dialogs shared by the Skill search, History and Group pages:
//  - openMemberDialog: create a group, or add members to one. Members can be existing employees
//    (search by name, EMP-ID or skill) and/or new joiners entered as a batch (rows or paste from Excel).
//  - openSaveToGroupDialog: save people picked elsewhere into a new or existing group.
import { h, icon, clear, fmt, debounce, nextId } from './dom.js';
import { api, post, qs } from './api.js';
import { openDialog, field, setFieldError, alertBox, withBusy, toast, skillChip, meterRow, spinner } from './ui.js';
import { skillCombo } from './skill-combo.js';

const DEFAULT_LEVEL = 2;

// ------------------------------------------------------------------ chip list with per-skill level
function skillLevelList(meta, initial = []) {
  const state = new Map(initial.map((s) => [s.skill, s.level || DEFAULT_LEVEL]));
  const chips = h('div', { class: 'chips' });
  const refresh = () => {
    clear(chips);
    if (!state.size) chips.append(h('span', { class: 'hint' }, 'No skills yet — type to add.'));
    for (const [skill, level] of state) {
      const sel = h('select', { class: 'chip-level', 'aria-label': `Level for ${skill}` },
        [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: n === level }, `L${n}`)));
      sel.addEventListener('change', () => state.set(skill, Number(sel.value)));
      chips.append(h('span', { class: 'chip chip-edit' }, skill, sel,
        h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove ${skill}`, onClick: () => { state.delete(skill); refresh(); } }, icon('x'))));
    }
  };
  const combo = skillCombo({
    skills: meta.skills, placeholder: 'Add a skill (e.g. Java, Excel)…', label: 'Add a skill', max: 8,
    exclude: () => new Set(state.keys()), onPick: (s) => { if (state.size < meta.limits.maxSkillsPerEmployee) state.set(s, DEFAULT_LEVEL); refresh(); },
  });
  refresh();
  return { el: h('div', { class: 'stack-sm' }, combo.el, chips), value: () => [...state].map(([skill, level]) => ({ skill, level })), set: (list) => { state.clear(); list.forEach((s) => state.set(s.skill, s.level || DEFAULT_LEVEL)); refresh(); } };
}

// ------------------------------------------------------------------ one new-joiner row
function joinerRow(meta, data = {}, onRemove) {
  const id = nextId('nj');
  const name = h('input', { class: 'input', maxlength: '80', value: data.name || '', placeholder: 'Full name', autocomplete: 'off' });
  const dept = h('select', { class: 'select' }, meta.departments.map((d) => h('option', { value: d.name, selected: d.name === (data.dept || meta.departments[0].name) }, d.name)));
  const titles = h('datalist', { id: `${id}-titles` });
  const fillTitles = () => clear(titles).append((meta.departments.find((d) => d.name === dept.value)?.titles || []).map((t) => h('option', { value: t })));
  fillTitles();
  dept.addEventListener('change', fillTitles);
  const jobTitle = h('input', { class: 'input', maxlength: '80', value: data.jobTitle || '', list: `${id}-titles`, placeholder: 'Default: first title of the department' });
  const exp = h('input', { class: 'input', type: 'number', min: '0', max: '40', step: '1', inputmode: 'numeric', value: data.experience ?? 0 });
  const loc = h('select', { class: 'select' }, meta.locations.map((l) => h('option', { value: l, selected: l === (data.location || 'Chennai') }, l)));
  const shift = h('select', { class: 'select' }, meta.shifts.map((s) => h('option', { value: s, selected: s === (data.shift || 'IST (Day)') }, s)));
  const email = h('input', { class: 'input', type: 'email', maxlength: '254', value: data.email || '', placeholder: 'Optional', autocomplete: 'off' });
  const skills = skillLevelList(meta, data.skills || []);
  const err = h('div', { 'aria-live': 'assertive' });
  const title = h('h3', { class: 'joiner-title' });
  const el = h('fieldset', { class: 'joiner' },
    h('div', { class: 'row-between' }, title,
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => onRemove(api_) }, icon('trash'), 'Remove')),
    err,
    h('div', { class: 'form-row' },
      field({ label: 'Full name', input: name, required: true }),
      field({ label: 'Department', input: dept, required: true }),
      field({ label: 'Experience (years)', input: exp, required: true })),
    h('div', { class: 'form-row' },
      field({ label: 'Job title', input: jobTitle }),
      field({ label: 'Location', input: loc }),
      field({ label: 'Shift', input: shift }),
      field({ label: 'Email', input: email })),
    titles,
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Skills and levels'), skills.el));
  const api_ = {
    el,
    setIndex: (i) => { title.textContent = `New joiner ${i + 1}`; },
    value: () => ({
      name: name.value.trim(), dept: dept.value, jobTitle: jobTitle.value.trim() || undefined,
      experience: exp.value === '' ? 0 : Number(exp.value), location: loc.value, shift: shift.value,
      email: email.value.trim() || undefined, skills: skills.value(),
    }),
    validate() {
      setFieldError(name, ''); setFieldError(exp, '');
      if (name.value.trim().length < 2) { setFieldError(name, 'Enter a name of at least 2 characters.'); return name; }
      const n = Number(exp.value || 0);
      if (!Number.isInteger(n) || n < 0 || n > 40) { setFieldError(exp, 'Enter a whole number from 0 to 40.'); return exp; }
      return null;
    },
    showError(msg) { clear(err).append(alertBox('danger', null, msg)); el.scrollIntoView({ block: 'center' }); name.focus(); },
    clearError() { clear(err); },
  };
  return api_;
}

// ------------------------------------------------------------------ paste-from-Excel parser
function findDept(meta, raw) {
  const t = String(raw || '').trim().toLowerCase();
  if (!t) return null;
  return meta.departments.find((d) => d.name.toLowerCase() === t)
    || meta.departments.find((d) => d.name.toLowerCase().startsWith(t))
    || meta.departments.find((d) => d.name.toLowerCase().includes(t)) || null;
}
function parsePaste(meta, text) {
  const rows = [];
  const unknown = new Set();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const cells = (line.includes('\t') ? line.split('\t') : line.split(',')).map((c) => c.trim());
    if (/^name$/i.test(cells[0])) continue; // header row
    const [name, deptRaw, jobTitle, exp, location, shift, skillText] = cells;
    if (!name) continue;
    const dept = findDept(meta, deptRaw);
    const skills = [];
    for (const raw of String(skillText || '').split(/[;|]/).map((s) => s.trim()).filter(Boolean)) {
      const m = raw.match(/^(.*?)(?:\s*[:(]\s*L?([1-5])\)?)?$/i);
      const s = meta.skills.find((k) => k.toLowerCase() === m[1].trim().toLowerCase());
      if (s) skills.push({ skill: s, level: m[2] ? Number(m[2]) : DEFAULT_LEVEL });
      else unknown.add(m[1].trim());
    }
    rows.push({
      name, dept: dept?.name, jobTitle: jobTitle || '', experience: Number.parseInt(exp, 10) || 0,
      location: meta.locations.find((l) => l.toLowerCase() === String(location || '').toLowerCase()),
      shift: meta.shifts.find((l) => l.toLowerCase() === String(shift || '').toLowerCase()), skills,
    });
  }
  return { rows, unknown: [...unknown] };
}

// ------------------------------------------------------------------ main dialog
/**
 * @param o.meta       /api/meta
 * @param o.group      existing group {id, name} to add to; omit to create a new group
 * @param o.preselected people to pre-tick [{id, name, dept, jobTitle}]
 * @param o.startTab   'existing' | 'new'
 * @returns Promise resolving to the server result, or null when cancelled
 */
export function openMemberDialog({ meta, group = null, preselected = [], startTab = 'existing' }) {
  return new Promise((resolve) => {
    let done = null;
    const creating = !group;
    const selected = new Map(preselected.map((p) => [p.id, p]));
    const joiners = [];

    // --- group fields
    const gName = h('input', { class: 'input', maxlength: '80', placeholder: 'e.g. Campus batch — Jan 2027', autocomplete: 'off' });
    const gDesc = h('textarea', { class: 'input', maxlength: '300', rows: '2', placeholder: 'What is this group for? (optional)' });

    // --- tabs
    const tabName = nextId('mtab');
    const tabExisting = h('input', { type: 'radio', name: tabName, id: `${tabName}-e`, value: 'existing', checked: startTab !== 'new' });
    const tabNew = h('input', { type: 'radio', name: tabName, id: `${tabName}-n`, value: 'new', checked: startTab === 'new' });
    const lblExisting = h('label', { for: tabExisting.id });
    const lblNew = h('label', { for: tabNew.id });
    const tabs = h('div', { class: 'segmented full', role: 'radiogroup', 'aria-label': 'Who to add' }, tabExisting, lblExisting, tabNew, lblNew);

    // --- existing employees panel
    const nameSearch = h('input', { class: 'input', type: 'search', placeholder: 'Name or EMP-ID…', 'aria-label': 'Search employees by name or ID', autocomplete: 'off' });
    const skillFilter = new Set();
    const skillChipsEl = h('div', { class: 'chips' });
    const combo = skillCombo({
      skills: meta.skills, placeholder: 'Or find people by skill…', label: 'Find people by skill', max: 8,
      exclude: () => skillFilter, onPick: (s) => { skillFilter.add(s); drawSkillFilter(); search(); },
    });
    const results = h('div', { class: 'pick-results', 'aria-live': 'polite' });
    const selectedEl = h('div', { class: 'chips' });
    const drawSkillFilter = () => {
      clear(skillChipsEl);
      for (const s of skillFilter) {
        skillChipsEl.append(h('span', { class: 'chip chip-edit' }, s,
          h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove skill filter ${s}`, onClick: () => { skillFilter.delete(s); drawSkillFilter(); search(); } }, icon('x'))));
      }
    };
    const drawSelected = () => {
      clear(selectedEl);
      if (!selected.size) selectedEl.append(h('span', { class: 'hint' }, 'Nobody selected yet.'));
      for (const p of selected.values()) {
        selectedEl.append(h('span', { class: 'chip chip-edit' }, p.name, h('span', { class: 'lvl' }, fmt.code(p.id)),
          h('button', { type: 'button', class: 'chip-x', 'aria-label': `Unselect ${p.name}`, onClick: () => { selected.delete(p.id); drawSelected(); search(true); } }, icon('x'))));
      }
      updateCounts();
    };
    let lastItems = [];
    const drawResults = (items, total) => {
      clear(results);
      if (!items.length) { results.append(h('p', { class: 'hint' }, 'No one matches. Try another name, ID or skill.')); return; }
      results.append(h('p', { class: 'hint' }, `${fmt.num(total)} match${total === 1 ? '' : 'es'}${total > items.length ? ` — showing the first ${items.length}` : ''}`));
      for (const p of items) {
        const cid = nextId('pick');
        const cb = h('input', { type: 'checkbox', id: cid, checked: selected.has(p.id) });
        cb.addEventListener('change', () => { if (cb.checked) selected.set(p.id, p); else selected.delete(p.id); drawSelected(); });
        results.append(h('label', { class: `pick-row${selected.has(p.id) ? ' is-on' : ''}`, for: cid }, cb,
          h('span', { class: 'cell-person' },
            h('span', { class: 'nm' }, p.name),
            h('span', { class: 'meta' }, h('span', { class: 'mono' }, fmt.code(p.id)), ` · ${p.jobTitle || p.dept}`)),
          h('span', { class: 'chips pick-skills' }, (p.matched?.length ? p.matched : p.skills).slice(0, 3).map(skillChip)),
          h('span', { class: 'pick-load' }, meterRow(p.workload, { label: `${p.name} workload` }))));
      }
    };
    let seq = 0;
    const search = async (redrawOnly = false) => {
      if (redrawOnly) { drawResults(lastItems, lastItems.length); return; }
      const q = nameSearch.value.trim();
      if (!q && !skillFilter.size) { lastItems = []; clear(results).append(h('p', { class: 'hint' }, 'Search by name, EMP-ID or skill to find people.')); return; }
      const my = ++seq;
      clear(results).append(h('div', { class: 'row hint' }, spinner(), 'Searching…'));
      try {
        let data;
        if (skillFilter.size) {
          data = await api(`/skills/people${qs({ skills: [...skillFilter].join('|'), mode: 'all', pageSize: 30 })}`);
          if (q) data.items = data.items.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) || fmt.code(p.id).toLowerCase().includes(q.toLowerCase()));
        } else {
          data = await api(`/employees${qs({ q, pageSize: 30 })}`);
        }
        if (my !== seq) return;
        lastItems = data.items;
        drawResults(data.items, data.total);
      } catch (err) {
        if (my === seq) clear(results).append(alertBox('danger', null, err.message));
      }
    };
    nameSearch.addEventListener('input', debounce(() => search(), 250));
    const existingPanel = h('div', { class: 'stack-sm' },
      h('div', { class: 'form-row' }, h('div', { class: 'input-icon' }, icon('search'), nameSearch), combo.el),
      skillChipsEl, results,
      h('div', { class: 'stack-sm' }, h('span', { class: 'section-label' }, 'Selected'), selectedEl));

    // --- new joiners panel
    const joinerList = h('div', { class: 'stack' });
    const pasteBox = h('textarea', {
      class: 'input mono', rows: '5',
      placeholder: 'Name, Department, Job title, Experience, Location, Shift, Skills (separate skills with ; and add a level like Java:3)\nDivya S\tSoftware Development\tSoftware Engineer\t0\tChennai\tIST (Day)\tJava:2; SQL; Git',
      'aria-label': 'Paste rows from Excel',
    });
    const pasteMsg = h('div', { 'aria-live': 'polite' });
    const pasteWrap = h('div', { class: 'paste-box stack-sm', hidden: true },
      h('p', { class: 'hint' }, 'Copy rows from Excel or Google Sheets (or type comma-separated lines). Columns: Name, Department, Job title, Experience, Location, Shift, Skills. Only Name and Department are needed.'),
      pasteBox, pasteMsg,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: importPaste }, icon('check'), 'Add these rows'),
        h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => { pasteWrap.hidden = true; } }, 'Close')));
    function renumber() { joiners.forEach((j, i) => j.setIndex(i)); updateCounts(); }
    function addJoiner(data) {
      const row = joinerRow(meta, data, (r) => { joiners.splice(joiners.indexOf(r), 1); r.el.remove(); renumber(); if (!joiners.length) drawJoinerEmpty(); });
      joinerList.querySelector('.joiner-empty')?.remove();
      joiners.push(row);
      joinerList.append(row.el);
      renumber();
      return row;
    }
    function drawJoinerEmpty() {
      joinerList.append(h('div', { class: 'joiner-empty hint' }, 'No new joiners yet. Add one at a time, or paste a whole batch from Excel.'));
    }
    function importPaste() {
      const { rows, unknown } = parsePaste(meta, pasteBox.value);
      clear(pasteMsg);
      if (!rows.length) { pasteMsg.append(alertBox('warn', null, 'No rows found. Put each person on its own line.')); return; }
      const badDept = rows.filter((r) => !r.dept).map((r) => r.name);
      rows.forEach((r) => addJoiner({ ...r, dept: r.dept || meta.departments[0].name }));
      pasteBox.value = '';
      pasteWrap.hidden = true;
      const notes = [];
      if (badDept.length) notes.push(`Department not recognised for ${badDept.join(', ')} — please choose it below.`);
      if (unknown.length) notes.push(`Skipped unknown skills: ${unknown.slice(0, 10).join(', ')}${unknown.length > 10 ? '…' : ''}.`);
      toast(`Added ${rows.length} new joiner row(s).${notes.length ? ` ${notes.join(' ')}` : ''}`, notes.length ? 'info' : 'success', { timeout: notes.length ? 9000 : 4000 });
    }
    drawJoinerEmpty();
    const newPanel = h('div', { class: 'stack-sm' },
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => addJoiner().el.querySelector('input').focus() }, icon('plus'), 'Add a new joiner'),
        h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => { pasteWrap.hidden = false; pasteBox.focus(); } }, icon('clipboard'), 'Paste from Excel')),
      pasteWrap,
      h('p', { class: 'hint' }, 'New joiners get an employee profile (workload 0%, joined today) and are added to the group in the same step.'),
      joinerList);

    const showTab = () => { existingPanel.hidden = !tabExisting.checked; newPanel.hidden = !tabNew.checked; };
    tabExisting.addEventListener('change', showTab);
    tabNew.addEventListener('change', showTab);

    // --- footer
    const errBox = h('div', { 'aria-live': 'assertive' });
    const summary = h('span', { class: 'hint grow-1' });
    const save = h('button', { class: 'btn btn-primary', type: 'button' }, icon('check'), creating ? 'Create group' : 'Add to group');
    const cancel = h('button', { class: 'btn btn-secondary', type: 'button' }, 'Cancel');
    function updateCounts() {
      lblExisting.replaceChildren(icon('users'), `Existing employees (${selected.size})`);
      lblNew.replaceChildren(icon('plus'), `New joiners (${joiners.length})`);
      summary.textContent = `${fmt.plural(selected.size, 'existing employee')} + ${fmt.plural(joiners.length, 'new joiner')}`;
    }

    const d = openDialog({
      title: creating ? 'New group' : `Add members to ${group.name}`, wide: true, iconName: creating ? 'users' : 'plus',
      body: h('div', { class: 'form-grid' }, errBox,
        creating ? h('div', { class: 'form-row' },
          field({ label: 'Group name', input: gName, required: true, hint: '2–80 characters' }),
          field({ label: 'Description', input: gDesc })) : null,
        tabs, existingPanel, newPanel),
      actions: [summary, cancel, save],
    });
    d.dlg.classList.add('dialog-xl');
    showTab(); drawSelected(); search();
    cancel.addEventListener('click', d.close);
    d.dlg.addEventListener('close', () => resolve(done));
    (creating ? gName : startTab === 'new' ? null : nameSearch)?.focus();
    if (startTab === 'new' && !joiners.length) addJoiner().el.querySelector('input').focus();

    save.addEventListener('click', () => withBusy(save, async () => {
      clear(errBox);
      joiners.forEach((j) => j.clearError());
      if (creating) {
        setFieldError(gName, '');
        if (gName.value.trim().length < 2) { setFieldError(gName, 'Give the group a name (2–80 characters).'); gName.focus(); return; }
      }
      if (!creating && !selected.size && !joiners.length) { errBox.append(alertBox('warn', null, 'Choose at least one person or add a new joiner.')); return; }
      for (const j of joiners) {
        const bad = j.validate();
        if (bad) { tabNew.checked = true; showTab(); bad.focus(); return; }
      }
      const body = { employeeIds: [...selected.keys()], newMembers: joiners.map((j) => j.value()) };
      try {
        const r = creating
          ? await post('/groups', { name: gName.value, description: gDesc.value.trim(), ...body })
          : await post(`/groups/${group.id}/members`, body);
        done = r;
        d.close();
        const parts = [];
        if (r.added) parts.push(fmt.plural(r.added, 'existing employee'));
        if (r.created) parts.push(fmt.plural(r.created, 'new joiner'));
        toast(`${creating ? `Created "${gName.value.trim()}"` : 'Saved'}${parts.length ? ` with ${parts.join(' and ')}` : ''}.${r.already?.length ? ` Already in the group: ${r.already.join(', ')}.` : ''}`, 'success');
      } catch (err) {
        if (err.data?.field === 'newMembers' && Number.isInteger(err.data.row) && joiners[err.data.row]) {
          tabNew.checked = true; showTab();
          joiners[err.data.row].showError(err.message);
        } else if (err.data?.field === 'name' && creating) { setFieldError(gName, err.message); gName.focus(); }
        else errBox.append(alertBox('danger', "Couldn't save", err.message));
      }
    }, 'Saving…'));
  });
}

/** Save people chosen elsewhere (e.g. skill search) into a new or existing group. */
export async function openSaveToGroupDialog({ meta, people }) {
  let groups = [];
  try { groups = (await api('/groups')).items; } catch { groups = []; }
  if (!groups.length) return openMemberDialog({ meta, preselected: people });
  return new Promise((resolve) => {
    let done = null;
    let chained = false;
    const rn = nextId('save');
    const optNew = h('input', { type: 'radio', name: rn, id: `${rn}-n`, checked: true });
    const optOld = h('input', { type: 'radio', name: rn, id: `${rn}-o` });
    const sel = h('select', { class: 'select' }, groups.map((g) => h('option', { value: g.id }, `${g.name} (${g.members})`)));
    const errBox = h('div', { 'aria-live': 'assertive' });
    const go = h('button', { class: 'btn btn-primary', type: 'button' }, 'Continue');
    const cancel = h('button', { class: 'btn btn-secondary', type: 'button' }, 'Cancel');
    const d = openDialog({
      title: `Save ${fmt.plural(people.length, 'person', 'people')} to a group`, iconName: 'users',
      body: h('div', { class: 'form-grid' }, errBox,
        h('div', { class: 'chips' }, people.slice(0, 12).map((p) => h('span', { class: 'chip' }, p.name)), people.length > 12 ? h('span', { class: 'chip chip-more' }, `+${people.length - 12}`) : null),
        h('label', { class: 'check', for: optNew.id }, optNew, 'Create a new group'),
        h('label', { class: 'check', for: optOld.id }, optOld, 'Add to an existing group'),
        field({ label: 'Existing group', input: sel })),
      actions: [cancel, go],
    });
    const sync = () => { sel.disabled = !optOld.checked; };
    optNew.addEventListener('change', sync); optOld.addEventListener('change', sync); sync();
    cancel.addEventListener('click', d.close);
    d.dlg.addEventListener('close', () => { if (!chained) resolve(done); });
    go.addEventListener('click', () => withBusy(go, async () => {
      if (optNew.checked) {
        chained = true;
        d.close();
        resolve(await openMemberDialog({ meta, preselected: people }));
        return;
      }
      try {
        const g = groups.find((x) => String(x.id) === sel.value);
        const r = await post(`/groups/${g.id}/members`, { employeeIds: people.map((p) => p.id) });
        done = { ...r, id: g.id };
        d.close();
        toast(`Added ${fmt.plural(r.added, 'person', 'people')} to "${g.name}".${r.already.length ? ` Already there: ${r.already.join(', ')}.` : ''}`, 'success');
      } catch (err) { clear(errBox).append(alertBox('danger', null, err.message)); }
    }, 'Saving…'));
  });
}
