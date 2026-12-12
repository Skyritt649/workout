import type { Exercise, Session, SetLog, StrengthEstimate } from '../types';
import {
  calibrated, calibrationFactor, isCalibrationDate, mid, round1, setE1rm, smoothedUpdate,
} from './strength';

export interface UpdateInput {
  session: Session;
  sets: SetLog[]; // this session's sets
  byId: Map<string, Exercise>;
  bodyweight: number;
  /** Latest estimate for an exercise in the session's gym context. */
  latest: (ex: Exercise) => StrengthEstimate | undefined;
  /** Baseline estimate for an exercise in the session's gym context. */
  baseline: (ex: Exercise) => StrengthEstimate | undefined;
  /** Calibration factors from earlier calibration sessions (excludes this one). */
  priorFactors: (ex: Exercise) => number[];
  newId: () => string;
}

export interface EstimateChange {
  exercise: Exercise;
  before: number | undefined;
  after: number;
  estimate: StrengthEstimate;
}

/** Last working set per exercise (by set_no). */
export function finalWorkingSets(sets: SetLog[]): Map<string, SetLog> {
  const out = new Map<string, SetLog>();
  for (const s of sets) {
    if (s.is_warmup) continue;
    const cur = out.get(s.exercise_id);
    if (!cur || s.set_no > cur.set_no) out.set(s.exercise_id, s);
  }
  return out;
}

export function computeUpdates(input: UpdateInput): EstimateChange[] {
  const { session, byId, bodyweight } = input;
  const working = input.sets.filter((s) => !s.is_warmup && s.reps > 0);
  const byExercise = new Map<string, SetLog[]>();
  for (const s of working) byExercise.set(s.exercise_id, [...(byExercise.get(s.exercise_id) ?? []), s]);
  const finals = finalWorkingSets(working);
  const now = new Date().toISOString();
  const changes: EstimateChange[] = [];

  for (const [exId, sets] of byExercise) {
    const ex = byId.get(exId);
    if (!ex) continue;
    const before = input.latest(ex)?.e1rm;
    const base = input.baseline(ex);
    const final = finals.get(exId)!;
    let after: number;
    let source: StrengthEstimate['source'];

    if (isCalibrationDate(session.date) && base && final.rir !== null) {
      after = calibrated(base.e1rm, [...input.priorFactors(ex), calibrationFactor(final.rir)]);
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
      exercise_id: exId,
      gym_id: ex.unit === 'pin' ? session.gym_id : null,
      e1rm: after,
      unit: ex.unit,
      as_of: now,
      source,
    };
    changes.push({ exercise: ex, before, after, estimate });
  }
  return changes;
}
