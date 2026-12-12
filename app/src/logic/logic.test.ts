import { describe, expect, it } from 'vitest';
import exercises from '../../../seed/exercises.json';
import gyms from '../../../seed/gyms.json';
import templates from '../../../seed/templates.json';
import baseline from '../../../seed/baseline.json';
import type { Exercise, Gym, Session, SetLog, StrengthEstimate, Template } from '../types';
import {
  calibrated, calibrationFactor, epley, prescribe, setE1rm, smoothedUpdate, type PrescribeCtx,
} from './strength';
import { buildPlan, slotOptions } from './plan';
import { computeUpdates } from './updates';

const byId = new Map((exercises as Exercise[]).map((e) => [e.id, e]));
const gym = (gyms as Gym[])[0];
const ex = (id: string) => byId.get(id)!;
const base = new Map((baseline as StrengthEstimate[]).map((b) => [b.exercise_id, b]));
const ctx = (over: Partial<PrescribeCtx> = {}): PrescribeCtx => ({
  gym, bodyweight: 182, difficulty: 'normal', calibration: false, ...over,
});

describe('seed integrity', () => {
  it('every substitute and template id exists', () => {
    for (const e of byId.values()) for (const s of e.substitutes) expect(byId.has(s), `${e.id} → ${s}`).toBe(true);
    for (const t of templates as Template[]) for (const s of t.slots) for (const id of s.exercise_ids) expect(byId.has(id), id).toBe(true);
    for (const b of base.values()) expect(byId.has(b.exercise_id), b.exercise_id).toBe(true);
  });
  it('baseline units match the catalog', () => {
    for (const b of base.values()) expect(b.unit).toBe(ex(b.exercise_id).unit);
  });
});

describe('prescribe', () => {
  it('bench: inverse Epley, floored to plate step', () => {
    // 287 / (1 + (8 + 1.5)/30) = 218 → 215
    const p = prescribe(ex('bench_press'), 287, 8, ctx());
    expect(p.weight).toBe(215);
    expect(p.rir).toEqual([1, 2]);
  });
  it('easy day is lighter than hard day', () => {
    const easy = prescribe(ex('back_squat'), 292.5, 6, ctx({ difficulty: 'easy' })).weight!;
    const hard = prescribe(ex('back_squat'), 292.5, 6, ctx({ difficulty: 'hard' })).weight!;
    expect(easy).toBeLessThan(hard);
  });
  it('calibration uses RIR 1–2 regardless of difficulty (≈75% at 8 reps)', () => {
    const p = prescribe(ex('barbell_row'), 198, 8, ctx({ difficulty: 'hard', calibration: true }));
    expect(p.rir).toEqual([1, 2]);
    expect(p.weight).toBe(150); // matches "row 150 3×8" in the calibration plan
  });
  it('pull-ups without a dip belt prescribe reps at bodyweight', () => {
    const p = prescribe(ex('pull_up'), 279.1, 9, ctx());
    expect(p.weight).toBe(0);
    expect(p.reps).toBe(14); // 30·(279.1/182 − 1) − 1.5 = 14.5
  });
  it('pull-ups with a dip belt add load', () => {
    const p = prescribe(ex('pull_up'), 279.1, 9, ctx({ gym: { ...gym, equipment: [...gym.equipment, 'dip_belt'] } }));
    expect(p.weight).toBeGreaterThan(0);
  });
  it('cable pins round to nearest and cap at stack', () => {
    expect(prescribe(ex('face_pull'), 13.5, 16, ctx()).weight).toBe(9); // 13.5 / 1.583 = 8.5
    const capped = prescribe(ex('face_pull'), 60, 16, ctx());
    expect(capped.weight).toBe(gym.cable_pins);
    expect(capped.reps).toBeGreaterThan(16);
  });
  it('no estimate → weight null with a note', () => {
    const p = prescribe(ex('barbell_glute_bridge'), undefined, 12, ctx());
    expect(p.weight).toBeNull();
    expect(p.note).toBeTruthy();
  });
});

describe('estimates', () => {
  it('setE1rm adds bodyweight for bw lifts', () => {
    expect(setE1rm({ weight: 0, reps: 16, rir: 0 }, ex('pull_up'), 182)).toBeCloseTo(epley(182, 16));
  });
  it('smoothed update is capped at ±7.5%', () => {
    expect(smoothedUpdate(200, 400)).toBeCloseTo(215);
    expect(smoothedUpdate(200, 100)).toBeCloseTo(185);
    expect(smoothedUpdate(200, 210)).toBeCloseTo(203);
    expect(smoothedUpdate(undefined, 210)).toBe(210);
  });
  it('calibration rule matches CLAUDE.md', () => {
    expect([0, 1, 2, 3, 4, 5, 7].map(calibrationFactor)).toEqual([0.95, 1, 1, 1.05, 1.05, 1.1, 1.1]);
    expect(calibrated(200, [1.05, 0.95, 1.1])).toBeCloseTo(206.67, 1);
  });
});

describe('plan', () => {
  const tpl = (d: string) => (templates as Template[]).find((t) => t.day_type === d)!;
  const planCtx = (mode: 'short' | 'normal' | 'long') => ({
    ...ctx(), mode, byId, e1rmFor: (e: Exercise) => base.get(e.id)?.e1rm,
  });

  it('hip thrust is swapped out at a gym without a hip-thrust bench', () => {
    const slot = tpl('legs').slots.find((s) => s.role === 'Glutes')!;
    const opts = slotOptions(slot, gym, byId).map((e) => e.id);
    expect(opts[0]).toBe('barbell_glute_bridge');
    expect(opts).not.toContain('hip_thrust');
  });
  it('short < normal < long in exercises per day', () => {
    for (const d of ['push', 'pull', 'legs']) {
      const n = (m: 'short' | 'normal' | 'long') => buildPlan(tpl(d), planCtx(m)).length;
      expect(n('short')).toBeLessThan(n('normal'));
      expect(n('normal')).toBeLessThan(n('long'));
    }
  });
  it('swap override picks the chosen option', () => {
    const plan = buildPlan(tpl('pull'), { ...planCtx('normal'), overrides: { 'Vertical pull': 'chin_up' } });
    expect(plan.find((p) => p.slot.role === 'Vertical pull')!.exercise.id).toBe('chin_up');
  });
});

describe('computeUpdates', () => {
  const session = (date: string): Session => ({
    id: 's1', date, gym_id: gym.id, day_type: 'push', mode: 'normal', difficulty: 'normal',
    rir_target: [1, 2], started_at: '', ended_at: null, bodyweight: 182, notes: '',
  });
  const set = (n: number, weight: number, reps: number, rir: number): SetLog => ({
    id: `x${n}`, session_id: 's1', exercise_id: 'bench_press', set_no: n, is_warmup: false,
    weight, unit: 'lb', reps, rir, rest_sec: null, notes: '', logged_at: '',
  });
  const run = (date: string, sets: SetLog[], prior: number[] = []) =>
    computeUpdates({
      session: session(date), sets, byId, bodyweight: 182,
      latest: (e) => base.get(e.id), baseline: (e) => base.get(e.id),
      priorFactors: () => prior, newId: () => 'new',
    })[0];

  it('calibration: final-set RIR 3–4 → baseline +5%', () => {
    const c = run('2026-12-15', [set(1, 205, 8, 4), set(2, 205, 8, 3)]);
    expect(c.estimate.source).toBe('calibration');
    expect(c.after).toBeCloseTo(287 * 1.05, 0);
  });
  it('calibration averages with earlier sessions', () => {
    const c = run('2026-12-18', [set(1, 205, 8, 0)], [1.05]);
    expect(c.after).toBeCloseTo(287, 0); // mean(1.05, 0.95) = 1.0
  });
  it('after calibration: smoothed update from best set', () => {
    const c = run('2027-01-05', [set(1, 225, 8, 1)]); // 225·(1+9/30) = 292.5
    expect(c.estimate.source).toBe('logged');
    expect(c.after).toBeCloseTo(0.7 * 287 + 0.3 * 292.5, 0);
  });
});
