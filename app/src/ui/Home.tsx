import { useState } from 'preact/hooks';
import { db, getSetting, setSetting } from '../db';
import { startSession, todayLocal, type Catalog } from '../service';
import type { DayType, Difficulty, Mode, Session } from '../types';
import { isCalibrationDate, RIR_TARGETS } from '../logic/strength';
import { fmtRir } from './format';
import { useAsync } from './hooks';

function Seg<T extends string>({ value, options, onChange }: { value: T; options: T[]; onChange: (v: T) => void }) {
  return (
    <div class="seg">
      {options.map((o) => (
        <button key={o} class={o === value ? 'on' : ''} onClick={() => onChange(o)}>{o}</button>
      ))}
    </div>
  );
}

export function Home({ cat, active, onStart, onResume }: {
  cat: Catalog; active?: Session; onStart: (s: Session) => void; onResume: () => void;
}) {
  const init = useAsync(async () => ({
    gym: await getSetting<string>('gym_id', cat.gyms[0]?.id ?? ''),
    bw: await getSetting<number>('bodyweight', 182),
    recent: (await db.sessions.orderBy('date').reverse().limit(6).toArray()).filter((s) => s.ended_at),
  }), []);
  const [day, setDay] = useState<DayType>('push');
  const [mode, setMode] = useState<Mode>('normal');
  const [diff, setDiff] = useState<Difficulty>('normal');
  const [gymId, setGymId] = useState<string>();
  const [bw, setBw] = useState<number>();

  if (!init) return null;
  const gym = gymId ?? init.gym;
  const bodyweight = bw ?? init.bw;
  const calibrating = isCalibrationDate(todayLocal());

  const start = async () => {
    await setSetting('gym_id', gym);
    await setSetting('bodyweight', bodyweight);
    onStart(await startSession({ gym_id: gym, day_type: day, mode, difficulty: diff, bodyweight }));
  };

  return (
    <section>
      {active && (
        <div class="card warn">
          Session in progress ({active.day_type}).{' '}
          <button class="link" onClick={onResume}>Resume</button>
        </div>
      )}
      {calibrating && (
        <div class="card note">
          Calibration phase until Jan 1: loads target RIR 1–2 (≈70–75% e1RM). Rate your final set honestly.
        </div>
      )}

      <label>Day</label>
      <Seg value={day} options={['push', 'pull', 'legs']} onChange={setDay} />
      <label>Length</label>
      <Seg value={mode} options={['short', 'normal', 'long']} onChange={setMode} />
      <label>Difficulty <span class="muted">{fmtRir(calibrating ? RIR_TARGETS.normal : RIR_TARGETS[diff])}</span></label>
      <Seg value={diff} options={['easy', 'normal', 'hard']} onChange={setDiff} />

      <div class="row2">
        <div>
          <label>Gym</label>
          <select value={gym} onChange={(e) => setGymId((e.target as HTMLSelectElement).value)}>
            {cat.gyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
        <div>
          <label>Bodyweight (lb)</label>
          <input type="number" inputMode="decimal" value={bodyweight}
            onInput={(e) => setBw(Number((e.target as HTMLInputElement).value))} />
        </div>
      </div>

      <button class="primary big" disabled={!!active} onClick={start}>Start {day} day</button>

      {init.recent.length > 0 && (
        <>
          <h3>Recent</h3>
          <ul class="list">
            {init.recent.map((s) => (
              <li key={s.id}>{s.date} · {s.day_type} · {s.mode} · {s.difficulty}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
