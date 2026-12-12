import type { Exercise, Unit } from '../types';

export function fmtLoad(weight: number | null, unit: Unit, ex?: Exercise): string {
  if (weight === null) return '?';
  if (unit === 'pin') return `pin ${weight}`;
  if (unit === 'bw') return weight > 0 ? `BW+${weight}` : 'BW';
  const side = ex?.per_side && ex.load_type === 'dumbbell' ? '/hand' : '';
  return `${weight} lb${side}`;
}

export const fmtRir = ([a, b]: [number, number]) => (a === b ? `RIR ${a}` : `RIR ${a}–${b}`);

export const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

export const stepFor = (unit: Unit) => (unit === 'pin' ? 1 : 5);
