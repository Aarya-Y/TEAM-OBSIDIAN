'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  scoreCandidate, skillMatch, ineligibilityReasons, compareCandidates, WEIGHTS, EXPERIENCE_CAP,
} = require('../src/services/scoring');

const levels = (o) => new Map(Object.entries(o));

test('weights are 50% skills, 30% capacity, 20% experience', () => {
  assert.deepEqual({ ...WEIGHTS }, { skill: 0.5, capacity: 0.3, experience: 0.2 });
  assert.equal(EXPERIENCE_CAP, 15);
});

test('a perfect candidate scores 100', () => {
  const s = scoreCandidate({ required: ['React', 'SQL'], levels: levels({ React: 5, SQL: 5 }), workload: 0, experience: 15 });
  assert.equal(s.total, 100);
  assert.deepEqual([s.skill, s.capacity, s.experience], [50, 30, 20]);
});

test('each component contributes exactly its weight', () => {
  assert.equal(scoreCandidate({ required: ['React'], levels: levels({ React: 5 }), workload: 100, experience: 0 }).total, 50);
  assert.equal(scoreCandidate({ required: ['React'], levels: levels({}), workload: 0, experience: 0 }).total, 30);
  assert.equal(scoreCandidate({ required: ['React'], levels: levels({}), workload: 100, experience: 15 }).total, 20);
});

test('skill match is weighted by level and missing skills count as zero', () => {
  assert.equal(skillMatch(['A', 'B'], levels({ A: 5, B: 5 })), 1);
  assert.equal(skillMatch(['A', 'B'], levels({ A: 5 })), 0.5);
  assert.equal(skillMatch(['A'], levels({ A: 3 })), 0.6);
  const expert = scoreCandidate({ required: ['A'], levels: levels({ A: 5 }), workload: 50, experience: 5 });
  const novice = scoreCandidate({ required: ['A'], levels: levels({ A: 1 }), workload: 50, experience: 5 });
  assert.ok(expert.raw > novice.raw);
});

test('experience is capped at 15 years', () => {
  const at15 = scoreCandidate({ required: ['A'], levels: levels({ A: 3 }), workload: 20, experience: 15 });
  const at30 = scoreCandidate({ required: ['A'], levels: levels({ A: 3 }), workload: 20, experience: 30 });
  assert.equal(at15.raw, at30.raw);
});

test('free capacity scales linearly with workload', () => {
  const s = scoreCandidate({ required: ['A'], levels: levels({}), workload: 40, experience: 0 });
  assert.equal(s.capacity, 18); // 0.3 × 60%
});

test('filters: too little capacity, too little experience, or none of the skills', () => {
  const task = { workloadPct: 30, minExp: 3 };
  assert.deepEqual(ineligibilityReasons({ required: ['A'], levels: levels({ A: 2 }), workload: 70, experience: 3 }, task), []);
  assert.deepEqual(ineligibilityReasons({ required: ['A'], levels: levels({ A: 2 }), workload: 71, experience: 3 }, task), ['capacity']);
  assert.deepEqual(ineligibilityReasons({ required: ['A'], levels: levels({ A: 2 }), workload: 0, experience: 2 }, task), ['experience']);
  assert.deepEqual(ineligibilityReasons({ required: ['A', 'B'], levels: levels({ C: 5 }), workload: 0, experience: 9 }, task), ['skills']);
});

test('ranking order is deterministic: score, then experience, then id', () => {
  const list = [
    { id: 3, rawScore: 70, experience: 5 },
    { id: 1, rawScore: 80, experience: 2 },
    { id: 2, rawScore: 70, experience: 9 },
    { id: 4, rawScore: 70, experience: 5 },
  ].sort(compareCandidates);
  assert.deepEqual(list.map((c) => c.id), [1, 2, 3, 4]);
});
