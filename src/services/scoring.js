'use strict';
/**
 * Candidate scoring — pure functions, no database access.
 *
 *   Score = 50% skill match (weighted by skill level)
 *         + 30% free capacity
 *         + 20% experience (capped at 15 years)
 *
 * Every component is normalised to 0..1 before weighting, so the final score is 0..100.
 */

const WEIGHTS = Object.freeze({ skill: 0.5, capacity: 0.3, experience: 0.2 });
const EXPERIENCE_CAP = 15;
const MAX_LEVEL = 5;

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const round1 = (n) => Math.round(n * 10) / 10;

/** Average of (level / 5) across required skills; a missing skill counts as 0. */
function skillMatch(required, levels) {
  if (!required.length) return 0;
  let sum = 0;
  for (const s of required) sum += (levels.get(s) || 0) / MAX_LEVEL;
  return sum / required.length;
}

function capacityFactor(workload) {
  return clamp01((100 - workload) / 100);
}

function experienceFactor(years) {
  return Math.min(Math.max(years, 0), EXPERIENCE_CAP) / EXPERIENCE_CAP;
}

/**
 * @param {{required:string[], levels:Map<string,number>, workload:number, experience:number}} c
 * @returns {{raw:number, total:number, skill:number, capacity:number, experience:number}}
 *   raw = unrounded 0..100 score used for sorting; the rest are rounded points for display.
 */
function scoreCandidate({ required, levels, workload, experience }) {
  const skill = WEIGHTS.skill * skillMatch(required, levels) * 100;
  const capacity = WEIGHTS.capacity * capacityFactor(workload) * 100;
  const exp = WEIGHTS.experience * experienceFactor(experience) * 100;
  const raw = skill + capacity + exp;
  return { raw, total: round1(raw), skill: round1(skill), capacity: round1(capacity), experience: round1(exp) };
}

/** Returns the reasons a person is filtered out (empty array = eligible). */
function ineligibilityReasons({ required, levels, workload, experience }, { workloadPct, minExp }) {
  const reasons = [];
  if (100 - workload < workloadPct) reasons.push('capacity');
  if (experience < minExp) reasons.push('experience');
  if (!required.some((s) => levels.has(s))) reasons.push('skills');
  return reasons;
}

/** Highest score first; ties broken by more experience, then lower id (deterministic). */
function compareCandidates(a, b) {
  return b.rawScore - a.rawScore || b.experience - a.experience || a.id - b.id;
}

module.exports = {
  WEIGHTS, EXPERIENCE_CAP, skillMatch, capacityFactor, experienceFactor,
  scoreCandidate, ineligibilityReasons, compareCandidates, round1,
};
