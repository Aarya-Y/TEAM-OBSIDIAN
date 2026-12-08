import { h, clear } from './core/dom.js';
import { api, post } from './core/api.js';
import { alertBox, setFieldError, clearFormErrors, withBusy } from './core/ui.js';

const $ = (sel) => document.querySelector(sel);

// Already signed in? Go straight to the app.
api('/auth/me').then(() => location.replace('/app')).catch(() => {});

// ------------------------------------------------------------------ tabs (keyboard accessible)
const tabs = [$('#tab-login'), $('#tab-register')];
function selectTab(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  }
}
for (const t of tabs) {
  t.addEventListener('click', () => selectTab(t));
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = tabs[(tabs.indexOf(t) + 1) % tabs.length];
    selectTab(next);
    next.focus();
  });
}
if (location.hash === '#register') selectTab(tabs[1]);

// ------------------------------------------------------------------ meta: departments + demo hints
api('/meta').then((meta) => {
  const sel = $('#reg-dept');
  const titleSel = $('#reg-title');
  for (const d of meta.departments) sel.append(h('option', { value: d.name }, d.name));
  for (const l of meta.locations) $('#reg-location').append(h('option', { value: l, selected: l === 'Chennai' }, l));
  sel.addEventListener('change', () => {
    const dept = meta.departments.find((d) => d.name === sel.value);
    clear(titleSel).append(h('option', { value: '' }, dept ? 'Choose…' : 'Choose a department first'),
      (dept?.titles || []).map((t) => h('option', { value: t }, t)));
    titleSel.disabled = !dept;
  });
  if (meta.demo && meta.demo.length) renderDemo(meta.demo);
}).catch(() => {
  $('#register-alert').append(alertBox('warn', 'Some options could not load.', 'Check your connection and reload the page.'));
});

function renderDemo(list) {
  const box = $('#demo-box');
  const details = h('details', { class: 'demo' },
    h('summary', null, 'Demo accounts'),
    h('div', { class: 'demo-list' }, list.map((d) => h('div', { class: 'demo-item' },
      h('div', { class: 'who' }, h('b', null, d.label), h('span', { class: 'mono' }, d.email)),
      h('button', {
        class: 'btn btn-secondary btn-sm', type: 'button', 'aria-label': `Use the ${d.label} demo account`,
        onClick: () => {
          document.getElementById(`role-${d.role}`).checked = true;
          $('#login-email').value = d.email;
          $('#login-password').value = d.password;
          $('#login-submit').focus();
        },
      }, 'Use')))));
  box.append(details);
}

// ------------------------------------------------------------------ sign in
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const alert = clear($('#login-alert'));
  clearFormErrors(form);
  const email = $('#login-email');
  const password = $('#login-password');
  const role = form.querySelector('input[name="role"]:checked');
  let ok = true;
  if (!email.value.trim()) { setFieldError(email, 'Enter your work email.'); ok = false; }
  if (!password.value) { setFieldError(password, 'Enter your password.'); ok = false; }
  if (!ok) { form.querySelector('[aria-invalid="true"]').focus(); return; }

  await withBusy($('#login-submit'), async () => {
    try {
      await post('/auth/login', { email: email.value, password: password.value, role: role.value });
      location.replace('/app');
    } catch (err) {
      alert.append(alertBox('danger', "Couldn't sign you in", err.message));
      if (err.data?.field === 'role') document.getElementById('role-group').querySelector('input:checked')?.focus();
      else password.select();
    }
  }, 'Signing in…');
});

// ------------------------------------------------------------------ register
$('#register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const alert = clear($('#register-alert'));
  clearFormErrors(form);
  const f = {
    name: $('#reg-name'), email: $('#reg-email'), dept: $('#reg-dept'),
    experience: $('#reg-exp'), password: $('#reg-password'), jobTitle: $('#reg-title'), location: $('#reg-location'),
  };
  const errors = [];
  if (f.name.value.trim().length < 2) errors.push([f.name, 'Enter your full name.']);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value.trim())) errors.push([f.email, 'Enter a valid email address.']);
  if (!f.dept.value) errors.push([f.dept, 'Choose your department.']);
  else if (!f.jobTitle.value) errors.push([f.jobTitle, 'Choose your job title.']);
  const exp = Number(f.experience.value);
  if (f.experience.value === '' || !Number.isInteger(exp) || exp < 0 || exp > 40) errors.push([f.experience, 'Enter a whole number from 0 to 40.']);
  const pw = f.password.value;
  if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) errors.push([f.password, 'Use at least 8 characters with a letter and a number.']);
  if (errors.length) {
    for (const [el, msg] of errors) setFieldError(el, msg);
    errors[0][0].focus();
    return;
  }

  await withBusy($('#register-submit'), async () => {
    try {
      await post('/auth/register', {
        name: f.name.value, email: f.email.value, dept: f.dept.value, experience: exp, password: pw,
        jobTitle: f.jobTitle.value, location: f.location.value,
      });
      location.replace('/app#/me/skills');
    } catch (err) {
      const target = err.data?.field && f[err.data.field];
      if (target) { setFieldError(target, err.message); target.focus(); }
      alert.append(alertBox('danger', "Couldn't create your account", err.message,
        err.status === 409 ? h('p', null, h('a', { href: '#', onClick: (ev) => { ev.preventDefault(); selectTab(tabs[0]); $('#login-email').value = f.email.value; $('#login-password').focus(); } }, 'Go to sign in')) : null));
    }
  }, 'Creating account…');
});
