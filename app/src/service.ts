import { db, getSetting } from './db';
import type {
  DayType, Difficulty, Exercise, ExternalFactor, Gym, Mode, Session, SetLog, StrengthEstimate, Template,
} from './types';
import { calibrationFactor, CALIBRATION_END, isCalibrationDate, RIR_TARGETS } from './logic/strength';
import { buildPlan, type PlannedItem } from './logic/plan';
import { computeUpdates, estKey, finalWorkingSets, type EstimateChange } from './logic/updates';

export const uid = () => crypto.randomUUID();

export const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export interface Catalog {
  byId: Map<string, Exercise>;
  gyms: Gym[];
  templates: Map<DayType, Template>;
}

export async function loadCatalog(): Promise<Catalog> {
  const [exercises, gyms, templates] = await Promise.all([
    db.exercises.toArray(), db.gyms.toArray(), db.templates.toArray(),
  ]);
  return {
    byId: new Map(exercises.map((e) => [e.id, e])),
    gyms,
    templates: new Map(templates.map((t) => [t.day_type, t])),
  };
}

/** Estimates that apply at a gym: lb/bw lifts are gym-agnostic, pin lifts are per gym. */
const appliesAt = (est: StrengthEstimate, ex: Exercise, gymId: string) =>
  ex.unit === 'pin' ? est.gym_id === gymId : est.gym_id === null;

/** Latest estimate per exercise + straps (see estKey) for a gym, optionally filtered by source. */
export async function estimatesAt(gymId: string, byId: Map<string, Exercise>, source?: StrengthEstimate['source']) {
  const all = await db.estimates.toArray();
  const out = new Map<string, StrengthEstimate>();
  for (const est of all) {
    const ex = byId.get(est.exercise_id);
    if (!ex || !appliesAt(est, ex, gymId) || (source && est.source !== source)) continue;
    const k = estKey(est.exercise_id, est.strapped);
    const cur = out.get(k);
    if (!cur || est.as_of > cur.as_of) out.set(k, est);
  }
  return out;
}

export async function planFor(session: Session, cat: Catalog): Promise<PlannedItem[]> {
  const gym = cat.gyms.find((g) => g.id === session.gym_id);
  const tpl = cat.templates.get(session.day_type);
  if (!gym || !tpl) return [];
  const latest = await estimatesAt(gym.id, cat.byId);
  const lastStraps = await getSetting<Record<string, boolean>>('straps_last', {});
  return buildPlan(tpl, {
    gym,
    bodyweight: session.bodyweight ?? (await getSetting('bodyweight', 182)),
    difficulty: session.difficulty,
    calibration: isCalibrationDate(session.date),
    mode: session.mode,
    byId: cat.byId,
    // No strapped estimate yet → the unstrapped one is a safe floor (straps only help).
    e1rmFor: (ex, strapped) =>
      latest.get(estKey(ex.id, strapped))?.e1rm ?? (strapped ? latest.get(estKey(ex.id, false))?.e1rm : undefined),
    strappedFor: (ex) => session.straps?.[ex.id] ?? lastStraps[ex.id] ?? !!ex.straps_default,
    overrides: session.overrides,
  });
}

export async function startSession(p: {
  gym_id: string; day_type: DayType; mode: Mode; difficulty: Difficulty; bodyweight: number;
}): Promise<Session> {
  const session: Session = {
    id: uid(),
    date: todayLocal(),
    gym_id: p.gym_id,
    day_type: p.day_type,
    mode: p.mode,
    difficulty: p.difficulty,
    rir_target: RIR_TARGETS[p.difficulty],
    started_at: new Date().toISOString(),
    ended_at: null,
    bodyweight: p.bodyweight,
    notes: '',
    overrides: {},
    straps: {},
  };
  await db.sessions.put(session);
  await db.settings.put({ key: 'active_session', value: session.id });
  return session;
}

export const sessionSets = (sessionId: string) =>
  db.sets.where('session_id').equals(sessionId).sortBy('logged_at');

export async function logSet(session: Session, ex: Exercise, v: {
  weight: number; reps: number; rir: number | null; is_warmup: boolean; notes: string; strapped: boolean;
}): Promise<SetLog> {
  const now = new Date();
  const existing = await sessionSets(session.id);
  const prev = existing[existing.length - 1];
  const set: SetLog = {
    id: uid(),
    session_id: session.id,
    exercise_id: ex.id,
    set_no: existing.filter((s) => s.exercise_id === ex.id).length + 1,
    is_warmup: v.is_warmup,
    weight: v.weight,
    unit: ex.unit,
    reps: v.reps,
    rir: v.rir,
    rest_sec: null,
    notes: v.notes,
    logged_at: now.toISOString(),
    ...(ex.strappable && v.strapped ? { strapped: true } : {}),
  };
  await db.transaction('rw', db.sets, async () => {
    if (prev && prev.rest_sec === null) {
      await db.sets.update(prev.id, { rest_sec: Math.round((now.getTime() - Date.parse(prev.logged_at)) / 1000) });
    }
    await db.sets.put(set);
  });
  if (ex.strappable) {
    const last = await getSetting<Record<string, boolean>>('straps_last', {});
    await db.settings.put({ key: 'straps_last', value: { ...last, [ex.id]: v.strapped } });
  }
  return set;
}

export const deleteSet = (id: string) => db.sets.delete(id);

export async function finishSession(session: Session, cat: Catalog): Promise<EstimateChange[]> {
  const sets = await sessionSets(session.id);
  const [latest, baselines] = await Promise.all([
    estimatesAt(session.gym_id, cat.byId),
    estimatesAt(session.gym_id, cat.byId, 'baseline'),
  ]);

  // Final-set RIR factors from earlier finished calibration sessions at this gym context.
  const priorSessions = (await db.sessions.where('date').below(CALIBRATION_END).toArray())
    .filter((s) => s.id !== session.id && s.ended_at);
  const factors = new Map<string, number[]>();
  const addFactor = (k: string, f: number) => factors.set(k, [...(factors.get(k) ?? []), f]);
  for (const s of priorSessions) {
    for (const [k, final] of finalWorkingSets(await sessionSets(s.id))) {
      const ex = cat.byId.get(final.exercise_id);
      if (!ex || final.rir === null || (ex.unit === 'pin' && s.gym_id !== session.gym_id)) continue;
      addFactor(k, calibrationFactor(final.rir));
    }
  }
  // Ratings from sessions logged outside the app (seeded from lift-baseline.md).
  for (const f of await getSetting<ExternalFactor[]>('external_factors', [])) {
    const ex = cat.byId.get(f.exercise_id);
    if (!ex || f.date >= CALIBRATION_END || (ex.unit === 'pin' && f.gym_id !== session.gym_id)) continue;
    addFactor(estKey(f.exercise_id, f.strapped), f.factor);
  }

  const changes = computeUpdates({
    session,
    sets,
    byId: cat.byId,
    bodyweight: session.bodyweight ?? (await getSetting('bodyweight', 182)),
    latest: (ex, strapped) => latest.get(estKey(ex.id, strapped)),
    baseline: (ex, strapped) => baselines.get(estKey(ex.id, strapped)),
    priorFactors: (ex, strapped) => factors.get(estKey(ex.id, strapped)) ?? [],
    newId: uid,
  });

  await db.transaction('rw', [db.estimates, db.sessions, db.settings], async () => {
    await db.estimates.bulkPut(changes.map((c) => c.estimate));
    await db.sessions.update(session.id, { ended_at: new Date().toISOString(), notes: session.notes });
    await db.settings.delete('active_session');
  });
  return changes;
}

export async function discardSession(session: Session) {
  await db.transaction('rw', [db.sets, db.sessions, db.settings], async () => {
    await db.sets.where('session_id').equals(session.id).delete();
    await db.sessions.delete(session.id);
    await db.settings.delete('active_session');
  });
}

export async function setStraps(session: Session, exerciseId: string, on: boolean): Promise<Session> {
  const next = { ...session, straps: { ...session.straps, [exerciseId]: on } };
  await db.sessions.put(next);
  return next;
}
