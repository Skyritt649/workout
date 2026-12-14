import { useState } from 'preact/hooks';
import { exportAll, getSetting, importAll } from '../db';
import { estimatesAt, todayLocal, type Catalog } from '../service';
import type { ExportFile } from '../types';
import { useAsync } from './hooks';
import { estKey } from '../logic/updates';

export function DataView({ cat, onImported }: { cat: Catalog; onImported: () => void }) {
  const [msg, setMsg] = useState('');
  const data = useAsync(async () => {
    const gymId = await getSetting<string>('gym_id', cat.gyms[0]?.id ?? '');
    return { gymId, est: await estimatesAt(gymId, cat.byId) };
  }, []);

  const doExport = async () => {
    const json = JSON.stringify(await exportAll(), null, 1);
    const name = `workout-${todayLocal()}.json`;
    const file = new File([json], name, { type: 'application/json' });
    // Phone: share sheet → save to OneDrive /Workout/exports. Desktop: download.
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        setMsg(`Shared ${name}`);
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg(`Downloaded ${name}`);
  };

  const doImport = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as ExportFile;
      await importAll(parsed);
      setMsg(`Imported ${parsed.sessions.length} sessions, ${parsed.sets.length} sets (merged by id).`);
      onImported();
    } catch (err) {
      setMsg(`Import failed: ${(err as Error).message}`);
    }
  };

  const rows = data ? [...cat.byId.values()]
    .flatMap((ex) => (ex.strappable ? [false, true] : [false]).map((strapped) => ({ ex, strapped, est: data.est.get(estKey(ex.id, strapped)) })))
    .sort((a, b) => a.ex.day_types[0].localeCompare(b.ex.day_types[0]) || a.ex.name.localeCompare(b.ex.name)) : [];

  return (
    <section>
      <h3>Backup & sync</h3>
      <button class="primary" onClick={doExport}>Export JSON</button>
      <label class="filebtn">Import JSON<input type="file" accept="application/json,.json" onChange={doImport} /></label>
      {msg && <p class="muted small">{msg}</p>}

      <h3>Current e1RM ({cat.gyms.find((g) => g.id === data?.gymId)?.name ?? '…'})</h3>
      <table>
        <thead><tr><th>Lift</th><th>e1RM</th><th>Source</th></tr></thead>
        <tbody>
          {rows.map(({ ex, strapped, est }) => (
            <tr key={estKey(ex.id, strapped)}>
              <td>{ex.name}{ex.strappable && <span class="tag">{strapped ? 'strapped' : 'no straps'}</span>} <span class="muted small">{ex.day_types.join('/')}</span></td>
              <td>{est ? `${est.e1rm} ${ex.unit === 'pin' ? 'pin' : 'lb'}` : '—'}</td>
              <td class="muted small">{est ? `${est.source} ${est.as_of.slice(0, 10)}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="muted small">bw lifts show total load (bodyweight share + added).</p>
    </section>
  );
}
