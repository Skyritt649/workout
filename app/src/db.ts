import Dexie, { type Table } from 'dexie';
import type {
  Exercise, ExportFile, Gym, Session, SetLog, Setting, StrengthEstimate, Template,
} from './types';
import exercisesSeed from '../../seed/exercises.json';
import gymsSeed from '../../seed/gyms.json';
import templatesSeed from '../../seed/templates.json';
import baselineSeed from '../../seed/baseline.json';
import factorsSeed from '../../seed/calibration_factors.json';

/**
 * Bump when seed/*.json changes. Catalog, gyms, templates, seeded estimates and off-app calibration
 * factors are re-applied; logged sessions, sets and in-app estimates are untouched (stable ids, and the
 * newest estimate by as_of wins).
 */
export const SEED_VERSION = 2;

export class WorkoutDB extends Dexie {
  exercises!: Table<Exercise, string>;
  gyms!: Table<Gym, string>;
  templates!: Table<Template, string>;
  estimates!: Table<StrengthEstimate, string>;
  sessions!: Table<Session, string>;
  sets!: Table<SetLog, string>;
  settings!: Table<Setting, string>;

  constructor(name = 'workout') {
    super(name);
    this.version(1).stores({
      exercises: 'id',
      gyms: 'id',
      templates: 'day_type',
      estimates: 'id, exercise_id, as_of',
      sessions: 'id, date',
      sets: 'id, session_id, exercise_id',
      settings: 'key',
    });
  }
}

export const db = new WorkoutDB();

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value });
}

export async function ensureSeeded(d: WorkoutDB = db) {
  const current = (await d.settings.get('seed_version'))?.value as number | undefined;
  if (current === SEED_VERSION) return;
  await d.transaction('rw', [d.exercises, d.gyms, d.templates, d.estimates, d.settings], async () => {
    await d.exercises.bulkPut(exercisesSeed as Exercise[]);
    await d.gyms.bulkPut(gymsSeed as Gym[]);
    await d.templates.bulkPut(templatesSeed as Template[]);
    await d.estimates.bulkPut(baselineSeed as StrengthEstimate[]);
    await d.settings.put({ key: 'external_factors', value: factorsSeed });
    if (current === undefined) {
      await d.settings.put({ key: 'bodyweight', value: 182 });
      const active = (gymsSeed as Gym[]).find((g) => g.active);
      if (active) await d.settings.put({ key: 'gym_id', value: active.id });
    }
    await d.settings.put({ key: 'seed_version', value: SEED_VERSION });
  });
}

export async function exportAll(d: WorkoutDB = db): Promise<ExportFile> {
  return {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    exercises: await d.exercises.toArray(),
    gyms: await d.gyms.toArray(),
    templates: await d.templates.toArray(),
    sessions: await d.sessions.toArray(),
    sets: await d.sets.toArray(),
    estimates: await d.estimates.toArray(),
    settings: await d.settings.toArray(),
  };
}

/** Merge by id: existing records with the same id are replaced, others kept. */
export async function importAll(file: ExportFile, d: WorkoutDB = db) {
  if (file.schema_version !== 1) throw new Error(`Unsupported schema_version ${file.schema_version}`);
  await d.transaction('rw', [d.exercises, d.gyms, d.templates, d.estimates, d.sessions, d.sets, d.settings], async () => {
    await d.exercises.bulkPut(file.exercises);
    await d.gyms.bulkPut(file.gyms);
    await d.templates.bulkPut(file.templates);
    await d.estimates.bulkPut(file.estimates);
    await d.sessions.bulkPut(file.sessions);
    await d.sets.bulkPut(file.sets);
    // Device-local settings (seed_version) stay as they are.
    await d.settings.bulkPut((file.settings ?? []).filter((s) => s.key !== 'seed_version'));
  });
}
