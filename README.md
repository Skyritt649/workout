# Workout app

An offline phone PWA. It prescribes lifts from per-lift e1RM and an RIR target, logs sets, and exports JSON for a life-tracker spreadsheet. Logs stay on the device.

## Layout
```
app/      PWA (Vite + Preact + TypeScript + Dexie)
seed/     catalog, gyms, templates, baseline e1RMs (shared by the app and the Python tools)
tools/    build_baseline.py (lift-baseline.md → seed/baseline.json), sync_tracker.py (export → tracker)
exports/  save phone exports here (OneDrive-synced)
```

## Commands (from `app/`)
```powershell
npm run dev        # http://localhost:5173
npm test           # logic tests (Vitest)
npm run build      # typecheck + production build into app/dist
```

## Tracker sync (from the project root)
```powershell
python tools/sync_tracker.py --dry-run
python tools/sync_tracker.py --tracker "<path to 2027 tracker>.xlsx" --sheet Physical
```
The sync upserts one row per date, so re-running it is safe. It writes a `.bak` of the tracker before saving, and the tracker must be closed in Excel.

## Changing seed data
Edit `seed/*.json`, then bump `SEED_VERSION` in `app/src/db.ts`. The catalog, gyms and templates re-seed on the next load, and logs and estimates are left alone.
Baseline e1RMs are regenerated with `python tools/build_baseline.py`.

## Hosting
`.github/workflows/deploy.yml` tests, builds and deploys `app/dist` to GitHub Pages on every push to `main`.
