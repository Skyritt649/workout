import type { Difficulty, Exercise, Gym, SetLog, Unit } from '../types';

/** Sessions dated before this use the calibration rule instead of the smoothing update. */
export const CALIBRATION_END = '2027-01-01';

export const RIR_TARGETS: Record<Difficulty, [number, number]> = {
  easy: [3, 4],
  normal: [1, 2],
  hard: [0, 1],
};

/** Smoothing weight on the new session best, and max change per session. */
export const UPDATE_ALPHA = 0.3;
export const UPDATE_CAP = 0.075;

export const isCalibrationDate = (date: string) => date < CALIBRATION_END;

/** RIR-adjusted Epley: reps + RIR = reps to failure. */
export const epley = (load: number, reps: number, rir = 0) => load * (1 + (reps + rir) / 30);

/** Load that hits failure at `reps + rir` reps, for a given e1RM. */
export const loadFor = (e1rm: number, reps: number, rir: number) => e1rm / (1 + (reps + rir) / 30);

/** Reps doable at `load` leaving `rir` in reserve. */
export const repsAt = (e1rm: number, load: number, rir: number) =>
  Math.floor(30 * (e1rm / load - 1) - rir);

export const mid = ([a, b]: [number, number]) => (a + b) / 2;

/** Floor to a step, with 0.1 lb tolerance for e1RM rounding noise (204.99 → 205, not 200). */
const floorTo = (x: number, step: number) => Math.floor((x + 0.1) / step) * step;

export interface Prescription {
  /** lb, pin, or added lb for bw lifts; null = no estimate yet. */
  weight: number | null;
  reps: number;
  rir: [number, number];
  unit: Unit;
  note?: string;
}

export interface PrescribeCtx {
  gym: Gym;
  bodyweight: number;
  difficulty: Difficulty;
  /** During calibration, RIR target is fixed at 1–2 (≈70–75% e1RM at 8 reps). */
  calibration: boolean;
}

export function rirTarget(ctx: Pick<PrescribeCtx, 'difficulty' | 'calibration'>): [number, number] {
  return ctx.calibration ? RIR_TARGETS.normal : RIR_TARGETS[ctx.difficulty];
}

export function prescribe(ex: Exercise, e1rm: number | undefined, reps: number, ctx: PrescribeCtx): Prescription {
  const rir = rirTarget(ctx);
  const r = mid(rir);
  const base = { reps, rir, unit: ex.unit };
  if (e1rm === undefined) {
    return {
      ...base,
      weight: null,
      note: ex.unit === 'pin' ? 'No estimate at this gym: find your working pin' : 'No estimate yet: work up to target RIR',
    };
  }

  if (ex.unit === 'bw') {
    const bodyLoad = ctx.bodyweight * (ex.bw_fraction ?? 1);
    const added = loadFor(e1rm, reps, r) - bodyLoad;
    if (ctx.gym.equipment.includes('dip_belt') && added >= 5) {
      return { ...base, weight: floorTo(added, 5) };
    }
    // Can't (or needn't) add load: prescribe reps at bodyweight instead.
    return { ...base, weight: 0, reps: Math.max(1, repsAt(e1rm, bodyLoad, r)) };
  }

  if (ex.unit === 'pin') {
    const pin = Math.max(1, Math.round(loadFor(e1rm, reps, r)));
    if (pin > ctx.gym.cable_pins) {
      const max = ctx.gym.cable_pins;
      return { ...base, weight: max, reps: Math.max(reps, repsAt(e1rm, max, r)), note: 'Stack maxed: add reps' };
    }
    return { ...base, weight: pin };
  }

  // lb
  const step = ex.load_type === 'dumbbell' ? ctx.gym.db_step : ctx.gym.plate_step;
  const w = Math.max(step, floorTo(loadFor(e1rm, reps, r), step));
  if (ex.load_type === 'dumbbell' && w > ctx.gym.db_max) {
    const max = ctx.gym.db_max;
    return { ...base, weight: max, reps: Math.max(reps, repsAt(e1rm, max, r)), note: 'Heaviest DB: add reps' };
  }
  return { ...base, weight: w };
}

/** e1RM implied by one logged set. Missing RIR falls back to `assumedRir`. */
export function setE1rm(set: Pick<SetLog, 'weight' | 'reps' | 'rir'>, ex: Exercise, bodyweight: number, assumedRir = 0) {
  const load = ex.unit === 'bw' ? bodyweight * (ex.bw_fraction ?? 1) + set.weight : set.weight;
  return epley(load, set.reps, set.rir ?? assumedRir);
}

/** Post-calibration update: smooth toward the session best, capped at ±UPDATE_CAP. */
export function smoothedUpdate(old: number | undefined, sessionBest: number) {
  if (old === undefined) return sessionBest;
  const blended = (1 - UPDATE_ALPHA) * old + UPDATE_ALPHA * sessionBest;
  return Math.min(old * (1 + UPDATE_CAP), Math.max(old * (1 - UPDATE_CAP), blended));
}

/** CLAUDE.md calibration rule, keyed on final-set RIR. */
export function calibrationFactor(finalRir: number) {
  if (finalRir <= 0) return 0.95;
  if (finalRir <= 2) return 1;
  if (finalRir <= 4) return 1.05;
  return 1.1;
}

/** Calibrated e1RM = baseline × mean of per-session factors. */
export function calibrated(baseline: number, factors: number[]) {
  if (factors.length === 0) return baseline;
  return baseline * (factors.reduce((a, b) => a + b, 0) / factors.length);
}

export const round1 = (x: number) => Math.round(x * 10) / 10;
