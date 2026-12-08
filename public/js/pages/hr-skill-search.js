// Skill search (HR + Admin): one search bar across all skills in the company.
// Pick exact skills (autocomplete) or press Enter on any text to search every skill containing it.
// Results can be filtered, selected and saved as a group.
import { h, icon, clear, fmt } from '../core/dom.js';
import { api, qs } from '../core/api.js';
import {
  pageHead, loadingBlock, emptyState, errorState, pager, personCell, meterRow, skillChip, alertBox,
} from '../core/ui.js';
import { skillCombo } from '../core/skill-combo.js';
import { openSaveToGroupDialog } from '../core/groups-ui.js';

function readQuery() {
  const i = location.hash.indexOf('?');
  const p = new URLSearchParams(i >= 0 ? location.hash.slice(i + 1) : '');
  return { skills: (p.get('s') || '').split('|').filter(Boolean), text: p.get('q') || '' };
}

export default async function render(root, ctx) {
  const { meta } = ctx;
  const init = readQuery();
  const st = {
    skills: init.skills.filter((s) => meta.skills.includes(s)), text: init.text, mode: 'any',
    minLevel: '', minFree: '', minExp: '', dept: '', location: '', page: 1, catDept: '',
  };
  const picked = new Map(); // id → person (selection for "save as group")

  const catalogue = await api('/skills');
  const counts = new Map(catalogue.items.map((x) => [x.skill, x.people]));

  // ---------------------------------------------------------------- search bar
  const chipsEl = h('div', { class: 'chips' });
  const combo = skillCombo({
    skills: meta.skills, counts, big: true, max: 14,
    placeholder: `Search ${meta.skills.length} skills — e.g. React, AWS, Payroll, Excel…`, label: 'Search all skills',
    exclude: () => new Set(st.skills),
    onPick: (s) => { st.text = ''; if (!st.skills.includes(s)) st.skills.push(s); st.page = 1; sync(); },
    onText: (t) => { st.text = t; st.skills = []; st.page = 1; sync(); },
  });
  const goBtn = h('button', { class: 'btn btn-primary', type: 'button', onClick: () => {
    const t = combo.input.value.trim();
    if (!t) return;
    const exact = meta.skills.find((s) => s.toLowerCase() === t.toLowerCase());
    if (exact) { if (!st.skills.includes(exact)) st.skills.push(exact); st.text = ''; } else { st.text = t; st.skills = []; }
    combo.input.value = ''; combo.close(); st.page = 1; sync();
  } }, icon('search'), 'Search');

  const modeName = 'skill-mode';
  const modeAny = h('input', { type: 'radio', name: modeName, id: 'mode-any', value: 'any', checked: true });
  const modeAll = h('input', { type: 'radio', name: modeName, id: 'mode-all', value: 'all' });
  const modeEl = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Match' },
    modeAny, h('label', { for: 'mode-any' }, 'Any skill'), modeAll, h('label', { for: 'mode-all' }, 'All skills'));
  const sel = (label, opts) => h('select', { class: 'select', 'aria-label': label }, opts.map(([v, t]) => h('option', { value: v }, t)));
  const fLevel = sel('Minimum skill level', [['', 'Any level'], ['2', 'Level 2+'], ['3', 'Level 3+'], ['4', 'Level 4+ (expert)'], ['5', 'Level 5 only']]);
  const fFree = sel('Free capacity', [['', 'Any workload'], ['1', 'Has some free time'], ['25', '25%+ free'], ['50', '50%+ free'], ['100', 'On the bench (0%)']]);
  const fExp = sel('Minimum experience', [['', 'Any experience'], ['1', '1+ years'], ['3', '3+ years'], ['5', '5+ years'], ['8', '8+ years'], ['12', '12+ years']]);
  const fDept = sel('Department', [['', 'All departments'], ...meta.departments.map((d) => [d.name, d.name])]);
  const fLoc = sel('Location', [['', 'All locations'], ...meta.locations.map((l) => [l, l])]);
  const filters = h('div', { class: 'toolbar filters' }, modeEl, fLevel, fFree, fExp, fDept, fLoc);

  const results = h('div', { class: 'stack' });
  const actionBar = h('div', { class: 'action-bar', hidden: true });

  root.append(
    pageHead({
      eyebrow: 'Recruiting', title: 'Skill search',
      text: `Search every skill across ${fmt.num(catalogue.items.reduce((a, x) => a + x.people, 0))} skill records. Pick skills from the list, or press Enter to find all skills containing your text.`,
    }),
    h('section', { class: 'card skill-search' },
      h('div', { class: 'card-body stack-sm' },
        h('div', { class: 'search-hero' }, h('div', { class: 'input-icon grow' }, icon('search'), combo.el), goBtn),
        chipsEl),
      filters),
    results, actionBar);

  // ---------------------------------------------------------------- state ↔ UI
  function drawChips() {
    clear(chipsEl);
    if (st.text) {
      chipsEl.append(h('span', { class: 'chip chip-edit chip-text' }, `Any skill containing "${st.text}"`,
        h('button', { type: 'button', class: 'chip-x', 'aria-label': 'Clear text search', onClick: () => { st.text = ''; sync(); } }, icon('x'))));
    }
    for (const s of st.skills) {
      chipsEl.append(h('span', { class: 'chip chip-edit' }, s, h('span', { class: 'lvl' }, fmt.num(counts.get(s) || 0)),
        h('button', { type: 'button', class: 'chip-x', 'aria-label': `Remove ${s}`, onClick: () => { st.skills = st.skills.filter((x) => x !== s); st.page = 1; sync(); } }, icon('x'))));
    }
    if (st.skills.length || st.text) {
      chipsEl.append(h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { st.skills = []; st.text = ''; st.page = 1; sync(); } }, 'Clear all'));
    }
    modeEl.hidden = st.skills.length < 2;
  }
  function sync() {
    const q = st.skills.length ? `?s=${encodeURIComponent(st.skills.join('|'))}` : st.text ? `?q=${encodeURIComponent(st.text)}` : '';
    history.replaceState(null, '', `#/hr/skills${q}`);
    drawChips();
    load();
  }
  modeAny.addEventListener('change', () => { st.mode = 'any'; st.page = 1; load(); });
  modeAll.addEventListener('change', () => { st.mode = 'all'; st.page = 1; load(); });
  for (const [el, key] of [[fLevel, 'minLevel'], [fFree, 'minFree'], [fExp, 'minExp'], [fDept, 'dept'], [fLoc, 'location']]) {
    el.addEventListener('change', () => { st[key] = el.value; st.page = 1; load(); });
  }

  // ---------------------------------------------------------------- selection bar
  function drawActionBar() {
    clear(actionBar);
    actionBar.hidden = picked.size === 0;
    if (!picked.size) return;
    actionBar.append(
      h('span', null, h('b', null, fmt.plural(picked.size, 'person', 'people')), ' selected'),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onClick: () => { picked.clear(); load(); } }, 'Clear selection'),
        h('button', {
          class: 'btn btn-primary btn-sm', type: 'button',
          onClick: async () => {
            const r = await openSaveToGroupDialog({ meta, people: [...picked.values()] });
            if (r) {
              picked.clear(); drawActionBar(); load();
              const gid = r.id;
              if (gid) ctx.navigate(`/hr/history/groups/${gid}`);
            }
          },
        }, icon('users'), 'Save as group')));
  }

  // ---------------------------------------------------------------- skill catalogue (no search yet)
  function drawCatalogue() {
    const deptSel = h('select', { class: 'select', 'aria-label': 'Show skills of department' },
      h('option', { value: '' }, 'All departments'), meta.departments.map((d) => h('option', { value: d.name, selected: d.name === st.catDept }, d.name)));
    const sort = h('select', { class: 'select', 'aria-label': 'Sort skills' },
      h('option', { value: 'people' }, 'Most people'), h('option', { value: 'available' }, 'Most available'),
      h('option', { value: 'scarce' }, 'Scarcest first'), h('option', { value: 'name' }, 'A–Z'));
    const grid = h('div', { class: 'skill-tiles' });
    const draw = () => {
      clear(grid);
      let items = catalogue.items.filter((x) => !st.catDept || x.departments.includes(st.catDept));
      const by = { people: (a, b) => b.people - a.people, available: (a, b) => b.available - a.available, scarce: (a, b) => a.people - b.people, name: (a, b) => a.skill.localeCompare(b.skill) }[sort.value];
      items = [...items].sort(by);
      for (const x of items) {
        const pct = x.people ? Math.round((x.available / x.people) * 100) : 0;
        grid.append(h('button', {
          type: 'button', class: 'tile', title: `${x.skill}: ${x.people} people, ${x.available} with free capacity, ${x.experts} experts (level 4–5)`,
          onClick: () => { st.skills = [x.skill]; st.text = ''; st.page = 1; sync(); },
        },
          h('span', { class: 'tile-name' }, x.skill),
          h('span', { class: 'tile-num' }, fmt.num(x.people), h('small', null, ' people')),
          h('span', { class: 'tile-meta' }, `${fmt.num(x.available)} free · ${fmt.num(x.experts)} experts · avg L${x.avgLevel}`),
          h('span', { class: 'meter' }, h('span', { style: { width: `${pct}%` } }))));
      }
      count.textContent = `${items.length} skills`;
    };
    const count = h('span', { class: 'sub' });
    deptSel.addEventListener('change', () => { st.catDept = deptSel.value; draw(); });
    sort.addEventListener('change', draw);
    draw();
    results.append(h('section', { class: 'card' },
      h('div', { class: 'card-header' }, h('h2', null, icon('grid'), 'All skills in the company'), count),
      h('div', { class: 'toolbar' }, deptSel, sort, h('span', { class: 'hint' }, 'Click a skill to see everyone who has it. The bar shows the share with free capacity.')),
      h('div', { class: 'card-body' }, grid)));
  }

  // ---------------------------------------------------------------- results
  let seq = 0;
  async function load() {
    const my = ++seq;
    clear(results);
    drawActionBar();
    if (!st.skills.length && !st.text) { drawCatalogue(); return; }
    results.append(loadingBlock('Searching skills…'));
    try {
      const data = await api(`/skills/people${qs({
        skills: st.skills.join('|'), q: st.skills.length ? '' : st.text, mode: st.mode, minLevel: st.minLevel,
        minFree: st.minFree, minExp: st.minExp, dept: st.dept, location: st.location, page: st.page, pageSize: 25,
      })}`);
      if (my !== seq || !ctx.isCurrent()) return;
      clear(results);
      if (!data.skills.length) {
        results.append(h('section', { class: 'card' }, emptyState({ iconName: 'search', title: 'No skill matches that search', text: data.message || 'Try a shorter word, e.g. "cloud" or "test".' })));
        return;
      }
      results.append(h('div', { class: 'scan-strip', role: 'status' },
        h('span', { class: 'pulse', 'aria-hidden': 'true' }),
        h('span', null, h('b', null, fmt.num(data.total)), ` ${data.total === 1 ? 'person has' : 'people have'} `,
          data.mode === 'all' && data.skills.length > 1 ? 'all of ' : data.skills.length > 1 ? 'any of ' : '',
          h('b', null, data.skills.length > 4 ? `${data.skills.length} skills` : data.skills.join(', '))),
        h('span', null, 'in ', h('b', null, `${data.scanMs} ms`))));
      if (st.text && data.skills.length > 1) {
        results.append(h('div', { class: 'chips' }, h('span', { class: 'hint' }, 'Matched skills:'),
          data.skills.map((s) => h('button', { type: 'button', class: 'chip chip-btn', onClick: () => { st.skills = [s]; st.text = ''; st.page = 1; sync(); } }, s))));
      }
      if (!data.items.length) {
        results.append(h('section', { class: 'card' }, emptyState({ iconName: 'users', title: 'Nobody matches these filters', text: 'Loosen the level, capacity, experience or location filters, or switch to "Any skill".' })));
        return;
      }
      const allBox = h('input', { type: 'checkbox', 'aria-label': 'Select everyone on this page', checked: data.items.every((p) => picked.has(p.id)) });
      allBox.addEventListener('change', () => {
        for (const p of data.items) { if (allBox.checked) picked.set(p.id, p); else picked.delete(p.id); }
        results.querySelectorAll('tbody input[type="checkbox"]').forEach((cb) => { cb.checked = allBox.checked; cb.closest('tr').classList.toggle('is-selected', allBox.checked); });
        drawActionBar();
      });
      const wanted = new Set(data.skills);
      results.append(h('section', { class: 'card' },
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'People with the searched skills'),
          h('thead', null, h('tr', null, h('th', { class: 'w-check', scope: 'col' }, allBox),
            ['Employee', 'Matched skills', 'Other skills', 'Department', 'Experience', 'Workload', 'Location'].map((c) => h('th', { scope: 'col' }, c)))),
          h('tbody', null, data.items.map((p) => {
            const cb = h('input', { type: 'checkbox', 'aria-label': `Select ${p.name}`, checked: picked.has(p.id) });
            const tr = h('tr', { class: picked.has(p.id) ? 'is-selected' : '' },
              h('td', { class: 'w-check' }, cb),
              h('td', null, personCell(p)),
              h('td', null, h('div', { class: 'chips' }, p.matched.map((s) => h('span', { class: 'chip chip-match', title: `${s.skill} — level ${s.level} of 5` }, s.skill, h('span', { class: 'lvl' }, `L${s.level}`))))),
              h('td', null, h('div', { class: 'chips' }, p.skills.filter((s) => !wanted.has(s.skill)).slice(0, 3).map(skillChip))),
              h('td', { class: 'small' }, p.dept),
              h('td', { class: 'num nowrap' }, `${p.experience} yrs`),
              h('td', null, meterRow(p.workload, { label: `${p.name} workload` })),
              h('td', { class: 'small nowrap' }, p.location || '—'));
            cb.addEventListener('change', () => {
              if (cb.checked) picked.set(p.id, p); else picked.delete(p.id);
              tr.classList.toggle('is-selected', cb.checked);
              drawActionBar();
            });
            return tr;
          })))),
        pager({ ...data, label: 'people', onChange: (pg) => { st.page = pg; load(); } })));
      drawActionBar();
    } catch (err) {
      if (my !== seq) return;
      clear(results).append(err.status === 400 ? alertBox('warn', 'Check the search', err.message) : errorState(err, load));
    }
  }

  drawChips();
  await load();
  setTimeout(() => combo.input.focus(), 0);
}
