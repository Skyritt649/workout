"""Write a daily workout summary from the app's JSON export into the life tracker.

One row per date, upserted by date (re-running is safe). Columns:
  date, lifted, day_type, difficulty, mode, duration_min, working_sets,
  volume_lb, avg_rir, prs, notes

Usage:
  python tools/sync_tracker.py --tracker "path/to/2027 tracker.xlsx"            # newest export in exports/
  python tools/sync_tracker.py --tracker X.xlsx --export exports/workout-2027-01-05.json --sheet Physical
  python tools/sync_tracker.py --dry-run                                           # print rows only

Notes:
- The tracker must be closed in Excel (Windows locks open files).
- A .bak copy is written next to the tracker before each save. openpyxl drops some
  workbook features (e.g. pivot caches, some charts) on save, so check the first sync
  against the backup.
- volume_lb counts lb lifts only (cable pins aren't pounds); per-side DB lifts count both sides.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COLUMNS = ["date", "lifted", "day_type", "difficulty", "mode", "duration_min",
           "working_sets", "volume_lb", "avg_rir", "prs", "notes"]


def newest_export() -> Path:
    files = sorted((ROOT / "exports").glob("workout-*.json"), key=lambda p: p.stat().st_mtime)
    if not files:
        sys.exit("No exports found in exports/. Export from the app first, or pass --export.")
    return files[-1]


def local_date(iso: str) -> str:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone().date().isoformat()


def summarize(data: dict) -> list[dict]:
    exercises = {e["id"]: e for e in data["exercises"]}
    sets_by_session = defaultdict(list)
    for s in data["sets"]:
        sets_by_session[s["session_id"]].append(s)

    # PRs: a non-baseline estimate that beats every earlier estimate for that lift
    # (per gym for pins; strapped and unstrapped are separate lifts).
    prs_by_date: dict[str, list[str]] = defaultdict(list)
    best: dict[tuple, float] = {}
    for est in sorted(data["estimates"], key=lambda e: e["as_of"]):
        strapped = bool(est.get("strapped"))
        key = (est["exercise_id"], est["gym_id"], strapped)
        prev = best.get(key)
        if prev is not None and est["e1rm"] > prev and est["source"] != "baseline":
            name = exercises.get(est["exercise_id"], {}).get("name", est["exercise_id"])
            prs_by_date[local_date(est["as_of"])].append(name + (" (strapped)" if strapped else ""))
        best[key] = max(prev or 0, est["e1rm"])

    by_date: dict[str, list[dict]] = defaultdict(list)
    for sess in data["sessions"]:
        if sess.get("ended_at"):
            by_date[sess["date"]].append(sess)

    rows = []
    for date in sorted(by_date):
        sessions = by_date[date]
        working = [s for sess in sessions for s in sets_by_session[sess["id"]] if not s["is_warmup"]]
        volume = 0.0
        for s in working:
            ex = exercises.get(s["exercise_id"], {})
            if s["unit"] == "lb":
                sides = 2 if ex.get("per_side") else 1
                volume += s["weight"] * s["reps"] * sides
        rirs = [s["rir"] for s in working if s["rir"] is not None]
        duration = sum(
            (datetime.fromisoformat(x["ended_at"].replace("Z", "+00:00"))
             - datetime.fromisoformat(x["started_at"].replace("Z", "+00:00"))).total_seconds() / 60
            for x in sessions
        )
        rows.append({
            "date": date,
            "lifted": "Y",
            "day_type": " + ".join(x["day_type"] for x in sessions),
            "difficulty": " + ".join(x["difficulty"] for x in sessions),
            "mode": " + ".join(x["mode"] for x in sessions),
            "duration_min": round(duration),
            "working_sets": len(working),
            "volume_lb": round(volume),
            "avg_rir": round(sum(rirs) / len(rirs), 1) if rirs else None,
            "prs": ", ".join(dict.fromkeys(prs_by_date.get(date, []))),
            "notes": " | ".join(x["notes"] for x in sessions if x["notes"]),
        })
    return rows


def write_tracker(rows: list[dict], tracker: Path, sheet: str) -> tuple[int, int]:
    from openpyxl import Workbook, load_workbook

    if tracker.exists():
        shutil.copy2(tracker, tracker.with_suffix(tracker.suffix + ".bak"))
        wb = load_workbook(tracker)
    else:
        wb = Workbook()
        wb.remove(wb.active)
    ws = wb[sheet] if sheet in wb.sheetnames else wb.create_sheet(sheet)

    header = [c.value for c in ws[1]] if ws.max_row >= 1 and ws.cell(1, 1).value else []
    if not header:
        for i, name in enumerate(COLUMNS, 1):
            ws.cell(1, i, name)
        header = COLUMNS[:]
    missing = [c for c in COLUMNS if c not in header]
    for name in missing:  # append new columns rather than reorder the user's sheet
        header.append(name)
        ws.cell(1, len(header), name)
    col = {name: header.index(name) + 1 for name in COLUMNS}

    existing = {}
    for r in range(2, ws.max_row + 1):
        v = ws.cell(r, col["date"]).value
        if v is not None:
            existing[v.date().isoformat() if hasattr(v, "date") else str(v)] = r

    added = updated = 0
    for row in rows:
        r = existing.get(row["date"])
        if r is None:
            r = ws.max_row + 1
            added += 1
        else:
            updated += 1
        for name in COLUMNS:
            value = row[name]
            if name == "date":
                value = datetime.fromisoformat(value)
            ws.cell(r, col[name], value)
        ws.cell(r, col["date"]).number_format = "yyyy-mm-dd"

    try:
        wb.save(tracker)
    except PermissionError:
        sys.exit(f"Can't write {tracker}: close it in Excel and re-run.")
    return added, updated


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--export", type=Path, help="App export JSON (default: newest in exports/)")
    ap.add_argument("--tracker", type=Path, help="Tracker .xlsx to write (created if missing)")
    ap.add_argument("--sheet", default="Physical", help="Sheet name (default: Physical)")
    ap.add_argument("--dry-run", action="store_true", help="Print rows, write nothing")
    args = ap.parse_args()

    export = args.export or newest_export()
    data = json.loads(export.read_text(encoding="utf-8"))
    if data.get("schema_version") != 1:
        sys.exit(f"Unsupported schema_version {data.get('schema_version')}")
    rows = summarize(data)
    print(f"{export.name}: {len(rows)} day(s)")

    if args.dry_run or not args.tracker:
        for row in rows:
            print(row)
        if not args.tracker and not args.dry_run:
            print("(no --tracker given; nothing written)")
        return

    added, updated = write_tracker(rows, args.tracker, args.sheet)
    print(f"{args.tracker.name} [{args.sheet}]: {added} added, {updated} updated")


if __name__ == "__main__":
    main()
