// Accessible skill search box (ARIA 1.2 combobox): type to see matching skills from the whole
// catalogue, arrow keys to move, Enter to pick. Enter on free text calls onText (search "contains").
import { h, clear, nextId, fmt } from './dom.js';

function rank(skills, q, exclude) {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  const starts = [];
  const words = [];
  const has = [];
  for (const s of skills) {
    if (exclude.has(s)) continue;
    const l = s.toLowerCase();
    if (l.startsWith(t)) starts.push(s);
    else if (l.split(/[\s/&().-]+/).some((w) => w.startsWith(t))) words.push(s);
    else if (l.includes(t)) has.push(s);
  }
  return [...starts, ...words, ...has];
}

function highlighted(text, q) {
  const i = text.toLowerCase().indexOf(q.trim().toLowerCase());
  if (i < 0 || !q.trim()) return [text];
  const n = q.trim().length;
  return [text.slice(0, i), h('mark', null, text.slice(i, i + n)), text.slice(i + n)];
}

/**
 * @param {object} o
 * @param {string[]} o.skills         catalogue
 * @param {(s:string)=>void} o.onPick called with an exact skill name
 * @param {(t:string)=>void} [o.onText] Enter on text that isn't picked from the list
 * @param {()=>Set<string>} [o.exclude] skills already chosen (hidden from suggestions)
 * @param {Map<string,number>} [o.counts] optional head-count per skill, shown beside each option
 */
export function skillCombo({ skills, onPick, onText, exclude = () => new Set(), counts = null, placeholder = 'Search skills…', label = 'Search skills', max = 12, big = false }) {
  const listId = nextId('combo-list');
  const input = h('input', {
    class: `input${big ? ' input-lg' : ''}`, type: 'search', placeholder, autocomplete: 'off', spellcheck: 'false',
    role: 'combobox', 'aria-label': label, 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId,
  });
  const list = h('ul', { class: 'combo-list', id: listId, role: 'listbox', 'aria-label': 'Matching skills', hidden: true });
  const status = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  let options = [];
  let active = -1;
  let cnt = counts;

  const close = () => {
    list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
  };
  const setActive = (i) => {
    active = i;
    [...list.children].forEach((li, k) => li.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    if (i >= 0 && list.children[i]) {
      input.setAttribute('aria-activedescendant', list.children[i].id);
      list.children[i].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const pick = (s) => { onPick(s); input.value = ''; close(); input.focus(); };

  const open = () => {
    const q = input.value;
    const all = rank(skills, q, exclude());
    options = all.slice(0, max);
    clear(list);
    if (!q.trim()) { close(); status.textContent = ''; return; }
    if (!options.length) {
      list.append(h('li', { class: 'combo-empty', role: 'option', 'aria-disabled': 'true', id: `${listId}-none` },
        onText ? `No skill named "${q.trim()}". Press Enter to search every skill containing it.` : 'No matching skill.'));
    }
    options.forEach((s, i) => {
      const li = h('li', { id: `${listId}-${i}`, role: 'option', class: 'combo-opt', 'aria-selected': 'false' },
        h('span', { class: 'combo-name' }, highlighted(s, q)),
        cnt && cnt.has(s) ? h('span', { class: 'combo-count' }, `${fmt.num(cnt.get(s))} people`) : null);
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(s); });
      list.append(li);
    });
    if (all.length > max) list.append(h('li', { class: 'combo-more', role: 'presentation' }, `+${all.length - max} more — keep typing or press Enter to search them all`));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    status.textContent = `${all.length} matching skill${all.length === 1 ? '' : 's'}`;
    setActive(options.length ? 0 : -1);
  };

  input.addEventListener('input', open);
  input.addEventListener('focus', () => { if (input.value.trim()) open(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) open(); else if (options.length) setActive((active + 1) % options.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (options.length) setActive(active <= 0 ? options.length - 1 : active - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const exact = skills.find((s) => s.toLowerCase() === input.value.trim().toLowerCase());
      if (!list.hidden && active >= 0 && options[active]) pick(options[active]);
      else if (exact) pick(exact);
      else if (onText && input.value.trim()) { onText(input.value.trim()); close(); }
    } else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
  });

  const el = h('div', { class: 'combo' }, input, list, status);
  return { el, input, setCounts: (m) => { cnt = m; }, close };
}
