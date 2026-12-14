import type { Exercise, Session, SetLog, StrengthEstimate } from '../types';
import {
  calibrated, calibrationFactor, isCalibrationDate, mid, round1, setE1rm, smoothedUpdate,
} from './strength';

/** Estimates key on exercise + straps: a strapped max and an unstrapped max are separate lifts. */
export const estKey = (exerciseId: string, strapped: boolean | undefined) => `${exerciseId}|${strapped ? 's' : 'u'}`;

export interface UpdateInput {
  session: Session;
  sets: SetLog[]; // this session's sets
  byId: Map<string, Exercise>;
  bodyweight: number;
  /** Latest estimate for an exercise (and straps) in the session's gym context. */
  latest: (ex: Exercise, strapped: boolean) => StrengthEstimate | undefined;
  /** Baseline estimate for an exercise (and straps) in the session's gym context. */
  baseline: (ex: Exercise, strapped: boolean) => StrengthEstimate | undefined;
  /** Calibration factors from earlier calibration sessions (excludes this one). */
  priorFactors: (ex: Exercise, strapped: boolean) => number[];
  newId: () => string;
}

export interface EstimateChange {
  exercise: Exercise;
  strapped: boolean;
  before: number | undefined;
  after: number;
  estimate: StrengthEstimate;
}

/** Last working set per exercise + straps (by set_no). */
export function finalWorkingSets(sets: SetLog[]): Map<string, SetLog> {
  const out = new Map<string, SetLog>();
  for (const s of sets) {
    if (s.is_warmup) continue;
    const k = estKey(s.exercise_id, s.strapped);
    const cur = out.get(k);
    if (!cur || s.set_no > cur.set_no) out.set(k, s);
  }
  return out;
}

export function computeUpdates(input: UpdateInput): EstimateChange[] {
  const { session, byId, bodyweight } = input;
  const working = input.sets.filter((s) => !s.is_warmup && s.reps > 0);
  const groups = new Map<string, SetLog[]>();
  for (const s of working) {
    const k = estKey(s.exercise_id, s.strapped);
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const finals = finalWorkingSets(working);
  const now = new Date().toISOString();
  const changes: EstimateChange[] = [];

  for (const [k, sets] of groups) {
    const ex = byId.get(sets[0].exercise_id);
    if (!ex) continue;
    const strapped = !!sets[0].strapped;
    const before = input.latest(ex, strapped)?.e1rm;
    const base = input.baseline(ex, strapped);
    const final = finals.get(k)!;
    let after: number;
    let source: StrengthEstimate['source'];

    if (isCalibrationDate(session.date) && base && final.rir !== null) {
      after = calibrated(base.e1rm, [...input.priorFactors(ex, strapped), calibrationFactor(final.rir)]);
      source = 'calibration';
    } else {
      const assumed = mid(session.rir_target);
      const best = Math.max(...sets.map((s) => setE1rm(s, ex, bodyweight, assumed)));
      after = smoothedUpdate(before, best);
      source = 'logged';
    }

    after = round1(after);
    const estimate: StrengthEstimate = {
      id: input.newId(),
      exercise_id: ex.id,
      gym_id: ex.unit === 'pin' ? session.gym_id : null,
      e1rm: after,
      unit: ex.unit,
      as_of: now,
      source,
      ...(strapped ? { strapped: true } : {}),
    };
    changes.push({ exercise: ex, strapped, before, after, estimate });
  }
  return changes;
}
