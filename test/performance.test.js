'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');

let env;
test.before(async () => { env = await startApp({ count: 30000 }); });
test.after(() => env.close());

test('ranking 30,000 profiles stays under 500 ms', async () => {
  assert.equal(env.db.get('SELECT COUNT(*) AS n FROM employees').n, 30000);
  const hr = await env.as('hr');
  const skillSets = [['Python', 'SQL'], ['React', 'Node.js', 'TypeScript'], ['AWS', 'Kubernetes', 'Terraform'], ['Excel']];
  for (const skills of skillSets) {
    const task = (await hr.post('/tasks', { title: `Perf ${skills.join(' ')}`, skills, size: 5, workloadPct: 20, minExp: 0 })).data;
    const started = performance.now();
    const r = await hr.get(`/tasks/${task.id}/candidates?limit=100`);
    const wall = performance.now() - started;
    assert.equal(r.status, 200);
    assert.equal(r.data.scanned, 30000);
    assert.ok(r.data.eligible > 100, `${skills} should have many matches`);
    assert.ok(r.data.scanMs < 500, `scan took ${r.data.scanMs} ms for ${skills}`);
    assert.ok(wall < 500, `request took ${wall.toFixed(1)} ms for ${skills}`);
  }
});
