import type { Exercise, Gym, Mode, Slot, Template } from '../types';
import { mid, prescribe, type PrescribeCtx, type Prescription } from './strength';

export const gymSupports = (gym: Gym, ex: Exercise) => ex.requires.every((t) => gym.equipment.includes(t));

/** Every exercise usable at this gym for a slot: preferred ids first, then their substitutes. */
export function slotOptions(slot: Slot, gym: Gym, byId: Map<string, Exercise>): Exercise[] {
  const seen = new Set<string>();
  const out: Exercise[] = [];
  const visit = (id: string, depth: number) => {
    const ex = byId.get(id);
    if (!ex || seen.has(id)) return;
    seen.add(id);
    if (gymSupports(gym, ex)) out.push(ex);
    if (depth < 2) ex.substitutes.forEach((s) => visit(s, depth + 1));
  };
  slot.exercise_ids.forEach((id) => visit(id, 0));
  // Keep preference order: direct picks, then substitutes in the order found.
  return out;
}

export interface PlannedItem {
  slot: Slot;
  exercise: Exercise;
  options: Exercise[];
  sets: number;
  prescription: Prescription;
}

export interface PlanCtx extends PrescribeCtx {
  mode: Mode;
  byId: Map<string, Exercise>;
  /** Current e1RM for an exercise at this gym (undefined = none). */
  e1rmFor: (ex: Exercise) => number | undefined;
  /** Slot role → chosen exercise id (user swaps). */
  overrides?: Record<string, string>;
}

export function targetReps(slot: Slot, ex: Exercise) {
  const range = slot.exercise_ids.includes(ex.id) ? slot.rep_range : ex.rep_range;
  return Math.round(mid(range));
}

export function buildPlan(template: Template, ctx: PlanCtx): PlannedItem[] {
  const items: PlannedItem[] = [];
  for (const slot of template.slots) {
    const sets = slot.sets[ctx.mode];
    if (!sets) continue;
    const options = slotOptions(slot, ctx.gym, ctx.byId);
    if (options.length === 0) continue;
    const overrideId = ctx.overrides?.[slot.role];
    const exercise = options.find((o) => o.id === overrideId) ?? options[0];
    const reps = targetReps(slot, exercise);
    items.push({ slot, exercise, options, sets, prescription: prescribe(exercise, ctx.e1rmFor(exercise), reps, ctx) });
  }
  return items;
}
