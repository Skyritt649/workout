import type { EstimateChange } from '../logic/updates';

export function Summary({ changes, onDone }: { changes: EstimateChange[]; onDone: () => void }) {
  return (
    <section>
      <h2>Session saved</h2>
      {changes.length === 0 ? <p class="muted">No working sets, so no estimates changed.</p> : (
        <table>
          <thead><tr><th>Lift</th><th>e1RM</th><th>Δ</th><th></th></tr></thead>
          <tbody>
            {changes.map((c) => {
              const d = c.before === undefined ? null : c.after - c.before;
              return (
                <tr key={c.estimate.id}>
                  <td>{c.exercise.name}{c.strapped && <span class="tag">strapped</span>}</td>
                  <td>{c.after} {c.exercise.unit === 'pin' ? 'pin' : 'lb'}</td>
                  <td class={d === null ? '' : d > 0 ? 'up' : d < 0 ? 'down' : ''}>
                    {d === null ? 'new' : `${d > 0 ? '+' : ''}${Math.round(d * 10) / 10}`}
                  </td>
                  <td class="muted small">{c.estimate.source}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p class="muted small">Export from the Data tab to back up and to feed the life tracker.</p>
      <button class="primary big" onClick={onDone}>Done</button>
    </section>
  );
}
