import { useEffect, useState } from 'preact/hooks';
import { db, getSetting } from '../db';
import { loadCatalog, type Catalog } from '../service';
import type { Session } from '../types';
import type { EstimateChange } from '../logic/updates';
import { Home } from './Home';
import { SessionView } from './SessionView';
import { DataView } from './DataView';
import { Summary } from './Summary';

type View = 'home' | 'session' | 'data' | 'summary';

export function App() {
  const [cat, setCat] = useState<Catalog>();
  const [view, setView] = useState<View>('home');
  const [session, setSession] = useState<Session>();
  const [changes, setChanges] = useState<EstimateChange[]>([]);

  const reload = async () => {
    setCat(await loadCatalog());
    const activeId = await getSetting<string | null>('active_session', null);
    const active = activeId ? await db.sessions.get(activeId) : undefined;
    setSession(active);
    if (active) setView('session');
  };
  useEffect(() => { reload(); }, []);

  if (!cat) return <div class="wrap">Loading…</div>;

  return (
    <div class="wrap">
      <nav class="tabs">
        <button class={view === 'home' || view === 'summary' ? 'on' : ''} onClick={() => setView('home')}>Train</button>
        {session && <button class={view === 'session' ? 'on' : ''} onClick={() => setView('session')}>Session</button>}
        <button class={view === 'data' ? 'on' : ''} onClick={() => setView('data')}>Data</button>
      </nav>

      {view === 'home' && (
        <Home cat={cat} active={session} onStart={(s) => { setSession(s); setView('session'); }} onResume={() => setView('session')} />
      )}
      {view === 'session' && session && (
        <SessionView
          cat={cat}
          session={session}
          onChange={setSession}
          onFinish={(c) => { setChanges(c); setSession(undefined); setView('summary'); }}
          onDiscard={() => { setSession(undefined); setView('home'); }}
        />
      )}
      {view === 'summary' && <Summary changes={changes} onDone={() => setView('home')} />}
      {view === 'data' && <DataView cat={cat} onImported={reload} />}
    </div>
  );
}
