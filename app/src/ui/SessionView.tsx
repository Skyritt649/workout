import { useState } from 'preact/hooks';
import { db } from '../db';
import {
  deleteSet, discardSession, finishSession, logSet, planFor, sessionSets, setStraps, type Catalog,
} from '../service';
import type { Session, SetLog } from '../types';
import type { PlannedItem } from '../logic/plan';
import type { EstimateChange } from '../logic/updates';
import { fmtClock, fmtLoad, fmtRir, stepFor } from './format';
import { useAsync, useElapsed } from './hooks';

export function SessionView({ cat, session, onChange, onFinish, onDiscard }: {
  cat: Catalog;
  session: Session;
  onChange: (s: Session) => void;
  onFinish: (c: EstimateChange[]) => void;
  onDiscard: () => void;
}) {
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const plan = useAsync(() => planFor(session, cat), [session, tick]);
  const sets = useAsync(() => sessionSets(session.id), [session.id, tick]);
  const lastSet = sets?.[sets.length - 1];
  const rest = useElapsed(lastSet?.logged_at);
  const [busy, setBusy] = useState(false);

  if (!plan || !sets) return null;
  const doneCount = (exId: string) => sets.filter((s) => s.exercise_id === exId && !s.is_warmup).length;
  const currentIdx = plan.findIndex((p) => doneCount(p.exercise.id) < p.sets);

  const swap = async (role: string, exId: string) => {
    const next = { ...session, overrides: { ...session.overrides, [role]: exId } };
    await db.sessions.put(next);
    onChange(next);
  };

  const finish = async () => {
    if (sets.length === 0 && !confirm('No sets logged. Finish anyway?')) return;
    setBusy(true);
    onFinish(await finishSession(session, cat));
  };

  const discard = async () => {
    if (!confirm('Discard this session and all its sets?')) return;
    await discardSession(session);
    onDiscard();
  };

  return (
    <section>
      <div class="sticky">
        <strong>{session.day_type}</strong> · {session.mode} · {session.difficulty} · {fmtRir(plan[0]?.prescription.rir ?? session.rir_target)}
        {rest !== null && <span class="rest">rest {fmtClock(rest)}</span>}
      </div>

      {plan.map((item, i) => (
        <ExerciseCard
          key={item.slot.role}
          item={item}
          current={i === currentIdx}
          sets={sets.filter((s) => s.exercise_id === item.exercise.id)}
          onSwap={(id) => swap(item.slot.role, id)}
          onStraps={async (on) => onChange(await setStraps(session, item.exercise.id, on))}
          onLog={async (v) => { await logSet(session, item.exercise, { ...v, strapped: item.strapped }); refresh(); }}
          onDelete={async (id) => { await deleteSet(id); refresh(); }}
        />
      ))}

      <label>Session notes</label>
      <textarea rows={2} value={session.notes}
        onInput={(e) => onChange({ ...session, notes: (e.target as HTMLTextAreaElement).value })}
        onBlur={() => db.sessions.update(session.id, { notes: session.notes })} />

      <button class="primary big" disabled={busy} onClick={finish}>Finish session</button>
      <button class="danger" onClick={discard}>Discard session</button>
    </section>
  );
}

function ExerciseCard({ item, current, sets, onSwap, onStraps, onLog, onDelete }: {
  item: PlannedItem;
  current: boolean;
  sets: SetLog[];
  onSwap: (id: string) => void;
  onStraps: (on: boolean) => void;
  onLog: (v: { weight: number; reps: number; rir: number | null; is_warmup: boolean; notes: string }) => Promise<void>;
  onDelete: (id: string) => void;
}) {
  const { exercise: ex, prescription: p } = item;
  const working = sets.filter((s) => !s.is_warmup);
  const last = sets[sets.length - 1];
  const [weight, setWeight] = useState<number | null>(null);
  const [reps, setReps] = useState<number | null>(null);
  const [rir, setRir] = useState<number | null>(null);
  const [warm, setWarm] = useState(false);
  const [notes, setNotes] = useState('');
  const [open, setOpen] = useState(false);

  const w = weight ?? last?.weight ?? p.weight ?? 0;
  const r = reps ?? last?.reps ?? p.reps;
  const done = working.length >= item.sets;
  const step = stepFor(ex.unit);

  const save = async () => {
    await onLog({ weight: w, reps: r, rir: warm ? null : rir, is_warmup: warm, notes });
    setRir(null); setNotes(''); setWarm(false);
  };

  return (
    <div class={`card ex ${done ? 'done' : ''} ${current ? 'current' : ''}`}>
      <div class="ex-head" onClick={() => setOpen(!open)}>
        <div>
          <div class="ex-name">{ex.name}{item.strapped && <span class="tag">strapped</span>}</div>
          <div class="muted small">{item.slot.role}{ex.focus_tags.length ? ` · ${ex.focus_tags.join(', ')}` : ''}</div>
        </div>
        <div class="rx">
          {item.sets}×{p.reps} @ {fmtLoad(p.weight, p.unit, ex)}
          <div class="muted small">{fmtRir(p.rir)} · {working.length}/{item.sets}</div>
        </div>
      </div>
      {p.note && <div class="muted small">{p.note}</div>}

      {sets.length > 0 && (
        <ol class="sets">
          {sets.map((s) => (
            <li key={s.id} class={s.is_warmup ? 'warmup' : ''}>
              {s.is_warmup ? 'W' : s.set_no}. {fmtLoad(s.weight, s.unit, ex)} × {s.reps}
              {s.rir !== null && ` @ ${s.rir} RIR`}
              {s.strapped && <span class="tag">S</span>}
              {s.rest_sec !== null && <span class="muted"> · {fmtClock(s.rest_sec)} rest</span>}
              {s.notes && <span class="muted"> · {s.notes}</span>}
              <button class="x" onClick={() => confirm('Delete set?') && onDelete(s.id)}>×</button>
            </li>
          ))}
        </ol>
      )}

      {(open || current) && (
        <div class="entry">
          {(item.options.length > 1 || ex.strappable) && (
            <div class="swaprow">
              {item.options.length > 1 && (
                <select value={ex.id} onChange={(e) => onSwap((e.target as HTMLSelectElement).value)}>
                  {item.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              )}
              {ex.strappable && (
                <button class={`chip ${item.strapped ? 'on' : ''}`} onClick={() => onStraps(!item.strapped)}>
                  Straps {item.strapped ? 'on' : 'off'}
                </button>
              )}
            </div>
          )}
          <div class="row2">
            <Stepper label={ex.unit === 'pin' ? 'Pin' : ex.unit === 'bw' ? '+lb' : 'lb'} value={w} step={step} onChange={setWeight} />
            <Stepper label="Reps" value={r} step={1} onChange={setReps} />
          </div>
          <div class="rir">
            <span class="muted small">RIR</span>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <button key={n} class={rir === n ? 'on' : ''} disabled={warm} onClick={() => setRir(n)}>{n === 5 ? '5+' : n}</button>
            ))}
          </div>
          <div class="row2">
            <label class="check"><input type="checkbox" checked={warm} onChange={() => setWarm(!warm)} /> warm-up</label>
            <input placeholder="note" value={notes} onInput={(e) => setNotes((e.target as HTMLInputElement).value)} />
          </div>
          <button class="primary" disabled={!warm && rir === null} onClick={save}>
            {!warm && rir === null ? 'Pick RIR to log' : 'Log set'}
          </button>
        </div>
      )}
    </div>
  );
}

function Stepper({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  return (
    <div class="stepper">
      <span class="muted small">{label}</span>
      <div>
        <button onClick={() => onChange(Math.max(0, value - step))}>−</button>
        <input type="number" inputMode="decimal" value={value}
          onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))} />
        <button onClick={() => onChange(value + step)}>+</button>
      </div>
    </div>
  );
}
