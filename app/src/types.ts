export type DayType = 'push' | 'pull' | 'legs';
/** lb = pounds; pin = cable stack pin number (gym-specific); bw = bodyweight (+ added lb). */
export type Unit = 'lb' | 'pin' | 'bw';
export type LoadType = 'barbell' | 'dumbbell' | 'cable' | 'bodyweight' | 'machine';
export type Tier = 'main' | 'secondary' | 'accessory';
export type Mode = 'short' | 'normal' | 'long';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type EstimateSource = 'baseline' | 'calibration' | 'logged';

export interface Exercise {
  id: string;
  name: string;
  day_types: DayType[];
  pattern: string;
  tier: Tier;
  load_type: LoadType;
  unit: Unit;
  /** DB weight is per hand; unilateral reps are per side. */
  per_side: boolean;
  /** Equipment tags the gym must have. */
  requires: string[];
  /** Ordered fallbacks when `requires` isn't met. */
  substitutes: string[];
  rep_range: [number, number];
  focus_tags: string[];
  /** For bw lifts: fraction of bodyweight moved (push-up ≈ 0.64). Default 1. */
  bw_fraction?: number;
  /** Grip-limited lift: strapped and unstrapped e1RMs are tracked separately. */
  strappable?: boolean;
  /** Straps on by default (until a set is logged either way). */
  straps_default?: boolean;
  notes?: string;
}

export interface Gym {
  id: string;
  name: string;
  active: boolean;
  equipment: string[];
  db_max: number;
  db_step: number;
  plate_step: number;
  cable_pins: number;
  notes?: string;
}

export interface Slot {
  role: string;
  /** Preference order. */
  exercise_ids: string[];
  tier: Tier;
  /** 0 = slot skipped in that mode. */
  sets: Record<Mode, number>;
  rep_range: [number, number];
}

export interface Template {
  day_type: DayType;
  slots: Slot[];
}

/**
 * e1RM per lift. `gym_id` is null for lb/bw lifts (they carry over between gyms)
 * and set for pin lifts (pins don't). For bw lifts, e1rm is total load (bodyweight × fraction + added).
 */
export interface StrengthEstimate {
  id: string;
  exercise_id: string;
  gym_id: string | null;
  e1rm: number;
  unit: Unit;
  as_of: string; // ISO datetime
  source: EstimateSource;
  /** Strapped variant of a strappable lift; absent = unstrapped. */
  strapped?: boolean;
}

/** Calibration rating from a session logged outside the app (seeded), same rule as in-app ratings. */
export interface ExternalFactor {
  exercise_id: string;
  strapped: boolean;
  gym_id: string | null;
  date: string; // YYYY-MM-DD
  factor: number;
  note?: string;
}

export interface Session {
  id: string;
  date: string; // YYYY-MM-DD (local)
  gym_id: string;
  day_type: DayType;
  mode: Mode;
  difficulty: Difficulty;
  rir_target: [number, number];
  started_at: string;
  ended_at: string | null;
  bodyweight: number | null;
  notes: string;
  /** Slot role → exercise id, for swaps made during the session. */
  overrides?: Record<string, string>;
  /** Exercise id → straps on/off, for strappable lifts. */
  straps?: Record<string, boolean>;
}

export interface SetLog {
  id: string;
  session_id: string;
  exercise_id: string;
  set_no: number;
  is_warmup: boolean;
  /** lb, pin number, or added lb for bw lifts. */
  weight: number;
  unit: Unit;
  reps: number;
  rir: number | null;
  /** Rest taken after this set (filled when the next set is saved). */
  rest_sec: number | null;
  notes: string;
  logged_at: string;
  strapped?: boolean;
}

export interface Setting {
  key: string;
  value: unknown;
}

export interface ExportFile {
  schema_version: 1;
  exported_at: string;
  exercises: Exercise[];
  gyms: Gym[];
  templates: Template[];
  sessions: Session[];
  sets: SetLog[];
  estimates: StrengthEstimate[];
  settings: Setting[];
}
