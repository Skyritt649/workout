import { useEffect, useState } from 'preact/hooks';

/** Run an async loader whenever deps change; returns undefined while loading. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    fn().then((v) => live && setValue(v));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

/** Seconds elapsed since an ISO timestamp, ticking every second. */
export function useElapsed(since: string | undefined): number | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return since ? Math.max(0, Math.floor((now - Date.parse(since)) / 1000)) : null;
}
